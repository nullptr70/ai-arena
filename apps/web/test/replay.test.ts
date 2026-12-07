import { expect, test } from 'bun:test';
import { buildBotState, cloneState, createGame, getMap, MAP_SIZE, stateHash, Terrain } from '@arena/engine';
import type { GameEvent, Replay, UnitId } from '@arena/engine';
import demo1 from '../public/samples/demo-1.json';
import demo2 from '../public/samples/demo-2.json';
import { parseRecord, prepareRecord, recordURL } from '../src/replay/record.ts';
import { eventText, resultText } from '../src/replay/log.ts';
import { frameAtProgress, frameMotion, interpolate } from '../src/render/anim.ts';
import { frameView, seesEvent } from '../src/render/vision.ts';
import { DEFAULT_THEME, selectTheme } from '../src/theme/index.ts';

const names = selectTheme('?theme=neutral').names;
const hits = new Map<number, UnitId>([[3, 'r1']]);
const baseHit: GameEvent = { type: 'hitBase', side: 'blue', bullet: 3, damage: 1 };
const init = () => createGame(getMap('arena-01'));

test('?theme=neutral 恢复中性队名、地形、脚本、事件和终局原因', () => {
  expect(names.side.red).toBe('红方');
  expect(names.terrain[3]).toBe('水面');
  expect(names.scriptLabel('rusher', true)).toBe('rusher');
  expect(resultText({ winner: 'red', reason: 'base', tick: 40 }, names)).toEqual({
    winner: '红方获胜', reason: '基地被摧毁',
  });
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

test('默认主题与 ?theme=snow 使用雪仗称呼、伤害和胜负原因', () => {
  const theme = selectTheme('');
  expect(theme.id).toBe('snow');
  expect(selectTheme('?theme=snow')).toBe(theme);
  expect(selectTheme('?theme=unknown')).toBe(DEFAULT_THEME);
  const snow = theme.names;
  expect(snow.scriptLabel('rusher', true)).toBe('冲锋队（rusher）');
  expect(snow.scriptLabel('guard')).toBe('守堡队');
  expect(snow.scriptLabel('自选脚本', true)).toBe('自选脚本');
  expect(eventText({ type: 'fire', unit: 'r1', bullet: 3 }, snow, hits)).toBe('红队 1 号 扔雪球');
  expect(eventText({ type: 'hitUnit', bullet: 3, unit: 'b2', damage: 1 }, snow, hits)).toBe(
    '红队 1 号 的雪球砸中 蓝队 2 号（体力 −1）',
  );
  expect(eventText(baseHit, snow, hits)).toBe('红队 1 号 的雪球砸中 蓝队 的雪堡（耐久 −1）');
  expect(eventText({ ...baseHit, damage: 0 }, snow, new Map())).toBe('雪球砸中 蓝队 的雪堡（耐久 −0）');
  expect(eventText({ type: 'death', unit: 'b2' }, snow, hits)).toBe('蓝队 2 号 出局');
  expect(eventText({ type: 'respawn', unit: 'b2' }, snow, hits)).toBe('蓝队 2 号 重新上场');
  const result = { winner: 'red', reason: 'base', tick: 52 } as const;
  expect(eventText({ type: 'end', result }, snow, hits)).toBe('红队 推倒了 蓝队 的雪堡');
  expect(resultText(result, snow)).toEqual({ winner: '红队获胜', reason: '推倒雪堡' });
  expect(snow.reason).toEqual({ base: '推倒雪堡', annihilation: '全员出局', score: '比分', draw: '平局' });
});

test('坐标插值在起点、中点和终点精确落位', () => {
  const a = { x: 2, y: 7 },
    b = { x: 5, y: 3 };
  expect(interpolate(a, b, 0)).toEqual(a);
  expect(interpolate(a, b, 0.5)).toEqual({ x: 3.5, y: 5 });
  expect(interpolate(a, b, 1)).toEqual(b);
});

test('雪堡按雪球抵达顺序损失耐久，只有最后一次有效命中才坍塌', () => {
  const before = init();
  const base = before.bases.blue;
  base.hp = 2;
  for (const [i, distance] of [1, 2, 2].entries())
    before.bullets.push({ x: base.x - distance, y: base.y, dir: 'right', id: i, owner: 'red' });
  const after = cloneState(before);
  after.bases.blue.hp = 0;
  after.bullets = [];
  const events: GameEvent[] = before.bullets.map(({ id }) => ({
    type: 'hitBase', side: 'blue', bullet: id, damage: id < 2 ? 1 : 0,
  }));
  const motion = frameMotion(before, after, events);
  const frame = { tick: 0, state: after, events, motion };
  expect(motion.effects.map((effect) => effect.baseHit?.hp)).toEqual([1, 0, undefined]);
  expect(frameAtProgress(frame, 0.25).state.bases.blue.hp).toBe(2);
  expect(frameAtProgress(frame, 0.6).state.bases.blue.hp).toBe(1);
  expect(frameAtProgress(frame, 0.85)).toBe(frame);
  expect(after.bases.blue.hp).toBe(0);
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
  expect(eventText(baseHit, DEFAULT_THEME.names, hits, view)).toBe('雪球砸中 蓝队 的雪堡（耐久 −1）');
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
