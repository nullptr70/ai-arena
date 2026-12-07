import { expect, test } from 'bun:test';
import { emptyProgress, needsDefenseHint, opponents, reduceEvent, score } from '../src/create/events.ts';
import { updateTactic } from '../src/create/draft.ts';
import { snow } from '../src/theme/snow.ts';
import { neutral } from '../src/theme/neutral.ts';
import type { GenerateEvent, Done } from '../src/create/events.ts';
import { submitTactic } from '../src/create/api.ts';

const stage = (stage: 'llm' | 'check' | 'trial' | 'repair', attempt = 1): GenerateEvent => ({ type: 'stage', stage, attempt, message: '' });
const success: Done = { type: 'done', ok: true, explanation: '守堡', code: 'function onTick(){}', trials: [], attempts: 1, usage: { inputTokens: 10, outputTokens: 2 } };
const trial = (opponent: string, attempt = 1): GenerateEvent => ({ type: 'trial', opponent, attempt, errors: 0, result: { winner: null, reason: 'draw', tick: 399 } });
const timeline = (items: GenerateEvent[]) => items.map((event, i) => ({ event, id: i + 1, at: (i + 1) * 1000 })).reduce(reduceEvent, emptyProgress);

test('三局胜负即时显示，成功时所有步骤结束', () => {
  const items = [stage('llm'), stage('check'), ...opponents.flatMap(id => [stage('trial'), trial(id)])];
  const live = timeline(items.slice(0, 4));
  expect(live.steps.at(-1)).toMatchObject({ opponent: 'rusher', result: { winner: null }, start: 3000, end: 4000 });
  const final = timeline([...items, success]);
  expect(final.done).toEqual(success);
  expect(final.steps.map(s => s.opponent).filter(Boolean)).toEqual([...opponents]);
  expect(final.steps.every(s => s.end !== undefined)).toBe(true);
});
test('修复保留第一次试打并归入正确尝试', () => {
  const state = timeline([stage('trial'), trial('rusher'), stage('repair', 2), stage('llm', 2), stage('check', 2), stage('trial', 2), trial('rusher', 2), { ...success, attempts: 2 }]);
  expect(state.steps.map(s => [s.kind, s.attempt])).toEqual([['trial', 1], ['repair', 2], ['llm', 2], ['check', 2], ['trial', 2]]);
  expect(state.done?.attempts).toBe(2);
});
test('失败保留最后代码与错误详情', () => {
  const failure: Done = { type: 'done', ok: false, attempts: 4, reason: '修复次数已用完', lastErrors: ['缺少 onTick'], lastCode: 'var x=1;', usage: success.usage };
  expect(timeline([stage('check', 4), failure]).done).toEqual(failure);
});
test('第零次等待识别为排队，收到生成事件后完成', () => {
  expect(timeline([stage('llm', 0), stage('llm')]).steps.map(s => [s.kind, s.end])).toEqual([['queue', 2000], ['llm', undefined]]);
});
test('乱序按事件 id 排序，重连续读不会重复步骤', () => {
  const entries = [stage('llm'), stage('check'), success].map((event, i) => ({ event, id: i + 1, at: i }));
  const state = [entries[1]!, entries[2]!, entries[0]!].reduce(reduceEvent, emptyProgress);
  expect(state.steps.map(s => s.kind)).toEqual(['llm', 'check']);
  expect(state.done).toEqual(success);
  expect(reduceEvent(state, entries[1]!)).toBe(state);
});
test('战绩按胜、负、平排序并省略零项', () => {
  expect(score([{ winner: null }, { winner: 'blue' }, { winner: 'red' }])).toBe('1 胜 1 负 1 平');
  expect(score([{ winner: 'blue' }, { winner: null }, { winner: 'blue' }])).toBe('2 负 1 平');
  expect(score([{ winner: 'blue' }, { winner: 'red' }, { winner: 'blue' }])).toBe('1 胜 2 负');
  expect(score([{ winner: 'red' }, { winner: null }, { winner: 'red' }])).toBe('2 胜 1 平');
  expect(score([{ winner: 'blue' }])).toBe('1 负');
});
test('仅对冲锋队因基地被推倒而落败时提示防守', () => {
  const loss = { winner: 'blue', reason: 'base', tick: 37 } as const;
  expect(needsDefenseHint('rusher', loss)).toBe(true);
  expect(needsDefenseHint('guard', loss)).toBe(false);
  expect(needsDefenseHint('rusher', { ...loss, winner: 'red' })).toBe(false);
  expect(needsDefenseHint('rusher', { ...loss, winner: null })).toBe(false);
  expect(needsDefenseHint('rusher', { ...loss, reason: 'score' })).toBe(false);
  expect(snow.names.defenseHint(37)).toBe('冲锋队 37 回合就推倒了你的雪堡。试试在战术里安排一名队员守家，或者等它靠近再反击。');
  expect(neutral.names.defenseHint(37)).toContain('第 37 回合摧毁了你的基地');
});
test('选择示例或切换全新生成会清除旧代码和父版本，手动编辑保留修改模式', () => {
  const saved = { tactic: '守家', previousCode: 'old', parentId: 'parent', versionNumber: 3 };
  for (const draft of [saved, { tactic: '守家', previousCode: 'latest' }]) {
    expect(updateTactic(draft, '增加反击', 'typing')).toEqual({ ...draft, tactic: '增加反击' });
    expect(updateTactic(draft, '示例战术', 'fresh')).toEqual({ tactic: '示例战术' });
    expect(updateTactic(draft, draft.tactic, 'fresh')).toEqual({ tactic: draft.tactic });
  }
});
test('202 返回任务编号，修改请求带上旧代码', async () => {
  const input = { tactic: '守堡', previousCode: 'function onTick(){}' };
  const id = await submitTactic(input, 'http://test', async (url, init) => {
    expect(url).toBe('http://test/api/generate'); expect(init.method).toBe('POST');
    expect(JSON.parse(init.body as string)).toEqual(input);
    return Response.json({ jobId: 'abc' }, { status: 202 });
  });
  expect(id).toBe('abc');
});
for (const [status, message] of [[400, '战术描述须为 1 到 1000 字'], [429, '今日生成机会已用完']] as const) {
  test('HTTP ' + status + ' 显示服务端中文原因', async () => {
    await expect(submitTactic({ tactic: '守堡' }, '', async () => Response.json({ error: message }, { status }))).rejects.toThrow(message);
  });
}
test('网络错误提示重试', async () => {
  await expect(submitTactic({ tactic: '守堡' }, '', async () => { throw Error('offline'); })).rejects.toThrow('请检查网络');
});
