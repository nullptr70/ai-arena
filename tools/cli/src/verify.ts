import { runReplay, stateHash, validateReplay } from '@arena/engine';
import type { Replay } from '@arena/engine';

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

async function verify(args: string[]): Promise<void> {
  if (args.length !== 1) throw new Error('用法：bun run replay:verify <path.json>');
  const record: unknown = await Bun.file(args[0]!).json();
  if (!isObject(record)) throw new Error('对局记录必须是 JSON 对象');
  const errors = validateReplay(record.replay);
  if (errors.length) throw new Error(errors.join('\n'));
  const state = runReplay(record.replay as Replay);
  const hash = stateHash(state);
  const differences: string[] = [];
  if (hash !== record.finalHash) differences.push(`finalHash 不一致：记录=${record.finalHash}，推演=${hash}`);
  const result = record.result;
  if (!state.result) {
    differences.push(`回放在第 ${state.tick} 回合前用尽，未到终局`);
  } else if (!isObject(result) || state.result.winner !== result.winner ||
      state.result.reason !== result.reason || state.result.tick !== result.tick) {
    differences.push(`result 不一致：记录=${JSON.stringify(result)}，推演=${JSON.stringify(state.result)}`);
  }
  if (differences.length) throw new Error(differences.join('\n'));
  console.log(`replay OK ${hash}`);
}

if (import.meta.main) {
  try {
    await verify(process.argv.slice(2));
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exitCode = 1;
  }
}
