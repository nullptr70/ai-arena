import { buildBotState, manhattan, VISION_RADIUS } from '@arena/engine';
import type { BulletView, GameEvent, GameState, Pos, Side, UnitId } from '@arena/engine';
import type { Motion } from './anim.ts';

export type Perspective = Side | 'all';
const bulletKey = (b: BulletView) => [b.x, b.y, b.dir, b.owner].join(',');

export function frameView(state: GameState, side: Perspective) {
  const view = side === 'all' ? null : buildBotState(state, side);
  const observers = view?.myUnits.filter((unit) => unit.alive);
  const visibleUnits = new Set(
    view
      ? [...view.myUnits, ...view.visibleEnemies].map((unit) => unit.id)
      : state.units.map((unit) => unit.id),
  );
  const shots = view && new Set(view.visibleBullets.map(bulletKey));
  const visibleBullets = new Set(
    state.bullets.filter((b) => !shots || shots.has(bulletKey(b))).map((b) => b.id),
  );
  function seesCell(cell: Pos) {
    return !observers || observers.some((unit) => manhattan(unit, cell) <= VISION_RADIUS);
  }
  return { side, visibleUnits, visibleBullets, seesCell };
}
export type FrameView = ReturnType<typeof frameView>;

export function seesEvent(event: GameEvent, view: FrameView, motion: Motion) {
  if (view.side === 'all' || event.type === 'end') return true;
  if ('unit' in event) return view.visibleUnits.has(event.unit);
  if (event.type === 'hitBase') return true; // Both base health values are public.
  if (event.type === 'hitWall' || event.type === 'bulletClash') return view.seesCell(event);
  const flight = motion.flights.get(event.bullet);
  return flight?.bullet.owner === view.side || view.visibleBullets.has(event.bullet);
}

export function seesActor(unit: UnitId | undefined, view?: FrameView) {
  return unit && (!view || view.visibleUnits.has(unit)) ? unit : undefined;
}
