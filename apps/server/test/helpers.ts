import { loadSandbox } from '@arena/sandbox';
import { systemPrompt } from '../src/prompt/index.ts';
import { runTrial } from '../src/worker/runner.ts';
import type { LlmClient, LlmRequest, LlmResponse } from '../src/llm/types.ts';

export const deps = { sandbox: await loadSandbox(), systemPrompt, runTrial };
export const idle = 'function onTick() { return {}; }';
export function format(code: string) { return ['```js', code, '```', '【说明】队员守在雪堡前。'].join('\n'); }
export function mockLlm(...answers: (string | Partial<LlmResponse>)[]) {
  const requests: LlmRequest[] = [];
  const llm: LlmClient = { async complete(req) {
    requests.push(structuredClone(req));
    const answer = answers.shift();
    if (answer === undefined) throw new Error('缺少 mock 回复');
    return { model: 'mock', text: '', inputTokens: 12, outputTokens: 6, cacheHitTokens: 8, reasoningTokens: 2,
      ...(typeof answer === 'string' ? { text: answer } : answer) };
  } };
  return { llm, requests };
}
