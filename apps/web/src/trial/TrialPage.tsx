import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { BOT_SOURCES } from '@arena/bots';
import type { TrialRecord, TrialReply } from './worker.ts';
import { useTheme } from '../ui/Theme.tsx';
import { Symbol } from '../ui/Symbol.tsx';

export function TrialStats({ record }: { record: TrialRecord }) {
  const { theme } = useTheme();
  return (
    <section className="trial-stats" aria-label="试打统计">
      <div>
        <h2>试打统计</h2>
        <small>整局耗时</small> <b>{record.elapsedMs.toFixed(1)} ms</b>
      </div>
      {(['red', 'blue'] as const).map((side) => (
        <div key={side} className={side}>
          <strong>{theme.names.side[side]}</strong>
          <span>脚本错误 {record.errors[side]} 次</span>
          <span>
            CPU 平均 {(record.cpuMs[side].total / (record.result.tick + 1)).toFixed(3)} ms · 最大{' '}
            {record.cpuMs[side].max.toFixed(3)} ms
          </span>
        </div>
      ))}
    </section>
  );
}

export function TrialPage({ onFinish }: { onFinish: (record: TrialRecord) => void }) {
  const { theme } = useTheme();
  const [red, setRed] = useState('rusher'),
    [blue, setBlue] = useState('guard');
  const [seed, setSeed] = useState('1'),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const active = useRef<Worker | null>(null);
  useEffect(() => () => active.current?.terminate(), []);
  function start(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const n = Number(seed);
    if (!seed.trim() || !Number.isInteger(n) || n < 0 || n > 0xffffffff) {
      setError('种子必须是 0 到 4294967295 之间的整数。');
      return;
    }
    setError('');
    setBusy(true);
    function stop() {
      active.current?.terminate();
      active.current = null;
      setBusy(false);
    }
    try {
      const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
      active.current = worker;
      worker.onmessage = (event: MessageEvent<TrialReply>) => {
        stop();
        if (event.data.ok) onFinish(event.data.record);
        else setError('试打失败：' + event.data.error);
      };
      worker.onerror = (e) => {
        stop();
        setError('试打运行器加载失败：' + e.message);
      };
      worker.postMessage({ red, blue, seed: n });
    } catch (e) {
      stop();
      setError('试打无法启动：' + (e instanceof Error ? e.message : String(e)));
    }
  }
  return (
    <div className="trial">
      <div className="page-head">
        <div>
          <h1>{theme.names.trialTitle}</h1>
          <p>{theme.names.trialIntro}</p>
        </div>
      </div>
      <form onSubmit={start} aria-busy={busy}>
        <div className="trial-match">
          {(['red', 'blue'] as const).map((side) => (
            <label key={side} className={side}>
              <span className="team-name">
                <Symbol icon={side} tone={side} size={11} />
                {theme.names.side[side]}脚本
              </span>
              <select
                value={side === 'red' ? red : blue}
                disabled={busy}
                onChange={(e) => (side === 'red' ? setRed : setBlue)(e.target.value)}
              >
                {Object.keys(BOT_SOURCES).map((name) => (
                  <option key={name} value={name}>{theme.names.scriptLabel(name, true)}</option>
                ))}
              </select>
            </label>
          ))}
        </div>
        <div className="trial-settings">
          <label>
            对局种子
            <input
              type="number"
              min="0"
              max="4294967295"
              required
              value={seed}
              onChange={(e) => setSeed(e.target.value)}
              disabled={busy}
            />
          </label>
          <button className="primary" disabled={busy}>
            <Symbol icon="play" tone="onAccent" size={16} />
            {busy ? '对局进行中…' : '开打'}
          </button>
        </div>
        {busy && <p role="status">对局进行中…</p>}
        {error && (
          <p role="alert" className="notice error">
            {error}
          </p>
        )}
      </form>
    </div>
  );
}
