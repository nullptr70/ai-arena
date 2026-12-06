import { expect, test } from 'bun:test';
import {
  BASE_MAX_HP, cloneState, createGame, getMap, INITIAL_DIR, MAX_RESPAWNS, MAX_TICKS,
  normalizeActions, RESPAWN_DELAY, step, Terrain, UNIT_MAX_HP, UNIT_ORDER,
} from '@arena/engine';
import type { Side } from '@arena/engine';
import { idle, play, scene, shot, unit } from './helpers.ts';

const eliminated = { hp: 0, alive: false, respawnsLeft: 0, respawnAt: -1 };

test('E1 两个单位争抢同一空格', () => {
  const start = scene({ units: { r1: { x: 4, y: 5, dir: 'up' }, b1: { x: 6, y: 5, dir: 'down' } } });
  const { state, events } = play(start, { r1: 'right', b1: 'left' });
  expect(unit(state, 'r1')).toMatchObject({ x: 4, y: 5, dir: 'right' });
  expect(unit(state, 'b1')).toMatchObject({ x: 6, y: 5, dir: 'left' });
  expect(events).toEqual([{ type: 'turn', unit: 'r1', dir: 'right' }, { type: 'turn', unit: 'b1', dir: 'left' }]);
});

test('E2 不能进入本回合刚腾出的格子', () => {
  const start = scene({ units: { r1: { x: 5, y: 5 }, b1: { x: 6, y: 5, dir: 'up' } } });
  const { state } = play(start, { r1: 'up', b1: 'left' });
  expect(unit(state, 'r1')).toMatchObject({ x: 5, y: 4, dir: 'up' });
  expect(unit(state, 'b1')).toMatchObject({ x: 6, y: 5, dir: 'left' });
});

test('E3 两个单位互换位置均失败', () => {
  const start = scene({ units: { r1: { x: 5, y: 5, dir: 'up' }, b1: { x: 6, y: 5, dir: 'down' } } });
  const { state } = play(start, { r1: 'right', b1: 'left' });
  expect(unit(state, 'r1')).toMatchObject({ x: 5, y: 5, dir: 'right' });
  expect(unit(state, 'b1')).toMatchObject({ x: 6, y: 5, dir: 'left' });
});

test('E4 朝障碍或地图外移动时只转向', () => {
  const cases = [
    { x: 6, y: 3, cell: Terrain.Brick }, { x: 6, y: 3, cell: Terrain.Steel },
    { x: 6, y: 3, cell: Terrain.Water }, { x: 1, y: 7 }, { x: 0, y: 3 },
  ];
  for (const { x, y, cell } of cases) {
    const start = scene({ units: { r1: { x, y } }, tiles: cell === undefined ? [] : [[x - 1, y, cell]] });
    const { state, events } = play(start, { r1: 'left' });
    expect(unit(state, 'r1')).toMatchObject({ x, y, dir: 'left' });
    expect(events).toEqual([{ type: 'turn', unit: 'r1', dir: 'left' }]);
  }
});

test('E5 冷却中开火等同于待机', () => {
  const start = scene({ units: { r1: { cooldown: 2 } } });
  const turn = play(start, { r1: 'fire' });
  expect(turn).toEqual(play(start));
  expect(unit(turn.state, 'r1').cooldown).toBe(1);
});

test('E6 开火在第一小步命中正前方相邻敌人', () => {
  const start = scene({ units: { r1: { x: 4, y: 5 }, b1: { x: 5, y: 5 } } });
  const { state, events } = play(start, { r1: 'fire' });
  expect(unit(state, 'b1').hp).toBe(2);
  expect(unit(state, 'r1').hp).toBe(3);
  expect(state.bullets).toEqual([]);
  expect(events).toEqual([
    { type: 'fire', unit: 'r1', bullet: 0 }, { type: 'hitUnit', bullet: 0, unit: 'b1', damage: 1 },
  ]);
});

test('E7 横移躲开本回合飞来的子弹', () => {
  const start = scene({ units: { b1: { x: 7, y: 3 } }, bullets: [shot(8, 5, 3, 'right', 'red')] });
  const { state, events } = play(start, { b1: 'down' });
  expect(unit(state, 'b1')).toMatchObject({ x: 7, y: 4, hp: 3 });
  expect(state.bullets).toEqual([shot(8, 7, 3, 'right', 'red')]);
  expect(events).toEqual([{ type: 'move', unit: 'b1', from: { x: 7, y: 3 }, to: { x: 7, y: 4 } }]);
});

test('E8 走入旧子弹所在格触发驻留命中', () => {
  const start = scene({ units: { r1: { x: 5, y: 4 } }, bullets: [shot(6, 5, 5, 'right', 'blue')] });
  const { state, events } = play(start, { r1: 'down' });
  expect(unit(state, 'r1')).toMatchObject({ x: 5, y: 5, hp: 2 });
  expect(state.bullets).toEqual([]);
  expect(events).toEqual([
    { type: 'move', unit: 'r1', from: { x: 5, y: 4 }, to: { x: 5, y: 5 } },
    { type: 'hitUnit', unit: 'r1', bullet: 6, damage: 1 },
  ]);
});

test('E9 相向子弹穿过或同格时一起消失', () => {
  for (const rightX of [6, 7]) {
    const start = scene({ bullets: [shot(18, 5, 5, 'right', 'red'), shot(4, rightX, 5, 'left', 'blue')] });
    const { state, events } = play(start);
    expect(state.bullets).toEqual([]);
    expect(events).toEqual([{ type: 'bulletClash', bullets: [4, 18], x: rightX - 1, y: 5 }]);
  }
});

test('E10 同一小步击中砖墙的子弹全部消失', () => {
  const start = scene({
    tiles: [[5, 5, Terrain.Brick]],
    bullets: [shot(0, 4, 5, 'right', 'red'), shot(1, 6, 5, 'left', 'blue'), shot(2, 3, 5, 'right', 'red')],
  });
  const { state, events } = play(start);
  expect(state.terrain[5]![5]).toBe(Terrain.Empty);
  expect(state.bullets).toEqual([shot(2, 5, 5, 'right', 'red')]);
  expect(events).toEqual([0, 1].map(bullet => ({ type: 'hitWall', bullet, x: 5, y: 5, destroyed: true })));
});

test('E11 子弹穿过水面和草丛并命中草丛里的敌人', () => {
  const start = scene({
    units: { b1: { x: 7, y: 3 } },
    tiles: [[6, 3, Terrain.Water], [7, 3, Terrain.Bush], [6, 4, Terrain.Water], [7, 4, Terrain.Bush]],
    bullets: [shot(2, 5, 3, 'right', 'red'), shot(3, 5, 4, 'right', 'red')],
  });
  const { state } = play(start);
  expect(unit(state, 'b1').hp).toBe(2);
  expect(state.bullets).toEqual([shot(3, 7, 4, 'right', 'red')]);
});

test('E12 己方单位和基地挡弹且不扣血', () => {
  const start = scene({ bullets: [shot(0, 1, 2, 'right', 'red'), shot(2, 13, 7, 'right', 'blue')] });
  const { state, events } = play(start);
  expect(unit(state, 'r1').hp).toBe(3);
  expect(state.bases.blue.hp).toBe(5);
  expect(state.bullets).toEqual([]);
  expect(events).toEqual([
    { type: 'hitUnit', bullet: 0, unit: 'r1', damage: 0 }, { type: 'hitBase', bullet: 2, side: 'blue', damage: 0 },
  ]);
});

test('E13 两侧子弹同一步命中同一单位', () => {
  const start = scene({ units: { b1: { x: 5, y: 5 } }, bullets: [
    shot(3, 6, 5, 'left', 'red'), shot(10, 4, 5, 'right', 'red'),
  ] });
  const { state, events } = play(start);
  expect(unit(state, 'b1').hp).toBe(1);
  expect(state.bullets).toEqual([]);
  expect(events).toEqual([3, 10].map(bullet => ({ type: 'hitUnit', bullet, unit: 'b1', damage: 1 })));
});

test('E14 零血单位挡住第二小步的子弹且只计一次击杀', () => {
  const start = scene({ tick: 17, units: { b1: { x: 5, y: 5, hp: 1, cooldown: 2, dir: 'up' } },
    bullets: [shot(0, 4, 5, 'right', 'red'), shot(1, 7, 5, 'left', 'red')],
  });
  const { state, events } = play(start);
  expect(state.bullets).toEqual([]);
  expect(state.kills).toEqual({ red: 1, blue: 0 });
  expect(unit(state, 'b1')).toMatchObject({
    ...start.spawns.b1, dir: 'left', alive: false, hp: 0, cooldown: 0, respawnsLeft: 2, respawnAt: 37,
  });
  expect(events).toEqual([
    { type: 'hitUnit', bullet: 0, unit: 'b1', damage: 1 },
    { type: 'hitUnit', bullet: 1, unit: 'b1', damage: 0 }, { type: 'death', unit: 'b1' },
  ]);
});

test('E15 阵亡满 20 回合复活，出生点被占则顺延', () => {
  for (const blocked of [false, true]) {
    const start = scene({
      tick: 7, units: { r1: { x: 5, y: 5, hp: 1 }, r2: blocked ? { x: 2, y: 2 } : {} },
      bullets: [shot(4, 4, 5, 'right', 'blue')],
    });
    let state = play(start).state;
    const due = start.tick + RESPAWN_DELAY;
    expect(unit(state, 'r1').respawnAt).toBe(due);
    while (state.tick < due) {
      expect(unit(state, 'r1').alive).toBe(false);
      state = play(state).state;
    }
    if (blocked) {
      state = play(state).state;
      expect(unit(state, 'r1')).toMatchObject({ alive: false, respawnsLeft: 2 });
    }
    const turn = play(state, blocked ? { r2: 'down', r1: 'fire' } : { r1: 'fire' });
    expect(turn.events.at(-1)).toEqual({ type: 'respawn', unit: 'r1' });
    expect(unit(turn.state, 'r1')).toMatchObject({
      ...start.spawns.r1, alive: true, hp: 3, dir: 'right', cooldown: 0, respawnsLeft: 1, respawnAt: -1,
    });
    expect(turn.state.nextBulletId).toBe(start.nextBulletId);
  }
});

test('E16 最后一条命阵亡与双方同时全灭', () => {
  const start = scene({ units: { r1: { x: 5, y: 5, hp: 1, respawnsLeft: 0 } },
    bullets: [shot(0, 4, 5, 'right', 'blue')] });
  let state = play(start).state;
  for (let n = 0; n <= RESPAWN_DELAY; n++) state = play(state).state;
  expect(unit(state, 'r1')).toMatchObject(eliminated);

  const last = scene({ units: {
    r1: { x: 5, y: 5, hp: 1, respawnsLeft: 0 }, b1: { x: 9, y: 5, hp: 1, respawnsLeft: 0 },
    r2: eliminated, b2: eliminated,
  }, bullets: [shot(0, 4, 5, 'right', 'blue'), shot(1, 10, 5, 'left', 'red')] });
  expect(play(last).state.result).toEqual({ winner: null, reason: 'draw', tick: 0 });
  last.bullets.pop();
  expect(play(last).state.result).toEqual({ winner: 'blue', reason: 'annihilation', tick: 0 });
});

test('E17 双方基地同回合归零时比较比分', () => {
  const start = scene({ baseHp: { red: 1, blue: 1 }, kills: { blue: 2 },
    bullets: [shot(0, 1, 7, 'left', 'blue'), shot(1, 13, 7, 'right', 'red')] });
  const { state, events } = play(start);
  expect([state.bases.red.hp, state.bases.blue.hp]).toEqual([0, 0]);
  const result = { winner: 'blue', reason: 'score', tick: 0 } as const;
  expect(state.result).toEqual(result);
  expect(events.at(-1)).toEqual({ type: 'end', result });
});

test('E18 基地归零优先于对方全灭', () => {
  const start = scene({ tick: 20, baseHp: { red: 1 },
    units: { b1: { x: 5, y: 5, hp: 1, respawnsLeft: 0 }, b2: eliminated },
    bullets: [shot(0, 1, 7, 'left', 'blue'), shot(1, 4, 5, 'right', 'red')] });
  const { state, events } = play(start);
  expect(unit(state, 'b1')).toMatchObject(eliminated);
  const result = { winner: 'blue', reason: 'base', tick: 20 } as const;
  expect(state.result).toEqual(result);
  expect(events.slice(-2)).toEqual([{ type: 'death', unit: 'b1' }, { type: 'end', result }]);
});

test('E19 第 399 回合依次比较三项比分或判平局', () => {
  const cases: { base: number; kills: number; hp: number; winner: Side | null }[] = [
    { base: 4, kills: 2, hp: 3, winner: 'blue' },
    { base: 5, kills: 1, hp: 1, winner: 'red' },
    { base: 5, kills: 0, hp: 1, winner: 'blue' },
    { base: 5, kills: 0, hp: 3, winner: null },
  ];
  for (const { base, kills, hp, winner } of cases) {
    const start = scene({ tick: MAX_TICKS - 2, baseHp: { red: base }, kills: { red: kills }, units: { r1: { hp } } });
    const last = play(start).state;
    expect(last.result).toBeNull();
    const { state } = play(last);
    expect(state.result).toEqual({ winner, reason: winner ? 'score' : 'draw', tick: 399 });
    expect(state.tick).toBe(399);
    expect(state.tick).toBe(state.result!.tick);
  }
});

test('相邻单位相对开火时双方各扣一血', () => {
  const start = scene({ units: { r1: { x: 4, y: 5 }, b1: { x: 5, y: 5 } } });
  const { state, events } = play(start, { r1: 'fire', b1: 'fire' });
  expect([unit(state, 'r1').hp, unit(state, 'b1').hp]).toEqual([2, 2]);
  expect(events).toEqual([
    { type: 'fire', unit: 'r1', bullet: 0 }, { type: 'fire', unit: 'b1', bullet: 1 },
    { type: 'hitUnit', bullet: 0, unit: 'b1', damage: 1 }, { type: 'hitUnit', bullet: 1, unit: 'r1', damage: 1 },
  ]);
});

test('子弹出界和命中钢墙分别产生对应事件', () => {
  const start = scene({ tiles: [[5, 3, Terrain.Steel]],
    bullets: [shot(3, 0, 4, 'left', 'blue'), shot(7, 4, 3, 'right', 'red')] });
  const { state, events } = play(start);
  expect(state.bullets).toEqual([]);
  expect(state.terrain[3]![5]).toBe(Terrain.Steel);
  expect(events).toEqual([
    { type: 'bulletOut', bullet: 3 }, { type: 'hitWall', bullet: 7, x: 5, y: 3, destroyed: false },
  ]);
});

test('连续四回合开火仅首尾两回合生成子弹', () => {
  let state = scene({ tick: 10 });
  const fired: number[] = [];
  const cooldowns: number[] = [];
  for (let i = 0; i < 4; i++) {
    const turn = play(state, { r1: 'fire' });
    if (turn.events.some(event => event.type === 'fire')) fired.push(state.tick);
    state = turn.state;
    cooldowns.push(unit(state, 'r1').cooldown);
  }
  expect(fired).toEqual([10, 13]);
  expect(cooldowns).toEqual([2, 1, 0, 2]);
  expect(state.nextBulletId).toBe(2);
});

test('结束的对局不能再推进', () => {
  const { state } = play(scene({ tick: MAX_TICKS - 1 }));
  const before = JSON.stringify(state);
  expect(() => step(state, idle)).toThrow('对局已结束');
  expect(JSON.stringify(state)).toBe(before);
});

test('规范化只接收普通对象和己方存活单位的合法动作', () => {
  const state = scene({ units: { r2: eliminated } });
  for (const bad of [undefined, null, ['fire'], 'fire', 0, Object.create({ r1: 'fire' })]) {
    expect(normalizeActions(state, bad, { b1: 'up' })).toEqual({ ...idle, b1: 'up' });
  }
  expect(normalizeActions(state, { r1: 'constructor', r2: 'fire', b1: 'fire' }, { b2: 'sideways', other: 'up' }))
    .toEqual(idle);
  expect(normalizeActions(state, null, { b1: 'up', b2: 'bad' })).toEqual({ ...idle, b1: 'up' });
  const own = Object.assign(Object.create(null), { r1: 'left', r2: 'right' });
  expect(normalizeActions(state, own, { b1: 'down', r1: 'up' })).toEqual({ ...idle, r1: 'left', b1: 'down' });
  const accessor = { get r1() { throw new Error('读取了脚本的 getter'); } };
  expect(normalizeActions(state, accessor, undefined)).toEqual(idle);
});

test('三颗同格子弹只产生一次互撞事件，独立互撞组按最小 id 排列', () => {
  const start = scene({ bullets: [
    shot(9, 5, 4, 'down', 'red'), shot(6, 4, 5, 'right', 'blue'), shot(1, 6, 5, 'left', 'red'),
    shot(2, 11, 8, 'left', 'blue'), shot(8, 10, 8, 'right', 'red'),
  ] });
  const { state, events } = play(start);
  expect(state.bullets).toEqual([]);
  expect(events).toEqual([
    { type: 'bulletClash', bullets: [1, 6, 9], x: 5, y: 5 },
    { type: 'bulletClash', bullets: [2, 8], x: 10, y: 8 },
  ]);
});

test('创建和克隆的局面均拥有独立的可变数据', () => {
  const map = getMap('arena-01');
  const state = createGame(map);
  expect(state).toMatchObject({
    mapId: 'arena-01', tick: 0, result: null, bullets: [], nextBulletId: 0, kills: { red: 0, blue: 0 },
    bases: { red: { ...map.bases.red, hp: BASE_MAX_HP }, blue: { ...map.bases.blue, hp: BASE_MAX_HP } },
  });
  expect(state.units.map(u => u.id)).toEqual([...UNIT_ORDER]);
  for (const u of state.units) {
    expect(u).toMatchObject({ ...map.spawns[u.id], dir: INITIAL_DIR[u.side], alive: true, cooldown: 0,
      respawnsLeft: MAX_RESPAWNS, respawnAt: -1, hp: UNIT_MAX_HP });
  }
  expect(state.terrain).toEqual(map.terrain);
  for (const [y, row] of map.terrain.entries()) expect(state.terrain[y]).not.toBe(row);
  for (const id of UNIT_ORDER) expect(state.spawns[id]).not.toBe(map.spawns[id]);
  for (const side of ['red', 'blue'] as const) expect(state.bases[side]).not.toBe(map.bases[side]);

  state.tick = MAX_TICKS - 1;
  state.bullets = [shot(3, 1, 0, 'right', 'red')];
  state.nextBulletId = 4;
  const final = play(state).state;
  const before = JSON.stringify(final);
  const copy = cloneState(final);
  expect(copy).toEqual(final);
  copy.terrain[0]![0] = Terrain.Bush;
  copy.spawns.r1.x++;
  copy.units[0]!.dir = 'up';
  copy.bullets[0]!.x++;
  copy.bases.red.hp--;
  copy.kills.red++;
  copy.result!.winner = 'red';
  expect(JSON.stringify(final)).toBe(before);
});
