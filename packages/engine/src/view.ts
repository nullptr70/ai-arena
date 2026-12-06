import type { GameState, UnitState } from './state.ts';
import { BUSH_REVEAL_RADIUS, Terrain, VISION_RADIUS } from './types.ts';
import type { BaseView, BotState, Pos, Side, UnitView } from './types.ts';

export function manhattan(a: Pos, b: Pos): number {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
}

function baseView({ x, y, hp }: BaseView): BaseView {
  return { x, y, hp };
}

export function buildBotState(state: GameState, side: Side): BotState {
  function unitView(unit: UnitState): UnitView {
    const { id, dir, hp, cooldown, alive, respawnsLeft } = unit;
    const { x, y } = alive ? unit : state.spawns[id];
    return { id, x, y, dir, hp: alive ? hp : 0, cooldown, alive, respawnsLeft };
  }

  const allies = state.units.filter(unit => unit.side === side);
  const observers = allies.filter(unit => unit.alive);
  const inRange = (position: Pos, radius: number) =>
    observers.some(observer => manhattan(observer, position) <= radius);

  const enemies = state.units.filter(unit => {
    if (unit.side === side || !unit.alive) return false;
    const inBush = state.terrain[unit.y]![unit.x] === Terrain.Bush;
    return inRange(unit, inBush ? BUSH_REVEAL_RADIUS : VISION_RADIUS);
  });
  const bullets = state.bullets.filter(bullet => bullet.owner === side || inRange(bullet, VISION_RADIUS));

  return {
    tick: state.tick,
    side,
    myUnits: allies.map(unitView),
    visibleEnemies: enemies.map(unitView),
    visibleBullets: bullets.map(({ x, y, dir, owner }) => ({ x, y, dir, owner })),
    map: state.terrain.map(row => row.slice()),
    myBase: baseView(state.bases[side]),
    enemyBase: baseView(state.bases[side === 'red' ? 'blue' : 'red']),
  };
}
