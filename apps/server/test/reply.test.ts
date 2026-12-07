import { expect, test } from 'bun:test';
import { parseReply, checkScript } from '../src/generate/reply.ts';
import { deps, format, idle } from './helpers.ts';

for (const [name, text] of [
  ['正常格式', format(idle)],
  ['javascript 标记', format(idle).replace('```js', '```javascript')],
  ['说明在前', ['【说明】队员守在雪堡前。', '```js', idle, '```'].join('\r\n')],
] as const) test(name, () => expect(parseReply(text)).toEqual({ code: idle, explanation: '队员守在雪堡前。' }));

test('缺少代码块', () => expect(() => parseReply('【说明】守堡')).toThrow('代码块'));
test('多个代码块', () => expect(() => parseReply(format(idle) + '\n```python\nx\n```')).toThrow('代码块'));
test('缺失或超长说明', () => {
  for (const suffix of ['', '【说明】', '【说明】' + '雪'.repeat(201)]) {
    expect(() => parseReply(['```js', idle, '```', suffix].join('\n'))).toThrow('说明');
  }
});
test('静态检查给出超长、禁用写法和缺少入口的提示', async () => {
  for (const [code, hint] of [['雪'.repeat(5001), '5000'], ['Math.random()', 'api.random'], ['new Date()', 'state.tick'], ['var x=1', 'onTick']] as const) {
    expect(await checkScript(code, deps.sandbox)).toContain(hint);
  }
});
