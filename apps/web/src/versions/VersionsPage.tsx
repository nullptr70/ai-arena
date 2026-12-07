import { useEffect, useState } from 'react';
import { score } from '../create/events.ts';
import { CodeBlock, TrialResults } from '../create/TrialResults.tsx';
import { listVersions, deleteVersion, versionKey } from './storage.ts';
import type { SavedVersion } from './storage.ts';

export function VersionsPage({ onEdit }: { onEdit: (v: SavedVersion, versionNumber: number) => void }) {
  const [data, setData] = useState(() => listVersions());
  const [open, setOpen] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    function sync(e: StorageEvent) { if (!e.key || e.key === versionKey) setData(listVersions()); }
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, []);
  function remove(id: string, n: number) {
    if (!window.confirm('确定删除版本 v' + n + ' 及其三局回放吗？')) return;
    const result = deleteVersion(id);
    if (!result.ok) { setError(result.error); return; }
    setError(''); setData(result);
  }
  return <section className="versions-page"><div className="page-head"><div><h1>我的版本</h1><p>保存在此浏览器中，可查看回放或继续修改。</p></div>
    {data.ok && <span className="version-count">{data.versions.length} / 30 个版本</span>}</div>
    {(!data.ok || error) && <p className="notice warning" role="alert">{data.ok ? error : data.error}</p>}
    {data.ok && (!data.versions.length ? <div className="version-empty"><h2>还没有保存的版本</h2><p>生成战术并确认 AI 的说明后，可在这里找到它。</p><a className="primary action-link" href="#/">去写战术</a></div> :
      <ol className="version-list">{data.versions.map((v, i) => {
        const n = data.versions.length - i;
        const chars = [...v.tactic];
        return <li key={v.id}><button className="version-toggle" aria-label={(open === v.id ? '收起' : '展开') + ' v' + n + ' 的详情'} aria-expanded={open === v.id} onClick={() => setOpen(open === v.id ? '' : v.id)}>
          <strong>v{n}</strong><span>{chars.slice(0, 40).join('')}{chars.length > 40 && '…'}</span><b>{score(v.trials)}</b>
          <span className="disclosure-arrow" aria-hidden="true" /></button>
          {open === v.id && <div className="version-detail"><h2>战术说明</h2><p className="saved-explanation">{v.explanation}</p>
            <div className="version-actions"><button className="primary" onClick={() => onEdit(v, n)}>基于此版本修改</button><button onClick={() => remove(v.id, n)}>删除版本</button></div>
            <TrialResults trials={v.trials} /><CodeBlock code={v.code} /></div>}
        </li>;
      })}</ol>)}
  </section>;
}
