import type { Action, Dir, Pos, UnitView } from '@arena/engine';

type Target = Pos | null | undefined;
type Unit = Pos & Partial<Pick<UnitView, 'dir' | 'cooldown'>>;

export interface ScriptApi {
  readonly dist: (a: Pos, b: Pos) => number;
  readonly path: (from: Pos, to: Target) => Dir[] | null;
  readonly moveToward: (unit: Unit, target: Target) => Action;
  readonly canHit: (unit: Pos, target: Target) => boolean;
  readonly aimAt: (unit: Unit, target: Target) => Action | null;
  readonly nearest: <T extends Pos>(from: Pos, list: readonly T[]) => T | null;
  readonly nearestBush: (unit: Pos) => Pos | null;
  /** 可见敌弹停在 pos 时为 true。射线中间没有砖墙、钢墙或基地时，可见敌弹前方 1–4 格、可见且冷却为 0 的敌方单位正前方 1–4 格也为 true。 */
  readonly isDangerous: (pos: Pos) => boolean;
  readonly random: () => number;
}

declare global {
  const api: ScriptApi;
}
