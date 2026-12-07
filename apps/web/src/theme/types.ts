import type { BaseState, BulletState, Dir, Pos, Side, TerrainCode, UnitState } from '@arena/engine';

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
  unit: string;
  base: string;
  bullet: string;
  terrain: readonly [string, string, string, string, string];
  side: Record<Side, string>;
}

export type EffectKind = 'muzzle' | 'hit' | 'shards' | 'death' | 'respawn' | 'clash';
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
    effects: Record<EffectKind, Painter<{ progress: number; side?: Side; dir?: Dir }>>;
    icon: Painter<{ name: IconName; color: string }>;
  };
}
