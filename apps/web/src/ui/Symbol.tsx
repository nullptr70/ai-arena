import { useLayoutEffect, useRef } from 'react';
import { BASE_MAX_HP, Terrain } from '@arena/engine';
import type { TerrainCode } from '@arena/engine';
import { useTheme } from './Theme.tsx';
import type { IconName, Palette } from '../theme/types.ts';

type Props = { size?: number; tone?: keyof Palette } & (
  | { icon: IconName; terrain?: never }
  | { terrain: TerrainCode; icon?: never }
);
export function Symbol({ icon, terrain, size = 18, tone = 'text' }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const { theme, palette } = useTheme();
  useLayoutEffect(() => {
    const el = canvas.current!;
    el.width = el.height = Math.round(size * devicePixelRatio);
    const ctx = el.getContext('2d')!;
    ctx.setTransform(el.width, 0, 0, el.height, el.width / 2, el.height / 2);
    const cell = { x: 0, y: 0 };
    if (icon) theme.paint.icon(ctx, cell, size, { name: icon, color: palette[tone], palette });
    else if (terrain !== undefined) {
      theme.paint.terrain(ctx, cell, size, { code: terrain, palette });
      if (terrain === Terrain.Bush)
        theme.paint.terrain(ctx, cell, size, { code: terrain, foreground: true, palette });
      if (terrain === Terrain.Base)
        theme.paint.base(ctx, cell, size, { side: 'red', base: { ...cell, hp: BASE_MAX_HP }, palette });
    }
  }, [theme, palette, icon, terrain, size, tone]);
  return <canvas ref={canvas} aria-hidden="true" style={{ width: size, height: size }} />;
}
