import { useEffect, useState } from 'react';
import { Symbol } from '../ui/Symbol.tsx';
import { useTheme } from '../ui/Theme.tsx';
import { opponents, outcome } from './events.ts';
import type { Progress, Step } from './events.ts';

export function Timeline({ progress, start }: { progress: Progress; start: number }) {
  const { theme } = useTheme();
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (progress.done) return;
    const id = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(id);
  }, [progress.done]);
  const seconds = (ms: number) => Math.max(0, Math.floor(ms / 1000)) + ' 秒';
  const latest = progress.steps.at(-1);
  const rows: (Step & { pending?: boolean })[] = [...progress.steps];
  if (!progress.done) {
    const attempt = Math.max(1, latest?.attempt ?? 1);
    const expected = [{ kind: 'llm' }, { kind: 'check' }, ...opponents.map(opponent => ({ kind: 'trial', opponent }))] as const;
    for (const step of expected) {
      const opponent = 'opponent' in step ? step.opponent : undefined;
      if (!rows.some(s => s.attempt === attempt && s.kind === step.kind && s.opponent === opponent)) {
        rows.push({ kind: step.kind as Step['kind'], opponent, start: 0, attempt, id: -rows.length - 1, pending: true });
      }
    }
  }
  function label(step: Step) {
    if (step.kind === 'trial') return '对阵' + theme.names.scriptLabel(step.opponent ?? '');
    if (step.kind === 'repair') return '修复第 ' + (step.attempt - 1) + ' 次';
    return { queue: '排队中', llm: 'AI 正在写脚本', check: '检查脚本' }[step.kind];
  }
  return <section className="progress-panel"><header><h2>生成进度</h2><small>已用 {seconds((progress.done ? progress.events.at(-1)!.at : now) - start)}</small></header>
    <ol>{rows.map(step => {
      const active = !step.pending && step.end === undefined;
      return <li key={step.id} className={step.pending ? 'pending' : active ? 'current' : 'finished'} aria-current={active ? 'step' : undefined}>
        <span className="step-marker">{!active && !step.pending && <Symbol icon="check" tone="accent" size={14} />}</span>
        <span>{label(step)}{step.kind === 'llm' && active && <small className="wait-hint">
          {now - step.start > 90_000 ? '比平时慢一些，请再等等' : '通常需要 30–60 秒'}
        </small>}</span>{step.result && <b>{outcome(step.result.winner)}</b>}
        {!step.pending && <small>{seconds((step.end ?? now) - step.start)}</small>}
      </li>;
    })}</ol></section>;
}
