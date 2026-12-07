import { expect, spyOn, test } from 'bun:test';
import { createLlmClient, createOpenAIClient } from '../src/llm/index.ts';
import { parseReply } from '../src/generate/reply.ts';
import { format, idle } from './helpers.ts';
import type { LlmRequest } from '../src/llm/types.ts';

const req: LlmRequest = { system: '雪仗规则', messages: [{ role: 'user', content: '守堡' }], maxTokens: 16000, temperature: 0.6 };
const key = crypto.randomUUID();
const reasoning = '仅供内部思考。' + format('function onTick(){throw 1}');
const response = { model: 'deepseek-flash', choices: [{ message: { content: format(idle), reasoning_content: reasoning }, finish_reason: 'stop' }],
  usage: { prompt_tokens: 90, completion_tokens: 29, prompt_cache_hit_tokens: 80, prompt_cache_miss_tokens: 10, completion_tokens_details: { reasoning_tokens: 19 } } };
const local = (handler: (r: Request) => Response | Promise<Response>) => Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: handler });

test('兼容接口发送固定前缀、模型、思考配置且只解析正文', async () => {
  const captures: { url: string; method: string; auth: string | null; body: any }[] = [];
  const server = local(async r => {
    captures.push({ url: new URL(r.url).pathname, method: r.method, auth: r.headers.get('authorization'), body: await r.json() });
    return Response.json(response);
  });
  const log = spyOn(console, 'info').mockImplementation(() => {});
  try {
    const client = createLlmClient({ LLM_BASE_URL: server.url.href, LLM_API_KEY: key });
    const reply = await client.complete(req);
    await client.complete({ ...req, messages: [{ role: 'user', content: '埋伏' }] });
    expect(captures[0]).toMatchObject({ url: '/chat/completions', method: 'POST', auth: 'Bearer ' + key,
      body: { model: 'deepseek-flash', reasoning_effort: 'high', max_tokens: 16000, messages: [{ role: 'system', content: req.system }, ...req.messages] } });
    expect(captures[0]!.body.temperature).toBeUndefined();
    expect(captures[0]!.body.messages[0]).toEqual(captures[1]!.body.messages[0]);
    expect(parseReply(reply.text).code).toBe(idle);
    expect(reply).toMatchObject({ inputTokens: 90, outputTokens: 29, cacheHitTokens: 80, reasoningTokens: 19 });
    expect(log.mock.calls[0]?.[1]).toMatchObject({ cacheMissTokens: 10, reasoningChars: reasoning.length });
    expect(JSON.stringify(log.mock.calls)).not.toContain(reasoning);
  } finally { log.mockRestore(); await server.stop(true); }
});

test('关闭思考、覆盖输出额度并读取截断状态', async () => {
  let body: any;
  const server = local(async r => {
    body = await r.json();
    return Response.json({ choices: [{ message: { content: null }, finish_reason: 'length' }] });
  });
  try {
    const client = createLlmClient({ LLM_BASE_URL: server.url.href, LLM_API_KEY: key, LLM_REASONING_EFFORT: 'none', LLM_MAX_TOKENS: '18000' });
    const reply = await client.complete(req);
    expect(body).toMatchObject({ reasoning_effort: 'none', max_tokens: 18000, temperature: 0.6 });
    expect(reply).toMatchObject({ text: '', finishReason: 'length', cacheHitTokens: 0, reasoningTokens: 0 });
  } finally { await server.stop(true); }
});

test('429 和 503 分别等待两秒和六秒后重试', async () => {
  const times: number[] = [];
  const server = local(() => {
    times.push(performance.now());
    return times.length <= 2 ? new Response(null, { status: times.length === 1 ? 429 : 503 }) : Response.json(response);
  });
  try {
    const client = createLlmClient({ LLM_BASE_URL: server.url.href, LLM_API_KEY: key });
    expect((await client.complete(req)).text).toBe(format(idle));
    expect(times).toHaveLength(3);
    expect(times[1]! - times[0]!).toBeGreaterThanOrEqual(1950);
    expect(times[2]! - times[1]!).toBeGreaterThanOrEqual(5950);
  } finally { await server.stop(true); }
}, 15_000);

test('请求超时会中止等待且不会重试', async () => {
  let calls = 0;
  const server = local(async () => { calls++; await Bun.sleep(400); return Response.json(response); });
  try {
    const client = createOpenAIClient({ LLM_BASE_URL: server.url.href, LLM_API_KEY: key }, 80);
    await expect(client.complete(req)).rejects.toThrow('超时');
    expect(calls).toBe(1);
  } finally { await server.stop(true); }
});

test('错误响应回显凭据时错误信息仍不含 key', async () => {
  const server = local(() => new Response('Bearer ' + key, { status: 401 }));
  try {
    const client = createLlmClient({ LLM_BASE_URL: server.url.href, LLM_API_KEY: key });
    const error = await client.complete(req).catch((e: Error) => e);
    expect(error).toBeInstanceOf(Error);
    expect(String(error)).toContain('401');
    expect(String(error)).not.toContain(key);
  } finally { await server.stop(true); }
});

test('文件 mock 按序读取回复及缓存用量', async () => {
  const client = createLlmClient({ LLM_PROVIDER: 'mock', LLM_MOCK_SCRIPT: new URL('./fixtures/ok.json', import.meta.url).pathname });
  expect(await client.complete(req)).toMatchObject({ model: 'mock', inputTokens: 120, outputTokens: 42, cacheHitTokens: 96, reasoningTokens: 12 });
  await expect(client.complete(req)).rejects.toThrow('用完');
});
