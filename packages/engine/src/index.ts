export const ENGINE_VERSION = 1;
export { idiv } from './int.ts';
export {
  Terrain, MAP_SIZE, MAX_TICKS, UNIT_MAX_HP, BASE_MAX_HP, FIRE_COOLDOWN, BULLET_SPEED,
  RESPAWN_DELAY, MAX_RESPAWNS, VISION_RADIUS, BUSH_REVEAL_RADIUS,
  UNIT_ORDER, SIDE_UNITS, INITIAL_DIR, ACTION_CODE,
} from './types.ts';
export type {
  Side, Dir, Action, UnitId, TerrainCode, Pos, UnitView, BulletView, BaseView,
  BotState, BotOutput, MapDef, Replay,
} from './types.ts';
export { validateMap, parseMap, mirrorPos } from './map.ts';
export { MAP_SOURCES, getMap, listMapIds } from './maps/index.ts';
export { createGame, cloneState } from './state.ts';
export type { UnitState, BulletState, BaseState, EndReason, MatchResult, GameState } from './state.ts';
export type { GameEvent } from './events.ts';
export { normalizeActions, step } from './step.ts';
export { manhattan, buildBotState } from './view.ts';
export { stateHash } from './hash.ts';
export { encodeTick, decodeTick, validateReplay, replayFrames, runReplay } from './replay.ts';
export type { ReplayFrame } from './replay.ts';
