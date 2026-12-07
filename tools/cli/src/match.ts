import type { GameState } from '@arena/engine';
import { renderAscii } from './ascii.ts';
import { runMatch } from './runner.ts';

function parseArgs(args: string[]) {
  const flags = new Map<string, string>();
  for (let i = 0; i < args.length; i += 2) {
    const flag = args[i]!;
    if (!['--red', '--blue', '--map', '--seed', '--every', '--out'].includes(flag)) {
      throw new Error(`未知参数：${flag}`);
    }
    const value = args[i + 1];
    if (!value || value.startsWith('--')) throw new Error(`${flag} 缺少参数值`);
    flags.set(flag, value);
  }
  const red = flags.get('--red');
  const blue = flags.get('--blue');
  if (!red || !blue) throw new Error('请用 --red 和 --blue 指定双方脚本');
  const every = flags.has('--every') ? Number(flags.get('--every')) : undefined;
  if (every !== undefined && (!Number.isSafeInteger(every) || every < 1)) {
    throw new Error('--every 必须是正整数');
  }
  return {
    red, blue, mapId: flags.get('--map') ?? 'arena-01', seed: Number(flags.get('--seed') ?? '1'),
    every, out: flags.get('--out'),
  };
}

function printFrame(state: GameState, options: ReturnType<typeof parseArgs>) {
  if (state.result) {
    console.log('终局画面');
    console.log(renderAscii(state));
    console.log(`地图=${state.mapId}  seed=${options.seed}  红方=${options.red}  蓝方=${options.blue}`);
    console.log(`胜方=${state.result.winner ?? '平局'}  原因=${state.result.reason}  结束回合=${state.result.tick}`);
    console.log(`击杀 红=${state.kills.red} 蓝=${state.kills.blue}  基地血量 红=${state.bases.red.hp} 蓝=${state.bases.blue.hp}`);
  } else if (options.every && state.tick % options.every === 0) {
    console.log(`已结算 ${state.tick} 回合\n${renderAscii(state)}\n`);
  }
}

async function main(args: string[]): Promise<number> {
  let options: ReturnType<typeof parseArgs>;
  let record: Awaited<ReturnType<typeof runMatch>>;
  try {
    options = parseArgs(args);
    record = await runMatch(options, state => printFrame(state, options));
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    return 2;
  }

  console.log(`脚本错误 红=${record.errors.red} 蓝=${record.errors.blue}`);
  const turns = record.result.tick + 1;
  const cpu = (side: 'red' | 'blue') =>
    `${(record.cpuMs[side].total / turns).toFixed(3)}/${record.cpuMs[side].max.toFixed(3)}`;
  console.log(`每回合 CPU 平均/最大（ms） 红=${cpu('red')} 蓝=${cpu('blue')}`);
  console.log(`回放字符数=${record.replay.actions.length}  finalHash=${record.finalHash}`);
  if (options.out) await Bun.write(options.out, JSON.stringify(record) + '\n');
  return 0;
}

if (import.meta.main) {
  try {
    process.exitCode = await main(process.argv.slice(2));
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exitCode = 1;
  }
}
