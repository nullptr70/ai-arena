import type { MatchResult } from '@arena/engine';
import type { Trial } from '../create/events.ts';

export interface SavedVersion {
  id: string; createdAt: number; tactic: string; explanation: string; code: string;
  trials: (Trial & MatchResult)[]; parentId?: string;
}
export const versionKey = 'arena.versions.v1';
type Store = Pick<Storage, 'getItem' | 'setItem'>;
type Result = { ok: true; versions: SavedVersion[] } | { ok: false; error: string };
const storageError = '浏览器本地存储不可用或空间已满，请检查浏览器设置后重试。';

function valid(v: SavedVersion | null) {
  return v && typeof v.id === 'string' && Number.isFinite(v.createdAt) && typeof v.tactic === 'string' &&
    typeof v.explanation === 'string' && typeof v.code === 'string' && Array.isArray(v.trials) &&
    v.trials.every(t => t && typeof t.opponent === 'string' && [null, 'red', 'blue'].includes(t.winner) && t.record?.replay && t.record?.result);
}
export function listVersions(storage?: Store): Result {
  try {
    const raw = (storage ?? window.localStorage).getItem(versionKey);
    const versions = raw === null ? [] : JSON.parse(raw);
    if (!Array.isArray(versions) || !versions.every(valid)) throw new Error();
    return { ok: true, versions: versions.sort((a, b) => b.createdAt - a.createdAt) };
  } catch { return { ok: false, error: storageError }; }
}
function write(versions: SavedVersion[], storage?: Store): Result {
  try {
    (storage ?? window.localStorage).setItem(versionKey, JSON.stringify(versions));
    return { ok: true, versions: versions.sort((a, b) => b.createdAt - a.createdAt) };
  } catch { return { ok: false, error: storageError }; }
}
export function saveVersion(version: SavedVersion, storage?: Store): Result {
  const current = listVersions(storage);
  if (!current.ok) return current;
  const others = current.versions.filter(v => v.id !== version.id);
  if (others.length >= 30) return { ok: false, error: '已达到 30 个版本，请先到「我的版本」删除旧版本。' };
  return write([version, ...others], storage);
}
export function deleteVersion(id: string, storage?: Store): Result {
  const current = listVersions(storage);
  return current.ok ? write(current.versions.filter(v => v.id !== id), storage) : current;
}
