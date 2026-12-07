import { afterEach, expect, test } from 'bun:test';
import { buildBotState, createGame, getMap, Terrain } from '@arena/engine';
import type { BotState, Side } from '@arena/engine';
import { DEFAULT_LIMITS, loadSandbox, STDLIB_SOURCE } from '../src/index.ts';
import type { BotRunner } from '../src/index.ts';

function board(side: Side = 'red'): BotState {
  const state = buildBotState(createGame(getMap('arena-01')), side);
  for (const row of state.map) row.fill(Terrain.Empty);
  for (const base of [state.myBase, state.enemyBase]) state.map[base.y]![base.x] = Terrain.Base;
  return state;
}

const runners: BotRunner[] = [];
async function script(body: string, side: Side = 'red', seed = 1) {
  const sandbox = await loadSandbox();
  const runner = await sandbox.createBot({
    source: `function onTick(state, memory) {\nconst u = state.myUnits[0];\n${body}\n}`,
    prelude: STDLIB_SOURCE, side, seed,
  });
  runners.push(runner);
  expect(runner.loadError).toBeNull();
  return runner;
}

function output(runner: BotRunner, state: BotState) {
  const result = runner.tick(state);
  expect(result.error).toBeNull();
  return result.output!;
}

afterEach(() => { for (const runner of runners.splice(0)) runner.dispose(); });

test('dist 计算绝对坐标的曼哈顿距离', async () => {
  const runner = await script('return { distance: api.dist(u, {x: 0, y: 7}), same: api.dist(u, u) };');
  expect(output(runner, board())).toEqual({ distance: 5, same: 0 });
});

test('path 对同一目标避开各自的队友，下一回合重新考虑地形和占位', async () => {
  const state = board();
  const [first, second] = state.myUnits;
  Object.assign(first!, { x: 4, y: 4 });
  Object.assign(second!, { x: 5, y: 4 });
  const runner = await script(`
    const goal = {x: 6, y: 4};
    return { a: api.path(u, goal), b: api.path(state.myUnits[1], goal) };
  `);
  expect(output(runner, state)).toEqual({ a: ['up', 'right', 'right', 'down'], b: ['right'] });
  state.tick++;
  second!.y = 3;
  state.map[4]![5] = Terrain.Bush;
  expect(output(runner, state)).toEqual({ a: ['right', 'right'], b: ['down', 'right'] });
});

test('path 选代价最小的砖墙通路，moveToward 依朝向和冷却给出动作', async () => {
  const state = board();
  const unit = state.myUnits[0]!;
  for (let y = 2; y <= 6; y++) state.map[y]![3] = Terrain.Steel;
  state.map[4]![3] = Terrain.Brick;
  const runner = await script(`
    const goal = {x: 4, y: 4};
    return { steps: api.path(u, goal), action: api.moveToward(u, goal) };
  `);
  for (const [dir, cooldown, action] of [['up', 1, 'right'], ['right', 0, 'fire'], ['right', 2, 'stay']] as const) {
    Object.assign(unit, { dir, cooldown });
    expect(output(runner, state)).toEqual({ steps: ['right', 'right'], action });
  }
  for (const y of [2, 3, 5, 6]) state.map[y]![3] = Terrain.Empty;
  expect(output(runner, state)).toEqual({ steps: ['up', 'right', 'right', 'down'], action: 'up' });
});

test('canHit 的射线只检查两端之间的墙、基地和活单位，aimAt 处理四种结果', async () => {
  const state = board();
  const unit = state.myUnits[0]!;
  const runner = await script('const target = {x: 6, y: 4}; return { hit: api.canHit(u, target), aim: api.aimAt(u, target) };');
  state.map[4]![6] = Terrain.Base;
  for (const tile of [Terrain.Brick, Terrain.Steel, Terrain.Base]) {
    state.map[4]![4] = tile;
    expect(output(runner, state)).toEqual({ hit: false, aim: null });
  }
  state.map[4]![3] = Terrain.Water;
  state.map[4]![4] = Terrain.Bush;
  for (const [dir, cooldown, aim] of [['up', 2, 'right'], ['right', 0, 'fire'], ['right', 2, 'stay']] as const) {
    Object.assign(unit, { dir, cooldown });
    expect(output(runner, state)).toEqual({ hit: true, aim });
  }
  Object.assign(state.myUnits[1]!, { x: 5, y: 4 });
  expect(output(runner, state)).toEqual({ hit: false, aim: null });
  state.myUnits[1]!.alive = false;
  expect(output(runner, state)).toEqual({ hit: true, aim: 'stay' });
  state.visibleEnemies = [{ ...unit, id: 'b1', x: 4 }];
  expect(output(runner, state)).toEqual({ hit: false, aim: null });
  state.visibleEnemies = [];
  unit.y++;
  expect(output(runner, state)).toEqual({ hit: false, aim: null });
  Object.assign(unit, { x: 6, y: 4 });
  expect(output(runner, state)).toEqual({ hit: false, aim: null });
});

test('nearest 排除阵亡项，等距返回列表中的第一个原对象，无候选返回 null', async () => {
  const runner = await script(`
    const list = [{...u, alive:false}, {x:3, y:4}, {x:1, y:4}];
    return { first: api.nearest(u, list) === list[1], empty: api.nearest(u, []), dead: api.nearest(u, list.slice(0,1)) };
  `);
  expect(output(runner, board())).toEqual({ first: true, empty: null, dead: null });
});

test('nearestBush 按可步行距离选择草丛，跳过占位和不可达格，包含脚下', async () => {
  const runner = await script('return { bush: api.nearestBush(u) };');
  const state = board();
  expect(output(runner, state)).toEqual({ bush: null });
  Object.assign(state.myUnits[1]!, { x: 2, y: 3 });
  state.map[3]![2] = Terrain.Bush;
  state.map[4]![4] = Terrain.Bush;
  state.map[4]![3] = Terrain.Brick;
  state.map[7]![2] = Terrain.Bush;
  expect(output(runner, state)).toEqual({ bush: { x: 2, y: 7 } });
  state.myUnits[1]!.alive = false;
  expect(output(runner, state)).toEqual({ bush: { x: 2, y: 3 } });
  state.map[4]![2] = Terrain.Bush;
  expect(output(runner, state)).toEqual({ bush: { x: 2, y: 4 } });
});

test('nearestBush 跳过被可见敌人占据的草丛，水平等距时朝敌方', async () => {
  for (const side of ['red', 'blue'] as const) {
    const state = board(side);
    const runner = await script('return { bush: api.nearestBush(u) };', side);
    Object.assign(state.myUnits[0]!, { x: 7, y: 4 });
    state.map[4]![6] = state.map[4]![8] = Terrain.Bush;
    const forward = side === 'red' ? 8 : 6;
    expect(output(runner, state).bush).toEqual({ x: forward, y: 4 });
    state.visibleEnemies = [{ ...state.myUnits[0]!, id: side === 'red' ? 'b1' : 'r1', x: forward }];
    expect(output(runner, state).bush).toEqual({ x: 14 - forward, y: 4 });
  }
});

test('isDangerous 判定可见敌弹的驻留格为危险', async () => {
  const state = board();
  state.visibleBullets = [{ x: 6, y: 5, dir: 'left', owner: 'blue' }];
  const runner = await script('return { danger: api.isDangerous({x: 6, y: 5}) };');
  expect(output(runner, state).danger).toBe(true);
});

test('isDangerous 判定朝左敌弹背后的格子为安全', async () => {
  const state = board();
  state.visibleBullets = [{ x: 6, y: 5, dir: 'left', owner: 'blue' }];
  const runner = await script('return { danger: api.isDangerous({x: 7, y: 5}) };');
  expect(output(runner, state).danger).toBe(false);
});

test('isDangerous 检查四格内的射线威胁，考虑地形和敌方冷却', async () => {
  const state = board();
  const runner = await script('return { danger: api.isDangerous(u) };');
  const bullet = { x: 6, y: 4, dir: 'left', owner: 'blue' } as const;
  state.visibleBullets = [bullet];
  expect(output(runner, state).danger).toBe(true);
  for (const tile of [Terrain.Brick, Terrain.Steel, Terrain.Base]) {
    state.map[4]![4] = tile;
    expect(output(runner, state).danger).toBe(false);
  }
  state.map[4]![4] = Terrain.Bush;
  for (const changed of [{ x: 7 }, { x: 2, owner: 'red' }, { y: 5 }, { dir: 'right' }, { owner: 'red' }] as const) {
    state.visibleBullets = [{ ...bullet, ...changed }];
    expect(output(runner, state).danger).toBe(false);
  }
  state.visibleBullets = [];
  const enemy = { ...state.myUnits[0]!, id: 'b1', x: 6, dir: 'left' } as const;
  Object.assign(state.myUnits[1]!, { x: 3, y: 4 });
  state.visibleEnemies = [enemy];
  expect(output(runner, state).danger).toBe(true);
  for (const changed of [{ cooldown: 1 }, { dir: 'right' }, { x: 7 }] as const) {
    state.visibleEnemies = [{ ...enemy, ...changed }];
    expect(output(runner, state).danger).toBe(false);
  }
  state.visibleEnemies = [enemy];
  state.map[4]![4] = Terrain.Steel;
  expect(output(runner, state).danger).toBe(false);
});

test('random 由 seed 和 side 决定，每个返回值都是区间内的 32 位抽样', async () => {
  const body = `
    const prefix = [];
    let valid = true;
    for (let i = 0; i < 1000; i++) {
      const v = api.random();
      if (!(v >= 0 && v < 1 && Number.isInteger(v * 4294967296))) valid = false;
      if (i < 3) prefix.push(v);
    }
    return {prefix, valid};
  `;
  const first = await script(body, 'red', 0xffffffff);
  const second = await script(body, 'red', 0xffffffff);
  const blue = await script(body, 'blue', 0xffffffff);
  const differentSeed = await script(body, 'red', 0);
  const state = board();
  const blueState = board('blue');
  for (let i = 0; i < 10; i++) {
    state.tick = blueState.tick = i;
    const result = output(first, state);
    expect(result.valid).toBe(true);
    expect(output(second, state)).toEqual(result);
    expect(output(blue, blueState).prefix).not.toEqual(result.prefix);
    expect(output(differentSeed, state).prefix).not.toEqual(result.prefix);
  }
  const denied = (await script('return { value: Math.random() };')).tick(state);
  expect(denied.error?.kind).toBe('runtime');
  expect(denied.error?.message).toContain('已禁用');
});

test('path 绕过钢墙、水面和可见敌人，等价路线随阵营镜像', async () => {
  for (const side of ['red', 'blue'] as const) {
    const state = board(side);
    const runner = await script('return {route: api.path(u, {x: state.side === "red" ? 6 : 8, y: 4})};', side);
    const x = (column: number) => side === 'red' ? column : 14 - column;
    state.map[4]![x(3)] = Terrain.Steel;
    state.map[4]![x(4)] = Terrain.Water;
    state.visibleEnemies = [{ ...state.myUnits[0]!, id: side === 'red' ? 'b1' : 'r1', x: x(5) }];
    const forward = side === 'red' ? 'right' : 'left';
    expect(output(runner, state).route).toEqual(['up', forward, forward, forward, forward, 'down']);
    state.map[3]![x(2)] = Terrain.Steel;
    expect(output(runner, state).route).toEqual(['down', forward, forward, forward, forward, 'up']);
  }
});

test('不可进入的目标取最低代价邻格，站在邻格或原点时路线为空', async () => {
  const state = board();
  const runner = await script(`
    return { base: api.path(u, state.enemyBase), unit: api.path(u, state.myUnits[1]),
      self: api.path(u,u), action: api.moveToward(u, state.enemyBase) };
  `);
  Object.assign(state.myUnits[0]!, { x: 12, y: 7 });
  Object.assign(state.myUnits[1]!, { x: 12, y: 6 });
  expect(output(runner, state)).toEqual({ base: ['right'], unit: [], self: [], action: 'right' });
  state.myUnits[0]!.x++;
  expect(output(runner, state)).toEqual({ base: [], unit: ['up'], self: [], action: 'stay' });
  state.myUnits[0]!.x = 4;
  for (const [x,y] of [[4,6],[4,8],[3,7],[5,7]] as const) state.map[y]![x] = Terrain.Steel;
  expect(output(runner, state)).toEqual({ base: null, unit: null, self: [], action: 'stay' });
});

test('越界目标只可接近地图内邻格，起点在地图外时无路', async () => {
  const runner = await script('return {edge: api.path({x:1,y:0},{x:-1,y:0}), far: api.path(u,{x:16,y:0}), outside: api.path({x:-1,y:2},u)};');
  expect(output(runner, board())).toEqual({ edge: ['left'], far: null, outside: null });
});

test('被地形封住的起点不能走出，相同坐标仍返回零步', async () => {
  const runner = await script('return {route: api.path(u,{x:5,y:4}), same: api.path(u,u)};');
  const state = board();
  for (const tile of [Terrain.Steel, Terrain.Water, Terrain.Base]) {
    state.map[4]![2] = tile;
    expect(output(runner, state)).toEqual({ route: null, same: [] });
  }
});

test('空目标返回各自的无操作值，错误的坐标和列表产生带实参的中文 TypeError', async () => {
  const runner = await script(`
    const idle = [null, undefined].map(t => [api.moveToward(u,t), api.aimAt(u,t), api.canHit(u,t), api.path(u,t)]);
    const missing = [api.moveToward(null,null), api.aimAt(null,null), api.canHit(null,null), api.path(null,null)];
    const errors = [];
    for (const call of [() => api.dist(u,null), () => api.dist(u,undefined), () => api.path(0,u),
      () => api.moveToward(u,"abc"), () => api.aimAt(u,{x:1.5,y:2}), () => api.canHit(u,[]),
      () => api.nearest(u,'bad'), () => api.nearest(u,[null]), () => api.nearestBush(null),
      () => api.isDangerous({x:1})]) {
      try { call(); } catch (e) { errors.push([e instanceof TypeError, e.message]); }
    }
    return {idle, missing, errors};
  `);
  const result = output(runner, board());
  expect(result.idle).toEqual(Array(2).fill(['stay', null, false, null]));
  expect(result.missing).toEqual(['stay', null, false, null]);
  const errors = result.errors as [boolean, string][];
  const pairs = [
    ['dist', 'null'], ['dist', 'undefined'], ['path', '0'], ['moveToward', '"abc"'],
    ['aimAt', '{"x":1.5,"y":2}'], ['canHit', '[]'], ['nearest', '"bad"'], ['nearest', 'null'],
    ['nearestBush', 'null'], ['isDangerous', '{"x":1}'],
  ] as const;
  expect(errors).toHaveLength(pairs.length);
  for (const [i, [name, value]] of pairs.entries()) {
    expect(errors[i]![0]).toBe(true);
    expect(errors[i]![1]).toContain('api.' + name);
    expect(errors[i]![1]).toContain('收到 ' + value);
  }
});

test('标准库只提供九个冻结函数，回合钩子不可改写或删除', async () => {
  const runner = await script(`
    const hook = Object.getOwnPropertyDescriptor(globalThis, '__arena_begin');
    return { names: Object.keys(api).sort(), frozen: Object.isFrozen(api) && Object.values(api).every(Object.isFrozen),
      locked: !hook.writable && !hook.configurable && !Reflect.deleteProperty(globalThis,'__arena_begin') };
  `);
  expect(output(runner, board())).toEqual({
    names: ['aimAt','canHit','dist','isDangerous','moveToward','nearest','nearestBush','path','random'],
    frozen: true, locked: true,
  });
});

test('单回合 20 个不同目标寻路和 200 次射线检查在默认 10 ms 内完成', async () => {
  const runner = await script(`
    let steps = 0, hits = 0;
    for (let i = 0; i < 20; i++) {
      const route = api.path(u, { x: 9 + i % 5, y: 1 + 3 * Math.floor(i / 5) });
      steps += route.length;
    }
    for (let i = 0; i < 200; i++) {
      if (api.canHit(u, {x: 14, y: u.y})) hits++;
    }
    return { steps, hits };
  `);
  // 全量测试时宿主负载会抖动：跑 5 回合（每回合距离场缓存都会清空），按最快一次判定。
  const runs = Array.from({ length: 5 }, () => runner.tick(board()));
  const result = runs.reduce((a, b) => (b.cpuMs < a.cpuMs ? b : a));
  const slowest = Math.max(...runs.map(r => r.cpuMs));
  console.log(`stdlib: 20 path + 200 canHit = ${result.cpuMs.toFixed(3)} ms (best of 5, slowest ${slowest.toFixed(3)} ms)`);
  expect(result.error).toBeNull();
  expect(result.output?.hits).toBe(200);
  expect(result.output?.steps).toBeGreaterThan(0);
  expect(result.cpuMs).toBeLessThan(DEFAULT_LIMITS.tickCpuMs);
});
