import { BOT_SOURCES } from '@arena/bots';
import type { GameState, MatchResult, Replay, Side } from '@arena/engine';
import { loadSandbox, runSandboxedMatch, STDLIB_SOURCE } from '@arena/sandbox';

type BotScript = string | { name: string; source: string };

export interface MatchRecord {
  replay: Replay;
  result: MatchResult;
  finalHash: string;
  red: string;
  blue: string;
  errors: Record<Side, number>;
  cpuMs: Record<Side, { total: number; max: number }>;
}

function resolveBot(script: BotScript) {
  if (typeof script !== 'string') return script;
  if (!Object.hasOwn(BOT_SOURCES, script)) throw new Error(`未知脚本：${script}`);
  return { name: script, source: BOT_SOURCES[script]! };
}

export async function runMatch(
  opts: { mapId: string; seed: number; red: BotScript; blue: BotScript },
  onTurn?: (state: GameState) => void,
): Promise<MatchRecord> {
  const red = resolveBot(opts.red);
  const blue = resolveBot(opts.blue);
  const { replay, result, finalHash, errors, cpuMs } = await runSandboxedMatch(await loadSandbox(), {
    mapId: opts.mapId, seed: opts.seed, red, blue, prelude: STDLIB_SOURCE, onTurn,
  });
  return { replay, result, finalHash, red: red.name, blue: blue.name, errors, cpuMs };
}
