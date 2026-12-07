import { afterEach, beforeAll, expect, spyOn, test } from 'bun:test';
import { QuickJSContext } from 'quickjs-emscripten-core';
import { buildBotState, createGame, getMap, replayFrames, stateHash } from '@arena/engine';
import { BOT_SOURCES } from '../../bots/src/index.ts';
import { runMatch } from '../../../tools/cli/src/runner.ts';
import { DEFAULT_LIMITS, loadSandbox, runSandboxedMatch, STDLIB_SOURCE } from '../src/index.ts';
import { wasmMemoryBytesForTest } from '../src/sandbox.ts';
import type { BotErrorKind, BotRunner, CreateBotOptions, Sandbox } from '../src/index.ts';

const view = buildBotState(createGame(getMap('arena-01')), 'red');
let sandbox: Sandbox;
const runners: BotRunner[] = [];

beforeAll(async () => {
  const start = performance.now();
  sandbox = await loadSandbox();
  console.log(`loadSandbox: ${(performance.now() - start).toFixed(2)} ms`);
});

async function create(source: string, options: Partial<CreateBotOptions> = {}) {
  const runner = await sandbox.createBot({ seed: 1, side: 'red', source, ...options });
  runners.push(runner);
  return runner;
}

afterEach(async () => {
  for (const runner of runners.splice(0)) runner.dispose();
  const healthy = await sandbox.createBot({ seed: 1, side: 'red', source: 'function onTick() { return { ok: true }; }' });
  try {
    expect(healthy.loadError).toBeNull();
    const result = healthy.tick(view);
    expect(result.error).toBeNull();
    expect(result.output).toEqual({ ok: true });
  } finally {
    healthy.dispose();
  }
});

test('重复加载复用沙盒，每个运行器独享 memory，每回合收到独立的视角副本', async () => {
  expect(await loadSandbox()).toBe(sandbox);
  const source = `function onTick(state, memory) {
    const hp = state.myBase.hp;
    state.myBase.hp = 0;
    memory.n = (memory.n || 0) + 1;
    return { n: memory.n, hp, side: state.side };
  }`;
  const first = await create(source);
  const second = await create(source);
  for (let n = 1; n <= 10; n++) {
    const result = first.tick(view);
    expect(result.error).toBeNull();
    expect(result.output).toEqual({ n, hp: 5, side: 'red' });
  }
  expect(second.tick(view).output).toEqual({ n: 1, hp: 5, side: 'red' });
});

const rusher = { name: 'rusher', source: BOT_SOURCES.rusher! };
const guard = { name: 'guard', source: BOT_SOURCES.guard! };
const match = { mapId: 'arena-01', seed: 1, red: rusher, blue: rusher, prelude: STDLIB_SOURCE };

test('rusher 镜像对局无脚本错误，回放、终局与 CLI 完全一致', async () => {
  const direct = await runMatch(match);
  const record = await runSandboxedMatch(sandbox, match);
  expect(record.errors).toEqual({ red: 0, blue: 0 });
  expect(record.errorSamples).toEqual({ red: [], blue: [] });
  expect(record.replay).toEqual(direct.replay);
  expect(record.result).toEqual(direct.result);
  expect(record.finalHash).toBe(direct.finalHash);
  console.log(`rusher/rusher: sandbox=${record.finalHash} cli=${direct.finalHash} errors=0/0`);
});

async function bot(body: string, limits?: CreateBotOptions['limits']) {
  const runner = await create(`function onTick(state, memory) {\n${body}\n}`, { limits });
  expect(runner.loadError).toBeNull();
  return runner;
}

function fails(runner: BotRunner, kind: BotErrorKind) {
  const tick = runner.tick(view);
  expect(tick.error?.kind).toBe(kind);
  expect(tick.output).toBeUndefined();
  expect(tick.error!.message.length).toBeLessThanOrEqual(500);
  return tick;
}

test('死循环触发 timeout，保留中断前的日志，耗时小于单回合上限加 30 ms', async () => {
  const result = fails(await bot('console.log("开始"); while (true) {}'), 'timeout');
  expect(result.cpuMs).toBeLessThan(DEFAULT_LIMITS.tickCpuMs + 30);
  expect(result.error!.message).toContain('bot.js:2');
  expect(result.logs).toEqual(['开始']);
});

test('每回合约 30 ms 的脚本耗尽整局预算后直接返回 timeout', async () => {
  const matchCpuMs = 200;
  // guest 禁用了 Date。测试通过 state.tick 传入循环次数，并按实际耗时校准至约 30 ms。
  const runner = await bot(`
    let n = 0;
    for (let i = 0; i < state.tick; i++) n += i % 7;
    return { n };
  `, { matchCpuMs });
  expect(runner.cpuUsedMs).toBe(0);
  let iterations = 500_000;
  let total = 0;
  let successful = 0;
  let exhausted = false;
  for (let tick = 0; tick < 20; tick++) {
    const remaining = matchCpuMs - total;
    const result = runner.tick({ ...view, tick: iterations });
    total += result.cpuMs;
    expect(runner.cpuUsedMs).toBe(total);
    if (result.error) {
      expect(remaining).toBeGreaterThan(0);
      expect(remaining).toBeLessThan(DEFAULT_LIMITS.tickCpuMs);
      expect(result.error).toEqual({ kind: 'timeout', message: '本局计算时间预算（0.2 秒）已用完' });
      expect(result.output).toBeUndefined();
      expect(total).toBeGreaterThanOrEqual(matchCpuMs);
      exhausted = true;
      break;
    }
    expect(result.output?.n).toBeGreaterThan(0);
    successful++;
    // 限制单次增幅，避免 WASM 解释器预热时的耗时变化造成大幅超调。
    iterations = Math.round(iterations * Math.min(2, 30 / result.cpuMs));
  }
  expect(successful).toBeGreaterThanOrEqual(2);
  expect(exhausted).toBe(true);
  for (let i = 0; i < 3; i++) {
    const result = fails(runner, 'timeout');
    expect(result.error!.message).toBe('本局计算时间预算（0.2 秒）已用完');
    expect(result.cpuMs).toBeLessThan(2);
    expect(result.logs).toEqual([]);
    total += result.cpuMs;
    expect(runner.cpuUsedMs).toBe(total);
  }
});

test('一方耗尽整局预算后持续 stay，对方正常执行且宿主仍可运行', async () => {
  const red = { name: 'busy', source: 'function onTick() { while (true) {} }' };
  const blue = { name: 'blue', source: 'function onTick() { return { b2: "up" }; }' };
  const record = await runSandboxedMatch(sandbox, { ...match, red, blue, limits: { matchCpuMs: 200 } });
  const turns = record.result.tick + 1;
  expect(turns).toBeGreaterThan(5);
  expect(record.errors).toEqual({ red: turns, blue: 0 });
  expect(record.errorSamples.red.every(error => error.kind === 'timeout')).toBe(true);
  expect(record.errorSamples.red.some(error => error.message.includes('预算'))).toBe(true);
  expect(record.cpuMs.red.total).toBeGreaterThanOrEqual(200);
  expect(record.cpuMs.red.total).toBeLessThan(200 + DEFAULT_LIMITS.tickCpuMs + 30);
  expect(record.replay.actions).toBe('sssu'.repeat(turns));
  expect((await bot('return { ok: true };')).tick(view).output).toEqual({ ok: true });
});

test('脚本捕获异常仍不能吞掉 CPU 中断', async () => {
  fails(await bot('for (;;) { try { while (true) {} } catch (e) {} }'), 'timeout');
});

test('往 memory 保留大缓冲区耗尽硬上限，此后仍只影响该脚本', async () => {
  const runner = await bot(`
    memory.blocks ??= [];
    for (let i = 0; i < 40; i++) memory.blocks.push(new Uint8Array(512 * 1024));
    return {};
  `);
  fails(runner, 'memory');
  for (let tick = 1; tick <= 3; tick++) {
    const next = runner.tick({ ...view, tick });
    expect(next.error?.kind).toMatch(/^(memory|dead)$/);
    expect(next.output).toBeUndefined();
  }
});

test('累计小额分配触发 memory，实测线性内存保持在配置的硬上限内', async () => {
  const pageBytes = 64 * 1024;
  expect(DEFAULT_LIMITS.wasmPages).toBe(256);
  for (const wasmPages of [DEFAULT_LIMITS.wasmPages, 320]) {
    const runner = await bot(`
      memory.items ??= [];
      for (let i = 0; i < 512; i++) {
        memory.items.push('x'.repeat(200) + memory.items.length);
      }
      return {};
    `, { wasmPages, tickCpuMs: 100 });
    const initialBytes = wasmMemoryBytesForTest(runner)!;
    expect(initialBytes).toBe(256 * pageBytes);
    let result = runner.tick(view);
    let tick = 1;
    while (!result.error && tick < 400) {
      result = runner.tick({ ...view, tick: tick++ });
    }
    expect(result.error?.kind).toBe('memory');
    const bytes = wasmMemoryBytesForTest(runner)!;
    expect(bytes).toBeLessThanOrEqual(wasmPages * pageBytes);
    if (wasmPages > 256) expect(bytes).toBeGreaterThan(initialBytes);
    runner.dispose();
  }
});

test('wasmPages 拒绝小于初始页数、非整数及超出官方最大值的配置', async () => {
  for (const wasmPages of [255, 256.5, 32769]) {
    await expect(create('function onTick() { return {}; }', { limits: { wasmPages } }))
      .rejects.toThrow('wasmPages');
  }
});

test('单次超过可配置内存配额的分配得到 memory', async () => {
  const runner = await bot('return { n: new ArrayBuffer(2 * 1024 * 1024).byteLength };', { memoryBytes: 1024 * 1024 });
  expect(fails(runner, 'memory').error!.message).toContain('out of memory');
});

for (const value of ['null', 'undefined']) {
  test(`内存充足时 throw ${value} 归入 runtime`, async () => {
    const runner = await bot('throw ' + value);
    expect(fails(runner, 'runtime').error!.message).toContain('脚本抛出了 ' + value);
  });
}

test('诊断空值异常时不调用脚本替换的字符串方法', async () => {
  const runner = await bot(`
    if (state.tick === 0) {
      String.prototype.repeat = () => { memory.called = true; };
      throw null;
    }
    return { called: !!memory.called };
  `);
  fails(runner, 'runtime');
  expect(runner.tick({ ...view, tick: 1 }).output).toEqual({ called: false });
});

test('扩大页数时空值异常仍归入 runtime，字符串 "null" 也归入 runtime', async () => {
  for (const value of ['null', 'undefined']) {
    const room = await bot('throw ' + value, { wasmPages: 512 });
    fails(room, 'runtime');
  }
  fails(await bot('throw "null";'), 'runtime');
});

test('每回合追加 5000 个小对象并尝试大额分配，首个内存异常归入 memory', async () => {
  const runner = await bot(`
    memory.items ??= [];
    for (let i = 0; i < 5000; i++) memory.items.push({ i });
    try { new ArrayBuffer(1e9); } catch (error) { if (error == null) throw error; }
    return {};
  `, { tickCpuMs: 100 });
  let result = runner.tick(view);
  expect(result.error).toBeNull();
  for (let tick = 1; !result.error && tick < 100; tick++) result = runner.tick({ ...view, tick });
  expect(result.error?.kind).toBe('memory');
  expect(result.error?.message).toContain('内存不足（已达 16 MiB 上限）');
  expect(result.output).toBeUndefined();
});

test('内存配额分别计入两方独立运行时', async () => {
  const body = 'memory.block = new Uint8Array(5 * 1024 * 1024); return { n: memory.block.length };';
  for (const runner of [await bot(body), await bot(body)]) {
    const tick = runner.tick(view);
    expect(tick.error).toBeNull();
    expect(tick.output).toEqual({ n: 5 * 1024 * 1024 });
  }
});

test('无限递归触发栈上限，归入 runtime', async () => {
  expect(fails(await bot('function recurse() { return 1 + recurse(); } return recurse();'), 'runtime')
    .error!.message).toMatch(/stack/i);
});

test('灾难性正则回溯受 CPU 中断限制', async () => {
  fails(await bot("return { match: /(a+)+$/.test('a'.repeat(40) + 'b') };"), 'timeout');
});

for (const [name, call, message] of [
  ['Math.random', 'Math.random()', 'Math.random 已禁用，请使用 api.random()'],
  ['new Date', 'new Date()', 'Date 已禁用'],
  ['Date.now', 'Date.now()', 'Date 已禁用'],
]) {
  test(`脚本调用 ${name} 得到 runtime 和禁用原因`, async () => {
    const error = fails(await bot(`${call}; return {};`), 'runtime').error!;
    expect(error.message).toContain(message!);
    expect(error.message).toContain('bot.js:2');
  });
}

for (const name of ['process', 'require', 'Bun', 'fetch', 'globalThis.Deno']) {
  test(`沙盒中宿主接口 ${name} 不可见`, async () => {
    const runner = await bot(`return { type: typeof ${name} };`);
    const result = runner.tick(view);
    expect(result.error).toBeNull();
    expect(result.output).toEqual({ type: 'undefined' });
  });
}

test("动态 import('fs') 返回 Promise，后续回合也无法取得模块", async () => {
  const runner = await bot(`
    if (state.tick === 0) {
      const request = import('fs');
      memory.isPromise = request instanceof Promise;
      request.then(mod => { memory.module = mod; memory.settled = true; },
        () => { memory.settled = true; });
      Promise.resolve().then(() => { memory.ranJob = true; });
    }
    return { isPromise: memory.isPromise, moduleType: typeof memory.module,
      ranJob: !!memory.ranJob, settled: !!memory.settled };
  `);
  for (let tick = 0; tick < 400; tick++) {
    const result = runner.tick({ ...view, tick });
    expect(result.error).toBeNull();
    expect(result.output).toEqual({ isPromise: true, moduleType: 'undefined', ranJob: false, settled: false });
  }
});

test('动态函数解析的仍是 guest 全局，读取宿主进程得到 ReferenceError', async () => {
  const result = fails(await bot("this.constructor.constructor('return process')();"), 'runtime');
  expect(result.error!.message).toContain('ReferenceError');
});

test('动态函数返回的全局对象中没有 process', async () => {
  const runner = await bot('const globals = Function("return globalThis")(); return { kind: typeof globals.process };');
  const result = runner.tick(view);
  expect(result.error).toBeNull();
  expect(result.output).toEqual({ kind: 'undefined' });
});

for (const [name, body] of [
  ['undefined', 'return undefined;'],
  ['数组', 'return [];'],
  ['字符串', "return 'stay';"],
  ['超长对象', "return { s: 'x'.repeat(2000) };"],
  ['循环引用', 'const o = {}; o.self = o; return o;'],
  ['类实例', 'class Output {} return new Output();'],
  ['toJSON 序列化成数组', 'return { toJSON() { return []; } };'],
  ['不可序列化的 BigInt', 'return { n: 1n };'],
] as const) {
  test(`返回${name}被归为 output`, async () => {
    fails(await bot(body), 'output');
  });
}

for (const [name, source, message] of [
  ['源文件语法错误', '\nconst a = ;', /bot\.js:2/],
  ['缺少 onTick', 'const value = 1;', /onTick/],
  ['源码顶层死循环', 'while (true) {}', /加载超时/],
  ['加载时抛错', "throw new Error('顶层异常');", /bot\.js:1.*顶层异常/],
] as const) {
  test(`${name}得到 compile，后续调用为 dead`, async () => {
    const runner = await create(source);
    expect(runner.loadError?.kind).toBe('compile');
    expect(runner.loadError!.message).toMatch(message);
    fails(runner, 'dead');
    fails(runner, 'dead');
  });
}

test('前置代码的执行也受加载时限约束', async () => {
  const runner = await create('function onTick() { return {}; }', { prelude: 'while (true) {}' });
  expect(runner.loadError?.kind).toBe('compile');
  expect(runner.loadError!.message).toContain('加载超时');
  fails(runner, 'dead');
});

for (const [name, source] of [
  ['function', 'function onTick() { return { ok: 1 }; }'],
  ['const', 'const onTick = () => ({ ok: 1 });'],
  ['var', 'var onTick = function () { return { ok: 1 }; };'],
]) {
  test(`识别 ${name} 声明的 onTick`, async () => {
    const runner = await create(source!);
    expect(runner.loadError).toBeNull();
    const tick = runner.tick(view);
    expect(tick.error).toBeNull();
    expect(tick.output).toEqual({ ok: 1 });
  });
}

test('前置代码可读 seed 和 side，加载用户源码前移除 __ARENA__', async () => {
  const runner = await create(`
    const atLoad = typeof __ARENA__;
    const onTick = () => ({ cfg: api.cfg, atLoad, atTick: typeof __ARENA__ });
  `, {
    side: 'blue', seed: 0xffffffff,
    prelude: 'globalThis.api = { cfg: { ...__ARENA__ } };',
  });
  const result = runner.tick(view);
  expect(result.error).toBeNull();
  expect(result.output).toEqual({ cfg: { seed: 0xffffffff, side: 'blue' }, atLoad: 'undefined', atTick: 'undefined' });
});

test('前置代码将临时配置锁死时加载失败，用户源码无法读取残留配置', async () => {
  const runner = await create('function onTick() { return __ARENA__; }', {
    prelude: "Object.defineProperty(globalThis, '__ARENA__', { configurable: false });",
  });
  expect(runner.loadError?.kind).toBe('compile');
  fails(runner, 'dead');
});

test('超时后同一个运行器下一回合可执行，保留 memory 且日志已清空', async () => {
  const runner = await bot("if (!memory.n) { memory.n = 1; console.warn('first'); while (true) {} } return { n: memory.n };");
  expect(fails(runner, 'timeout').logs).toEqual(['first']);
  const next = runner.tick({ ...view, tick: 1 });
  expect(next.error).toBeNull();
  expect(next.output).toEqual({ n: 1 });
  expect(next.logs).toEqual([]);
});

test('临时内存分配耗尽后同一个运行器下一回合可执行', async () => {
  const runner = await bot(`
    if (state.tick === 0) {
      const blocks = [];
      for (let i = 0; i < 40; i++) blocks.push(new Uint8Array(512 * 1024));
    }
    return { recovered: true };
  `);
  fails(runner, 'memory');
  const next = runner.tick({ ...view, tick: 1 });
  expect(next.error).toBeNull();
  expect(next.output).toEqual({ recovered: true });
});

test('改写或删除 __arena 内部符号不会影响宿主包装', async () => {
  const runner = await bot(`
    const keys = Object.getOwnPropertyNames(globalThis).filter(key => key.startsWith('__arena'));
    const locked = keys.every(k => {
      const d = Object.getOwnPropertyDescriptor(globalThis, k);
      return !d.writable && !d.configurable && !Reflect.set(globalThis, k, 0) && !Reflect.deleteProperty(globalThis, k);
    });
    return { locked };
  `);
  const result = runner.tick(view);
  expect(result.error).toBeNull();
  expect(result.output).toEqual({ locked: true });
});

test('篡改 console 的脚本只能得到自身的 runtime 错误', async () => {
  const runner = await bot("'use strict'; console.log = 0; return {};");
  fails(runner, 'runtime');
});

test('替换 guest 内置方法不能改写日志或宿主收到的 JSON', async () => {
  const runner = await bot(`
    JSON.stringify = () => '123';
    Array.prototype.toJSON = () => '替换';
    console.log({ n: 1 });
    return { n: 2 };
  `);
  const result = runner.tick(view);
  expect(result.error).toBeNull();
  expect(result.logs).toEqual(['{"n":1}']);
  expect(result.output).toEqual({ n: 2 });
});

test('抛出带访问器的错误时保留行号且不执行访问器', async () => {
  const runner = await bot(`
    const error = new Error('异常');
    Object.defineProperty(error, 'message', { get() { while (true) {} } });
    throw error;
  `);
  expect(fails(runner, 'runtime').error!.message).toContain('bot.js:3');
});

test('长异常消息截断至 500 字符并保留源码行号', async () => {
  const error = fails(await bot("throw new Error('x'.repeat(2000));"), 'runtime').error!;
  expect(error.message).toHaveLength(500);
  expect(error.message).toContain('bot.js:2');
});

test('正常输出恰到字符上限仍合法，多一字符归入 output', async () => {
  const runner = await bot('return { n: state.tick === 0 ? "a" : "ab" };', { maxOutputChars: 9 });
  const first = runner.tick(view);
  expect(first.error).toBeNull();
  expect(first.output).toEqual({ n: 'a' });
  const next = runner.tick({ ...view, tick: 1 });
  expect(next.error?.kind).toBe('output');
  expect(next.output).toBeUndefined();
});

test('console 的四种方法共享行数和总字数限制，每回合重新计数', async () => {
  const runner = await bot(`
    console.log('甲', { x: 1 }); console.warn('abc'); console.info('d');
    console.error('丢弃'); return {};
  `, { maxLogLines: 3, maxLogChars: 11 });
  for (let i = 0; i < 2; i++) {
    const result = runner.tick(view);
    expect(result.error).toBeNull();
    expect(result.logs).toEqual(['甲 {"x":1}', 'ab']);
  }
  const lines = await bot(`
    const cycle = {}; cycle.self = cycle;
    console.error(cycle); console.info(2); console.warn(3); return {};
  `, { maxLogLines: 2 });
  const result = lines.tick(view);
  expect(result.error).toBeNull();
  expect(result.logs).toEqual(['[object Object]', '2']);
});

test('显式销毁可重复调用，此后 tick 为 dead', async () => {
  const runner = await bot('return {};');
  expect(runner.disposed).toBe(false);
  runner.dispose();
  runner.dispose();
  expect(runner.disposed).toBe(true);
  expect(wasmMemoryBytesForTest(runner)).toBeUndefined();
  fails(runner, 'dead');
});

test('日志收尾遇到 WASM RuntimeError 时仅该运行器变为 dead', async () => {
  const runner = await bot('return {};');
  const other = await bot('return { ok: true };');
  const original = QuickJSContext.prototype.getProp;
  const getProp = spyOn(QuickJSContext.prototype, 'getProp').mockImplementation(function (
    this: QuickJSContext, handle, key,
  ) {
    if (key === '__arenaTakeLogs') throw new WebAssembly.RuntimeError('test trap');
    return original.call(this, handle, key);
  });
  try {
    expect(fails(runner, 'dead').error!.message).toContain('test trap');
  } finally {
    getProp.mockRestore();
  }
  expect(runner.disposed).toBe(true);
  fails(runner, 'dead');
  runner.dispose();
  expect(other.tick(view).output).toEqual({ ok: true });
});

test('释放 context 期间发生 abort 仍可重复销毁运行器', async () => {
  const runner = await bot('return {};');
  const dispose = spyOn(QuickJSContext.prototype, 'dispose').mockImplementationOnce(() => {
    throw new Error('Aborted(test cleanup)');
  });
  try {
    expect(() => runner.dispose()).not.toThrow();
  } finally {
    dispose.mockRestore();
  }
  expect(runner.disposed).toBe(true);
  expect(() => runner.dispose()).not.toThrow();
  fails(runner, 'dead');
});

test('抢占内存时蓝方 rusher 零错误，每回合动作与对阵待机红方完全一致', async () => {
  const idle = { name: 'idle', source: 'function onTick() { return {}; }' };
  const allocating = { name: 'allocating', source: `function onTick(state, memory) {
    memory.blocks ??= [];
    for (let i = 0; i < 8; i++) memory.blocks.push(new Uint8Array(256 * 1024));
    return {};
  }` };
  const control = await runSandboxedMatch(sandbox, { ...match, red: idle });
  const record = await runSandboxedMatch(sandbox, { ...match, red: allocating });
  expect(control.errors).toEqual({ red: 0, blue: 0 });
  expect(record.errors.red).toBeGreaterThan(0);
  expect(record.errorSamples.red[0]?.kind).toBe('memory');
  expect(record.errors.blue).toBe(0);
  expect(record.replay.actions.length).toBe(control.replay.actions.length);
  for (let i = 2; i < control.replay.actions.length; i += 4) {
    expect(record.replay.actions.slice(i, i + 2)).toBe(control.replay.actions.slice(i, i + 2));
  }
  console.log(`memory isolation: blue errors=${record.errors.blue}, identical blue actions for ${record.result.tick + 1} ticks`);
});

test('某方出错时仅该方待机，只采集前五条错误', async () => {
  const faulty = { name: 'faulty', source: 'function onTick(state) { throw new Error("tick=" + state.tick); }' };
  const other = { name: 'blue', source: 'function onTick() { return { b2: "up" }; }' };
  const record = await runSandboxedMatch(sandbox, { ...match, red: faulty, blue: other });
  const turns = record.result.tick + 1;
  expect(record.errors).toEqual({ red: turns, blue: 0 });
  expect(record.replay.actions).toBe('sssu'.repeat(turns));
  expect(record.errorSamples.red).toHaveLength(5);
  for (const [i, error] of record.errorSamples.red.entries()) {
    expect(error.kind).toBe('runtime');
    expect(error.message).toContain('tick=' + i);
  }
  expect(record.errorSamples.blue).toEqual([]);
});

test('Worker 中 rusher 双方跑 20 回合，动作和状态哈希与主线程一致', async () => {
  const direct = await runMatch(match);
  const replay = { ...direct.replay, actions: direct.replay.actions.slice(0, 80) };
  const frames = [...replayFrames(replay)];
  expect(frames).toHaveLength(20);
  const worker = new Worker(new URL('./worker-fixture.ts', import.meta.url).href, { type: 'module' });
  try {
    const result = await new Promise((resolve, reject) => {
      worker.onmessage = event => resolve(event.data);
      worker.onerror = event => reject(new Error(event.message));
    });
    expect(result).toEqual({ tick: 20, actions: replay.actions, hash: stateHash(frames[19]!.state), errors: [] });
  } finally {
    worker.terminate();
  }
});

test('连续创建和释放 200 个模块，记录创建耗时和宿主 RSS', async () => {
  const durations: number[] = [];
  const before = process.memoryUsage().rss;
  for (let i = 0; i < 200; i++) {
    const start = performance.now();
    const runner = await sandbox.createBot({ source: 'function onTick() { return {}; }', seed: i, side: 'red' });
    durations.push(performance.now() - start);
    try { expect(runner.loadError).toBeNull(); } finally { runner.dispose(); }
  }
  const after = process.memoryUsage().rss;
  durations.sort((a, b) => a - b);
  const middle = durations.length / 2;
  const median = (durations[middle - 1]! + durations[middle]!) / 2;
  console.log(`200 create/dispose: RSS ${before} -> ${after} bytes (delta ${after - before})`);
  console.log(`createBot: median=${median.toFixed(2)} ms max=${durations.at(-1)!.toFixed(2)} ms`);
});

test('实测六局沙盒对战，记录整局耗时和每方单回合的平均及最大耗时', async () => {
  for (const blue of [guard, rusher]) {
    for (let seed = 1; seed <= 3; seed++) {
      const start = performance.now();
      const record = await runSandboxedMatch(sandbox, { ...match, blue, seed });
      const elapsed = performance.now() - start;
      const turns = record.result.tick + 1;
      const cpu = (side: 'red' | 'blue') =>
        (record.cpuMs[side].total / turns).toFixed(3) + '/' + record.cpuMs[side].max.toFixed(3);
      console.log(`rusher/${blue.name} seed=${seed} turns=${turns} total=${elapsed.toFixed(2)} ms red(avg/max)=${cpu('red')} blue(avg/max)=${cpu('blue')} ms`);
    }
  }
});
