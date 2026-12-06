import { BASE_MAX_HP, INITIAL_DIR, MAX_RESPAWNS, SIDE_UNITS, UNIT_MAX_HP, UNIT_ORDER } from './types.ts';
import type { Dir, MapDef, Pos, Side, TerrainCode, UnitId } from './types.ts';

export interface UnitState {
  id: UnitId;
  side: Side;
  x: number;
  y: number;
  dir: Dir;
  hp: number;
  cooldown: number;
  alive: boolean;
  respawnsLeft: number;
  respawnAt: number; // 没有待复活回合时为 -1
}

export interface BulletState {
  id: number;
  x: number;
  y: number;
  dir: Dir;
  owner: Side;
}

export interface BaseState {
  x: number;
  y: number;
  hp: number;
}

export type EndReason = 'base' | 'annihilation' | 'score' | 'draw';

export interface MatchResult {
  winner: Side | null;
  reason: EndReason;
  tick: number;
}

export interface GameState {
  mapId: string;
  tick: number; // 对战中为待结算回合，终局时为最后结算的回合
  terrain: TerrainCode[][];
  spawns: Record<UnitId, Pos>;
  units: UnitState[]; // 四个单位始终按 UNIT_ORDER 排列
  bullets: BulletState[]; // 始终按子弹 id 升序排列
  nextBulletId: number;
  bases: Record<Side, BaseState>;
  kills: Record<Side, number>;
  result: MatchResult | null;
}

function copySpawns(spawns: Record<UnitId, Pos>): Record<UnitId, Pos> {
  return { r1: { ...spawns.r1 }, r2: { ...spawns.r2 }, b1: { ...spawns.b1 }, b2: { ...spawns.b2 } };
}

export function createGame(map: MapDef): GameState {
  const units = UNIT_ORDER.map((id): UnitState => {
    const side = SIDE_UNITS.red.includes(id) ? 'red' : 'blue';
    const { x, y } = map.spawns[id];
    return {
      id, side, x, y, dir: INITIAL_DIR[side], hp: UNIT_MAX_HP,
      cooldown: 0, alive: true, respawnsLeft: MAX_RESPAWNS, respawnAt: -1,
    };
  });
  return {
    mapId: map.id,
    tick: 0,
    terrain: map.terrain.map(row => row.slice()),
    spawns: copySpawns(map.spawns),
    units,
    bullets: [],
    nextBulletId: 0,
    bases: {
      red: { ...map.bases.red, hp: BASE_MAX_HP },
      blue: { ...map.bases.blue, hp: BASE_MAX_HP },
    },
    kills: { red: 0, blue: 0 },
    result: null,
  };
}

export function cloneState(state: GameState): GameState {
  return {
    ...state,
    terrain: state.terrain.map(row => row.slice()),
    spawns: copySpawns(state.spawns),
    units: state.units.map(unit => ({ ...unit })),
    bullets: state.bullets.map(bullet => ({ ...bullet })),
    bases: { red: { ...state.bases.red }, blue: { ...state.bases.blue } },
    kills: { ...state.kills },
    result: state.result && { ...state.result },
  };
}
