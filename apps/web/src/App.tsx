import { useEffect, useRef, useState } from 'react';
import type { DragEvent } from 'react';
import { parseRecord, prepareRecord, recordURL } from './replay/record.ts';
import type { Recording } from './replay/record.ts';
import { CreatePage } from './create/CreatePage.tsx';
import { useGeneration } from './create/useGeneration.ts';
import { VersionsPage } from './versions/VersionsPage.tsx';
import { Player } from './ui/Player.tsx';
import { ThemeProvider, useTheme } from './ui/Theme.tsx';
import { Symbol } from './ui/Symbol.tsx';
import { TrialPage, TrialStats } from './trial/TrialPage.tsx';
import type { TrialRecord } from './trial/worker.ts';

const samples = [
  { path: '/samples/demo-1.json', red: 'rusher', blue: 'guard', seed: 1 },
  { path: '/samples/demo-2.json', red: 'guard', blue: 'rusher', seed: 2 },
];
type Source = { path: string } | { file: File } | { trial: TrialRecord };
const initialPath = () => new URLSearchParams(location.search).get('record') ?? samples[0]!.path;
const currentRoute = () => location.hash.slice(1) || (new URLSearchParams(location.search).has('record') ? '/replay' : '/');

function Workspace() {
  const generation = useGeneration();
  const { theme } = useTheme();
  const [route, setRoute] = useState(currentRoute);
  const [source, setSource] = useState<Source>(() => ({ path: initialPath() }));
  const [record, setRecord] = useState<Recording | null>(null);
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [dragging, setDragging] = useState(false);
  const pending = useRef(0);
  const fileInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const update = () => setRoute(currentRoute());
    window.addEventListener('hashchange', update);
    return () => window.removeEventListener('hashchange', update);
  }, []);
  useEffect(() => {
    const titles: Record<string, string> = { '/': '写战术', '/versions': '我的版本', '/trial': theme.names.trialTitle, '/replay': theme.names.replayTitle };
    document.title = (titles[route] ?? '写战术') + ' · ' + theme.names.product;
  }, [route, theme]);
  useEffect(() => {
    if (route !== '/replay') return;
    const controller = new AbortController();
    async function load() {
      setLoading(true);
      setError('');
      setRecord(null);
      try {
        let parsed;
        if ('trial' in source) parsed = prepareRecord(source.trial);
        else {
          let text: string;
          if ('file' in source) text = await source.file.text();
          else {
            const url = recordURL(source.path, location.href);
            const res = await fetch(url, { signal: controller.signal, mode: 'same-origin' });
            if (!res.ok)
              throw new Error('记录加载失败（HTTP ' + res.status + '）。请选择其他示例或本地文件。');
            text = await res.text();
          }
          parsed = parseRecord(text);
        }
        if (controller.signal.aborted) return;
        if (!parsed.ok) setError(parsed.error);
        else {
          setRecord(parsed.record);
          setRevision((n) => n + 1);
        }
      } catch (e) {
        if (!controller.signal.aborted)
          setError('无法打开对局记录。' + (e instanceof Error ? e.message : String(e)));
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [source, route]);
  useEffect(() => {
    if (route !== '/replay') return;
    const prevent = (e: globalThis.DragEvent) => {
      if (e.dataTransfer?.types.includes('Files')) e.preventDefault();
    };
    window.addEventListener('dragover', prevent);
    window.addEventListener('drop', prevent);
    return () => {
      window.removeEventListener('dragover', prevent);
      window.removeEventListener('drop', prevent);
    };
  }, [route]);
  function drop(e: DragEvent) {
    e.preventDefault();
    pending.current = 0;
    setDragging(false);
    const file = e.dataTransfer.files[0];
    if (file) setSource({ file });
  }
  const selected = 'path' in source && samples.some((s) => s.path === source.path) ? source.path : '';
  return (
    <>
      <header className="mast">
        <div className="mast-inner">
          <a className="brand" href="#/" title={theme.names.product} aria-label={theme.names.product + '首页'}>
            <Symbol icon="mark" tone="accent" size={27} />
            <b className="brand-full">{theme.names.product}</b><b className="brand-short">{theme.names.shortProduct}</b>
          </a>
          <nav aria-label="主导航">
            {([['/', '写战术'], ['/versions', '我的版本'], ['/replay', '回放']] as const).map(([path, label]) => (
              <a key={path} href={'#' + path} aria-current={route === path ? 'page' : undefined}>{label}</a>
            ))}
          </nav>
        </div>
      </header>
      <main>
        {route === '/versions' ? <VersionsPage onEdit={(v, versionNumber) => {
          generation.edit({ tactic: v.tactic, previousCode: v.code, parentId: v.id, versionNumber }); location.hash = '/';
        }} /> : route === '/trial' ? (
          <TrialPage
            onFinish={(result) => {
              setSource({ trial: result });
              location.hash = '/replay';
            }}
          />
        ) : route !== '/replay' ? <CreatePage generation={generation} /> : (
          <div
            className="replay-page"
            onDragEnter={(e) => {
              if (e.dataTransfer.types.includes('Files')) {
                e.preventDefault();
                pending.current++;
                setDragging(true);
              }
            }}
            onDragLeave={() => {
              pending.current = Math.max(0, pending.current - 1);
              if (!pending.current) setDragging(false);
            }}
            onDragOver={(e) => e.preventDefault()}
            onDrop={drop}
          >
            <div className="page-head">
              <div>
                <h1>{theme.names.replayTitle}</h1>
                {record && (
                  <p className="match-line">
                    <Symbol icon="red" tone="red" size={11} />
                    <b>{theme.names.scriptLabel(record.red)}</b>
                    <span>对</span>
                    <Symbol icon="blue" tone="blue" size={11} />
                    <b>{theme.names.scriptLabel(record.blue)}</b>
                    <span className="seed">种子 {record.replay.seed}</span>
                  </p>
                )}
              </div>
              <div className="source-tools">
                <label className="sample-picker">
                  <span>对局记录</span>
                  <select
                    aria-label="选择对局记录"
                    value={selected}
                    onChange={(e) => setSource({ path: e.target.value })}
                  >
                    {!selected && (
                      <option value="">
                        {'file' in source ? source.file.name : 'trial' in source ? '本次试打' : '链接记录'}
                      </option>
                    )}
                    {samples.map((s) => (
                      <option key={s.path} value={s.path}>
                        {theme.names.scriptLabel(s.red, true)} 对 {theme.names.scriptLabel(s.blue, true)} · 种子 {s.seed}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  className="open-file"
                  title="打开 JSON 文件，也可拖放到页面"
                  onClick={() => fileInput.current?.click()}
                >
                  <Symbol icon="file" />
                  打开文件
                </button>
                <input
                  ref={fileInput}
                  hidden
                  type="file"
                  accept=".json,application/json"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (file) setSource({ file });
                  }}
                />
              </div>
            </div>
            {dragging && <div className="drop-overlay">松开以载入 JSON 对局记录</div>}
            {loading && (
              <p role="status" className="notice">
                正在读取记录并推演回合…
              </p>
            )}
            {error && (
              <p role="alert" className="notice error">
                {error}
              </p>
            )}
            {record && (
              <>
                <Player key={revision} record={record} autoPlay={'trial' in source} />
                {'trial' in source && <TrialStats record={source.trial} />}
              </>
            )}
          </div>
        )}
      </main>
    </>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <Workspace />
    </ThemeProvider>
  );
}
