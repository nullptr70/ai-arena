import type { Database } from 'bun:sqlite';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { version } from '../package.json';
import { validateInput } from './generate/pipeline.ts';
import type { GenerateInput, PipelineDeps } from './generate/pipeline.ts';
import { createJobs, eventStream } from './jobs.ts';
import { generateLog } from './log.ts';

interface Options extends PipelineDeps {
  db: Database; provider: string; dailyLimit: number; webOrigin: string;
}
export function createApp(options: Options) {
  const app = new Hono<{ Bindings: { peerIp: string } }>();
  const log = generateLog(options.db, options.dailyLimit);
  const jobs = createJobs(options, log);
  const origins = options.webOrigin.split(',').map(s => s.trim()).filter(Boolean);
  app.use('/api/*', cors({ origin: origins, allowMethods: ['GET', 'POST'], allowHeaders: ['Content-Type', 'Last-Event-ID'] }));
  app.get('/api/health', c => c.json({ ok: true, version, llmProvider: options.provider }));
  app.post('/api/generate', async c => {
    let input: GenerateInput;
    try { input = await c.req.json(); } catch { return c.json({ error: '请提交 JSON 请求' }, 400); }
    const error = validateInput(input);
    if (error) return c.json({ error }, 400);
    const jobId = crypto.randomUUID();
    const limit = log.reserve(jobId, c.env.peerIp, [...input.tactic].length);
    if (limit) return c.json({ error: limit }, 429);
    jobs.start(jobId, input);
    return c.json({ jobId }, 202);
  });
  app.get('/api/generate/:jobId/events', c => {
    const job = jobs.get(c.req.param('jobId'));
    if (!job) return c.json({ error: '任务不存在或已过期' }, 404);
    return new Response(eventStream(job, c.req.raw.signal, c.req.header('Last-Event-ID')), { headers: {
      'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', 'X-Accel-Buffering': 'no',
    } });
  });
  return app;
}
