import { setTimeout as delay } from 'node:timers/promises';
import { readFile } from 'node:fs/promises';
import { DEFAULT_MAX_TOKENS } from './types.ts';
import type { LlmClient, LlmResponse } from './types.ts';

type Env = Record<string, string | undefined>;
type WireUsage = {
  prompt_tokens?: number; completion_tokens?: number; prompt_cache_hit_tokens?: number;
  prompt_cache_miss_tokens?: number; completion_tokens_details?: { reasoning_tokens?: number };
};
interface Completion {
  model?: string;
  choices?: { message?: { content?: string | null; reasoning_content?: string }; finish_reason?: string }[];
  usage?: WireUsage;
}

function usage(raw?: WireUsage) {
  return { inputTokens: raw?.prompt_tokens ?? 0, outputTokens: raw?.completion_tokens ?? 0,
    cacheHitTokens: raw?.prompt_cache_hit_tokens ?? 0, reasoningTokens: raw?.completion_tokens_details?.reasoning_tokens ?? 0 };
}

function requestSignal(external?: AbortSignal, timeoutMs = 180_000) {
  const deadline = AbortSignal.timeout(timeoutMs);
  return external ? AbortSignal.any([external, deadline]) : deadline;
}

export function createOpenAIClient(env: Env, timeoutMs = 180_000): LlmClient {
  const key = env.LLM_API_KEY;
  if (!key) throw new Error('缺少 LLM_API_KEY');
  const url = (env.LLM_BASE_URL ?? 'https://api.deepseek.com').replace(/\/+$/, '') + '/chat/completions';
  const effort = env.LLM_REASONING_EFFORT ?? 'high';
  if (!['none', 'low', 'high', 'max'].includes(effort)) throw new Error('LLM_REASONING_EFFORT 配置无效');
  const model = env.LLM_MODEL ?? 'deepseek-flash';
  const maxTokens = env.LLM_MAX_TOKENS === undefined ? undefined : Number(env.LLM_MAX_TOKENS);
  if (maxTokens !== undefined && (!Number.isSafeInteger(maxTokens) || maxTokens < 1)) throw new Error('LLM_MAX_TOKENS 配置无效');
  return { async complete(req, external) {
    const signal = requestSignal(external, timeoutMs);
    const body = JSON.stringify({ model, messages: [{ role: 'system', content: req.system }, ...req.messages],
      max_tokens: maxTokens ?? req.maxTokens ?? DEFAULT_MAX_TOKENS, reasoning_effort: effort,
      temperature: effort === 'none' ? req.temperature : undefined });
    for (let attempt = 0; ; attempt++) {
      let res: Response;
      try {
        res = await fetch(url, { method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
          body, signal, redirect: 'error' });
      } catch {
        throw new Error(signal.aborted ? '模型请求已超时或取消' : '模型服务连接失败');
      }
      if (!res.ok) {
        await res.body?.cancel();
        if ((res.status === 429 || res.status >= 500) && attempt < 2) {
          try { await delay(attempt === 0 ? 2000 : 6000, undefined, { signal }); }
          catch { throw new Error('模型请求已超时或取消'); }
          continue;
        }
        throw new Error(`模型服务返回 HTTP ${res.status}`);
      }
      let reply: Completion;
      try { reply = await res.json() as Completion; } catch { throw new Error(signal.aborted ? '模型请求已超时或取消' : '模型回复不是有效的 JSON'); }
      const choice = reply?.choices?.[0];
      const tokens = usage(reply?.usage);
      console.info('llm', { ...tokens, cacheMissTokens: reply?.usage?.prompt_cache_miss_tokens ?? 0,
        reasoningChars: choice?.message?.reasoning_content?.length ?? 0 });
      if (typeof choice?.message?.content !== 'string' && choice?.finish_reason !== 'length') throw new Error('模型回复缺少正文');
      return { ...tokens, text: choice?.message?.content ?? '', model: reply.model ?? model, finishReason: choice?.finish_reason };
    }
  } };
}

interface MockEntry { text: string; model?: string; finish_reason?: string; usage?: WireUsage }

export function createLlmClient(env: Env): LlmClient {
  const provider = env.LLM_PROVIDER ?? 'openai';
  if (provider === 'openai') return createOpenAIClient(env);
  if (provider !== 'mock') throw new Error('LLM_PROVIDER 配置无效');
  const path = env.LLM_MOCK_SCRIPT;
  if (!path) throw new Error('缺少 LLM_MOCK_SCRIPT');
  let rows: (MockEntry | string)[] | undefined;
  let cursor = 0;
  return { async complete(_req, external): Promise<LlmResponse> {
    const signal = requestSignal(external);
    signal.throwIfAborted();
    const index = cursor++;
    try { rows ??= JSON.parse(await readFile(path, { encoding: 'utf8', signal })); }
    catch { throw new Error(signal.aborted ? '模型请求已超时或取消' : '无法读取 mock 回复文件'); }
    signal.throwIfAborted();
    if (!Array.isArray(rows)) throw new Error('mock 回复必须为数组');
    const row = rows[index];
    const entry = typeof row === 'string' ? { text: row } : row;
    if (typeof entry?.text !== 'string') throw new Error('mock 回复已用完或格式错误');
    return { ...usage(entry.usage), text: entry.text, model: entry.model ?? 'mock', finishReason: entry.finish_reason };
  } };
}
