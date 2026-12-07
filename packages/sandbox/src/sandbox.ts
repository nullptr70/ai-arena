import RELEASE_SYNC from '@jitl/quickjs-wasmfile-release-sync';
import { newQuickJSWASMModuleFromVariant as newQuickJSWASMModule, newVariant } from 'quickjs-emscripten-core';
import type { QuickJSContext, QuickJSHandle, QuickJSWASMModule } from 'quickjs-emscripten-core';
import type { BotState, Side } from '@arena/engine';
import { harness } from './harness.ts';

export interface SandboxLimits {
  tickCpuMs: number;
  matchCpuMs: number;
  initCpuMs: number;
  memoryBytes: number;
  wasmPages: number;
  stackBytes: number;
  maxLogLines: number;
  maxLogChars: number;
  maxOutputChars: number;
}

// 官方 release-sync 模块导入的线性内存初始为 256 页，最大为 32768 页。
const INITIAL_WASM_PAGES = 256;
const MAX_WASM_PAGES = 32768;
const WASM_PAGE_BYTES = 64 * 1024;

export const DEFAULT_LIMITS: Readonly<SandboxLimits> = Object.freeze({
  tickCpuMs: 50, matchCpuMs: 4000, initCpuMs: 1000, memoryBytes: 8 * 1024 * 1024,
  wasmPages: INITIAL_WASM_PAGES, stackBytes: 256 * 1024,
  maxLogLines: 20, maxLogChars: 2000, maxOutputChars: 2000,
});

export type BotErrorKind = 'compile' | 'runtime' | 'timeout' | 'memory' | 'output' | 'dead';
export interface BotError {
  kind: BotErrorKind;
  message: string;
}
export interface TickResult {
  output: Record<string, unknown> | undefined;
  error: BotError | null;
  logs: string[];
  cpuMs: number;
}
export interface BotRunner {
  readonly loadError: BotError | null;
  readonly cpuUsedMs: number;
  tick(state: BotState): TickResult;
  dispose(): void;
  readonly disposed: boolean;
}
export interface CreateBotOptions {
  source: string;
  seed: number;
  side: Side;
  prelude?: string;
  limits?: Partial<SandboxLimits>;
}
export interface Sandbox {
  createBot(opts: CreateBotOptions): Promise<BotRunner>;
}

function resolveLimits(overrides?: Partial<SandboxLimits>): SandboxLimits {
  const limits = { ...DEFAULT_LIMITS, ...overrides };
  for (const [key, n] of Object.entries(limits)) {
    const valid = key.endsWith('Ms') ? Number.isFinite(n) && n > 0
      : Number.isSafeInteger(n) && n >= (key.endsWith('Bytes') ? 1 : 0) && n <= 0x7fffffff;
    if (!valid) throw new RangeError(`无效的沙盒限制 ${key}`);
  }
  if (limits.wasmPages < INITIAL_WASM_PAGES || limits.wasmPages > MAX_WASM_PAGES) {
    throw new RangeError(`wasmPages 必须在 ${INITIAL_WASM_PAGES} 到 ${MAX_WASM_PAGES} 之间`);
  }
  return limits;
}

const labels: Record<BotErrorKind, string> = {
  compile: '脚本加载失败', runtime: '脚本运行出错', timeout: '脚本执行超时',
  memory: '脚本内存超限', output: '脚本输出无效', dead: '运行器已不可用',
};

function botError(kind: BotErrorKind, detail: string, stack = ''): BotError {
  const location = stack.match(/\bbot\.js:\d+/)?.[0];
  return { kind, message: `${labels[kind]}：${location ? location + ' ' : ''}${detail}`.slice(0, 500) };
}

interface Diagnostic {
  kind: 'output' | 'runtime' | 'memory';
  message: string;
  stack: string;
}

// 只有加固代码生成这种 JSON；宿主不展开脚本抛出的任意对象。
function readDiagnostic(json: string): Diagnostic {
  return JSON.parse(json) as Diagnostic;
}

// Emscripten 的 abort 会抛 WebAssembly.RuntimeError。部分加载器将其包装为普通 Error。
function isWasmFailure(error: unknown): boolean {
  return error instanceof WebAssembly.RuntimeError || /^abort(?:ed)?\b/i.test(
    error instanceof Error ? error.message : String(error),
  );
}

class QuickJSBot implements BotRunner {
  readonly loadError: BotError | null;
  private vm?: { context: QuickJSContext; module: QuickJSWASMModule };
  private deadline: number;
  private interrupted = false;
  private usedMs = 0;

  constructor(module: QuickJSWASMModule, opts: CreateBotOptions, private readonly limits: SandboxLimits) {
    this.deadline = performance.now() + limits.initCpuMs;
    try {
      // module.newContext 创建独占 runtime，context.dispose() 会一并释放它。
      const context = module.newContext();
      this.vm = { context, module };
      context.runtime.setMemoryLimit(limits.memoryBytes);
      context.runtime.setMaxStackSize(limits.stackBytes);
      context.runtime.setInterruptHandler(() => {
        if (performance.now() >= this.deadline) this.interrupted = true;
        return this.interrupted;
      });
      this.loadError = this.load(context, opts);
    } catch (e) {
      if (isWasmFailure(e)) this.vm = undefined;
      this.loadError = botError('compile', String(e));
    }
    if (this.loadError) this.dispose();
  }

  get disposed(): boolean { return !this.vm; }
  get cpuUsedMs(): number { return this.usedMs; }

  get wasmMemoryBytes(): number | undefined {
    return this.vm?.module.getWasmMemory().buffer.byteLength;
  }

  dispose(): void {
    const vm = this.vm;
    this.vm = undefined;
    try {
      vm?.context.dispose();
    } catch (e) {
      // 清理过程中也可能触发 WASM abort，此时只剩下该实例自身的内存等待回收。
      if (!isWasmFailure(e)) throw e;
    }
  }

  private expired(): boolean { return this.interrupted || performance.now() >= this.deadline; }

  private matchTimeError(): BotError {
    return { kind: 'timeout', message: `本局计算时间预算（${this.limits.matchCpuMs / 1000} 秒）已用完` };
  }

  private timeError(loading: boolean, detail = '', stack = ''): BotError {
    const budget = loading ? `加载超时（${this.limits.initCpuMs} ms）` : `超过 ${this.limits.tickCpuMs} ms`;
    return botError(loading ? 'compile' : 'timeout', detail ? budget + ' ' + detail : budget, stack);
  }

  private diagnose(ctx: QuickJSContext, error: QuickJSHandle, loading = false): BotError {
    const timedOut = this.expired();
    const isNull = ctx.eq(error, ctx.null);
    if (!timedOut && (isNull || ctx.eq(error, ctx.undefined))) {
      // QuickJS 分配不出异常对象时也会抛空值。用独立的诊断预算检验当前能否分配。
      this.deadline = performance.now() + this.limits.tickCpuMs;
      using probe = ctx.getProp(ctx.global, '__arenaProbeMemory');
      using allocation = ctx.callFunction(probe, ctx.undefined);
      if (this.expired()) return this.timeError(loading);
      if (allocation.error) {
        const limitMiB = this.limits.wasmPages * WASM_PAGE_BYTES / (1024 * 1024);
        return botError('memory', `内存不足（已达 ${limitMiB} MiB 上限）`);
      }
      return botError(loading ? 'compile' : 'runtime', '脚本抛出了 ' + (isNull ? 'null' : 'undefined'));
    }
    if (timedOut) {
      // 中断后只允许可信诊断函数读取原生数据属性，以保留 bot.js 的原始位置。
      this.interrupted = false;
      this.deadline = performance.now() + this.limits.tickCpuMs;
    }
    using describe = ctx.getProp(ctx.global, '__arenaDescribe');
    using detail = ctx.callFunction(describe, ctx.undefined, error);
    if (detail.error || ctx.typeof(detail.value) !== 'string') {
      if (timedOut || this.expired()) return this.timeError(loading);
      // 内存耗尽时，连原生错误的诊断字符串也可能分配失败。
      return botError('memory', '内存不足，无法读取错误详情');
    }
    const { kind, message, stack } = readDiagnostic(ctx.getString(detail.value));
    if (timedOut || this.expired()) return this.timeError(loading, message, stack);
    return botError(loading && kind !== 'memory' ? 'compile' : kind, message, stack);
  }

  private load(ctx: QuickJSContext, opts: CreateBotOptions): BotError | null {
    const stages = [
      ['harness.js', harness(opts.seed, opts.side, this.limits)],
      ['prelude.js', opts.prelude ?? 'globalThis.api = {};'],
      ['setup.js', `"use strict";
        delete globalThis.__ARENA__;
        Object.defineProperty(globalThis, '__arena_begin', { __proto__: null,
          value: globalThis.__arena_begin, writable: false, configurable: false });
      `],
      ['bot.js', opts.source],
      ['entry.js', 'typeof onTick === "function"'],
    ] as const;
    for (const [filename, source] of stages) {
      if (this.expired()) return this.timeError(true);
      using result = ctx.evalCode(source, filename, { type: 'global' });
      if (result.error) return this.diagnose(ctx, result.error, true);
      if (this.expired()) return this.timeError(true);
      if (filename === 'entry.js' && !ctx.eq(result.value, ctx.true)) {
        return botError('compile', '未定义 onTick 函数');
      }
    }
    return null;
  }

  private takeLogs(ctx: QuickJSContext): string[] {
    // 中断不会执行 guest 的 finally。只给可信的日志收尾单独设限，不再执行用户代码。
    this.interrupted = false;
    this.deadline = performance.now() + this.limits.tickCpuMs;
    using take = ctx.getProp(ctx.global, '__arenaTakeLogs');
    using result = ctx.callFunction(take, ctx.undefined);
    if (result.error) return [];
    return JSON.parse(ctx.getString(result.value)) as string[];
  }

  tick(state: BotState): TickResult {
    const start = performance.now();
    const remaining = this.limits.matchCpuMs - this.usedMs;
    if (remaining <= 0) {
      return { output: undefined, error: this.matchTimeError(), logs: [], cpuMs: 0 };
    }
    const ctx = this.vm?.context;
    if (!ctx) {
      return { output: undefined, error: botError('dead', this.loadError?.message ?? '已销毁'), logs: [], cpuMs: 0 };
    }
    const allowance = Math.min(this.limits.tickCpuMs, remaining);
    this.deadline = start + allowance;
    this.interrupted = false;
    let output: TickResult['output'];
    let error: BotError | null = null;
    let logs: string[] = [];
    try {
      using input = ctx.newString(JSON.stringify(state));
      using invoke = ctx.getProp(ctx.global, '__arenaTick');
      using result = ctx.callFunction(invoke, ctx.undefined, input);
      if (result.error) error = this.diagnose(ctx, result.error);
      else if (this.expired()) error = this.timeError(false);
      else {
        const json = ctx.getString(result.value);
        if (json.startsWith('!')) {
          const { kind, message, stack } = readDiagnostic(json.slice(1));
          error = botError(kind, message, stack);
        } else {
          output = JSON.parse(json) as Record<string, unknown>;
        }
      }
      // 只运行同步入口和日志收尾。Promise（包括动态 import）始终留在该实例的 job 队列中。
      logs = this.takeLogs(ctx);
    } catch (e) {
      if (isWasmFailure(e)) {
        // 模块已经中止，不能再进入它执行日志或析构代码。
        this.vm = undefined;
        error = botError('dead', String(e));
      } else {
        error = botError('runtime', String(e));
      }
    }
    const cpuMs = performance.now() - start;
    this.usedMs += cpuMs;
    // 日志和诊断也计入本回合用时。保留单回合中断的原始位置。
    if (cpuMs >= allowance && error?.kind !== 'dead') {
      if (allowance === remaining) error = this.matchTimeError();
      else if (!error) error = this.timeError(false);
    }
    return { output: error ? undefined : output, error, logs, cpuMs };
  }
}

/** @internal 测试只读取模块实际使用的线性内存大小。 */
export function wasmMemoryBytesForTest(runner: BotRunner): number | undefined {
  return runner instanceof QuickJSBot ? runner.wasmMemoryBytes : undefined;
}

async function createBot(opts: CreateBotOptions): Promise<BotRunner> {
  const limits = resolveLimits(opts.limits);
  const wasmMemory = new WebAssembly.Memory({ initial: INITIAL_WASM_PAGES, maximum: limits.wasmPages });
  const module = await newQuickJSWASMModule(newVariant(RELEASE_SYNC, { wasmMemory }));
  return new QuickJSBot(module, opts, limits);
}

const instance = Promise.resolve<Sandbox>({ createBot });
export function loadSandbox(): Promise<Sandbox> {
  return instance;
}
