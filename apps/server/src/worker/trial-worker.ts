import { parentPort } from 'node:worker_threads';
import { loadSandbox, runSandboxedMatch, STDLIB_SOURCE } from '@arena/sandbox';
import type { Sandbox } from '@arena/sandbox';
import { opponents } from '../sparring/index.ts';
import type { TrialRequest, TrialResult, WorkerReply } from './runner.ts';

const sandbox = await loadSandbox();
async function play({ code, opponent, seed }: TrialRequest): Promise<TrialResult> {
  const blue = opponents.find(bot => bot.name === opponent)!;
  const ticks: number[] = [];
  // 沙盒按出现顺序保留前五条错误。在同一次试打中记录对应 tick，避免通过重放推测。
  const observed: Sandbox = { async createBot(options) {
    const bot = await sandbox.createBot(options);
    if (options.side === 'red') {
      const tick = bot.tick.bind(bot);
      bot.tick = state => {
        const result = tick(state);
        if (result.error && ticks.length < 5) ticks.push(state.tick);
        return result;
      };
    }
    return bot;
  } };
  const { replay, result, finalHash, errors, cpuMs, errorSamples } = await runSandboxedMatch(observed, {
    mapId: 'arena-01', seed, red: { name: 'player', source: code }, blue, prelude: STDLIB_SOURCE,
  });
  return { record: { replay, result, finalHash, red: 'player', blue: opponent, errors, cpuMs },
    samples: errorSamples.red.map((e, i) => ({ tick: ticks[i]!, message: e.message })) };
}

parentPort!.on('message', async (req: TrialRequest) => {
  let reply: WorkerReply;
  try { reply = { result: await play(req) }; }
  catch { reply = { error: '沙盒试打服务出错' }; }
  parentPort!.postMessage(reply);
});
