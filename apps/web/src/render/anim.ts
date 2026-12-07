import { BULLET_SPEED, MAP_SIZE } from '@arena/engine';
import type { BulletState, Dir, GameEvent, GameState, Pos, Side, UnitId } from '@arena/engine';
import type { BaseImpact, EffectKind } from '../theme/types.ts';
import type { Frame } from '../replay/record.ts';

export function interpolate(a: Pos, b: Pos, progress: number): Pos {
  return { x: a.x + (b.x - a.x) * progress, y: a.y + (b.y - a.y) * progress };
}

const offset: Record<Dir, Pos> = {
  up: { x: 0, y: -1 },
  down: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
};
function advance(bullet: BulletState, steps: number): Pos {
  return { x: bullet.x + offset[bullet.dir].x * steps, y: bullet.y + offset[bullet.dir].y * steps };
}
function steps(a: Pos, b: Pos) {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
}

export interface Flight {
  bullet: BulletState;
  to: Pos;
  survives: boolean;
  fresh: boolean;
}
export interface Effect {
  kind: EffectKind;
  pos: Pos;
  start: number;
  side?: Side;
  dir?: Dir;
  unit?: UnitId;
  baseHit?: BaseImpact;
}
export interface Motion {
  flights: Map<number, Flight>;
  effects: Effect[];
  moves: Map<UnitId, Pos>;
}
export function arrival(flight: Flight) {
  return 0.22 + 0.29 * steps(flight.bullet, flight.to);
}

// A snapshot contains every hit for the turn. Restore the HP of any hit still in flight.
export function frameAtProgress(frame: Frame, progress: number): Frame {
  if (progress >= 1) return frame;
  let bases = frame.state.bases;
  for (const { baseHit, start } of frame.motion.effects) {
    if (!baseHit || progress >= start) continue;
    if (bases === frame.state.bases) bases = { ...bases };
    const base = bases[baseHit.side];
    bases[baseHit.side] = { ...base, hp: base.hp + baseHit.damage };
  }
  return bases === frame.state.bases ? frame : { ...frame, state: { ...frame.state, bases } };
}

// Reconstruct display positions from the two snapshots and the engine's ordered events.
// A dead unit's final state already points at its spawn, even when the hit was elsewhere.
export function frameMotion(before: GameState, after: GameState, events: GameEvent[]): Motion {
  const moves = new Map<UnitId, Pos>();
  const flights = new Map<number, Flight>();
  const effects: Effect[] = [];
  const baseHp = { red: before.bases.red.hp, blue: before.bases.blue.hp };
  function track(bullet: BulletState, fresh: boolean) {
    flights.set(bullet.id, { bullet, to: bullet, survives: false, fresh });
  }
  for (const bullet of before.bullets) track(bullet, false);
  for (const event of events) {
    const unit = 'unit' in event ? before.units.find((u) => u.id === event.unit) : undefined;
    const pos = unit && (moves.get(unit.id) ?? unit);
    switch (event.type) {
      case 'move':
        moves.set(event.unit, event.to);
        break;
      case 'fire': {
        const { dir, side } = unit!;
        track({ x: pos!.x, y: pos!.y, dir, owner: side, id: event.bullet }, true);
        effects.push({ kind: 'muzzle', pos: pos!, dir, side, unit: event.unit, start: 0.15 });
        break;
      }
      case 'hitUnit':
      case 'hitBase':
      case 'hitWall': {
        const flight = flights.get(event.bullet)!;
        flight.to =
          event.type === 'hitUnit' ? pos! : event.type === 'hitBase' ? after.bases[event.side] : event;
        let baseHit: Effect['baseHit'];
        if (event.type === 'hitBase' && event.damage) {
          baseHp[event.side] -= event.damage;
          baseHit = { side: event.side, damage: event.damage, hp: baseHp[event.side] };
        }
        effects.push({
          kind: event.type === 'hitWall' && event.destroyed ? 'shards' : 'hit',
          pos: flight.to,
          unit: unit?.id,
          baseHit,
          start: arrival(flight),
        });
        break;
      }
      case 'bulletClash': {
        const first = flights.get(event.bullets[0]!)!;
        const distance = steps(first.bullet, event);
        for (const id of event.bullets) {
          const flight = flights.get(id)!;
          flight.to = advance(flight.bullet, distance);
        }
        effects.push({ kind: 'clash', pos: event, start: arrival(first) });
        break;
      }
      case 'bulletOut': {
        const flight = flights.get(event.bullet)!;
        for (let i = 1; i <= BULLET_SPEED; i++) {
          flight.to = advance(flight.bullet, i);
          const { x, y } = flight.to;
          if (x < 0 || y < 0 || x >= MAP_SIZE || y >= MAP_SIZE) break;
        }
        break;
      }
      case 'death':
        effects.push({ kind: 'death', pos: pos!, unit: event.unit, side: unit!.side, start: 0.8 });
        break;
      case 'respawn':
        effects.push({
          kind: 'respawn',
          pos: after.spawns[event.unit],
          unit: event.unit,
          side: unit!.side,
          start: 0.82,
        });
        break;
    }
  }
  for (const bullet of after.bullets) {
    const flight = flights.get(bullet.id)!;
    flight.to = bullet;
    flight.survives = true;
  }
  return { moves, flights, effects };
}
