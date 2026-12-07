import { expect, test } from 'bun:test';
import { snow } from '../src/theme/snow.ts';

function rgb(hex: string): [number, number, number] {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) throw Error('需要不透明的 sRGB 颜色：' + hex);
  const channel = (start: number) => parseInt(hex.slice(start, start + 2), 16) / 255;
  return [channel(1), channel(3), channel(5)];
}

function luminance(hex: string) {
  const linear = (value: number) => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  const [r, g, b] = rgb(hex);
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

function contrast(a: string, b: string) {
  const x = luminance(a), y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

function hue(hex: string) {
  const [r, g, b] = rgb(hex);
  const max = Math.max(r, g, b);
  const range = max - Math.min(r, g, b);
  if (!range) throw Error('无彩色没有色相：' + hex);
  let sector;
  if (max === r) sector = (g - b) / range;
  else if (max === g) sector = 2 + (b - r) / range;
  else sector = 4 + (r - g) / range;
  return (sector * 60 + 360) % 360;
}

// White masonry and ice use their structural edges; the lake and pines use solid fills.
const features = [
  ['雪墙描边', 'brick'], ['冰墙描边', 'steel'], ['冰湖', 'water'],
  ['松林', 'bush'], ['雪球描边', 'ink'], ['雪堡描边', 'mortar'],
] as const;

test('WCAG 对比度的黑白端点和中灰参考值', () => {
  expect(contrast('#000000', '#ffffff')).toBe(21);
  expect(contrast('#777777', '#ffffff')).toBeCloseTo(4.478, 3);
  expect(contrast('#777777', '#777777')).toBe(1);
});

for (const mode of ['light', 'dark'] as const) {
  test(`雪仗 ${mode} 调色板的地形轮廓、队色与色相差`, () => {
    const p = snow.colors[mode];
    console.log(`${mode}  图形 / 雪地 ${p.floor} / 交替雪地 ${p.floorAlt}`);
    for (const [label, key] of features) {
      const floor = contrast(p[key], p.floor);
      const alternate = contrast(p[key], p.floorAlt);
      console.log(`${label} ${p[key]}  ${floor.toFixed(2)}  ${alternate.toFixed(2)}`);
      expect(Math.min(floor, alternate), label).toBeGreaterThanOrEqual(3);
    }
    const ratio = contrast(p.redPiece, p.bluePiece);
    const arc = Math.abs(hue(p.redPiece) - hue(p.bluePiece));
    const distance = Math.min(arc, 360 - arc);
    console.log(`红队 / 蓝队 ${p.redPiece} / ${p.bluePiece}  ${ratio.toFixed(2)}  色相差 ${distance.toFixed(1)}°`);
    expect(ratio).toBeGreaterThanOrEqual(1.5);
    expect(distance).toBeGreaterThanOrEqual(120);
  });
}
