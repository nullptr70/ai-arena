import { buildBotState, cloneState, createGame, encodeTick, getMap, normalizeActions, stateHash, step } from '@arena/engine';
import type { GameState, MatchResult, Replay, Side } from '@arena/engine';
import type { BotError, BotRunner, Sandbox, SandboxLimits } from './sandbox.ts';

interface MatchOptions {
  mapId: string;
  seed: number;
  red: { name: string; source: string };
  blue: { name: string; source: string };
  prelude?: string;
  limits?: Partial<SandboxLimits>;
  onTurn?: (state: GameState) => void;
}

interface MatchRecord {
  replay: Replay;
  result: MatchResult;
  finalHash: string;
  errors: Record<Side, number>;
  errorSamples: Record<Side, BotError[]>;
  cpuMs: Record<Side, { total: number; max: number }>;
}

export async function runSandboxedMatch(sandbox: Sandbox, opts: MatchOptions): Promise<MatchRecord> {
  const { mapId, seed, prelude, limits } = opts;
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) {
    throw new Error('seed 必须是 0 到 4294967295 之间的整数');
  }
  let state = createGame(getMap(mapId));
  const replay: Replay = { version: 1, mapId, seed, actions: '' };
  const errors = { red: 0, blue: 0 };
  const errorSamples: MatchRecord['errorSamples'] = { red: [], blue: [] };
  const cpuMs = { red: { total: 0, max: 0 }, blue: { total: 0, max: 0 } };

  function act(side: Side, bot: BotRunner) {
    const turn = bot.tick(buildBotState(state, side));
    cpuMs[side].total += turn.cpuMs;
    cpuMs[side].max = Math.max(cpuMs[side].max, turn.cpuMs);
    if (turn.error) {
      errors[side]++;
      if (errorSamples[side].length < 5) errorSamples[side].push(turn.error);
      return undefined;
    }
    return turn.output;
  }

  const red = await sandbox.createBot({ source: opts.red.source, side: 'red', seed, prelude, limits });
  let blue: BotRunner | undefined;
  try {
    blue = await sandbox.createBot({ source: opts.blue.source, side: 'blue', seed, prelude, limits });
    while (!state.result) {
      const actions = normalizeActions(state, act('red', red), act('blue', blue));
      replay.actions += encodeTick(actions);
      state = step(state, actions).state;
      opts.onTurn?.(cloneState(state));
    }
    return { replay, result: state.result, finalHash: stateHash(state), errors, errorSamples, cpuMs };
  } finally {
    try { blue?.dispose(); } finally { red.dispose(); }
  }
}
