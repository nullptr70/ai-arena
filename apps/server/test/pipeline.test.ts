import { expect, test } from 'bun:test';
import { runReplay } from '@arena/engine';
import { BOT_SOURCES } from '@arena/bots';
import { runPipeline } from '../src/generate/pipeline.ts';
import type { GenerateInput, GenerateEvent } from '../src/generate/pipeline.ts';
import { opponents } from '../src/sparring/index.ts';
import { deps, format, idle, mockLlm } from './helpers.ts';

async function generate(mock: ReturnType<typeof mockLlm>, input: GenerateInput = { tactic: '守住雪堡' }) {
  const events: GenerateEvent[] = [];
  await runPipeline(input, { ...deps, llm: mock.llm }, e => events.push(e));
  const sequence = events.map(e => e.type === 'stage' ? e.stage : e.type === 'trial' ? e.opponent : 'done');
  const done = events.at(-1)!;
  if (done.type !== 'done') throw new Error('缺少 done');
  return { events, sequence, done };
}
const round = ['llm', 'check', 'trial', 'rusher', 'trial', 'guard', 'trial', 'ambusher'];

test('一次生成通过并返回三局可验证的回放', async () => {
  const { sequence, done } = await generate(mockLlm(format(idle)));
  expect(sequence).toEqual([...round, 'done']);
  expect(done.ok).toBe(true);
  if (!done.ok) throw new Error(done.reason);
  expect(done.code).toBe(idle);
  expect(done.explanation).toContain('队员');
  expect(done.attempts).toBe(1);
  for (const [i, trial] of done.trials.entries()) {
    const { record } = trial;
    expect(record.red).toBe('player');
    expect(trial.opponent).toBe(opponents[i]!.name);
    expect(record.blue).toBe(trial.opponent);
    expect(record.errors.red).toBe(0);
    expect(record.replay.seed).toBe(i + 1);
    expect(runReplay(record.replay).result).toEqual(record.result);
  }
});

test('语法错误修复后通过并累计用量', async () => {
  const mock = mockLlm(format('function onTick( {'), format(idle));
  const { sequence, done } = await generate(mock);
  expect(sequence).toEqual(['llm', 'check', 'repair', ...round, 'done']);
  expect(done).toMatchObject({ ok: true, attempts: 2 });
  expect(done.usage).toEqual({ inputTokens: 24, outputTokens: 12 });
  const request = mock.requests[1]!;
  expect(request.messages.map(m => m.role)).toEqual(['user', 'assistant', 'user']);
  expect(request.messages[1]!.content).toBe(format('function onTick( {'));
  expect(request.messages[2]!.content).toContain('SyntaxError');
});

test('运行错误按陪练和回合去重后修复', async () => {
  const mock = mockLlm(format('function onTick(s) { if (s.tick === 7) throw Error("雪球丢失"); return {}; }'), format(idle));
  const { sequence, done, events } = await generate(mock);
  expect(sequence).toEqual([...round, 'repair', ...round, 'done']);
  expect(done).toMatchObject({ ok: true, attempts: 2 });
  const feedback = mock.requests[1]!.messages.at(-1)!.content;
  expect(feedback.match(/雪球丢失/g)).toHaveLength(1);
  for (const bot of opponents) expect(feedback).toContain(`${bot.name}) tick=7`);
  for (const e of events) if (e.type === 'trial') expect(e.errors).toBe(e.attempt === 1 ? 1 : 0);
});

test('四次失败返回最后代码与错误', async () => {
  const codes = Array.from({ length: 4 }, (_, i) => `const attempt = ${i};`);
  const mock = mockLlm(...codes.map(format));
  const { sequence, done } = await generate(mock);
  expect(sequence).toEqual(['llm', 'check', ...Array(3).fill(['repair', 'llm', 'check']).flat(), 'done']);
  expect(done).toMatchObject({ ok: false, attempts: 4, lastCode: codes[3] });
  if (done.ok) throw new Error('应当失败');
  expect(done.lastErrors.join(' ')).toContain('onTick');
  expect(mock.requests).toHaveLength(4);
});

test('修改模式携带旧代码且不同战术共用相同提示词前缀', async () => {
  const mock = mockLlm(format(idle), format(idle));
  await generate(mock, { tactic: '沿松林推进', previousCode: idle });
  await generate(mock, { tactic: '回雪堡集合' });
  const [a, b] = mock.requests;
  expect(a!.messages[0]!.content).toContain(idle);
  expect(a!.messages[0]!.content).toContain('在旧代码的基础上修改');
  expect(a!.system).toBe(b!.system);
  expect(a!.system).not.toContain('沿松林推进');
  for (const file of ['api', 'theme']) expect(a!.system).toContain(await Bun.file(new URL(`../../../docs/${file}.md`, import.meta.url)).text());
  for (const name of ['rusher', 'guard']) expect(a!.system).toContain(BOT_SOURCES[name]!);
});

test('截断的回复提示精简并重新生成', async () => {
  const mock = mockLlm({ text: format(idle), finishReason: 'length' }, format(idle));
  const { sequence, done } = await generate(mock);
  expect(sequence).toEqual(['llm', 'check', 'repair', ...round, 'done']);
  expect(done).toMatchObject({ ok: true, attempts: 2 });
  expect(mock.requests[1]!.messages.at(-1)!.content).toContain('输出被截断，请精简代码');
});

test('松林伏击对冲锋队和守堡队六局零错误', async () => {
  const code = opponents[2].source;
  expect([...code].length).toBeLessThanOrEqual(2500);
  for (const opponent of ['rusher', 'guard'] as const) {
    for (const seed of [1, 2, 3]) {
      expect((await deps.runTrial({ code, opponent, seed })).record.errors).toEqual({ red: 0, blue: 0 });
    }
  }
});

test('十次完整流水线打印 RSS 与单次耗时', async () => {
  let elapsed = 0;
  for (let i = 0; i < 10; i++) {
    const start = performance.now();
    const { done } = await generate(mockLlm(format(idle)));
    elapsed = performance.now() - start;
    expect(done.ok).toBe(true);
  }
  console.log(`10 pipelines: RSS=${process.memoryUsage().rss} bytes, last pipeline=${elapsed.toFixed(2)} ms`);
}, 30_000);
