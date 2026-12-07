import { STDLIB_SOURCE } from '@arena/sandbox';
import type { Sandbox } from '@arena/sandbox';

export function parseReply(text: string) {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const fences = lines.flatMap((line, index) => /^\s*`{3,}/.test(line) ? [index] : []);
  const [start, end] = fences;
  if (fences.length !== 2 || start === undefined || end === undefined ||
      !/^\s*`{3}(js|javascript)\s*$/i.test(lines[start]!) || !/^\s*`{3}\s*$/.test(lines[end]!)) {
    throw new Error('回复必须包含且只包含一个 js 代码块');
  }
  const code = lines.slice(start + 1, end).join('\n').trim();
  if (!code) throw new Error('脚本不能为空');
  const outside = [...lines.slice(0, start), ...lines.slice(end + 1)].join('\n').trim();
  const explanation = outside.match(/^【说明】\s*([\s\S]+)$/)?.[1]?.trim();
  if (!explanation || explanation.includes('【说明】') || [...explanation].length > 200) {
    throw new Error('请提供一段以【说明】开头、200 字以内的雪仗说明');
  }
  return { code, explanation };
}

export async function checkScript(code: string, sandbox: Sandbox) {
  if ([...code].length > 5000) return '脚本超过 5000 字符，请精简代码';
  if (/\bMath\s*\.\s*random\b/.test(code)) return 'Math.random 已禁用，请使用 api.random()';
  if (/\bDate\b/.test(code)) return 'Date 已禁用，请用 state.tick 判断回合';
  const runner = await sandbox.createBot({ source: code, side: 'red', seed: 1, prelude: STDLIB_SOURCE });
  try { return runner.loadError?.message; } finally { runner.dispose(); }
}
