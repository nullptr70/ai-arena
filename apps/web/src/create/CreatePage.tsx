import { useMemo, useRef, useState } from 'react';
import { prepareRecord } from '../replay/record.ts';
import { frameView } from '../render/vision.ts';
import { Board } from '../ui/Board.tsx';
import { Symbol } from '../ui/Symbol.tsx';
import { useTheme } from '../ui/Theme.tsx';
import { saveVersion } from '../versions/storage.ts';
import { opponents } from './events.ts';
import { Timeline } from './Timeline.tsx';
import { CodeBlock, TrialResults } from './TrialResults.tsx';
import type { Generation } from './useGeneration.ts';

function TrainingField() {
  const { theme } = useTheme();
  const preview = useMemo(() => {
    const result = prepareRecord({ replay: { version: 1, mapId: 'arena-01', seed: 1, actions: '' } });
    if (!result.ok) return null;
    const frame = result.record.frames[0]!;
    return { frame, view: frameView(frame.state, 'all'), map: result.record.mapName };
  }, []);
  return <aside className="field-preview" aria-label="试打场地和陪练"><h2>试打场地</h2>
    <div className="field-caption"><strong>{preview?.map}</strong><small>15 × 15</small></div>
    {preview && <Board previous={preview.frame} frame={preview.frame} before={preview.view} view={preview.view} progress={0} />}
    <p className="opponent-list"><span>陪练</span>{opponents.map(id => <b key={id}>{theme.names.scriptLabel(id)}</b>)}</p>
  </aside>;
}

export function CreatePage({ generation: g }: { generation: Generation }) {
  const { theme } = useTheme();
  const textarea = useRef<HTMLTextAreaElement>(null);
  const [saveError, setSaveError] = useState('');
  const busy = g.status !== 'idle';
  const done = g.progress.done;
  const original = g.job?.draft ?? g.draft;
  const count = [...g.draft.tactic].length;
  const revising = g.draft.previousCode !== undefined;
  const mode = !revising ? '全新生成' : '修改模式：将基于' + (g.draft.versionNumber ? ' v' + g.draft.versionNumber + ' ' : '上一版脚本') + '修改';
  function save() {
    if (!done?.ok) return;
    const saved = saveVersion({ id: crypto.randomUUID(), createdAt: Date.now(), tactic: original.tactic,
      explanation: done.explanation, code: done.code, parentId: original.parentId,
      trials: done.trials.map(t => ({ ...t, ...t.record.result })) });
    if (!saved.ok) { setSaveError(saved.error); return; }
    g.reset({ tactic: '' }); location.hash = '/versions';
  }
  function revise(code?: string) {
    setSaveError(''); g.edit({ ...original, previousCode: code ?? original.previousCode, versionNumber: code ? undefined : original.versionNumber });
    requestAnimationFrame(() => textarea.current?.focus());
  }
  return <div className="tactic-page"><div className="page-head"><div><h1>写战术</h1>
    <p>写下你的想法，让 AI 帮你编写脚本，再和三支陪练队试打一轮。</p></div></div>
    {done ? <>
      {done.ok ? <><section className="explanation" aria-labelledby="understanding"><h2 id="understanding">AI 是这样理解你的战术的</h2>
        <p>{done.explanation}</p><div className="decision-buttons"><button className="primary" onClick={save}>对，保存这个版本</button>
        <button onClick={() => revise(done.code)}>不太对，我再改改</button></div>
        {saveError && <p className="warning" role="alert">{saveError} <a href="#/versions">我的版本</a></p>}</section>
        <TrialResults trials={done.trials} /><CodeBlock code={done.code} /></> :
      <section className="failed-result"><h2>AI 这次没写好，换个说法再试试</h2><p>{done.reason}</p>
        {!!done.lastErrors.length && <details><summary>查看错误详情</summary><ul>{done.lastErrors.map((e, i) => <li key={i}>{e}</li>)}</ul></details>}
        {done.lastCode && <CodeBlock code={done.lastCode} />}<button className="primary" onClick={() => revise(done.lastCode)}>修改战术</button></section>}
      {g.job && <details className="history-fold"><summary>查看生成进度</summary><Timeline progress={g.progress} start={g.job.start} /></details>}
    </> : <div className="create-columns"><form className="tactic-form" onSubmit={e => { e.preventDefault(); setSaveError(''); void g.submit(); }}>
      <div className="form-label"><label htmlFor="tactic">你的战术描述</label><small id="word-count">{count} / 1000 字</small></div>
      <textarea id="tactic" ref={textarea} value={g.draft.tactic} disabled={busy} aria-describedby="word-count draft-mode" placeholder={theme.names.tacticPlaceholder}
        onChange={e => g.changeTactic(e.target.value, 'typing')} />
      <div className="draft-mode"><span id="draft-mode">{mode}</span>
        {revising && <button type="button" disabled={busy} onClick={() => { g.changeTactic(g.draft.tactic, 'fresh'); textarea.current?.focus(); }}>改为全新生成</button>}</div>
      {g.notice && <p className="form-message" role="status">{g.notice}</p>}
      <div className="example-label">试试这些战术</div><div className="examples">{theme.names.examples.map(ex =>
        <button type="button" key={ex.label} disabled={busy} onClick={() => { g.changeTactic(ex.tactic, 'fresh'); textarea.current?.focus(); }}>{ex.label}</button>)}</div>
      <div className="submit-row">{!busy ? <button className="primary" disabled={!g.draft.tactic.trim()} type="submit">生成脚本<Symbol icon="next" size={15} tone="onAccent" /></button> :
        <><span>{g.status === 'submitting' ? '正在提交…' : g.status === 'offline' ? '等待重新连接' : '正在生成…'}</span><button type="button" onClick={g.cancel}>取消等待</button></>}
      </div>
      {g.status === 'offline' && <button type="button" onClick={g.reconnect}>重新连接</button>}
    </form>{g.job ? <Timeline progress={g.progress} start={g.job.start} /> : <TrainingField />}</div>}
  </div>;
}
