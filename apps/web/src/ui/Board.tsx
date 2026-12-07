import { useLayoutEffect, useRef, useState } from 'react';
import { MAP_SIZE } from '@arena/engine';
import type { Frame } from '../replay/record.ts';
import type { FrameView } from '../render/vision.ts';
import { draw } from '../render/draw.ts';
import { frameAtProgress } from '../render/anim.ts';
import { useTheme } from './Theme.tsx';

const coordinates = Array.from({ length: MAP_SIZE }, (_, i) => i);
export function Board({
  previous,
  frame,
  before,
  view,
  progress,
}: {
  previous: Frame;
  frame: Frame;
  before: FrameView;
  view: FrameView;
  progress: number;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [pixels, setPixels] = useState(0);
  const { theme, palette } = useTheme();
  useLayoutEffect(() => {
    const el = canvas.current!;
    const measure = () => setPixels(Math.round(el.getBoundingClientRect().width * devicePixelRatio));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    window.addEventListener('resize', measure);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, []);
  useLayoutEffect(() => {
    const ctx = canvas.current?.getContext('2d');
    if (ctx && pixels) {
      const current = frameAtProgress(frame, progress);
      draw(ctx, pixels, theme, palette, previous, current, before, view, progress);
    }
  }, [pixels, theme, palette, previous, frame, before, view, progress]);
  const suffix = view.side === 'all' ? '上帝视角' : theme.names.side[view.side] + '视角';
  return (
    <div className="board-mat">
      <div className="axis top" aria-hidden="true">
        {coordinates.map((n) => (
          <span key={n}>{n}</span>
        ))}
      </div>
      <div className="axis left" aria-hidden="true">
        {coordinates.map((n) => (
          <span key={n}>{n}</span>
        ))}
      </div>
      <canvas
        className="board"
        ref={canvas}
        width={pixels}
        height={pixels}
        role="img"
        aria-label={'对局棋盘，' + suffix + '，第 ' + Math.max(0, frame.tick) + ' 回合'}
      />
    </div>
  );
}
