import { useCallback, useEffect, useRef, useState } from 'react';

export function usePlayback(last: number, autoPlay: boolean) {
  const [position, setPosition] = useState(0); // Integers are settled snapshots; fractions are a transition.
  const [playing, setPlaying] = useState(autoPlay && last > 0);
  const [speed, setSpeed] = useState(1);
  const cursor = useRef(0);
  const seek = useCallback(
    (value: number) => {
      setPlaying(false);
      cursor.current = Math.max(0, Math.min(last, value));
      setPosition(cursor.current);
    },
    [last],
  );
  const toggle = useCallback(() => {
    if (!last) return;
    if (cursor.current === last) {
      cursor.current = 0;
      setPosition(0);
    }
    setPlaying((active) => !active);
  }, [last]);
  const step = useCallback(
    (dir: -1 | 1) => {
      seek(dir < 0 ? Math.ceil(cursor.current) - 1 : Math.floor(cursor.current) + 1);
    },
    [seek],
  );
  useEffect(() => {
    if (!playing) return;
    let time = performance.now();
    let id = requestAnimationFrame(advance);
    function advance(now: number) {
      cursor.current = Math.min(last, cursor.current + (Math.max(0, now - time) * speed) / 250);
      time = now;
      setPosition(cursor.current);
      if (cursor.current === last) setPlaying(false);
      else id = requestAnimationFrame(advance);
    }
    return () => cancelAnimationFrame(id);
  }, [playing, speed, last]);
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        e.altKey ||
        e.metaKey ||
        e.ctrlKey ||
        (e.target instanceof HTMLElement &&
          (e.target.isContentEditable ||
            e.target.closest('input, select, textarea') ||
            (e.code === 'Space' && e.target.closest('button,a'))))
      )
        return;
      if (e.code === 'Space') {
        e.preventDefault();
        if (!e.repeat) toggle();
      }
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        step(e.key === 'ArrowLeft' ? -1 : 1);
      }
    }
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [toggle, step]);
  return { position, playing, speed, setSpeed, toggle, step, seek };
}
