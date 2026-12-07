import { expect, test } from 'bun:test';
import { buildBotState, cloneState, createGame, getMap, MAP_SIZE, stateHash, Terrain } from '@arena/engine';
import type { GameEvent, Replay, UnitId } from '@arena/engine';
import demo1 from '../public/samples/demo-1.json';
import demo2 from '../public/samples/demo-2.json';
import { parseRecord, prepareRecord, recordURL } from '../src/replay/record.ts';
import { eventText, resultText } from '../src/replay/log.ts';
import { frameMotion, interpolate } from '../src/render/anim.ts';
import { frameView, seesEvent } from '../src/render/vision.ts';
import { DEFAULT_THEME, selectTheme } from '../src/theme/index.ts';
import type { Theme } from '../src/theme/types.ts';

const names = DEFAULT_THEME.names;
const hits = new Map<number, UnitId>([[3, 'r1']]);
const baseHit: GameEvent = { type: 'hitBase', side: 'blue', bullet: 3, damage: 1 };
const init = () => createGame(getMap('arena-01'));

test('事件日志用中文描述射手、目标与实际伤害', () => {
  expect(eventText({ type: 'hitUnit', bullet: 3, unit: 'b2', damage: 1 }, names, hits)).toBe(
    'r1 击中 b2（−1）',
  );
  expect(eventText(baseHit, names, hits)).toBe('r1 击中蓝方基地（−1）');
  expect(eventText({ ...baseHit, damage: 0 }, names, new Map())).toBe('子弹 击中蓝方基地（−0）');
  expect(eventText({ type: 'death', unit: 'r2' }, names, hits)).toBe('单位 r2 阵亡');
  expect(eventText({ type: 'hitWall', x: 1, y: 2, bullet: 3, destroyed: true }, names, hits)).toBe(
    'r1 击碎砖墙',
  );
});

test('主题参数切换名称和颜色，日志与终局原因使用新主题', () => {
  const snow: Theme = {
    ...DEFAULT_THEME,
    id: 'snow',
    names: { ...names, base: '雪堡' },
    colors: { ...DEFAULT_THEME.colors, dark: { ...DEFAULT_THEME.colors.dark, accent: '#dcf4fe' } },
  };
  const theme = selectTheme('?theme=snow', [DEFAULT_THEME, snow]);
  expect(theme.colors.dark.accent).toBe('#dcf4fe');
  expect(eventText(baseHit, theme.names, hits)).toBe('r1 击中蓝方雪堡（−1）');
  expect(resultText({ winner: 'red', reason: 'base', tick: 40 }, theme.names).reason).toBe('雪堡被摧毁');
  expect(selectTheme('?theme=unknown')).toBe(DEFAULT_THEME);
});

test('坐标插值在起点、中点和终点精确落位', () => {
  const a = { x: 2, y: 7 },
    b = { x: 5, y: 3 };
  expect(interpolate(a, b, 0)).toEqual(a);
  expect(interpolate(a, b, 0.5)).toEqual({ x: 3.5, y: 5 });
  expect(interpolate(a, b, 1)).toEqual(b);
});

test('雾区的 225 个格与引擎敌弹可见范围一致，草丛另行隐藏敌人', () => {
  const state = init();
  const observer = state.units[0]!;
  Object.assign(observer, { x: 3, y: 4 });
  state.units[1]!.alive = false;
  Object.assign(state.units[2]!, { x: 5, y: 4 });
  state.terrain[4]![5] = Terrain.Bush;
  for (let y = 0; y < MAP_SIZE; y++)
    for (let x = 0; x < MAP_SIZE; x++)
      state.bullets.push({ id: y * MAP_SIZE + x, x, y, dir: 'up', owner: 'blue' });
  state.bullets.push({ id: 225, x: 14, y: 14, dir: 'left', owner: 'red' });
  const reference = buildBotState(state, 'red');
  const view = frameView(state, 'red');
  for (const shot of state.bullets) {
    const seen = reference.visibleBullets.some(
      (b) => b.owner === shot.owner && b.x === shot.x && b.y === shot.y,
    );
    if (shot.owner === 'blue') expect(view.seesCell(shot)).toBe(seen);
    expect(view.visibleBullets.has(shot.id)).toBe(seen);
  }
  expect(view.seesCell(state.units[2]!)).toBe(true);
  expect(view.visibleUnits.has('b1')).toBe(false);
  observer.alive = false;
  const dark = frameView(state, 'red');
  expect(dark.seesCell(observer)).toBe(false);
  expect([...dark.visibleBullets]).toEqual([225]);
});

test('视角日志隐藏不可见的射手和开火事件', () => {
  const state = init(),
    view = frameView(state, 'blue');
  expect(seesEvent({ type: 'fire', unit: 'r1', bullet: 3 }, view, frameMotion(state, state, []))).toBe(false);
  expect(eventText(baseHit, names, hits, view)).toBe('子弹 击中蓝方基地（−1）');
});

test('无效文件、缺少 replay、非法动作和推演错误都有中文反馈', () => {
  expect(parseRecord('{')).toEqual({ ok: false, error: expect.stringContaining('有效的 JSON') });
  expect(prepareRecord(null)).toEqual({ ok: false, error: expect.stringContaining('缺少 replay') });
  expect(prepareRecord({ replay: { ...demo1.replay, actions: 'uuuz' } })).toEqual({
    ok: false,
    error: expect.stringContaining('非法字符'),
  });
  expect(prepareRecord({ replay: { ...demo1.replay, actions: demo1.replay.actions + 'ssss' } })).toEqual({
    ok: false,
    error: expect.stringContaining('多余动作'),
  });
});

test('同源相对路径可加载，跨源与非 HTTP 地址被拒绝', () => {
  const page = 'https://example.test/?record=x#/trial';
  expect(recordURL('/samples/demo-1.json', page).href).toBe('https://example.test/samples/demo-1.json');
  for (const source of ['//external.test/file', 'data:application/json,{}', 'file:///tmp/demo.json'])
    expect(() => recordURL(source, page)).toThrow('同源');
});

test('两个内置样例均预计算至终局，分别校验独立的哈希', () => {
  for (const sample of [demo1, demo2]) {
    const parsed = prepareRecord(sample);
    if (!parsed.ok) throw Error(parsed.error);
    const record = parsed.record;
    expect(record.frames).toHaveLength(sample.replay.actions.length / 4 + 1);
    expect(record.frames[0]!.tick).toBe(-1);
    const result = record.frames.at(-1)!.state.result!;
    expect(sample.result.winner).toBe(result.winner!);
    expect(sample.result.reason).toBe(result.reason);
    expect(sample.result.tick).toBe(result.tick);
    expect(record.hash).toBe(sample.finalHash);
    expect(record.verified).toBe(true);
    expect(record.frames.slice(1).every((f, i) => f.tick === i)).toBe(true);
  }
});

test('初始局面和部分记录可查看，缺少或不匹配的校验值分别标记', () => {
  const replay: Replay = { version: 1, mapId: 'arena-01', seed: 0, actions: '' };
  const empty = prepareRecord({ replay });
  if (!empty.ok) throw Error(empty.error);
  expect(empty.record.frames.length).toBe(1);
  expect(empty.record.verified).toBeNull();
  const partial = prepareRecord({ replay: { ...replay, actions: 'ssss' }, finalHash: 'bad' });
  if (!partial.ok) throw Error(partial.error);
  expect(partial.record.frames.at(-1)!.state.result).toBeNull();
  expect(partial.record.verified).toBe(false);
});

test('阵亡特效和已消失的子弹使用实际命中格，展示数据不改动快照', () => {
  const before = init(),
    after = cloneState(before);
  const from = { x: 4, y: 5 },
    hit = { x: 5, y: 5 };
  Object.assign(before.units[2]!, from);
  before.bullets = [{ id: 9, x: 3, y: 5, dir: 'right', owner: 'red' }];
  Object.assign(after.units[2]!, after.spawns.b1, { alive: false, hp: 0 });
  const hash = stateHash(after);
  const events: GameEvent[] = [
    { type: 'move', unit: 'b1', from, to: hit },
    { type: 'hitUnit', unit: 'b1', bullet: 9, damage: 1 },
    { type: 'death', unit: 'b1' },
  ];
  const motion = frameMotion(before, after, events);
  expect(motion.effects.map((e) => e.pos)).toEqual([hit, hit]);
  expect(motion.flights.get(9)?.to).toEqual(hit);
  expect(stateHash(after)).toBe(hash);
});
