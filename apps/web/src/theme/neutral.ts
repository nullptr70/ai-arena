import { BASE_MAX_HP, Terrain, UNIT_MAX_HP } from '@arena/engine';
import type { Dir, Side } from '@arena/engine';
import type { Palette, Theme } from './types.ts';

const dark: Palette = {
  page: '#101615',
  panel: '#192120',
  inset: '#121a19',
  text: '#edf3e9',
  muted: '#a2b3a9',
  line: '#394641',
  accent: '#cee89b',
  accentSoft: '#344335',
  onAccent: '#202c1c',
  red: '#ff9a88',
  blue: '#8ec9fb',
  warning: '#f7be81',
  floor: '#283831',
  floorAlt: '#2a3b33',
  grid: '#415249',
  frame: '#1d2a24',
  coordinate: '#a7baae',
  brick: '#aa8564',
  mortar: '#534c3c',
  steel: '#6c7f7d',
  bevel: '#a6b7aa',
  water: '#2d545b',
  ripple: '#77a9a7',
  bush: '#4e6741',
  leaf: '#9db985',
  redPiece: '#ff947e',
  bluePiece: '#88c9fa',
  ink: '#1e302f',
  shine: '#fff9df',
  fog: 'rgba(7,16,19,.62)',
};
const light: Palette = {
  ...dark,
  page: '#eef1e9',
  panel: '#fcfdf8',
  inset: '#e7ece3',
  text: '#203028',
  muted: '#516459',
  line: '#c8d2c5',
  accent: '#375d32',
  accentSoft: '#dfebd1',
  onAccent: '#f8fff0',
  red: '#a03e32',
  blue: '#235f93',
  warning: '#945725',
  floor: '#35493e',
  floorAlt: '#384c41',
  grid: '#516659',
  frame: '#28392f',
  coordinate: '#d1ddce',
};

export const angle: Record<Dir, number> = { right: 0, down: Math.PI / 2, left: Math.PI, up: -Math.PI / 2 };
export const team = (side: Side, p: Palette) => (side === 'red' ? p.redPiece : p.bluePiece);
type Ctx = CanvasRenderingContext2D;

export function line(c: Ctx, color: string, width: number, points: readonly number[]) {
  c.strokeStyle = color;
  c.lineWidth = width;
  c.beginPath();
  c.moveTo(points[0]!, points[1]!);
  for (let i = 2; i < points.length; i += 2) c.lineTo(points[i]!, points[i + 1]!);
  c.stroke();
}
export function circle(c: Ctx, x: number, y: number, radius: number, color: string) {
  c.fillStyle = color;
  c.beginPath();
  c.arc(x, y, radius, 0, Math.PI * 2);
  c.fill();
}
export function box(c: Ctx, x: number, y: number, w: number, h: number, radius: number, color: string) {
  c.fillStyle = color;
  c.beginPath();
  c.roundRect(x, y, w, h, radius);
  c.fill();
}

// All painters receive a tile-centred context scaled to one logical tile.
const paint: Theme['paint'] = {
  terrain(c, cell, _size, { code, palette: p, foreground }) {
    if (foreground) {
      if (code !== Terrain.Bush) return;
      c.globalAlpha *= 0.67;
      for (const [x, y] of [
        [-0.28, -0.1],
        [0.06, 0.24],
        [0.27, -0.16],
      ] as const) {
        line(c, p.leaf, 0.046, [x - 0.11, y + 0.09, x, y - 0.11, x + 0.01, y + 0.08, x + 0.13, y - 0.03]);
      }
      return;
    }
    c.fillStyle = (cell.x + cell.y) % 2 ? p.floorAlt : p.floor;
    c.fillRect(-0.5, -0.5, 1, 1);
    c.strokeStyle = p.grid;
    c.lineWidth = 0.018;
    c.strokeRect(-0.49, -0.49, 0.98, 0.98);
    if (code === Terrain.Brick) {
      box(c, -0.46, -0.43, 0.92, 0.86, 0.055, p.mortar);
      for (const [x, y, w] of [
        [-0.41, -0.37, 0.49],
        [0.13, -0.37, 0.28],
        [-0.41, -0.1, 0.25],
        [-0.11, -0.1, 0.52],
        [-0.41, 0.17, 0.48],
        [0.12, 0.17, 0.29],
      ] as const)
        box(c, x, y, w, 0.21, 0.025, p.brick);
    } else if (code === Terrain.Steel) {
      box(c, -0.43, -0.43, 0.86, 0.86, 0.08, p.ink);
      box(c, -0.37, -0.37, 0.74, 0.71, 0.05, p.steel);
      line(c, p.bevel, 0.035, [-0.27, 0.2, -0.27, -0.24, 0.23, -0.24]);
      line(c, p.ink, 0.04, [-0.12, 0.21, 0.21, -0.12]);
      circle(c, 0.23, 0.2, 0.045, p.ink);
    } else if (code === Terrain.Water) {
      box(c, -0.46, -0.46, 0.92, 0.92, 0.04, p.water);
      for (const y of [-0.19, 0.14]) {
        c.beginPath();
        c.moveTo(-0.39, y);
        c.bezierCurveTo(-0.12, y - 0.2, 0.05, y + 0.2, 0.38, y - 0.04);
        c.strokeStyle = p.ripple;
        c.lineWidth = 0.045;
        c.stroke();
      }
    } else if (code === Terrain.Bush) {
      box(c, -0.46, -0.46, 0.92, 0.92, 0.1, p.bush);
    } else {
      circle(c, 0, 0, 0.021, p.grid);
    }
  },
  unit(c, _cell, _size, { unit, scale, palette: p }) {
    c.scale(scale, scale);
    const color = team(unit.side, p);
    c.save();
    c.rotate(angle[unit.dir]);
    c.beginPath();
    c.moveTo(0.27, -0.12);
    c.lineTo(0.49, 0);
    c.lineTo(0.27, 0.12);
    c.fillStyle = color;
    c.fill();
    c.restore();
    box(c, -0.34, -0.34, 0.68, 0.68, 0.2, p.ink);
    box(c, -0.29, -0.29, 0.58, 0.58, 0.16, color);
    c.fillStyle = p.ink;
    c.font = 'bold .31px ui-monospace, monospace';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(unit.id, 0, 0.015);
    for (let i = 0; i < UNIT_MAX_HP; i++) circle(c, (i - 1) * 0.16, 0.4, 0.055, i < unit.hp ? color : p.grid);
  },
  base(c, _cell, _size, { side, base, palette: p }) {
    const color = team(side, p);
    box(c, -0.46, -0.45, 0.92, 0.87, 0.1, p.ink);
    c.save();
    c.rotate(Math.PI / 4);
    box(c, -0.24, -0.24, 0.48, 0.48, 0.055, color);
    box(c, -0.105, -0.105, 0.21, 0.21, 0.025, p.ink);
    c.restore();
    for (let i = 0; i < BASE_MAX_HP; i++)
      box(c, -0.35 + i * 0.145, 0.32, 0.115, 0.064, 0.02, i < base.hp ? color : p.grid);
  },
  bullet(c, _cell, _size, { bullet, palette: p }) {
    c.rotate(angle[bullet.dir]);
    const color = team(bullet.owner, p);
    c.globalAlpha *= 0.55;
    line(c, color, 0.095, [-0.43, 0, -0.03, 0]);
    c.globalAlpha = 1;
    circle(c, 0, 0, 0.12, color);
    circle(c, 0.015, -0.02, 0.053, p.shine);
  },
  fog(c, _cell, _size, { palette: p }) {
    c.fillStyle = p.fog;
    c.fillRect(-0.5, -0.5, 1, 1);
  },
  effects: {
    muzzle(c, _cell, _size, { dir, progress, palette: p }) {
      c.rotate(angle[dir ?? 'right']);
      c.globalAlpha *= 1 - progress;
      c.beginPath();
      c.moveTo(0.33, -0.08);
      c.lineTo(0.83, 0);
      c.lineTo(0.33, 0.08);
      c.fillStyle = p.shine;
      c.fill();
    },
    hit(c, _cell, _size, { progress, palette: p }) {
      c.globalAlpha *= 1 - progress;
      circle(c, 0, 0, 0.35, p.shine);
    },
    shards(c, _cell, _size, { progress, palette: p }) {
      c.globalAlpha *= 1 - progress;
      for (let i = 0; i < 6; i++) {
        c.save();
        c.rotate((i * Math.PI) / 3 + 0.3);
        c.translate(0.15 + 0.53 * progress, 0);
        c.rotate(progress + i);
        c.fillStyle = p.brick;
        c.fillRect(-0.07, -0.04, 0.15, 0.12);
        c.restore();
      }
    },
    death(c, _cell, _size, { progress, side, palette: p }) {
      c.globalAlpha *= 1 - progress;
      c.strokeStyle = team(side!, p);
      c.lineWidth = 0.11 * (1 - progress) + 0.025;
      c.beginPath();
      c.arc(0, 0, 0.2 + progress * 0.62, 0, Math.PI * 2);
      c.stroke();
    },
    respawn(c, _cell, _size, { progress, side, palette: p }) {
      c.globalAlpha *= 1 - progress;
      c.strokeStyle = team(side!, p);
      c.lineWidth = 0.04;
      c.strokeRect(-0.45 * progress, -0.45 * progress, 0.9 * progress, 0.9 * progress);
    },
    clash(c, _cell, _size, { progress, palette: p }) {
      c.globalAlpha *= 1 - progress;
      for (let i = 0; i < 4; i++) {
        c.rotate(Math.PI / 2);
        line(c, p.shine, 0.055, [0.06, 0, 0.3 + 0.2 * progress, 0]);
      }
    },
  },
  icon(c, _cell, _size, { name, color }) {
    c.lineCap = 'round';
    c.lineJoin = 'round';
    if (name === 'red') {
      box(c, -0.43, -0.43, 0.86, 0.86, 0.12, color);
    } else if (name === 'blue') {
      circle(c, 0, 0, 0.44, color);
    } else if (name === 'mark') {
      for (const [x, y] of [
        [-0.44, -0.44],
        [0.04, -0.44],
        [-0.44, 0.04],
        [0.04, 0.04],
      ] as const) {
        if (x > 0 && y < 0) {
          c.save();
          c.translate(0.23, -0.23);
          c.rotate(Math.PI / 4);
          box(c, -0.15, -0.15, 0.3, 0.3, 0.025, color);
          c.restore();
        } else box(c, x, y, 0.38, 0.38, 0.045, color);
      }
    } else if (name === 'play' || name === 'prev' || name === 'next') {
      if (name === 'prev') c.scale(-1, 1);
      c.fillStyle = color;
      c.beginPath();
      c.moveTo(-0.25, -0.34);
      c.lineTo(0.27, 0);
      c.lineTo(-0.25, 0.34);
      c.fill();
      if (name !== 'play') line(c, color, 0.095, [0.32, -0.31, 0.32, 0.31]);
    } else if (name === 'pause') {
      for (const x of [-0.22, 0.08]) box(c, x, -0.32, 0.14, 0.64, 0.025, color);
    } else if (name === 'check') {
      line(c, color, 0.11, [-0.35, 0, -0.11, 0.24, 0.37, -0.25]);
    } else if (name === 'file') {
      line(
        c,
        color,
        0.075,
        [-0.37, 0.31, -0.37, -0.33, -0.06, -0.33, 0.06, -0.18, 0.36, -0.18, 0.36, 0.31, -0.37, 0.31],
      );
    } else if (name === 'trial') {
      line(
        c,
        color,
        0.08,
        [
          -0.13, -0.36, 0.17, -0.36, 0.11, -0.36, 0.11, -0.09, 0.35, 0.28, 0.29, 0.34, -0.28, 0.34, -0.34,
          0.28, -0.1, -0.09, -0.1, -0.36,
        ],
      );
      line(c, color, 0.06, [-0.17, 0.13, 0.18, 0.13]);
    } else {
      line(c, color, 0.08, [-0.36, -0.27, 0.36, -0.27, 0.36, 0.27, -0.36, 0.27, -0.36, -0.27]);
      line(c, color, 0.07, [-0.1, -0.13, 0.13, 0, -0.1, 0.13, -0.1, -0.13]);
    }
  },
};

export const neutral: Theme = {
  id: 'neutral',
  names: {
    product: '格间',
    shortProduct: '格间',
    defenseHint(tick) {
      return this.scriptLabel('rusher') + ' 在第 ' + tick + ' 回合摧毁了你的' + this.base + '。可以安排一个' + this.unit + '留守，或等对方靠近后再反击。';
    },
    replayTitle: '对局回放',
    trialTitle: '浏览器试打',
    trialIntro: '选择双方脚本，在本机打一局并播放回放。',
    tacticPlaceholder: '用一段话描述你的战术，比如：一个单位防守基地，另一个进入草丛伏击……',
    examples: [
      { label: '一攻一守', tactic: '一个单位守在基地前，另一个绕开敌人攻击敌方基地。' },
      { label: '草丛伏击', tactic: '两个单位分别进入草丛埋伏，有敌人进入射线后开火。' },
      { label: '双路推进', tactic: '两个单位分两路推进，一个开路，另一个掩护。' },
      { label: '防守反击', tactic: '两个单位分守基地两侧，敌人进入射线后开火。' },
    ],
    unit: '单位',
    base: '基地',
    bullet: '子弹',
    side: { red: '红方', blue: '蓝方' },
    terrain: ['空地', '砖墙', '钢墙', '水面', '草丛'],
    terrainHints: ['单位可自由通行。', '挡子弹，被击中一次就摧毁。', '挡子弹，无法摧毁。',
      '单位不能通行，子弹可穿过。', '单位可隐蔽，敌方在 1 格内可见。', '血量 5，降至 0 时摧毁。'],
    unitLabel: (id) => id,
    scriptLabel: (id) => id,
    hp: '血量',
    baseHp: '血量',
    kills: '击杀',
    respawnsLeft: '剩余复活',
    alive: '存活',
    death: '阵亡',
    respawn: '复活',
    cooldown: '冷却',
    fire: '发射子弹',
    hints: {
      unit: '每方 2 个单位。',
      hp: '血量 3，受到 3 点伤害后阵亡。',
      respawn: '阵亡 20 回合后在出生点复活，每个单位可复活 2 次。',
      fire: '子弹每回合飞 2 格，每 3 回合最多发射一次。',
    },
    reason: { base: '基地被摧毁', annihilation: '一方单位全灭', score: '比分领先', draw: '双方比分持平' },
    log: {
      hitUnit: (shooter, target, damage) => `${shooter ?? '子弹'} 击中 ${target}（−${damage}）`,
      hitBase: (shooter, side, damage) => `${shooter ?? '子弹'} 击中${side}基地（−${damage}）`,
      breakWall: (shooter) => (shooter ?? '子弹') + ' 击碎砖墙',
      unitState: (unit, action) => `单位 ${unit} ${action}`,
    },
  },
  colors: { dark, light },
  paint,
};
