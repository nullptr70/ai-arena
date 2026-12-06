import {
  BASE_MAX_HP, createGame, FIRE_COOLDOWN, MAP_SIZE, MAX_TICKS, step,
  Terrain, UNIT_MAX_HP, UNIT_ORDER,
} from '@arena/engine';
import type {
  Action, BulletState, Dir, GameState, MapDef, Side,
  TerrainCode, UnitId, UnitState,
} from '@arena/engine';

export const idle: Readonly<Record<UnitId, Action>> = { r1: 'stay', r2: 'stay', b1: 'stay', b2: 'stay' };

export function shot(id: number, x: number, y: number, dir: Dir, owner: Side): BulletState {
  return { id, x, y, dir, owner };
}

interface Scene {
  tick?: number;
  units?: Partial<Record<UnitId, Partial<Omit<UnitState, 'id' | 'side'>>>>;
  tiles?: [x: number, y: number, terrain: TerrainCode][];
  bullets?: BulletState[];
  baseHp?: Partial<Record<Side, number>>;
  kills?: Partial<Record<Side, number>>;
}

export function scene(options: Scene = {}): GameState {
  const map: MapDef = {
    id: 'test', name: '测试场',
    terrain: Array.from({ length: MAP_SIZE }, () => Array<TerrainCode>(MAP_SIZE).fill(Terrain.Empty)),
    bases: { red: { x: 0, y: 7 }, blue: { x: 14, y: 7 } },
    spawns: { r1: { x: 2, y: 2 }, r2: { x: 2, y: 12 }, b1: { x: 12, y: 2 }, b2: { x: 12, y: 12 } },
  };
  for (const [x, y, cell] of options.tiles ?? []) map.terrain[y]![x] = cell;
  for (const base of Object.values(map.bases)) map.terrain[base.y]![base.x] = Terrain.Base;
  const state = createGame(map);
  state.tick = options.tick ?? 0;
  for (const unit of state.units) Object.assign(unit, options.units?.[unit.id]);
  for (const side of ['red', 'blue'] as const) state.bases[side].hp = options.baseHp?.[side] ?? BASE_MAX_HP;
  Object.assign(state.kills, options.kills);
  state.bullets = [...(options.bullets ?? [])].sort((a, b) => a.id - b.id);
  state.nextBulletId = (state.bullets.at(-1)?.id ?? -1) + 1;
  assertInvariants(state);
  return state;
}

export function unit(state: GameState, id: UnitId): UnitState {
  return state.units[UNIT_ORDER.indexOf(id)]!;
}

function inRange(n: number, max: number): boolean {
  return Number.isInteger(n) && n >= 0 && n <= max;
}

export function assertInvariants(state: GameState) {
  const fail = (detail: string): never => { throw new Error(`回合 ${state.tick}：${detail}`); };
  if (state.units.length !== UNIT_ORDER.length) fail('单位数量异常');
  for (let i = 0; i < state.units.length; i++) {
    const u = state.units[i]!;
    if (u.id !== UNIT_ORDER[i] || !inRange(u.hp, UNIT_MAX_HP) || !inRange(u.cooldown, FIRE_COOLDOWN)) {
      fail(`${u.id} 的顺序、血量或冷却异常`);
    }
    if (!u.alive) continue;
    const cell = state.terrain[u.y]?.[u.x];
    if (cell !== Terrain.Empty && cell !== Terrain.Bush) fail(`${u.id} 不在可通行格`);
    for (let j = 0; j < i; j++) {
      const other = state.units[j]!;
      if (other.alive && u.x === other.x && u.y === other.y) fail(`${u.id} 与 ${other.id} 重叠`);
    }
  }
  if (!inRange(state.bases.red.hp, BASE_MAX_HP) || !inRange(state.bases.blue.hp, BASE_MAX_HP)) fail('基地血量越界');
  let previousId = -1;
  for (const b of state.bullets) {
    if (!inRange(b.x, MAP_SIZE - 1) || !inRange(b.y, MAP_SIZE - 1)) fail(`子弹 ${b.id} 出界`);
    const cell = state.terrain[b.y]![b.x];
    if (cell === Terrain.Brick || cell === Terrain.Steel || cell === Terrain.Base) fail(`子弹 ${b.id} 停在障碍上`);
    if (!Number.isInteger(b.id) || b.id <= previousId || b.id >= state.nextBulletId) fail('子弹 id 顺序异常');
    previousId = b.id;
  }
  if (state.result && (state.tick !== state.result.tick || !inRange(state.tick, MAX_TICKS - 1))) {
    fail('终局回合号异常');
  }
}

export function checkedStep(state: GameState, actions: Readonly<Record<UnitId, Action>>) {
  const before = JSON.stringify(state);
  const next = step(state, actions);
  if (JSON.stringify(state) !== before) throw new Error(`step 修改了第 ${state.tick} 回合的输入`);
  assertInvariants(next.state);
  const expectedTick = next.state.result ? state.tick : state.tick + 1;
  if (next.state.tick !== expectedTick) throw new Error(`第 ${state.tick} 回合未按规则推进`);
  return next;
}

export function play(state: GameState, actions: Partial<Record<UnitId, Action>> = {}) {
  return checkedStep(state, { ...idle, ...actions });
}
