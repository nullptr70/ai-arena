import { expect, test } from 'bun:test';
import { createGame, getMap, MAX_TICKS, normalizeActions } from '@arena/engine';
import type { Action, GameState, UnitId } from '@arena/engine';
import { checkedStep } from './helpers.ts';

const actions: readonly Action[] = ['up', 'down', 'left', 'right', 'fire', 'stay'];
const arena = getMap('arena-01');

function actionGenerator(seed: number): () => Record<UnitId, Action> {
  let value = seed >>> 0;
  function draw(): Action {
    value = (Math.imul(value, 1664525) + 1013904223) >>> 0;
    return actions[(value >>> 16) % actions.length]!;
  }
  return () => ({ r1: draw(), r2: draw(), b1: draw(), b2: draw() });
}

function runMatch(seed: number, onTurn?: (state: GameState) => void) {
  const draw = actionGenerator(seed);
  let state = createGame(arena);
  for (let turn = 0; turn < MAX_TICKS; turn++) {
    const raw = draw();
    const moves = normalizeActions(state, raw, raw);
    state = checkedStep(state, moves).state;
    onTurn?.(state);
    if (state.result) {
      expect(state.result.tick).toBeLessThanOrEqual(399);
      expect(state.tick).toBe(state.result.tick);
      return state.result;
    }
  }
  throw new Error(`种子 ${seed} 的对局在 ${MAX_TICKS} 回合内未结束`);
}

test('arena-01 上 300 局的每一步均满足不变量', () => {
  const start = performance.now();
  const totals = { red: 0, blue: 0, draw: 0 };
  for (let seed = 1; seed <= 300; seed++) totals[runMatch(seed).winner ?? 'draw']++;
  const elapsed = performance.now() - start;
  console.log(`300 局耗时 ${elapsed.toFixed(1)} ms，红胜 ${totals.red}，蓝胜 ${totals.blue}，平局 ${totals.draw}`);
  if (elapsed >= 3000) console.warn('性能提示：300 局总耗时达到 3 秒');
  expect(totals.red + totals.blue + totals.draw).toBe(300);
}, 120_000);

test('同一种子独立推演两次，每回合的完整状态逐字节一致', () => {
  const seed = 157;
  const first: string[] = [];
  const result = runMatch(seed, state => first.push(JSON.stringify(state)));
  let turn = 0;
  const repeated = runMatch(seed, state => {
    expect(first[turn++]).toBe(JSON.stringify(state));
  });
  expect(turn).toBe(first.length);
  expect(repeated).toEqual(result);
});
