import { MAP_SIZE, Terrain } from '@arena/engine';
import type { Pos } from '@arena/engine';
import { arrival, interpolate } from './anim.ts';
import type { Frame } from '../replay/record.ts';
import type { FrameView } from './vision.ts';
import type { Palette, Theme } from '../theme/types.ts';

export function draw(
  ctx: CanvasRenderingContext2D,
  size: number,
  theme: Theme,
  palette: Palette,
  previous: Frame,
  frame: Frame,
  before: FrameView,
  view: FrameView,
  progress: number,
) {
  const cellSize = size / MAP_SIZE;
  const { state, motion } = frame;
  const paint = theme.paint;
  function tile(at: Pos, render: () => void) {
    ctx.save();
    ctx.translate((at.x + 0.5) * cellSize, (at.y + 0.5) * cellSize);
    ctx.scale(cellSize, cellSize);
    render();
    ctx.restore();
  }
  function cells(fn: (at: Pos) => void) {
    for (let y = 0; y < MAP_SIZE; y++) for (let x = 0; x < MAP_SIZE; x++) fn({ x, y });
  }
  cells((at) => {
    let code = state.terrain[at.y]![at.x]!;
    if (
      progress < 1 &&
      previous.state.terrain[at.y]![at.x] === Terrain.Brick &&
      motion.effects.some(
        (e) => e.kind === 'shards' && e.pos.x === at.x && e.pos.y === at.y && progress < e.start,
      )
    )
      code = Terrain.Brick;
    tile(at, () => paint.terrain(ctx, at, cellSize, { code, palette }));
  });
  for (const side of ['red', 'blue'] as const) {
    const base = state.bases[side];
    tile(base, () => paint.base(ctx, base, cellSize, { base, side, palette }));
  }
  for (const [i, unit] of state.units.entries()) {
    if (!view.visibleUnits.has(unit.id)) continue;
    const old = previous.state.units[i]!;
    const died = !unit.alive && old.alive;
    if (!unit.alive && (!died || progress >= 0.8)) continue;
    const destination = died ? (motion.moves.get(unit.id) ?? old) : unit;
    const at =
      old.alive && before.visibleUnits.has(unit.id)
        ? interpolate(old, destination, Math.min(1, progress / 0.22))
        : destination;
    const scale = old.alive ? 1 : Math.max(0, (progress - 0.82) / 0.18);
    if (scale <= 0) continue;
    tile(at, () => paint.unit(ctx, at, cellSize, { unit: died ? old : unit, scale, palette }));
  }
  for (const flight of motion.flights.values()) {
    const { bullet, fresh, survives } = flight;
    if (fresh && progress < 0.18) continue;
    if (!survives && progress >= arrival(flight)) continue;
    if (survives && !view.visibleBullets.has(bullet.id)) continue;
    const t = Math.max(0, Math.min(1, (progress - 0.22) / Math.max(0.01, arrival(flight) - 0.22)));
    const at = interpolate(bullet, flight.to, t);
    if (
      view.side !== 'all' &&
      view.side !== bullet.owner &&
      !view.seesCell({ x: Math.round(at.x), y: Math.round(at.y) })
    )
      continue;
    tile(at, () => paint.bullet(ctx, at, cellSize, { bullet, palette }));
  }
  cells((at) => {
    if (state.terrain[at.y]![at.x] === Terrain.Bush)
      tile(at, () => paint.terrain(ctx, at, cellSize, { code: Terrain.Bush, foreground: true, palette }));
  });
  for (const effect of motion.effects) {
    if (progress < effect.start || progress >= 1) continue;
    if (
      view.side !== 'all' &&
      (!view.seesCell(effect.pos) || (effect.unit && !view.visibleUnits.has(effect.unit)))
    )
      continue;
    const duration = effect.kind === 'muzzle' ? 0.22 : 1 - effect.start;
    const phase = (progress - effect.start) / duration;
    if (phase < 1)
      tile(effect.pos, () =>
        paint.effects[effect.kind](ctx, effect.pos, cellSize, { ...effect, progress: phase, palette }),
      );
  }
  if (view.side !== 'all')
    cells((at) => {
      if (!view.seesCell(at)) tile(at, () => paint.fog(ctx, at, cellSize, { palette }));
    });
}
