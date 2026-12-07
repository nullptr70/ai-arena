import { useMemo, useState } from 'react';
import { prepareRecord } from '../replay/record.ts';
import { Player } from '../ui/Player.tsx';
import { useTheme } from '../ui/Theme.tsx';
import { needsDefenseHint, outcome } from './events.ts';
import type { Trial } from './events.ts';

export function CodeBlock({ code }: { code: string }) {
  const [message, setMessage] = useState('');
  async function copy() {
    try { await navigator.clipboard.writeText(code); setMessage('已复制'); }
    catch { setMessage('请选中代码并手动复制。'); }
  }
  return <details className="code-fold"><summary>查看代码</summary><div className="code-tools">
    <span role="status">{message}</span><button onClick={copy}>复制代码</button></div><pre tabIndex={0}><code>{code}</code></pre></details>;
}

export function TrialResults({ trials }: { trials: Trial[] }) {
  const { theme } = useTheme();
  const [open, setOpen] = useState<string>();
  const selected = trials.find(t => t.opponent === open);
  const baseLoss = trials.find(t => needsDefenseHint(t.opponent, t.record.result));
  const replay = useMemo(() => selected && prepareRecord(selected.record), [selected]);
  return <section className="trial-results"><h2>试打结果</h2>
    <table><thead><tr><th>对手</th><th>结果</th><th>结束回合</th><th aria-label="回放" /></tr></thead>
    <tbody>{trials.map(({ opponent, record: { result } }) => <tr key={opponent}>
      <th scope="row">{theme.names.scriptLabel(opponent)}</th><td><b className={'outcome ' + (result.winner ?? 'draw')}>{outcome(result.winner)}</b></td>
      <td>{result.tick}</td><td><button aria-expanded={open === opponent} aria-label={theme.names.scriptLabel(opponent) + ' · 看回放'} onClick={() => setOpen(open === opponent ? undefined : opponent)}>{open === opponent ? '收起回放' : '看回放'}</button></td>
    </tr>)}</tbody></table>
    {baseLoss && <p className="defense-hint" role="note">{theme.names.defenseHint(baseLoss.record.result.tick)}</p>}
    {replay && <div className="inline-replay">{replay.ok ? <Player key={open} record={replay.record} autoPlay /> : <p role="alert">{replay.error}</p>}</div>}
  </section>;
}
