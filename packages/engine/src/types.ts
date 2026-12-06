export type Side = 'red' | 'blue';
export type Dir = 'up' | 'down' | 'left' | 'right';
export type Action = Dir | 'fire' | 'stay';
export type UnitId = 'r1' | 'r2' | 'b1' | 'b2';

/** 地形编码，按 map[y][x] 访问 */
export const Terrain = {
  Empty: 0,
  Brick: 1,
  Steel: 2,
  Water: 3,
  Bush: 4,
  Base: 5,
} as const;
export type TerrainCode = (typeof Terrain)[keyof typeof Terrain];

export const MAP_SIZE = 15;
export const MAX_TICKS = 400;
export const UNIT_MAX_HP = 3;
export const BASE_MAX_HP = 5;
export const FIRE_COOLDOWN = 3;
export const BULLET_SPEED = 2;
export const RESPAWN_DELAY = 20;
export const MAX_RESPAWNS = 2;
export const VISION_RADIUS = 5;
export const BUSH_REVEAL_RADIUS = 1;

/** 结算、回放中的固定单位顺序 */
export const UNIT_ORDER: readonly UnitId[] = ['r1', 'r2', 'b1', 'b2'];
export const SIDE_UNITS: Readonly<Record<Side, readonly UnitId[]>> = {
  red: ['r1', 'r2'],
  blue: ['b1', 'b2'],
};
export const INITIAL_DIR: Readonly<Record<Side, Dir>> = { red: 'right', blue: 'left' };

/** 回放中每个动作的单字符编码 */
export const ACTION_CODE: Readonly<Record<Action, string>> = {
  up: 'u',
  down: 'd',
  left: 'l',
  right: 'r',
  fire: 'f',
  stay: 's',
};

export interface Pos {
  x: number;
  y: number;
}

export interface UnitView {
  id: UnitId;
  x: number; // 阵亡时为其出生点
  y: number;
  dir: Dir;
  hp: number; // 阵亡时为 0
  cooldown: number; // 0 表示本回合可以开火
  alive: boolean;
  respawnsLeft: number; // 剩余复活次数，初始为 MAX_RESPAWNS
}

export interface BulletView {
  x: number;
  y: number;
  dir: Dir;
  owner: Side;
}

export interface BaseView {
  x: number;
  y: number;
  hp: number;
}

export interface BotState {
  tick: number; // 从 0 开始，最后一回合为 MAX_TICKS - 1
  side: Side;
  myUnits: UnitView[]; // 始终 2 个，按 UNIT_ORDER 排序，含阵亡单位
  visibleEnemies: UnitView[]; // 只含可见且活着的敌方单位，按 UNIT_ORDER 排序
  visibleBullets: BulletView[]; // 己方子弹全部可见；敌方子弹在视野内可见；按创建顺序
  map: TerrainCode[][]; // map[y][x]，含基地格；对双方完全可见
  myBase: BaseView;
  enemyBase: BaseView;
}

/** 脚本返回值：键为己方单位 id；缺失、未知键、非法值、敌方 id 都按 stay 处理 */
export type BotOutput = Record<string, Action>;

export interface MapDef {
  id: string;
  name: string;
  terrain: TerrainCode[][]; // map[y][x]，基地格为 Terrain.Base，出生点格为 Terrain.Empty
  bases: Record<Side, Pos>;
  spawns: Record<UnitId, Pos>;
}

export interface Replay {
  version: 1;
  mapId: string;
  seed: number;
  actions: string; // 每回合 4 个字符，按 UNIT_ORDER，字符见 ACTION_CODE；阵亡单位记 's'
}
