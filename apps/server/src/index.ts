import { Database } from 'bun:sqlite';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { loadSandbox } from '@arena/sandbox';
import { createApp } from './app.ts';
import { clientIp } from './client-ip.ts';
import { createLlmClient } from './llm/index.ts';
import { systemPrompt } from './prompt/index.ts';
import { runTrial } from './worker/runner.ts';

const env = process.env;
const llm = createLlmClient(env);
const dir = env.DATA_DIR ?? './data';
mkdirSync(dir, { recursive: true });
const app = createApp({ llm, sandbox: await loadSandbox(), runTrial, systemPrompt,
  db: new Database(join(dir, 'arena.sqlite'), { create: true }), provider: env.LLM_PROVIDER ?? 'openai',
  dailyLimit: Number(env.DAILY_GENERATE_LIMIT ?? 500), webOrigin: env.WEB_ORIGIN ?? 'http://localhost:5173' });
const server = Bun.serve({ port: Number(env.PORT ?? 8787), maxRequestBodySize: 128 * 1024,
  fetch(request, server) {
    if (new URL(request.url).pathname.endsWith('/events')) server.timeout(request, 0);
    const peerIp = clientIp(server.requestIP(request)?.address, request.headers.get('X-Forwarded-For'), env.TRUST_PROXY === '1');
    return app.fetch(request, { peerIp });
  },
});
console.info(`校园雪仗服务已启动，端口 ${server.port}`);
