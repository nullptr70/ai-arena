import type { MatchResult } from '@arena/engine';
import type { Sandbox } from '@arena/sandbox';
import type { MatchRecord } from '../../../../tools/cli/src/runner.ts';
import { DEFAULT_MAX_TOKENS } from '../llm/types.ts';
import type { LlmClient, LlmMessage, TokenUsage } from '../llm/types.ts';
import { opponents } from '../sparring/index.ts';
import type { TrialRunner } from '../worker/runner.ts';
import { checkScript, parseReply } from './reply.ts';

export interface TrialSummary { opponent: string; record: MatchRecord }
export interface GenerateInput { tactic: string; previousCode?: string }
type PublicUsage = Pick<TokenUsage, 'inputTokens' | 'outputTokens'>;
export type GenerateEvent =
  | { type: 'stage'; stage: 'llm' | 'check' | 'trial' | 'repair'; attempt: number; message: string }
  | { type: 'trial'; attempt: number; opponent: string; result: MatchResult; errors: number }
  | { type: 'done'; ok: true; code: string; explanation: string; trials: TrialSummary[]; attempts: number; usage: PublicUsage }
  | { type: 'done'; ok: false; reason: string; lastCode?: string; lastErrors: string[]; attempts: number; usage: PublicUsage };
export interface PipelineDeps {
  llm: LlmClient; sandbox: Sandbox; runTrial: TrialRunner; systemPrompt: string;
  onUsage?: (attempt: number, total: Readonly<TokenUsage>) => void;
}

export function validateInput(value: unknown): string | undefined {
  const input = value as Partial<GenerateInput> | null;
  if (typeof input?.tactic !== 'string' || !input.tactic.trim() || [...input.tactic].length > 1000) return '战术描述须为 1 到 1000 字';
  if (input.previousCode !== undefined && (typeof input.previousCode !== 'string' || [...input.previousCode].length > 5000)) return '旧代码须为 5000 字符以内的字符串';
}

export async function runPipeline(input: GenerateInput, deps: PipelineDeps, emit: (e: GenerateEvent) => void, signal?: AbortSignal): Promise<void> {
  const usage: TokenUsage = { inputTokens: 0, outputTokens: 0, cacheHitTokens: 0, reasoningTokens: 0 };
  let attempts = 0;
  let lastCode: string | undefined;
  let lastErrors: string[] = [];
  const publicUsage = (): PublicUsage => ({ inputTokens: usage.inputTokens, outputTokens: usage.outputTokens });
  const fail = (reason: string) => emit({ type: 'done', ok: false, reason, lastCode, lastErrors, attempts, usage: publicUsage() });
  const invalid = validateInput(input);
  if (invalid) return fail(invalid);
  const messages: LlmMessage[] = [{ role: 'user', content: input.previousCode === undefined ? input.tactic :
    `请在旧代码的基础上修改。\n战术：${input.tactic}\n旧代码：\n${input.previousCode}` }];
  try {
    while (attempts < 4) {
      signal?.throwIfAborted();
      attempts++;
      if (attempts > 1) {
        emit({ type: 'stage', stage: 'repair', attempt: attempts, message: '正在修复脚本' });
        messages.push({ role: 'user', content: `请根据以下问题修复上一版回复，并按原格式返回完整脚本和说明。\n${lastErrors.join('\n')}` });
      }
      emit({ type: 'stage', stage: 'llm', attempt: attempts, message: '正在生成脚本' });
      const reply = await deps.llm.complete({ system: deps.systemPrompt, messages: [...messages], maxTokens: DEFAULT_MAX_TOKENS }, signal);
      usage.inputTokens += reply.inputTokens;
      usage.outputTokens += reply.outputTokens;
      usage.cacheHitTokens += reply.cacheHitTokens;
      usage.reasoningTokens += reply.reasoningTokens;
      deps.onUsage?.(attempts, usage);
      messages.push({ role: 'assistant', content: reply.text });
      signal?.throwIfAborted();
      emit({ type: 'stage', stage: 'check', attempt: attempts, message: '正在检查脚本' });
      if (reply.finishReason === 'length') { lastErrors = ['输出被截断，请精简代码']; continue; }
      let parsed: ReturnType<typeof parseReply>;
      try { parsed = parseReply(reply.text); }
      catch (error) { lastErrors = [(error as Error).message]; continue; }
      lastCode = parsed.code;
      const problem = await checkScript(parsed.code, deps.sandbox);
      if (problem) { lastErrors = [problem]; continue; }
      const trials: TrialSummary[] = [];
      const problems = new Map<string, string[]>();
      for (const bot of opponents) {
        signal?.throwIfAborted();
        emit({ type: 'stage', stage: 'trial', attempt: attempts, message: `正在对阵${bot.display}` });
        const { record, samples } = await deps.runTrial({ code: parsed.code, opponent: bot.name, seed: bot.seed }, signal);
        trials.push({ opponent: bot.name, record });
        emit({ type: 'trial', attempt: attempts, opponent: bot.name, result: record.result, errors: record.errors.red });
        for (const { tick, message } of samples) {
          if (!problems.has(message) && problems.size >= 5) continue;
          const locations = problems.get(message) ?? [];
          const location = `${bot.display} (${bot.name}) tick=${tick}`;
          if (!locations.includes(location)) locations.push(location);
          problems.set(message, locations);
        }
      }
      if (trials.every(t => t.record.errors.red === 0)) {
        emit({ type: 'done', ok: true, ...parsed, trials, attempts, usage: publicUsage() });
        return;
      }
      lastErrors = Array.from(problems, ([message, where]) => `${message}（${where.join('、')}）`);
      if (!lastErrors.length) lastErrors = ['试打出现脚本错误'];
    }
    fail('三次修复后脚本仍未通过');
  } catch (error) {
    fail(signal?.aborted ? '生成已取消' : error instanceof Error ? error.message : '生成服务出错');
  }
}
