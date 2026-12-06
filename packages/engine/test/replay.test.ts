import { expect, test } from 'bun:test';
import type { Action, Replay } from '@arena/engine';
import {
  createGame, decodeTick, encodeTick, getMap, MAX_TICKS, normalizeActions,
  replayFrames, runReplay, step, validateReplay,
} from '@arena/engine';
import { idle } from './helpers.ts';

const empty: Replay = { version: 1, mapId: 'arena-01', seed: 0, actions: '' };
const actionCodes = [
  ['up', 'u'], ['down', 'd'], ['left', 'l'], ['right', 'r'], ['fire', 'f'], ['stay', 's'],
] as const satisfies readonly (readonly [Action, string])[];

test('1296 种动作组合按 r1、r2、b1、b2 编码，均可解码回原动作', () => {
  const seen = new Set<string>();
  for (const [r1, a] of actionCodes) {
    for (const [r2, b] of actionCodes) {
      for (const [b1, c] of actionCodes) {
        for (const [b2, d] of actionCodes) {
          const actions = { b2, b1, r2, r1 };
          const chunk = encodeTick(actions);
          expect(chunk).toBe(a + b + c + d);
          expect(decodeTick(chunk)).toStrictEqual(actions);
          seen.add(chunk);
        }
      }
    }
  }
  expect(seen.size).toBe(1296);
});

test('decodeTick 拒绝长度错误和非法字符', () => {
  for (const chunk of ['', 'uds', 'udlrs', 'sXsF', 's fs']) {
    expect(() => decodeTick(chunk)).toThrow();
  }
});

const invalidReplays: [string, unknown, string][] = [
  ['空值', null, '对象'],
  ['字符串', 'replay', '对象'],
  ['数组', [], '对象'],
  ['不支持的版本', { ...empty, version: 2 }, '版本'],
  ['版本必须是数值', { ...empty, version: '1' }, '版本'],
  ['未知地图', { ...empty, mapId: 'missing' }, '地图'],
  ['地图 id 命中原型属性', { ...empty, mapId: 'constructor' }, '地图'],
  ['非字符串地图 id', { ...empty, mapId: 1 }, '地图'],
  ['负数种子', { ...empty, seed: -1 }, '整数'],
  ['种子越过无符号 32 位上限', { ...empty, seed: 0x100000000 }, '整数'],
  ['非整数种子', { ...empty, seed: 1.5 }, '整数'],
  ['非数值种子', { ...empty, seed: '1' }, '整数'],
  ['非有限种子', { ...empty, seed: Infinity }, '整数'],
  ['动作串类型错误', { ...empty, actions: [] }, '字符串'],
  ['动作串没有完整分组', { ...empty, actions: 'udl' }, '倍数'],
  ['动作串超出回合上限', { ...empty, actions: 'ssss'.repeat(MAX_TICKS + 1) }, '超过'],
  ['动作串有非法字符', { ...empty, actions: 'udlF' }, '非法字符'],
];
test.each(invalidReplays)('校验回放拒绝%s', (_name, replay, keyword) => {
  expect(validateReplay(replay).join('\n')).toContain(keyword);
});

test('校验接受空动作串、400 回合和种子边界，并能报告多项错误', () => {
  expect(validateReplay(empty)).toEqual([]);
  expect(validateReplay({ ...empty, seed: 0xffffffff, actions: 'udlr'.repeat(MAX_TICKS) })).toEqual([]);
  const errors = validateReplay({});
  for (const field of ['version', 'mapId', 'seed', 'actions']) expect(errors.join('\n')).toContain(field);
  const invalid = { ...empty, version: 2 } as unknown as Replay;
  expect(() => Array.from(replayFrames(invalid))).toThrow('版本');
  expect(() => runReplay(invalid)).toThrow('版本');
});

test('空回放返回初始状态，部分回放逐帧还原实时动作、事件和未结束的状态', () => {
  const initial = createGame(getMap(empty.mapId));
  expect(Array.from(replayFrames(empty))).toEqual([]);
  expect(runReplay(empty)).toStrictEqual(initial);
  const firstActions = normalizeActions(initial, { r1: 'fire', r2: 'bad' }, undefined);
  const first = step(initial, firstActions);
  const secondActions = normalizeActions(first.state, { r2: 'left' }, { b1: 'down' });
  const second = step(first.state, secondActions);
  const replay = { ...empty, actions: encodeTick(firstActions) + encodeTick(secondActions) };
  expect(Array.from(replayFrames(replay))).toStrictEqual([
    { tick: 0, actions: firstActions, ...first }, { tick: 1, actions: secondActions, ...second },
  ]);
  const partial = runReplay(replay);
  expect(partial).toStrictEqual(second.state);
  expect(partial.result).toBeNull();
  expect(partial.tick).toBe(2);
  expect(runReplay({ ...replay, seed: 0xffffffff })).toStrictEqual(partial);
});

test('直播使用方修改已收到的帧不会影响后续推演', () => {
  const replay = { ...empty, actions: 'fsssssss' };
  const frames = replayFrames(replay);
  const first = frames.next();
  if (first.done) throw new Error('缺少第 0 帧');
  first.value.state.tick = 100;
  first.value.state.bases.red.hp = 0;
  first.value.actions.r1 = 'stay';
  first.value.events.length = 0;
  const second = frames.next();
  if (second.done) throw new Error('缺少第 1 帧');
  expect(second.value.tick).toBe(1);
  expect(second.value.state).toStrictEqual(runReplay(replay));
});

test('基地在第 34 回合归零，回放遇到第 35 回合多余动作时报错', () => {
  // r1 经 y=1 到 (14,5)，朝下用一发清除砖墙、五发命中基地。
  const route: Action[] = ['right', 'up', 'up', 'up', ...Array<Action>(11).fill('right'), 'down', 'down', 'down', 'down'];
  const approach = route.map(r1 => encodeTick({ ...idle, r1 })).join('');
  const replay = { ...empty, actions: approach + 'fsss'.repeat(16) };
  const frames = Array.from(replayFrames(replay));
  const last = frames.at(-1)!;
  expect(last.state.result).toStrictEqual({ winner: 'red', reason: 'base', tick: 34 });
  expect(last.tick).toBe(34);
  expect(last.state.tick).toBe(34);
  expect(runReplay(replay)).toStrictEqual(last.state);
  const extra = { ...replay, actions: replay.actions + 'ssss' };
  expect(validateReplay(extra)).toEqual([]);
  expect(() => Array.from(replayFrames(extra))).toThrow('第 35 回合');
  expect(() => runReplay(extra)).toThrow('第 35 回合');
});

test('400 回合的完整回放结算到 tick 399，超出上限的首个回合号是 400', () => {
  const replay = { ...empty, actions: 'ssss'.repeat(MAX_TICKS) };
  const state = runReplay(replay);
  expect(state.result).toStrictEqual({ winner: null, reason: 'draw', tick: 399 });
  expect(state.tick).toBe(399);
  expect(() => runReplay({ ...replay, actions: replay.actions + 'ssss' })).toThrow('第 400 回合');
});

test('阵亡单位在回放中记为 s，推演拒绝伪造的阵亡单位动作', () => {
  const replay = { ...empty, actions: 'fsss'.repeat(20) };
  const state = runReplay(replay);
  expect(state.units.find(u => u.id === 'b1')!.alive).toBe(false);
  const actions = normalizeActions(state, {}, { b1: 'fire', b2: 'up' });
  expect(encodeTick(actions)).toBe('sssu');
  expect(runReplay({ ...replay, actions: replay.actions + 'sssu' })).toStrictEqual(step(state, actions).state);
  expect(() => runReplay({ ...replay, actions: replay.actions + 'ssfu' })).toThrow('阵亡单位 b1');
});
