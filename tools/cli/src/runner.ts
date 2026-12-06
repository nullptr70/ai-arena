import { BOT_SOURCES } from '@arena/bots';
import { buildBotState, cloneState, createGame, encodeTick, getMap, normalizeActions, stateHash, step } from '@arena/engine';
import type { BotState, GameState, MatchResult, Replay } from '@arena/engine';

type BotScript = string | { name: string; source: string };
type TickFunction = (state: BotState, memory: Record<string, unknown>, api: object) => unknown;

export interface MatchRecord {
  replay: Replay;
  result: MatchResult;
  finalHash: string;
  red: string;
  blue: string;
  errors: { red: number; blue: number };
}

function prepareBot(script: BotScript) {
  const name = typeof script === 'string' ? script : script.name;
  if (typeof script === 'string' && !Object.hasOwn(BOT_SOURCES, name)) {
    throw new Error(`未知脚本：${name}`);
  }
  const source = typeof script === 'string' ? BOT_SOURCES[name]! : script.source;
  let onTick: TickFunction | undefined;
  try {
    onTick = new Function('state', 'memory', 'api', source + '\nreturn onTick(state, memory);') as TickFunction;
  } catch {
    // 源码编译失败时，每回合都按该方的脚本错误处理。
  }
  const memory: Record<string, unknown> = {};
  let errors = 0;
  return {
    name,
    get errors() { return errors; },
    act(view: BotState): unknown {
      const snapshot: BotState = JSON.parse(JSON.stringify(view));
      try {
        const output: unknown = onTick?.(snapshot, memory, {});
        if (output !== null && typeof output === 'object' && !Array.isArray(output)) {
          const prototype: unknown = Object.getPrototypeOf(output);
          if (prototype === null || prototype === Object.prototype) return output;
        }
      } catch {
        // 只影响当前方的本回合动作，另一方仍照常结算。
      }
      errors++;
      return undefined;
    },
  };
}

export function runMatch(
  opts: { mapId: string; seed: number; red: BotScript; blue: BotScript },
  onTurn?: (state: GameState) => void,
): MatchRecord {
  const { mapId, seed } = opts;
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) {
    throw new Error('seed 必须是 0 到 4294967295 之间的整数');
  }
  let state = createGame(getMap(mapId));
  const red = prepareBot(opts.red);
  const blue = prepareBot(opts.blue);
  const replay: Replay = { version: 1, mapId, seed, actions: '' };
  while (!state.result) {
    const redOutput = red.act(buildBotState(state, 'red'));
    const blueOutput = blue.act(buildBotState(state, 'blue'));
    const actions = normalizeActions(state, redOutput, blueOutput);
    replay.actions += encodeTick(actions);
    state = step(state, actions).state;
    onTurn?.(cloneState(state));
  }
  return {
    replay, result: state.result, finalHash: stateHash(state),
    red: red.name, blue: blue.name, errors: { red: red.errors, blue: blue.errors },
  };
}
