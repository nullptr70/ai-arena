import type { GameEvent } from './events.ts';
import { cloneState } from './state.ts';
import type { BulletState, GameState, MatchResult, UnitState } from './state.ts';
import {
  ACTION_CODE, BULLET_SPEED, FIRE_COOLDOWN, INITIAL_DIR, MAX_TICKS,
  RESPAWN_DELAY, SIDE_UNITS, Terrain, UNIT_MAX_HP,
} from './types.ts';
import type { Action, Dir, Pos, Side, UnitId } from './types.ts';

const delta: Readonly<Record<Dir, Pos>> = {
  up: { x: 0, y: -1 }, down: { x: 0, y: 1 }, left: { x: -1, y: 0 }, right: { x: 1, y: 0 },
};

type Actions = Readonly<Record<UnitId, Action>>;

function isAction(value: unknown): value is Action {
  return typeof value === 'string' && Object.hasOwn(ACTION_CODE, value);
}

/** 将双方原始输出规范化为己方存活单位的动作，其余单位待机。 */
export function normalizeActions(state: GameState, red: unknown, blue: unknown): Record<UnitId, Action> {
  const actions: Record<UnitId, Action> = { r1: 'stay', r2: 'stay', b1: 'stay', b2: 'stay' };
  for (const side of ['red', 'blue'] as const) {
    const output = side === 'red' ? red : blue;
    if (output === null || typeof output !== 'object') continue;
    try {
      if (Array.isArray(output)) continue;
      const prototype: unknown = Object.getPrototypeOf(output);
      if (prototype !== null && prototype !== Object.prototype) continue;
      for (const unit of state.units) {
        if (!unit.alive || unit.side !== side) continue;
        const value: unknown = Object.getOwnPropertyDescriptor(output, unit.id)?.value;
        if (isAction(value)) actions[unit.id] = value;
      }
    } catch {
      // 连对象自身的属性都无法读取时，按该方脚本出错处理。
      for (const id of SIDE_UNITS[side]) actions[id] = 'stay';
    }
  }
  return actions;
}

function samePos(a: Pos, b: Pos): boolean {
  return a.x === b.x && a.y === b.y;
}

function turnAndMove(state: GameState, actions: Actions, events: GameEvent[]) {
  // 在改变任何坐标前，按回合开始时的占用和所有单位的目标，一次性确定移动结果。
  const targets = state.units.map((unit): Pos | undefined => {
    const action = actions[unit.id];
    if (!unit.alive || action === 'stay' || action === 'fire') return;
    const x = unit.x + delta[action].x;
    const y = unit.y + delta[action].y;
    const cell = state.terrain[y]?.[x];
    if (cell === Terrain.Empty || cell === Terrain.Bush) return { x, y };
  });
  const moves = targets.map((target, i) => {
    if (!target || state.units.some(unit => unit.alive && samePos(unit, target))) return;
    if (!targets.some((other, j) => j !== i && other && samePos(other, target))) return target;
  });
  for (const [i, unit] of state.units.entries()) {
    const action = actions[unit.id];
    if (!unit.alive || action === 'stay' || action === 'fire') continue;
    const turned = unit.dir !== action;
    unit.dir = action;
    const to = moves[i];
    if (to) {
      events.push({ type: 'move', unit: unit.id, from: { x: unit.x, y: unit.y }, to });
      unit.x = to.x;
      unit.y = to.y;
    } else if (turned) {
      events.push({ type: 'turn', unit: unit.id, dir: action });
    }
  }
}

function fire(state: GameState, actions: Actions, events: GameEvent[]) {
  for (const unit of state.units) {
    if (!unit.alive || unit.cooldown !== 0 || actions[unit.id] !== 'fire') continue;
    const id = state.nextBulletId++;
    state.bullets.push({ id, x: unit.x, y: unit.y, dir: unit.dir, owner: unit.side });
    unit.cooldown = FIRE_COOLDOWN;
    events.push({ type: 'fire', unit: unit.id, bullet: id });
  }
}

function hitUnit(units: UnitState[], bullet: BulletState, events: GameEvent[]): boolean {
  const unit = units.find(unit => unit.alive && samePos(unit, bullet));
  if (!unit) return false;
  const damage = unit.side !== bullet.owner && unit.hp > 0 ? 1 : 0;
  unit.hp -= damage;
  events.push({ type: 'hitUnit', bullet: bullet.id, unit: unit.id, damage });
  return true;
}

function bulletsClash(a: BulletState, b: BulletState): boolean {
  if (samePos(a, b)) return true;
  const moveA = delta[a.dir];
  const moveB = delta[b.dir];
  return a.x - moveA.x === b.x && a.y - moveA.y === b.y
    && b.x - moveB.x === a.x && b.y - moveB.y === a.y;
}

function removeClashes(bullets: BulletState[], events: GameEvent[]): BulletState[] {
  if (bullets.length < 2) return bullets;
  // 在命中结算后的同一份子弹列表上找出互撞组，再一起移除。
  const collided = new Set<number>();
  for (let i = 0; i < bullets.length; i++) {
    const first = bullets[i]!;
    if (collided.has(first.id)) continue;
    const group = [first];
    for (let head = 0; head < group.length; head++) {
      const member = group[head]!;
      for (let j = i + 1; j < bullets.length; j++) {
        const other = bullets[j]!;
        if (collided.has(other.id) || !bulletsClash(member, other)) continue;
        collided.add(other.id);
        group.push(other);
      }
    }
    if (group.length > 1) {
      collided.add(first.id);
      const ids = group.map(bullet => bullet.id).sort((a, b) => a - b);
      events.push({ type: 'bulletClash', bullets: ids, x: first.x, y: first.y });
    }
  }
  return bullets.filter(bullet => !collided.has(bullet.id));
}

function advanceBullets(state: GameState, events: GameEvent[]) {
  for (const bullet of state.bullets) {
    const offset = delta[bullet.dir];
    bullet.x += offset.x;
    bullet.y += offset.y;
  }

  const bricks: Pos[] = [];
  const survivors: BulletState[] = [];
  for (const bullet of state.bullets) {
    const { id, x, y } = bullet;
    const cell = state.terrain[y]?.[x];
    if (cell === undefined) {
      events.push({ type: 'bulletOut', bullet: id });
    } else if (cell === Terrain.Brick || cell === Terrain.Steel) {
      const destroyed = cell === Terrain.Brick;
      if (destroyed) bricks.push({ x, y });
      events.push({ type: 'hitWall', bullet: id, x, y, destroyed });
    } else if (cell === Terrain.Base) {
      const side = samePos(bullet, state.bases.red) ? 'red' : 'blue';
      const base = state.bases[side];
      const damage = side !== bullet.owner && base.hp > 0 ? 1 : 0;
      base.hp -= damage;
      events.push({ type: 'hitBase', bullet: id, side, damage });
    } else if (!hitUnit(state.units, bullet, events)) {
      survivors.push(bullet);
    }
  }
  for (const { x, y } of bricks) state.terrain[y]![x] = Terrain.Empty;
  state.bullets = removeClashes(survivors, events);
}

function resolveDeaths(state: GameState, events: GameEvent[]) {
  for (const unit of state.units) {
    if (!unit.alive || unit.hp > 0) continue;
    unit.alive = false;
    unit.hp = 0;
    unit.cooldown = 0;
    unit.respawnAt = unit.respawnsLeft > 0 ? state.tick + RESPAWN_DELAY : -1;
    const spawn = state.spawns[unit.id];
    unit.x = spawn.x;
    unit.y = spawn.y;
    unit.dir = INITIAL_DIR[unit.side];
    state.kills[unit.side === 'red' ? 'blue' : 'red']++;
    events.push({ type: 'death', unit: unit.id });
  }
}

function respawn(state: GameState, events: GameEvent[]) {
  for (const unit of state.units) {
    if (unit.alive || unit.respawnsLeft === 0 || unit.respawnAt < 0 || unit.respawnAt > state.tick) continue;
    const spawn = state.spawns[unit.id];
    if (state.units.some(other => other.alive && samePos(other, spawn))) continue;
    unit.alive = true;
    unit.x = spawn.x;
    unit.y = spawn.y;
    unit.dir = INITIAL_DIR[unit.side];
    unit.hp = UNIT_MAX_HP;
    unit.cooldown = 0;
    unit.respawnsLeft--;
    unit.respawnAt = -1;
    events.push({ type: 'respawn', unit: unit.id });
  }
}

function compareScore(state: GameState): MatchResult {
  const hp = { red: 0, blue: 0 };
  for (const unit of state.units) {
    if (unit.alive) hp[unit.side] += unit.hp;
  }
  const difference = (state.bases.red.hp - state.bases.blue.hp)
    || (state.kills.red - state.kills.blue) || (hp.red - hp.blue);
  if (difference === 0) return { winner: null, reason: 'draw', tick: state.tick };
  return { winner: difference > 0 ? 'red' : 'blue', reason: 'score', tick: state.tick };
}

function matchResult(state: GameState): MatchResult | null {
  const { red, blue } = state.bases;
  if (red.hp === 0 || blue.hp === 0) {
    if (red.hp === blue.hp) return compareScore(state);
    return { winner: red.hp > 0 ? 'red' : 'blue', reason: 'base', tick: state.tick };
  }
  const remaining = { red: false, blue: false };
  for (const unit of state.units) {
    if (unit.alive || unit.respawnsLeft > 0) remaining[unit.side] = true;
  }
  if (remaining.red !== remaining.blue) {
    return { winner: remaining.red ? 'red' : 'blue', reason: 'annihilation', tick: state.tick };
  }
  if (!remaining.red || state.tick === MAX_TICKS - 1) return compareScore(state);
  return null;
}

/** 结算一回合，动作由 normalizeActions 或已规范化的动作记录提供。 */
export function step(state: GameState, actions: Actions): { state: GameState; events: GameEvent[] } {
  if (state.result !== null) throw new Error('对局已结束');
  const next = cloneState(state);
  const events: GameEvent[] = [];
  turnAndMove(next, actions, events);
  fire(next, actions, events);

  // 旧状态的 nextBulletId 是本回合新子弹的起始 id。
  next.bullets = next.bullets.filter(bullet => bullet.id >= state.nextBulletId || !hitUnit(next.units, bullet, events));
  for (let i = 0; i < BULLET_SPEED && next.bullets.length > 0; i++) advanceBullets(next, events);

  resolveDeaths(next, events);
  respawn(next, events);
  for (const unit of next.units) {
    if (unit.alive && unit.cooldown > 0) unit.cooldown--;
  }
  next.result = matchResult(next);
  if (next.result) events.push({ type: 'end', result: next.result });
  else next.tick++;
  return { state: next, events };
}
