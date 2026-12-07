import { memo, useMemo } from 'react';
import { BASE_MAX_HP, UNIT_MAX_HP } from '@arena/engine';
import type { Side } from '@arena/engine';
import { frameView, seesEvent } from '../render/vision.ts';
import type { FrameView, Perspective } from '../render/vision.ts';
import { eventText } from '../replay/log.ts';
import type { Frame, Recording } from '../replay/record.ts';
import { useTheme } from './Theme.tsx';
import { Symbol } from './Symbol.tsx';

function Team({ side, frame, view, script }: { side: Side; frame: Frame; view: FrameView; script: string }) {
  const { names } = useTheme().theme;
  const { state } = frame;
  const base = state.bases[side];
  return (
    <section className={'team ' + side} aria-label={names.side[side] + '状态'}>
      <div className="team-head">
        <span className="team-name">
          <Symbol icon={side} tone={side} size={11} />
          {names.side[side]}
        </span>
        <b className="script-name">{script}</b>
      </div>
      <div className="team-summary">
        <span>{names.base}血量</span>
        <span className="hp-track" aria-hidden="true">
          {Array.from({ length: BASE_MAX_HP }, (_, i) => (
            <i key={i} className={i < base.hp ? 'full' : ''} />
          ))}
        </span>
        <b>
          {base.hp}
          <small>/{BASE_MAX_HP}</small>
        </b>
        <span className="kills">
          击杀 <b>{state.kills[side]}</b>
        </span>
      </div>
      <table className="roster">
        <thead>
          <tr>
            <th>{names.unit}</th>
            <th>血量</th>
            <th>剩余复活</th>
            <th>状态</th>
          </tr>
        </thead>
        <tbody>
          {state.units
            .filter((u) => u.side === side)
            .map((u) => {
              const known = view.visibleUnits.has(u.id);
              return (
                <tr key={u.id}>
                  <th>{u.id}</th>
                  <td>
                    {known ? (
                      <>
                        {u.hp}
                        <small>/{UNIT_MAX_HP}</small>
                      </>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td>{known ? u.respawnsLeft : '—'}</td>
                  <td>
                    {!known
                      ? '视野外'
                      : u.alive
                        ? '存活'
                        : u.respawnAt < 0
                          ? '已阵亡'
                          : u.respawnAt <= frame.tick
                            ? '待复活'
                            : u.respawnAt - frame.tick + ' 回合后复活'}
                  </td>
                </tr>
              );
            })}
        </tbody>
      </table>
    </section>
  );
}

export const MatchPanel = memo(function MatchPanel({
  record,
  index,
  side,
  view,
}: {
  record: Recording;
  index: number;
  side: Perspective;
  view: FrameView;
}) {
  const { theme } = useTheme();
  const entries = useMemo(() => {
    const rows: { tick: number; text: string; key: string }[] = [];
    for (let i = index; i > 0 && rows.length < 10; i--) {
      const frame = record.frames[i]!;
      if (!frame.events.length) continue;
      const visibility = i === index ? view : frameView(frame.state, side);
      for (let j = frame.events.length - 1; j >= 0 && rows.length < 10; j--) {
        const event = frame.events[j]!;
        if (seesEvent(event, visibility, frame.motion))
          rows.push({
            tick: frame.tick,
            key: i + '-' + j,
            text: eventText(event, theme.names, record.shooters, visibility),
          });
      }
    }
    return rows;
  }, [record, index, side, view, theme]);
  return (
    <aside className="inspector">
      <h2>对局状态</h2>
      <div className="teams">
        {(['red', 'blue'] as const).map((s) => (
          <Team key={s} side={s} script={record[s]} frame={record.frames[index]!} view={view} />
        ))}
      </div>
      <section className="events">
        <h2>事件日志</h2>
        {entries.length ? (
          <ol>
            {entries.map((row) => (
              <li key={row.key}>
                <span>第 {row.tick} 回合</span>
                {row.text}
              </li>
            ))}
          </ol>
        ) : (
          <p className="empty-log">
            {index === 0 ? '播放或单步前进后，在这里查看事件。' : '当前视角暂无可见事件。'}
          </p>
        )}
      </section>
    </aside>
  );
});
