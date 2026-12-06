import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';

export interface Violation {
  file: string;
  line: number;
  rule: string;
  message: string;
}

const hostApis = new Set([
  'Date', 'performance', 'process', 'Bun', 'crypto', 'setTimeout', 'setInterval',
  'setImmediate', 'queueMicrotask',
]);
const floatMath = new Set([
  'sqrt', 'cbrt', 'pow', 'exp', 'expm1', 'log', 'log2', 'log10', 'log1p',
  'sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'atan2', 'sinh', 'cosh', 'tanh',
  'hypot', 'round', 'fround', 'floor', 'ceil',
]);
const floatConversions = new Set(['parseFloat', 'toFixed', 'toPrecision']);
const dependencyFields = new Set(['dependencies', 'devDependencies', 'peerDependencies']);

function violation(source: ts.SourceFile, node: ts.Node, rule: string, message: string): Violation {
  const { line } = source.getLineAndCharacterOfPosition(node.getStart(source));
  return { file: source.fileName, line: line + 1, rule, message };
}

function importedModule(node: ts.Node): ts.Node | undefined {
  if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) return node.moduleSpecifier;
  if (ts.isExternalModuleReference(node)) return node.expression;
  if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) return node.argument.literal;
  if (ts.isCallExpression(node)) {
    const callee = node.expression;
    if (callee.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(callee) && callee.text === 'require')) {
      return node.arguments[0];
    }
  }
}

function hasRelativePrefix(path: ts.Node): boolean {
  if (ts.isParenthesizedExpression(path)) return hasRelativePrefix(path.expression);
  if (ts.isBinaryExpression(path) && path.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    return hasRelativePrefix(path.left);
  }
  const prefix = ts.isTemplateExpression(path) ? path.head : path;
  return (ts.isStringLiteralLike(prefix) || ts.isTemplateHead(prefix))
    && (prefix.text.startsWith('./') || prefix.text.startsWith('../'));
}

function isFloatLiteral(node: ts.NumericLiteral, source: ts.SourceFile): boolean {
  const literal = node.getText(source);
  // 解析 1..toString() 时，第一个点属于数字 token，第二个点才是成员运算符。
  if (literal.endsWith('.') && source.text[node.end] === '.') return false;
  if (/^0[xob]/i.test(literal)) return false;
  return /[.e]/i.test(literal);
}

function mathReceiver(node: ts.Node): ts.Identifier | undefined {
  if (ts.isParenthesizedExpression(node)) return mathReceiver(node.expression);
  if (ts.isPropertyAccessExpression(node)) node = node.name;
  if (ts.isQualifiedName(node)) node = node.right;
  if (ts.isIdentifier(node) && node.text === 'Math') return node;
}

/** 检查一段引擎源码，file 为相对仓库根的路径。 */
export function checkSource(code: string, file: string): Violation[] {
  const source = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, false, ts.ScriptKind.TS);
  const violations: Violation[] = [];

  function report(node: ts.Node, rule: string, message: string) {
    violations.push(violation(source, node, rule, message));
  }

  function visit(node: ts.Node) {
    // 先读取导入路径；其余规则只看语法节点，注释和字符串正文不参与匹配。
    const path = importedModule(node);
    if (path && !hasRelativePrefix(path)) {
      report(node, 'no-external-import', '模块路径必须以 ./ 或 ../ 开头');
    }

    if (ts.isIdentifier(node)) {
      if (hostApis.has(node.text)) report(node, 'no-host-api', `禁止使用宿主 API ${node.text}`);
      if (floatConversions.has(node.text)) report(node, 'no-parse-float', `禁止使用 ${node.text}`);
    } else if (ts.isPropertyAccessExpression(node) || ts.isQualifiedName(node)) {
      const [receiver, member] = ts.isQualifiedName(node) ? [node.left, node.right] : [node.expression, node.name];
      const math = mathReceiver(receiver);
      if (math && member.text === 'random') report(math, 'no-random', '禁止使用 Math.random');
      if (math && floatMath.has(member.text)) report(math, 'no-float-math', `禁止使用 Math.${member.text}`);
    } else if (ts.isNumericLiteral(node) && isFloatLiteral(node, source)) {
      report(node, 'no-float-literal', `禁止使用浮点字面量 ${node.getText(source)}`);
    } else if (node.kind === ts.SyntaxKind.AsteriskAsteriskToken
      || node.kind === ts.SyntaxKind.AsteriskAsteriskEqualsToken) {
      report(node, 'no-pow-operator', '禁止使用幂运算符 **');
    } else if (node.kind === ts.SyntaxKind.SlashToken || node.kind === ts.SyntaxKind.SlashEqualsToken
      || ts.isRegularExpressionLiteral(node)) {
      if (file !== 'packages/engine/src/int.ts') report(node, 'no-division', '仅 int.ts 允许使用 /');
    } else if (ts.isForInStatement(node)) {
      report(node, 'no-for-in', '禁止使用 for...in');
    }
    ts.forEachChild(node, visit);
  }

  visit(source);
  return violations;
}

function checkManifest(code: string, file: string): Violation[] {
  const source = ts.parseJsonText(file, code);
  const manifest = source.statements[0]?.expression;
  if (!manifest || !ts.isObjectLiteralExpression(manifest)) throw new Error(`${file} 必须是 JSON 对象`);
  const violations: Violation[] = [];
  for (const property of manifest.properties) {
    if (ts.isPropertyAssignment(property) && ts.isStringLiteral(property.name) && dependencyFields.has(property.name.text)) {
      violations.push(violation(source, property.name, 'no-dependencies', `引擎包禁止声明 ${property.name.text}`));
    }
  }
  return violations;
}

if (import.meta.main) {
  const root = join(import.meta.dir, '..');
  const src = 'packages/engine/src';
  const manifest = 'packages/engine/package.json';
  const paths = new Bun.Glob('**/*.ts').scanSync({ cwd: join(root, src), onlyFiles: true, dot: true });
  const files = Array.from(paths, path => `${src}/${path}`).sort();
  const violations = files.flatMap(file => checkSource(readFileSync(join(root, file), 'utf8'), file));
  violations.push(...checkManifest(readFileSync(join(root, manifest), 'utf8'), manifest));

  for (const { file, line, rule, message } of violations) {
    console.error(`${file}:${line} [${rule}] ${message}`);
  }
  if (violations.length) process.exitCode = 1;
  else console.log(`check-engine: OK (${files.length} files)`);
}
