import type { BaseState, BulletState, Dir, EndReason, Pos, Side, TerrainCode, UnitId, UnitState } from '@arena/engine';

export interface Palette {
  page: string;
  panel: string;
  inset: string;
  text: string;
  muted: string;
  line: string;
  accent: string;
  accentSoft: string;
  onAccent: string;
  red: string;
  blue: string;
  warning: string;
  floor: string;
  floorAlt: string;
  grid: string;
  frame: string;
  coordinate: string;
  brick: string;
  mortar: string;
  steel: string;
  bevel: string;
  water: string;
  ripple: string;
  bush: string;
  leaf: string;
  redPiece: string;
  bluePiece: string;
  ink: string;
  shine: string;
  fog: string;
}

export interface Names {
  product: string;
  shortProduct: string;
  defenseHint(tick: number): string;
  replayTitle: string;
  trialTitle: string;
  trialIntro: string;
  tacticPlaceholder: string;
  examples: readonly { label: string; tactic: string }[];
  unit: string;
  base: string;
  bullet: string;
  terrain: readonly [string, string, string, string, string];
  terrainHints: Readonly<Record<TerrainCode, string>>;
  side: Record<Side, string>;
  unitLabel(id: UnitId): string;
  scriptLabel(id: string, withId?: boolean): string;
  hp: string;
  baseHp: string;
  kills: string;
  respawnsLeft: string;
  alive: string;
  death: string;
  respawn: string;
  cooldown: string;
  fire: string;
  hints: { unit: string; hp: string; respawn: string; fire: string };
  reason: Record<EndReason, string>;
  log: {
    hitUnit(shooter: string | undefined, target: string, damage: number): string;
    hitBase(shooter: string | undefined, team: string, damage: number): string;
    breakWall(shooter: string | undefined): string;
    unitState(unit: string, action: string): string;
    baseVictory?(winner: string, opponent: string): string;
  };
}

export type EffectKind = 'muzzle' | 'hit' | 'shards' | 'death' | 'respawn' | 'clash';
export interface BaseImpact {
  side: Side;
  damage: number;
  hp: number;
}
export type IconName = 'mark' | 'file' | 'play' | 'pause' | 'prev' | 'next' | 'check' | 'trial' | 'replay' | Side;
type Painter<T> = (
  ctx: CanvasRenderingContext2D,
  cell: Pos,
  size: number,
  params: T & { palette: Palette },
) => void;

export interface Theme {
  id: string;
  names: Names;
  colors: Record<'dark' | 'light', Palette>;
  paint: {
    terrain: Painter<{ code: TerrainCode; foreground?: boolean }>;
    unit: Painter<{ unit: UnitState; scale: number }>;
    base: Painter<{ side: Side; base: BaseState }>;
    bullet: Painter<{ bullet: BulletState }>;
    fog: Painter<object>;
    effects: Record<EffectKind, Painter<{ progress: number; side?: Side; dir?: Dir; baseHit?: BaseImpact }>>;
    icon: Painter<{ name: IconName; color: string }>;
  };
}
