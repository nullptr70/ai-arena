import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { runReplay, stateHash } from '@arena/engine';
import { eventsUrl, submitTactic } from '../src/create/api.ts';
import { emptyProgress, opponents, reduceEvent } from '../src/create/events.ts';
import type { GenerateEvent, Progress } from '../src/create/events.ts';

const root = resolve(import.meta.dir, '../../..');
let base = process.env.VITE_API_BASE ?? 'http://localhost:8787';
let owned: Bun.Subprocess | undefined;
let data: string | undefined;
try {
  let health = await fetch(base + '/api/health', { signal: AbortSignal.timeout(2000) }).catch(() => null);
  if (!health) {
    data = await mkdtemp(join(tmpdir(), 'arena-create-'));
    const proc = Bun.spawn([process.execPath, 'apps/server/src/index.ts'], { cwd: root, stdout: 'pipe', stderr: 'inherit',
      env: { ...process.env, PORT: '0', DATA_DIR: data, LLM_PROVIDER: 'mock', LLM_MOCK_SCRIPT: 'apps/server/test/fixtures/ok.json' } });
    owned = proc;
    const first = await proc.stdout.getReader().read();
    const port = new TextDecoder().decode(first.value).match(/端口 (\d+)/)?.[1];
    if (!port) throw Error('mock 服务启动失败');
    base = 'http://localhost:' + port;
    health = await fetch(base + '/api/health');
  }
  if (!health.ok || (await health.json()).llmProvider !== 'mock') throw Error('验证需要 mock 服务');
  const id = await submitTactic({ tactic: '一个队员守雪堡，另一个队员绕到松林伏击。' }, base);
  console.log('POST /api/generate 202 jobId=' + id);
  const response = await fetch(eventsUrl(id, base), { signal: AbortSignal.timeout(30_000) });
  if (!response.ok || !response.headers.get('content-type')?.includes('text/event-stream') || !response.body) throw Error('缺少 SSE 事件流');
  const reader = response.body.getReader(), decoder = new TextDecoder();
  let buffer = '', state: Progress = emptyProgress;
  while (true) {
    const { value, done } = await reader.read();
    buffer += decoder.decode(value, { stream: !done });
    let boundary: number;
    while ((boundary = buffer.indexOf('\n\n')) >= 0) {
      const lines = buffer.slice(0, boundary).split('\n');
      buffer = buffer.slice(boundary + 2);
      const json = lines.filter(l => l.startsWith('data: ')).map(l => l.slice(6)).join('\n');
      if (!json) continue;
      const event: GenerateEvent = JSON.parse(json);
      if (!lines.includes('event: ' + event.type)) throw Error('SSE 事件名不符');
      const id = Number(lines.find(l => l.startsWith('id: '))?.slice(4));
      state = reduceEvent(state, { id, at: Date.now(), event });
    }
    if (done) break;
  }
  const end = state.done;
  if (!end?.ok || !end.code || !end.explanation || end.trials.length !== 3) throw Error(end && !end.ok ? end.reason : '缺少三局生成结果');
  console.log('SSE events=' + state.events.length + ' done=true attempts=' + end.attempts);
  for (const [i, { opponent, record }] of end.trials.entries()) {
    const final = runReplay(record.replay), result = final.result, hash = stateHash(final);
    if (opponent !== opponents[i] || record.replay.seed !== i + 1 || !result || result.tick !== record.result.tick ||
        result.winner !== record.result.winner || result.reason !== record.result.reason || hash !== record.finalHash) throw Error(opponent + ' 回放不一致');
    console.log(opponent + ' tick=' + result.tick + ' winner=' + result.winner + ' hash=' + hash + ' replay OK');
  }
} finally {
  if (owned) { owned.kill(); await owned.exited; }
  if (data) await rm(data, { recursive: true, force: true });
}
