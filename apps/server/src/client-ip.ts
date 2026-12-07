export function clientIp(peer: string | undefined, forwardedFor: string | null, trustProxy = false): string {
  // Bun 的双栈监听器会以 IPv4 映射形式报告来自 127.0.0.1 的连接。
  const loopback = peer === '127.0.0.1' || peer === '::1' || peer === '::ffff:127.0.0.1';
  if (trustProxy && loopback) {
    const last = forwardedFor?.split(',').map(ip => ip.trim()).filter(Boolean).at(-1);
    if (last) return last;
  }
  return peer ?? 'unknown';
}
