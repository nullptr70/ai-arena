import { expect, test } from 'bun:test';
import { cloneState, createGame, getMap, stateHash, Terrain } from '@arena/engine';
import type { GameState } from '@arena/engine';
import { scene, shot } from './helpers.ts';

test('arena-01 初始状态的 FNV-1a 固定样本、重复计算与深拷贝一致', () => {
  const state = createGame(getMap('arena-01'));
  const hash = stateHash(state);
  expect(hash).toBe('7b92e5b8');
  expect(stateHash(state)).toBe(hash);
  expect(stateHash(cloneState(state))).toBe(hash);
});

const sample = scene({ tiles: [[5, 3, Terrain.Brick]], bullets: [shot(3, 5, 4, 'right', 'red')] });
const changes: [string, (state: GameState) => void][] = [
  ['地图 id', s => { s.mapId = 'training'; }],
  ['回合号', s => { s.tick++; }],
  ['一块砖墙', s => { s.terrain[3]![5] = Terrain.Empty; }],
  ['出生点', s => { s.spawns.b2.y--; }],
  ['单位 id', s => { s.units[0]!.id = 'r2'; }],
  ['单位所属方', s => { s.units[0]!.side = 'blue'; }],
  ['单位 x', s => { s.units[0]!.x++; }],
  ['单位 y', s => { s.units[0]!.y++; }],
  ['单位朝向', s => { s.units[0]!.dir = 'up'; }],
  ['单位血量', s => { s.units[0]!.hp--; }],
  ['单位冷却', s => { s.units[0]!.cooldown++; }],
  ['单位存活标记', s => { s.units[0]!.alive = false; }],
  ['单位剩余复活次数', s => { s.units[0]!.respawnsLeft--; }],
  ['单位计划复活回合', s => { s.units[0]!.respawnAt = 23; }],
  ['子弹 id', s => { s.bullets[0]!.id--; }],
  ['子弹 x', s => { s.bullets[0]!.x++; }],
  ['子弹 y', s => { s.bullets[0]!.y++; }],
  ['子弹方向', s => { s.bullets[0]!.dir = 'up'; }],
  ['子弹所属方', s => { s.bullets[0]!.owner = 'blue'; }],
  ['下一个子弹 id', s => { s.nextBulletId++; }],
  ['基地坐标', s => { s.bases.red.x++; }],
  ['基地血量', s => { s.bases.blue.hp--; }],
  ['击杀数', s => { s.kills.blue++; }],
  ['终局结果', s => { s.result = { winner: null, reason: 'draw', tick: 0 }; }],
];

test.each(changes)('只改变%s 时哈希改变', (_field, change) => {
  const state = cloneState(sample);
  change(state);
  expect(stateHash(state)).not.toBe(stateHash(sample));
});

test('获胜方、终局原因和终局回合分别参与哈希', () => {
  const state = cloneState(sample);
  const result = { winner: 'red', reason: 'score', tick: state.tick } as const;
  const hash = stateHash({ ...state, result });
  expect(stateHash({ ...state, result: { ...result, winner: 'blue' } })).not.toBe(hash);
  expect(stateHash({ ...state, result: { ...result, reason: 'base' } })).not.toBe(hash);
  expect(stateHash({ ...state, result: { ...result, tick: 12 } })).not.toBe(hash);
});

test('反转所有对象的键插入顺序，哈希保持一致', () => {
  const state = cloneState(sample);
  state.result = { winner: null, reason: 'draw', tick: 399 };
  const reordered: GameState = JSON.parse(JSON.stringify(state), (_key, value: unknown) => {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return value;
    return Object.fromEntries(Object.entries(value).reverse());
  });
  expect(reordered).toStrictEqual(state);
  expect(JSON.stringify(reordered)).not.toBe(JSON.stringify(state));
  expect(stateHash(reordered)).toBe(stateHash(state));
});
