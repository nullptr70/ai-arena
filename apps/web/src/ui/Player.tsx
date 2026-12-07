import { useMemo, useState } from 'react';
import { MAP_SIZE, MAX_TICKS } from '@arena/engine';
import type { TerrainCode } from '@arena/engine';
import type { Recording } from '../replay/record.ts';
import { resultText } from '../replay/log.ts';
import { usePlayback } from '../replay/usePlayback.ts';
import { frameView } from '../render/vision.ts';
import type { Perspective } from '../render/vision.ts';
import { Board } from './Board.tsx';
import { Symbol } from './Symbol.tsx';
import { MatchPanel } from './MatchPanel.tsx';
import { useTheme } from './Theme.tsx';

export function Player({ record, autoPlay }: { record: Recording; autoPlay: boolean }) {
  const { theme } = useTheme();
  const [side, setSide] = useState<Perspective>('all');
  const last = record.frames.length - 1;
  const { position, playing, speed, setSpeed, seek, toggle, step } = usePlayback(last, autoPlay);
  const index = Math.floor(position);
  const drawing = Math.ceil(position);
  const frame = record.frames[index]!;
  const target = record.frames[drawing]!;
  const previous = record.frames[Math.max(0, drawing - 1)]!;
  const view = useMemo(() => frameView(frame.state, side), [frame, side]);
  const before = useMemo(() => frameView(previous.state, side), [previous, side]);
  const next = useMemo(() => frameView(target.state, side), [target, side]);
  const ended = index === last && frame.state.result;
  const result = ended ? resultText(ended, theme.names) : null;
  let phase = playing ? '播放中' : '已暂停';
  if (!last) phase = '空记录 · 仅有初始局面';
  else if (index === 0) phase = '初始局面';
  else if (index === last) phase = ended ? '终局' : '记录末尾';
  const verified =
    record.verified === null ? '未提供校验值' : record.verified ? '回放校验通过' : '回放校验不一致';
  return (
    <div className="workspace">
      <section className="stage" aria-label="回放播放区">
        <div className="stage-head">
          <div>
            <h2>{record.mapName}</h2>
            <span className="map-id">
              {record.replay.mapId} <span>·</span> {MAP_SIZE} × {MAP_SIZE}
            </span>
          </div>
          <div className="view-switch" aria-label="观察视角">
            {(['all', 'red', 'blue'] as const).map((s) => (
              <button key={s} aria-pressed={side === s} onClick={() => setSide(s)}>
                {s === 'all' ? '上帝视角' : theme.names.side[s] + '视角'}
              </button>
            ))}
          </div>
        </div>
        <div className="board-wrap">
          <Board
            previous={previous}
            frame={target}
            before={before}
            view={next}
            progress={drawing === index ? 1 : position - index}
          />
        </div>
        {result && ended && (
          <div className="result" role="status">
            <strong>{result.winner}</strong>
            <span>
              {result.reason !== result.winner && result.reason + ' · '}结束回合 {ended.tick}
            </span>
          </div>
        )}
        <div className="transport">
          <div className="scrub-label">
            <strong>
              第 {Math.max(0, frame.tick)} / {MAX_TICKS} 回合
            </strong>
            <span>{phase}</span>
          </div>
          <input
            type="range"
            className="timeline"
            aria-label="回放进度"
            min="0"
            max={last}
            value={index}
            disabled={!last}
            onChange={(e) => seek(Number(e.target.value))}
            style={{ '--progress': (last ? (index / last) * 100 : 0) + '%' } as React.CSSProperties}
          />
          <div className="play-row">
            <div className="play-actions">
              <button className="primary play" title="播放或暂停（空格）" onClick={toggle} disabled={!last}>
                <Symbol icon={playing ? 'pause' : 'play'} tone="onAccent" size={15} />
                {playing ? '暂停' : index === last && last ? '重播' : '播放'}
              </button>
              <button
                className="icon-btn"
                aria-label="上一回合"
                title="上一回合（←）"
                disabled={position === 0}
                onClick={() => step(-1)}
              >
                <Symbol icon="prev" />
              </button>
              <button
                className="icon-btn"
                aria-label="下一回合"
                title="下一回合（→）"
                disabled={position === last}
                onClick={() => step(1)}
              >
                <Symbol icon="next" />
              </button>
            </div>
            <div className="speed" aria-label="播放速度">
              {[1, 2, 4, 8].map((s) => (
                <button key={s} onClick={() => setSpeed(s)} aria-pressed={s === speed}>
                  {s}×
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>
      <div className="sidebar">
        <div className="verification">
          <span className={record.verified === false ? 'warning' : record.verified ? 'verified' : ''}>
            {record.verified && <Symbol icon="check" tone="accent" size={15} />} {verified}
          </span>
          <code>{record.hash}</code>
        </div>
        <section className="legend" aria-label="地形图例">
          <h2>地形图例</h2>
          <ul>
            {[...theme.names.terrain, theme.names.base].map((label, i) => (
              <li key={label}>
                <Symbol terrain={i as TerrainCode} size={30} />
                <div>
                  <b>{label}</b>
                  <p>{theme.names.terrainHints[i as TerrainCode]}</p>
                </div>
              </li>
            ))}
          </ul>
        </section>
        <MatchPanel record={record} index={index} side={side} view={view} />
      </div>
    </div>
  );
}
