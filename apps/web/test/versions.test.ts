import { expect, test } from 'bun:test';
import { deleteVersion, listVersions, saveVersion, versionKey } from '../src/versions/storage.ts';
import type { SavedVersion } from '../src/versions/storage.ts';
function mockStorage() {
  const data = new Map<string, string>();
  return { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => { data.set(key, value); } };
}
function version(n: number): SavedVersion { return { id: String(n), createdAt: n, tactic: '守堡', explanation: '原地防守', code: 'function onTick(){}', trials: [] }; }
test('版本增删改查、派生关系及时间倒序', () => {
  const s = mockStorage(), a = version(1), b = { ...version(2), parentId: a.id };
  expect(listVersions(s)).toEqual({ ok: true, versions: [] });
  saveVersion(a, s); saveVersion(b, s); saveVersion({ ...a, tactic: '进攻' }, s);
  expect(listVersions(s)).toEqual({ ok: true, versions: [b, { ...a, tactic: '进攻' }] });
  expect(JSON.parse(s.getItem(versionKey)!)).toHaveLength(2);
  expect(deleteVersion(a.id, s)).toEqual({ ok: true, versions: [b] });
});
test('最多 30 个版本，删除后可继续保存', () => {
  const s = mockStorage();
  for (let i = 0; i < 30; i++) expect(saveVersion(version(i), s).ok).toBe(true);
  expect(saveVersion(version(31), s)).toMatchObject({ ok: false, error: expect.stringContaining('删除') });
  expect(saveVersion(version(12), s).ok).toBe(true);
  deleteVersion('12', s); expect(saveVersion(version(31), s).ok).toBe(true);
});
test('读取、写入和删除遇到异常时可降级，不覆盖损坏数据', () => {
  const fail = () => { throw Error('无法访问'); };
  const s = mockStorage(); s.setItem(versionKey, '{');
  expect(saveVersion(version(1), s).ok).toBe(false); expect(s.getItem(versionKey)).toBe('{');
  expect(listVersions({ getItem: fail, setItem: fail }).ok).toBe(false);
  const full = { getItem: () => '[]', setItem: fail };
  expect(saveVersion(version(1), full).ok).toBe(false); expect(deleteVersion('1', full).ok).toBe(false);
});
