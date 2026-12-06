import { expect, test } from 'bun:test';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkSource } from './check-engine.ts';

const file = 'packages/engine/src/example.ts';
const root = join(import.meta.dir, '..');

const ruleCases = [
  { rule: 'no-random', hit: 'Math.random();', allowed: '// Math.random()\n/* Math.random() */' },
  { rule: 'no-host-api', hit: 'Date.now();', allowed: 'const label = "Date"; const upDate = 1;' },
  { rule: 'no-float-literal', hit: 'const x = .5;', allowed: 'a.b.c; arr[0].x; 1..toString(); 0xFE; 1_000;' },
  { rule: 'no-float-math', hit: 'Math.sqrt(9);', allowed: 'Math.max(a, b); Math.trunc(i); Math.imul(i, j);' },
  { rule: 'no-pow-operator', hit: 'x **= 2;', allowed: 'const square = x * x;' },
  { rule: 'no-division', hit: 'x /= 2;', allowed: 'x % 2; const url = "https://example.com";' },
  { rule: 'no-parse-float', hit: 'x.toPrecision(3);', allowed: 'parseInt(s, 10);' },
  { rule: 'no-external-import', hit: "import 'node:fs';", allowed: "import { x } from './y.ts';" },
  { rule: 'no-for-in', hit: 'for (const key in object) {}', allowed: 'for (const x of xs) {} "k" in object;' },
];

for (const { rule, hit, allowed } of ruleCases) {
  test(`${rule} 报告原始行号并放行合法写法`, () => {
    expect(checkSource(`/* Math.random()\r\nDate */\r\n${hit}`, file)).toEqual([
      { file, line: 3, rule, message: expect.any(String) },
    ]);
    expect(checkSource(allowed, file)).toEqual([]);
  });
}

test('Math 成员经全局对象或括号访问时，行号指向 Math', () => {
  const code = 'globalThis\n  .Math /* seeded? */\n  .random();\n(Math).floor(3);\ntype R = typeof Math.random;';
  expect(checkSource(code, file).map(({ line, rule }) => [line, rule])).toEqual([
    [2, 'no-random'], [4, 'no-float-math'], [5, 'no-random'],
  ]);
  expect(checkSource('otherMath.random(); Math.max(x, y);', file)).toEqual([]);
});

test('小数或指数写法均违规，进制前缀和成员访问不触发', () => {
  const literals = ['1.5', '0.1', '1e3', '.5', '2E-3', '1.', '1_000.25', '4e+1', '1.e2'];
  const integers = ['1..toString()', '1 .toString()', '(1).toString()', '0xdead', '0b10', '0o10', '12n'];
  const code = [...integers, ...literals].map(value => `void ${value};`).join('\n');
  expect(checkSource(code, file).map(({ line, rule }) => [line, rule])).toEqual(
    literals.map((_, i) => [1 + integers.length + i, 'no-float-literal']),
  );
});

test('剥离注释、转义引号、模板正文，仍检查模板插值中的代码', () => {
  const code = [
    '// import "node:path"; Math.random() / 1.25',
    "/* require('crypto');",
    'Date */',
    String.raw`const text = "escaped \" Math.floor(x) / Date";`,
    'const label = `Math.random() import("lib")',
    'Date ${`more ${',
    '  Math.sqrt(9)',
    '}`} / 2.5`;',
    'queueMicrotask(f);',
  ].join('\n');
  expect(checkSource(code, file).map(({ line, rule }) => [line, rule])).toEqual([
    [7, 'no-float-math'], [9, 'no-host-api'],
  ]);
});

test('禁用除法、除法赋值和正则字面量，仅豁免指定路径', () => {
  const code = 'n / 2;\nn /= 2;\nconst slash = /[/]/g;';
  expect(checkSource(code, 'packages/engine/src/nested/int.ts').map(({ line, rule }) => [line, rule])).toEqual([
    [1, 'no-division'], [2, 'no-division'], [3, 'no-division'],
  ]);
  expect(checkSource(code, 'packages/engine/src/int.ts')).toEqual([]);
  expect(checkSource('Math.random() / 2;', 'packages/engine/src/int.ts').map(v => v.rule)).toEqual(['no-random']);
});

test('检查静态导入、重导出、动态导入和 require 的模块路径', () => {
  const code = [
    'import type { T }',
    '  from "@arena/other";',
    'export { x } from "pkg";',
    'export * from "bun:test";',
    'void import(/* note */ "node:path");',
    'require("/absolute");',
    'type T = import("external").T;',
    'void import(name);',
    'import value = require("external");',
    'void import(`pkg/${name}`);',
    'void import(`../${name}`);',
    'require("./" + name);',
    'export type { Local } from "../local.ts";',
    'const s = "require(\'fake\')";',
    '// import "fake";',
  ].join('\n');
  expect(checkSource(code, file).map(({ line, rule }) => [line, rule])).toEqual(
    [1, 3, 4, 5, 6, 7, 8, 9, 10].map(line => [line, 'no-external-import']),
  );
});

test('同一行保留全部违规', () => {
  expect(checkSource('\nexport const r = Math.random() / 2.5;', file).map(({ line, rule }) => [line, rule])).toEqual([
    [2, 'no-random'], [2, 'no-division'], [2, 'no-float-literal'],
  ]);
});

test('真实引擎源码通过检查', () => {
  const src = 'packages/engine/src';
  const files = Array.from(new Bun.Glob('**/*.ts').scanSync({ cwd: join(root, src), onlyFiles: true, dot: true }));
  expect(files).toContain('index.ts');
  expect(files).toContain('int.ts');
  for (const path of files) {
    const file = `${src}/${path}`;
    expect(checkSource(readFileSync(join(root, file), 'utf8'), file)).toEqual([]);
  }
});

test('CLI 按字典序报告嵌套文件并标出空依赖字段的行号', () => {
  const fixture = mkdtempSync(join(tmpdir(), 'arena-check-'));
  try {
    const engine = join(fixture, 'packages/engine');
    const scripts = join(fixture, 'scripts');
    mkdirSync(join(engine, 'src/nested'), { recursive: true });
    mkdirSync(scripts);
    symlinkSync(join(root, 'node_modules'), join(fixture, 'node_modules'), 'dir');
    copyFileSync(join(import.meta.dir, 'check-engine.ts'), join(scripts, 'check-engine.ts'));
    writeFileSync(join(engine, 'src/z.ts'), 'Date.now();');
    writeFileSync(join(engine, 'src/nested/a.ts'), '\nMath.random();');
    writeFileSync(join(engine, 'src/ignored.js'), 'Math.random();');
    const fields = ['dependencies', 'devDependencies', 'peerDependencies'];
    writeFileSync(join(engine, 'package.json'), JSON.stringify(Object.fromEntries(fields.map(key => [key, {}])), null, 2));

    const result = Bun.spawnSync([process.execPath, 'run', 'scripts/check-engine.ts'], { cwd: fixture });
    expect(result.exitCode).toBe(1);
    expect(result.stderr.toString().trim().split('\n')).toEqual([
      expect.stringMatching(/^packages\/engine\/src\/nested\/a\.ts:2 \[no-random\] .+/),
      expect.stringMatching(/^packages\/engine\/src\/z\.ts:1 \[no-host-api\] .+/),
      ...fields.map((key, i) => expect.stringContaining(`packages/engine/package.json:${i + 2} [no-dependencies] 引擎包禁止声明 ${key}`)),
    ]);
  } finally {
    rmSync(fixture, { recursive: true, force: true });
  }
});
