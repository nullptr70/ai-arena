import { expect, test } from 'bun:test';
import { Database } from 'bun:sqlite';
import { createApp } from '../src/app.ts';
import type { GenerateEvent } from '../src/generate/pipeline.ts';
import { generateLog } from '../src/log.ts';
import { deps, format, idle, mockLlm } from './helpers.ts';
import type { LlmClient } from '../src/llm/types.ts';

function setup(llm: LlmClient = mockLlm(format(idle)).llm, dailyLimit = 500) {
  const db = new Database(':memory:');
  const app = createApp({ ...deps, llm, db, provider: 'mock', dailyLimit, webOrigin: 'http://campus.test,http://winter.test' });
  const request = (path: string, init?: RequestInit, peerIp = '127.0.0.1') => app.request('/api' + path, init, { peerIp });
  const post = (input: unknown, ip?: string) => request('/generate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) }, ip);
  const events = async (id: string, lastId?: string) => {
    const res = await request(`/generate/${id}/events`, { headers: lastId ? { 'Last-Event-ID': lastId } : undefined });
    expect(res.headers.get('content-type')).toContain('text/event-stream');
    return (await res.text()).split('\n').filter(s => s.startsWith('data: ')).map(s => JSON.parse(s.slice(6)) as GenerateEvent);
  };
  return { db, request, post, events };
}

test('提交后通过 SSE 收到 done 并记录用量', async () => {
  const { post, events, db } = setup();
  try {
    const res = await post({ tactic: '守住雪堡' });
    expect(res.status).toBe(202);
    const { jobId } = await res.json();
    const stream = await events(jobId);
    expect(stream[0]).toMatchObject({ type: 'stage', stage: 'llm' });
    expect(stream.at(-1)).toMatchObject({ type: 'done', ok: true, attempts: 1 });
    const row = db.query('SELECT * FROM generate_log').get();
    expect(row).toMatchObject({ tactic_length: 4, success: 1, attempts: 1, input_tokens: 12,
      output_tokens: 6, cache_hit_tokens: 8, reasoning_tokens: 2 });
    expect(JSON.stringify(row)).not.toMatch(/守住雪堡|onTick|127\.0\.0\.1/);
  } finally { db.close(); }
});

test('晚连接补发完整事件且断线可从事件 ID 续读', async () => {
  const { post, events, db } = setup();
  try {
    const { jobId } = await (await post({ tactic: '守堡' })).json();
    const first = await events(jobId);
    expect(await events(jobId)).toEqual(first);
    expect(await events(jobId, '2')).toEqual(first.slice(2));
  } finally { db.close(); }
});

test('输入无效返回 400 且不占配额', async () => {
  const { post, request, db } = setup();
  try {
    for (const bad of [null, {}, { tactic: '   ' }, { tactic: 1 }, { tactic: '雪'.repeat(1001) },
      { tactic: '雪', previousCode: 1 }, { tactic: '雪', previousCode: 'x'.repeat(5001) }]) expect((await post(bad)).status).toBe(400);
    expect((await request('/generate', { method: 'POST', body: '{' })).status).toBe(400);
    expect(db.query('SELECT count(*) AS n FROM generate_log').get()).toEqual({ n: 0 });
  } finally { db.close(); }
});

test('同一 IP 第 31 次返回 429，全站另计', async () => {
  const llm: LlmClient = { async complete() { throw new Error('本地模拟失败'); } };
  const { post, request, db } = setup(llm, 31);
  try {
    for (let i = 0; i < 30; i++) expect((await post({ tactic: '守堡' })).status).toBe(202);
    const ip = await request('/generate', { method: 'POST', headers: { 'X-Forwarded-For': '192.0.2.3' }, body: JSON.stringify({ tactic: '守堡' }) });
    expect(ip.status).toBe(429);
    expect((await ip.json()).error).toContain('IP');
    expect((await post({ tactic: '守堡' }, '192.0.2.2')).status).toBe(202);
    const global = await post({ tactic: '守堡' }, '192.0.2.3');
    expect(global.status).toBe(429);
    expect((await global.json()).error).toContain('全站');
  } finally { db.close(); }
});

test('北京时间零点重新计算配额', () => {
  const db = new Database(':memory:');
  try {
    const log = generateLog(db, 1);
    const midnight = Date.parse('2026-12-08T00:00:00+08:00');
    expect(log.reserve('a', '127.0.0.1', 2, midnight - 2)).toBeUndefined();
    expect(log.reserve('b', '127.0.0.1', 2, midnight - 1)).toContain('全站');
    expect(log.reserve('c', '127.0.0.1', 2, midnight)).toBeUndefined();
  } finally { db.close(); }
});

test('health 仅返回公开信息且 CORS 匹配允许的源', async () => {
  const { request, db } = setup();
  try {
    const res = await request('/health', { headers: { Origin: 'http://winter.test' } });
    expect(await res.json()).toEqual({ ok: true, version: expect.any(String), llmProvider: 'mock' });
    expect(res.headers.get('access-control-allow-origin')).toBe('http://winter.test');
    const denied = await request('/health', { headers: { Origin: 'http://outside.test' } });
    expect(denied.headers.get('access-control-allow-origin')).toBeNull();
    expect((await request('/generate/missing/events')).status).toBe(404);
  } finally { db.close(); }
});

test('第四个任务先收到排队事件，前三个完成后启动', async () => {
  let calls = 0;
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const llm: LlmClient = { async complete() { calls++; await gate; throw new Error('本地模拟失败'); } };
  const { post, request, events, db } = setup(llm);
  try {
    const ids: string[] = [];
    for (let i = 0; i < 4; i++) ids.push((await (await post({ tactic: '守堡' })).json()).jobId);
    expect(calls).toBe(3);
    const stream = await request(`/generate/${ids[3]}/events`);
    const reader = stream.body!.getReader();
    expect(new TextDecoder().decode((await reader.read()).value)).toContain('排队中');
    await reader.cancel();
    release();
    const history = await events(ids[3]!);
    expect(calls).toBe(4);
    expect(history.at(-1)).toMatchObject({ type: 'done', ok: false });
  } finally { release(); db.close(); }
});
