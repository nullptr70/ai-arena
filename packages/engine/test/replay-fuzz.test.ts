import { expect, test } from 'bun:test';
import {
  buildBotState, BUSH_REVEAL_RADIUS, createGame, encodeTick, getMap, MAP_SIZE,
  MAX_TICKS, normalizeActions, runReplay, stateHash, step, Terrain, VISION_RADIUS,
} from '@arena/engine';
import type { Action, GameState, Pos, Replay, Side, UnitState } from '@arena/engine';

const choices: Action[] = ['up', 'down', 'left', 'right', 'fire', 'stay'];

function drawAction(seed: number): () => Action {
  let value = seed;
  return () => {
    value ^= value << 13;
    value ^= value >>> 17;
    value ^= value << 5;
    return choices[(value >>> 0) % choices.length]!;
  };
}

// 预先画出每个位置的视野菱形，分开检查普通视野与草丛揭露范围。
function visibilityGrid(radius: number) {
  const masks = Array.from({ length: MAP_SIZE * MAP_SIZE }, (_, i) => {
    const x = i % MAP_SIZE;
    const y = Math.floor(i / MAP_SIZE);
    const mask = new Uint8Array(MAP_SIZE * MAP_SIZE);
    for (let dy = -radius; dy <= radius; dy++) {
      if (y + dy < 0 || y + dy >= MAP_SIZE) continue;
      const width = radius - Math.abs(dy);
      for (let col = Math.max(0, x - width); col <= Math.min(MAP_SIZE - 1, x + width); col++) {
        mask[(y + dy) * MAP_SIZE + col] = 1;
      }
    }
    return mask;
  });
  return (from: Pos, to: Pos) => masks[from.y * MAP_SIZE + from.x]![to.y * MAP_SIZE + to.x] === 1;
}

const sees = visibilityGrid(VISION_RADIUS);
const reveals = visibilityGrid(BUSH_REVEAL_RADIUS);

function publicUnit({ id, x, y, dir, hp, cooldown, alive, respawnsLeft }: UnitState) {
  return { id, x, y, dir, hp, cooldown, alive, respawnsLeft };
}

function checkView(state: GameState, side: Side, seed: number) {
  const allies = state.units.filter(u => u.side === side);
  const observers = allies.filter(u => u.alive);
  const enemies = state.units.filter(u => u.side !== side && u.alive && observers.some(o => sees(o, u)));
  const exposed = enemies.filter(u => state.terrain[u.y]![u.x] !== Terrain.Bush || observers.some(o => reveals(o, u)));
  const bullets = state.bullets.filter(b => b.owner === side || observers.some(o => sees(o, b)));
  const view = buildBotState(state, side);
  if (view.visibleEnemies.some(u => !u.alive)) {
    throw new Error(`种子 ${seed}、第 ${state.tick} 回合、${side} 看到阵亡敌人`);
  }
  expect(view, `种子 ${seed}、第 ${state.tick} 回合、${side} 视角`).toStrictEqual({
    tick: state.tick, side,
    myUnits: allies.map(publicUnit),
    visibleEnemies: exposed.map(publicUnit),
    visibleBullets: bullets.map(({ x, y, dir, owner }) => ({ x, y, dir, owner })),
    map: state.terrain,
    myBase: state.bases[side],
    enemyBase: state.bases[side === 'red' ? 'blue' : 'red'],
  });
}

test('200 局逐回合核对双方视角、回放长度和实时终局哈希', () => {
  const start = performance.now();
  const map = getMap('arena-01');
  const matches = 200;
  let totalLength = 0;
  let maxLength = 0;
  let maxJsonLength = 0;
  for (let seed = 1; seed <= matches; seed++) {
    const draw = drawAction(seed);
    const replay: Replay = { version: 1, mapId: map.id, seed, actions: '' };
    let state = createGame(map);
    for (let tick = 0; tick < MAX_TICKS && !state.result; tick++) {
      checkView(state, 'red', seed);
      checkView(state, 'blue', seed);
      const actions = normalizeActions(state, { r1: draw(), r2: draw() }, { b1: draw(), b2: draw() });
      replay.actions += encodeTick(actions);
      state = step(state, actions).state;
    }
    if (state.result === null) throw new Error(`种子 ${seed} 的对局超过回合上限`);
    expect(stateHash(runReplay(replay)), `种子 ${seed} 的终局哈希`).toBe(stateHash(state));
    expect(replay.actions.length).toBe((state.result.tick + 1) * 4);
    const size = JSON.stringify(replay).length;
    expect(size).toBeLessThan(2048);
    totalLength += replay.actions.length;
    maxLength = Math.max(maxLength, replay.actions.length);
    maxJsonLength = Math.max(maxJsonLength, size);
  }
  const elapsed = performance.now() - start;
  console.log(`${matches} 局：actions 平均长度 ${(totalLength / matches).toFixed(2)}，最大长度 ${maxLength}，最大 JSON.stringify(replay).length ${maxJsonLength}，总耗时 ${elapsed.toFixed(1)} ms`);
}, 120_000);
