import type { Side } from '@arena/engine';
import type { SandboxLimits } from './sandbox.ts';

/** 在任何用户代码之前执行。跨 VM 边界的结果、日志和诊断都只使用字符串。 */
export function harness(seed: number, side: Side, limits: SandboxLimits): string {
  return `(() => {
    'use strict';
    const global = globalThis;
    const define = Object.defineProperty;
    const getProto = Object.getPrototypeOf;
    const getDescriptor = Object.getOwnPropertyDescriptor;
    const hasOwn = Object.hasOwn;
    const plain = Object.prototype;
    const isArray = Array.isArray;
    const isError = Error.isError;
    const parse = JSON.parse;
    const stringify = JSON.stringify;
    const string = String;
    const slice = Function.prototype.call.bind(String.prototype.slice);
    const repeatProbeByte = String.prototype.repeat.bind('x');
    const NativeError = Error;
    const errorTypes = [InternalError, SyntaxError, ReferenceError, TypeError, RangeError, Error];
    const errorNames = ['InternalError', 'SyntaxError', 'ReferenceError', 'TypeError', 'RangeError', 'Error'];
    const memory = {};
    const lines = Object.setPrototypeOf([], null);
    let chars = 0;
    let writing = false;

    function lock(target, name, value) {
      define(target, name, { __proto__: null, value, configurable: false, writable: false });
    }
    function disabledDate() { throw new NativeError('Date 已禁用'); }
    lock(disabledDate, 'now', disabledDate);
    lock(global, 'Date', disabledDate);
    lock(Math, 'random', () => { throw new NativeError('Math.random 已禁用，请使用 api.random()'); });
    lock(global, 'memory', memory);
    global.__ARENA__ = ${JSON.stringify({ seed, side })};

    function display(value) {
      if (value !== null && typeof value === 'object') {
        try {
          const json = stringify(value);
          if (typeof json === 'string') return json;
        } catch {}
      }
      try { return string(value); } catch { return '[无法显示]'; }
    }
    function log(...args) {
      const room = ${limits.maxLogChars} - chars;
      if (writing || lines.length >= ${limits.maxLogLines} || room <= 0) return;
      writing = true;
      try {
        let line = '';
        for (let i = 0; i < args.length && line.length < room; i++) {
          if (i) line += ' ';
          if (line.length < room) line += slice(display(args[i]), 0, room - line.length);
        }
        lines[lines.length] = line;
        chars += line.length;
      } finally {
        writing = false;
      }
    }
    lock(global, 'console', Object.freeze({ log, info: log, warn: log, error: log }));

    function clearLogs() {
      lines.length = 0;
      chars = 0;
      writing = false;
    }
    lock(global, '__arenaTakeLogs', () => {
      try { return stringify(lines); } finally { clearLogs(); }
    });

    // 诊断可能发生在中断之后。只读原生错误的数据属性，不调用脚本的 getter 或 toString。
    function textProperty(error, key, limit) {
      const d = getDescriptor(error, key);
      return d && hasOwn(d, 'value') && typeof d.value === 'string' ? slice(d.value, 0, limit) : '';
    }
    function describe(error, kind) {
      let message;
      let stack = '';
      if (isError(error)) {
        const proto = getProto(error);
        let name = 'Error';
        for (let i = 0; i < errorTypes.length; i++) {
          if (proto === errorTypes[i].prototype) { name = errorNames[i]; break; }
        }
        message = textProperty(error, 'message', 500);
        stack = textProperty(error, 'stack', 2048);
        if (name === 'InternalError' && message === 'out of memory') kind = 'memory';
        message = name + ': ' + message;
      } else if (error !== null && (typeof error === 'object' || typeof error === 'function')) {
        message = '脚本抛出了对象';
      } else {
        message = slice(string(error), 0, 500);
      }
      return stringify({ __proto__: null, kind, message, stack });
    }
    lock(global, '__arenaDescribe', error => describe(error, 'runtime'));
    lock(global, '__arenaProbeMemory', () => { repeatProbeByte(64 * 1024); });

    function isPlainObject(value) {
      if (value === null || typeof value !== 'object' || isArray(value)) return false;
      const proto = getProto(value);
      return proto === plain || proto === null;
    }
    lock(global, '__arenaTick', text => {
      clearLogs();
      const state = parse(text);
      global.__arena_begin?.(state);
      const output = onTick(state, memory);
      try {
        if (!isPlainObject(output)) return '!' + describe('返回值必须是普通对象', 'output');
        const json = stringify(output);
        if (typeof json !== 'string' || json[0] !== '{') return '!' + describe('序列化结果必须是对象', 'output');
        if (json.length > ${limits.maxOutputChars}) return '!' + describe('返回值超过 ${limits.maxOutputChars} 字符', 'output');
        return json;
      } catch (error) {
        return '!' + describe(error, 'output');
      }
    });
  })()`;
}
