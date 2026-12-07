import { expect, test } from 'bun:test';
import { clientIp } from '../src/client-ip.ts';

test('默认及显式关闭代理信任时使用对端 IP', () => {
  expect(clientIp('127.0.0.1', '192.0.2.1')).toBe('127.0.0.1');
  expect(clientIp('::1', '192.0.2.1', false)).toBe('::1');
});

test('两个回环地址均取转发链中最后一个非空值', () => {
  for (const peer of ['127.0.0.1', '::1']) {
    expect(clientIp(peer, '192.0.2.1', true)).toBe('192.0.2.1');
    expect(clientIp(peer, '192.0.2.1, , 2001:db8::2 , ', true)).toBe('2001:db8::2');
  }
});

test('非回环或未知对端不能用请求头改变限流 IP', () => {
  for (const peer of ['192.0.2.1', '127.0.0.2', '::ffff:192.0.2.1', '::ffff:127.0.0.2', undefined]) {
    expect(clientIp(peer, '203.0.113.1', true)).toBe(peer ?? 'unknown');
  }
});

test('Bun 双栈监听器能区分经本机 IPv4 代理转来的两个客户端', async () => {
  const server = Bun.serve({ port: 0, fetch(req, server) {
    return new Response(clientIp(server.requestIP(req)?.address, req.headers.get('X-Forwarded-For'), true));
  } });
  try {
    for (const ip of ['192.0.2.1', '192.0.2.2']) {
      const response = await fetch('http://127.0.0.1:' + server.port, { headers: { 'X-Forwarded-For': ip } });
      expect(await response.text()).toBe(ip);
    }
  } finally {
    await server.stop(true);
  }
});

test('回环对端遇到缺失、空白或只有分隔符的头时使用原地址', () => {
  for (const header of [null, '', '  ', ' , , ']) {
    expect(clientIp('::1', header, true)).toBe('::1');
  }
});
