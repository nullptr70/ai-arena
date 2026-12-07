import { Database } from 'bun:sqlite';
import { createHash } from 'node:crypto';
import type { GenerateEvent } from './generate/pipeline.ts';
import type { TokenUsage } from './llm/types.ts';

export function generateLog(db: Database, dailyLimit: number) {
  if (!Number.isSafeInteger(dailyLimit) || dailyLimit < 0) throw new Error('DAILY_GENERATE_LIMIT 配置无效');
  db.exec(`PRAGMA journal_mode=WAL;
    PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS generate_log (
      id TEXT PRIMARY KEY, created_ms INTEGER NOT NULL, ip_hash TEXT NOT NULL, tactic_length INTEGER NOT NULL,
      success INTEGER, attempts INTEGER NOT NULL DEFAULT 0, input_tokens INTEGER NOT NULL DEFAULT 0,
      cache_hit_tokens INTEGER NOT NULL DEFAULT 0, output_tokens INTEGER NOT NULL DEFAULT 0, reasoning_tokens INTEGER NOT NULL DEFAULT 0
    ); CREATE INDEX IF NOT EXISTS generate_day ON generate_log(created_ms, ip_hash);`);
  const counts = db.query<{ total: number; per_ip: number }, [string, number, number]>(
    'SELECT count(*) AS total, count(CASE WHEN ip_hash = ? THEN 1 END) AS per_ip FROM generate_log WHERE created_ms >= ? AND created_ms < ?');
  const insert = db.query('INSERT INTO generate_log (id,created_ms,ip_hash,tactic_length) VALUES (?,?,?,?)');
  const account = db.query('UPDATE generate_log SET attempts=?, input_tokens=?, cache_hit_tokens=?, output_tokens=?, reasoning_tokens=? WHERE id=?');
  const finish = db.query('UPDATE generate_log SET success=?, attempts=? WHERE id=?');
  const reserve = db.transaction((id: string, ip: string, length: number, now = Date.now()) => {
    const day = 86_400_000, offset = 8 * 3_600_000;
    const start = Math.floor((now + offset) / day) * day - offset;
    const hash = createHash('sha256').update(ip).digest('hex');
    const { total, per_ip } = counts.get(hash, start, start + day)!;
    if (per_ip >= 30) return '今天这个 IP 的 30 次生成机会已用完，请在北京时间零点后再试';
    if (total >= dailyLimit) return '今天全站的生成次数已用完，请在北京时间零点后再试';
    insert.run(id, now, hash, length);
  });
  return {
    reserve: reserve.immediate,
    account(id: string, attempt: number, u: Readonly<TokenUsage>) {
      account.run(attempt, u.inputTokens, u.cacheHitTokens, u.outputTokens, u.reasoningTokens, id);
    },
    finish(id: string, done: Extract<GenerateEvent, { type: 'done' }>) {
      finish.run(Number(done.ok), done.attempts, id);
    },
  };
}
