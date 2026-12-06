import type { MatchResult } from './state.ts';
import type { Dir, Pos, Side, UnitId } from './types.ts';

export type GameEvent =
  | { type: 'move'; unit: UnitId; from: Pos; to: Pos }
  | { type: 'turn'; unit: UnitId; dir: Dir }
  | { type: 'fire'; unit: UnitId; bullet: number }
  | { type: 'hitUnit'; bullet: number; unit: UnitId; damage: 0 | 1 }
  | { type: 'hitBase'; bullet: number; side: Side; damage: 0 | 1 }
  | { type: 'hitWall'; bullet: number; x: number; y: number; destroyed: boolean }
  | { type: 'bulletOut'; bullet: number }
  // bullets 按 id 升序，坐标取第一颗子弹本小步的落点。
  | { type: 'bulletClash'; bullets: number[]; x: number; y: number }
  | { type: 'death'; unit: UnitId }
  | { type: 'respawn'; unit: UnitId }
  | { type: 'end'; result: MatchResult };
