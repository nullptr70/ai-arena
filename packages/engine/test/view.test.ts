import { expect, test } from 'bun:test';
import { buildBotState, createGame, getMap, manhattan, mirrorPos, Terrain } from '@arena/engine';
import type { BotState, Dir, UnitId, UnitView } from '@arena/engine';
import { scene, shot, unit } from './helpers.ts';

test('E20 草丛外的敌方单位距离 5 时可见，距离 6 时不可见', () => {
  const state = scene({
    units: { b1: { x: 7, y: 2 }, b2: { x: 5, y: 5 } },
    tiles: [[4, 2, Terrain.Steel], [5, 2, Terrain.Brick]],
  });
  expect(buildBotState(state, 'red').visibleEnemies.map(u => u.id)).toEqual(['b1']);
});

test('E21 草丛中的敌方单位距离 2 时隐藏，距离 1 时可见', () => {
  const state = scene({
    units: { b1: { x: 4, y: 2 }, b2: { x: 2, y: 3 } },
    tiles: [[4, 2, Terrain.Bush], [2, 3, Terrain.Bush]],
  });
  expect(buildBotState(state, 'red').visibleEnemies.map(u => u.id)).toEqual(['b2']);
});

test('E22 存活队友共享视野，阵亡单位不再提供视野', () => {
  const state = scene({ units: { b1: { x: 3, y: 2 }, b2: { x: 7, y: 12 } } });
  expect(buildBotState(state, 'red').visibleEnemies.map(u => u.id)).toEqual(['b1', 'b2']);
  Object.assign(unit(state, 'r1'), { alive: false, hp: 0, respawnAt: 20 });
  const view = buildBotState(state, 'red');
  expect(view.visibleEnemies.map(u => u.id)).toEqual(['b2']);
  expect(view.myUnits.map(u => u.id)).toEqual(['r1', 'r2']);
  expect(view.myUnits[0]).toStrictEqual({
    id: 'r1', ...state.spawns.r1, dir: 'right', hp: 0, cooldown: 0, alive: false, respawnsLeft: 2,
  });
});

test('曼哈顿距离在交换坐标后保持相同，同格时为零', () => {
  const a = { x: 4, y: 1 };
  const b = { x: 1, y: 5 };
  expect(manhattan(a, b)).toBe(7);
  expect(manhattan(b, a)).toBe(7);
  expect(manhattan(a, a)).toBe(0);
});

test('己方远处的子弹和距离 5 的草丛敌弹可见，距离 6 的敌弹不可见', () => {
  const state = scene({
    tiles: [[4, 5, Terrain.Bush]],
    bullets: [
      shot(12, 14, 13, 'left', 'red'),
      shot(7, 5, 5, 'down', 'blue'),
      shot(3, 4, 5, 'up', 'blue'),
    ],
  });
  expect(buildBotState(state, 'red').visibleBullets).toStrictEqual([
    { x: 4, y: 5, dir: 'up', owner: 'blue' },
    { x: 14, y: 13, dir: 'left', owner: 'red' },
  ]);
});

test('全队阵亡时基地不提供视野，己方子弹仍可见', () => {
  const dead = { alive: false, hp: 0, respawnAt: 20 };
  const state = scene({
    units: { r1: dead, r2: dead, b1: { x: 1, y: 7 } },
    bullets: [shot(0, 0, 6, 'down', 'blue'), shot(1, 14, 9, 'up', 'red')],
  });
  const view = buildBotState(state, 'red');
  expect(view.visibleEnemies).toEqual([]);
  expect(view.visibleBullets).toEqual([{ x: 14, y: 9, dir: 'up', owner: 'red' }]);
  expect(view.myBase).toEqual(state.bases.red);
  expect(view.enemyBase).toEqual(state.bases.blue);
});

test('视野内的阵亡敌方单位仍然隐藏', () => {
  const state = scene({ units: { r1: { x: 11, y: 2 }, b1: { alive: false, hp: 0, respawnAt: 20 } } });
  expect(buildBotState(state, 'red').visibleEnemies).toEqual([]);
});

test('视角只含公开的 JSON 字段，修改任一层的数据都不影响原局面', () => {
  const state = scene({
    tick: 17, units: { b1: { x: 3, y: 2, dir: 'up', hp: 1 } }, baseHp: { red: 4, blue: 2 },
    tiles: [[14, 14, Terrain.Brick]], bullets: [shot(5, 12, 11, 'left', 'red')],
  });
  const before = JSON.stringify(state);
  const view = buildBotState(state, 'red');
  expect(JSON.parse(JSON.stringify(view))).toStrictEqual(view);
  expect(view).toStrictEqual({
    tick: 17, side: 'red',
    myUnits: [
      { id: 'r1', x: 2, y: 2, dir: 'right', hp: 3, cooldown: 0, alive: true, respawnsLeft: 2 },
      { id: 'r2', x: 2, y: 12, dir: 'right', hp: 3, cooldown: 0, alive: true, respawnsLeft: 2 },
    ],
    visibleEnemies: [{ id: 'b1', x: 3, y: 2, dir: 'up', hp: 1, cooldown: 0, alive: true, respawnsLeft: 2 }],
    visibleBullets: [{ x: 12, y: 11, dir: 'left', owner: 'red' }],
    map: state.terrain, myBase: { x: 0, y: 7, hp: 4 }, enemyBase: { x: 14, y: 7, hp: 2 },
  });
  const second = buildBotState(state, 'red');
  for (const [y, row] of view.map.entries()) expect(row).not.toBe(state.terrain[y]);
  view.map[14]![14] = Terrain.Empty;
  view.myUnits[0]!.hp = 0;
  view.visibleEnemies[0]!.dir = 'down';
  view.visibleBullets[0]!.x = 0;
  view.myBase.hp = 0;
  view.enemyBase.hp = 0;
  expect(JSON.stringify(state)).toBe(before);
  expect(second).toStrictEqual(buildBotState(state, 'red'));
});

test('arena-01 初始红方视角左右镜像并交换双方后等于蓝方视角', () => {
  const state = createGame(getMap('arena-01'));
  const red = buildBotState(state, 'red');
  const ids: Record<UnitId, UnitId> = { r1: 'b1', r2: 'b2', b1: 'r1', b2: 'r2' };
  const dirs: Record<Dir, Dir> = { up: 'up', down: 'down', left: 'right', right: 'left' };
  const reflectUnit = (u: UnitView): UnitView => ({ ...u, ...mirrorPos(u), id: ids[u.id], dir: dirs[u.dir] });
  const reflected: BotState = {
    tick: red.tick, side: 'blue',
    myUnits: red.myUnits.map(reflectUnit),
    visibleEnemies: red.visibleEnemies.map(reflectUnit),
    visibleBullets: red.visibleBullets.map(b => ({
      ...mirrorPos(b), dir: dirs[b.dir], owner: b.owner === 'red' ? 'blue' : 'red',
    })),
    map: red.map.map(row => row.slice().reverse()),
    myBase: { ...red.myBase, ...mirrorPos(red.myBase) },
    enemyBase: { ...red.enemyBase, ...mirrorPos(red.enemyBase) },
  };
  expect(reflected).toStrictEqual(buildBotState(state, 'blue'));
});
