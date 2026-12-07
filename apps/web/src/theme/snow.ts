import { BASE_MAX_HP, Terrain, UNIT_MAX_HP } from '@arena/engine';
import type { Side } from '@arena/engine';
import { angle, box, circle, line, neutral, team } from './neutral.ts';
import type { Palette, Theme } from './types.ts';

const dayTeams = { red: '#b3364b', blue: '#214873' };
const nightTeams = { red: '#ffac9e', blue: '#6098da' };
const light: Palette = {
  page: '#edf3f6', panel: '#fcfdff', inset: '#e6eff3', text: '#193344', muted: '#4e6574',
  line: '#c6d5dd', accent: '#216476', accentSoft: '#d9edf0', onAccent: '#ffffff', warning: '#965027',
  ...dayTeams, redPiece: dayTeams.red, bluePiece: dayTeams.blue,
  floor: '#f4f9fc', floorAlt: '#f0f6fa', grid: '#dbe7ed', frame: '#344d61', coordinate: '#e0ebf1',
  brick: '#647c90', mortar: '#64748d', steel: '#3b7492', bevel: '#a6d6ee',
  water: '#579399', ripple: '#ddf6f5', bush: '#28674f', leaf: '#8fc3ac',
  ink: '#415971', shine: '#ffffff', fog: 'rgba(32,57,78,.58)',
};
const dark: Palette = {
  page: '#0e1a26', panel: '#182b3b', inset: '#122333', text: '#edf5f9', muted: '#abc0ce',
  line: '#354b5c', accent: '#91d9dc', accentSoft: '#274952', onAccent: '#112f37', warning: '#ffc18d',
  ...nightTeams, redPiece: nightTeams.red, bluePiece: nightTeams.blue,
  floor: '#132537', floorAlt: '#16293a', grid: '#23394c', frame: '#0c1926', coordinate: '#a7c0d1',
  brick: '#9bb4c6', mortar: '#8da7c5', steel: '#648eae', bevel: '#94c9e6',
  water: '#4e9099', ripple: '#c7eaeb', bush: '#4e9675', leaf: '#aad4be',
  ink: '#6b8198', shine: '#f5faff', fog: 'rgba(4,12,22,.61)',
};

const sideNames = { red: '红队', blue: '蓝队' };
const scripts = new Map([['rusher', '冲锋队'], ['guard', '守堡队'], ['ambusher', '松林伏击队'], ['player', '我的队伍']]);
const shot = (shooter?: string) => shooter ? shooter + ' 的雪球' : '雪球';
type Ctx = CanvasRenderingContext2D;
const mitten = { x: 0.405, y: -0.255 };

function polygon(c: Ctx, fill: string, points: readonly number[], edge?: string, width = 0.045) {
  c.beginPath();
  c.moveTo(points[0]!, points[1]!);
  for (let i = 2; i < points.length; i += 2) c.lineTo(points[i]!, points[i + 1]!);
  c.closePath();
  c.fillStyle = fill;
  c.fill();
  if (edge) {
    c.strokeStyle = edge;
    c.lineWidth = width;
    c.stroke();
  }
}

function pine(c: Ctx, x: number, y: number, scale: number, p: Palette) {
  c.save();
  c.translate(x, y);
  c.scale(scale, scale);
  box(c, -0.045, 0.19, 0.09, 0.16, 0.015, p.ink);
  polygon(c, p.bush, [0, -0.45, 0.2, -0.1, 0.12, -0.1, 0.29, 0.11, 0.18, 0.1,
    0.34, 0.26, -0.34, 0.26, -0.18, 0.08, -0.28, 0.1, -0.12, -0.12, -0.2, -0.1]);
  line(c, p.leaf, 0.038, [-0.12, -0.09, -0.01, -0.16, 0.075, -0.12]);
  line(c, p.leaf, 0.035, [-0.18, 0.1, -0.07, 0.045, 0.015, 0.075]);
  c.restore();
}

function snowBlock(c: Ctx, p: Palette, x: number, y: number, w: number, h: number) {
  box(c, x, y, w, h, 0.052, p.brick);
  box(c, x + 0.038, y + 0.032, w - 0.076, h - 0.1, 0.032, p.shine);
}

function pennant(c: Ctx, color: string, side: Side) {
  const points = side === 'red' ? [0, 0, 0.32, 0.035, 0, 0.18] : [0, 0, 0.32, 0, 0.24, 0.09, 0.32, 0.17, 0, 0.17];
  polygon(c, color, points);
}

function snowflake(c: Ctx, color: string) {
  c.save();
  for (let i = 0; i < 6; i++) {
    line(c, color, 0.078, [0, 0, 0, -0.43]);
    line(c, color, 0.064, [-0.11, -0.22, 0, -0.3, 0.11, -0.22]);
    c.rotate(Math.PI / 3);
  }
  c.restore();
}

function spray(c: Ctx, p: Palette, progress: number) {
  c.globalAlpha *= 1 - progress;
  for (let i = 0; i < 7; i++) {
    const a = i * Math.PI * 2 / 7 + 0.16;
    const r = 0.15 + progress * (i % 2 ? 0.49 : 0.68);
    c.save();
    c.translate(Math.cos(a) * r, Math.sin(a) * r + 0.18 * progress * progress);
    c.scale(0.22, 0.22);
    if (i % 2) {
      c.rotate(a + progress);
      snowflake(c, p.ink);
      c.scale(0.72, 0.72);
      snowflake(c, p.shine);
    } else {
      circle(c, 0, 0, 0.22, p.ink);
      circle(c, 0, -0.03, 0.15, p.shine);
    }
    c.restore();
  }
}

const paint: Theme['paint'] = {
  terrain(c, cell, _size, { code, palette: p, foreground }) {
    if (foreground) {
      if (code === Terrain.Bush) {
        c.globalAlpha *= 0.7;
        pine(c, -0.15, 0.03, 0.95, p);
        pine(c, 0.21, 0.14, 0.72, p);
      }
      return;
    }
    c.fillStyle = (cell.x + cell.y) % 2 ? p.floorAlt : p.floor;
    c.fillRect(-0.5, -0.5, 1, 1);
    c.strokeStyle = p.grid;
    c.lineWidth = 0.015;
    c.strokeRect(-0.493, -0.493, 0.986, 0.986);
    c.lineJoin = 'round';
    if (code === Terrain.Brick) {
      snowBlock(c, p, -0.43, -0.34, 0.52, 0.34);
      snowBlock(c, p, 0.07, -0.34, 0.36, 0.34);
      snowBlock(c, p, -0.43, -0.035, 0.33, 0.38);
      snowBlock(c, p, -0.12, -0.035, 0.55, 0.38);
    } else if (code === Terrain.Steel) {
      const face = [-0.4, -0.27, -0.24, -0.42, 0.29, -0.42, 0.41, -0.27, 0.41, 0.3, 0.26, 0.42, -0.28, 0.42, -0.4, 0.28];
      c.save();
      c.globalAlpha *= 0.72;
      polygon(c, p.bevel, face);
      c.restore();
      c.strokeStyle = p.steel;
      c.lineWidth = 0.062;
      c.stroke();
      polygon(c, p.steel, [-0.39, 0.25, 0.23, 0.25, 0.4, 0.09, 0.4, 0.29, 0.26, 0.41, -0.28, 0.41]);
      line(c, p.shine, 0.06, [-0.29, 0.04, -0.29, -0.22, -0.19, -0.31, 0.19, -0.31]);
      line(c, p.shine, 0.04, [-0.1, 0.14, 0.16, -0.12]);
    } else if (code === Terrain.Water) {
      c.fillStyle = p.water;
      c.fillRect(-0.5, -0.5, 1, 1);
      line(c, p.ripple, 0.032, [-0.5, 0.19, -0.24, 0.12, -0.12, -0.02, 0.12, -0.05, 0.32, -0.31]);
      line(c, p.ripple, 0.024, [-0.12, -0.02, -0.03, 0.16, 0.16, 0.25, 0.2, 0.37]);
    } else if (code === Terrain.Bush) {
      pine(c, 0.13, -0.12, 0.72, p);
      pine(c, -0.15, 0.03, 0.95, p);
      pine(c, 0.21, 0.14, 0.72, p);
    }
  },
  unit(c, _cell, _size, { unit, scale, palette: p }) {
    const color = team(unit.side, p);
    c.scale(scale, scale);
    c.lineCap = 'round';
    c.save();
    c.rotate(angle[unit.dir]);
    const sleeve = [0.08, 0.015, 0.25, -0.085, mitten.x, mitten.y];
    line(c, p.ink, 0.13, sleeve);
    line(c, color, 0.09, sleeve);
    circle(c, mitten.x, mitten.y, 0.074, p.mortar);
    c.restore();
    box(c, -0.175, 0.19, 0.14, 0.105, 0.04, p.ink);
    box(c, 0.03, 0.19, 0.14, 0.105, 0.04, p.ink);
    box(c, -0.21, -0.07, 0.42, 0.34, 0.11, color);
    circle(c, -0.018, -0.155, 0.196, p.ink);
    circle(c, -0.018, -0.15, 0.16, p.shine);
    box(c, -0.215, -0.34, 0.39, 0.14, 0.062, color);
    circle(c, -0.08, -0.37, 0.065, color);
    circle(c, -0.088, -0.155, 0.021, p.frame);
    circle(c, 0.055, -0.155, 0.021, p.frame);
    line(c, color, 0.085, [-0.17, -0.06, 0.12, -0.035, 0.23, 0.055]);
    c.font = 'bold .23px system-ui, sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillStyle = p.panel;
    c.fillText(unit.id.slice(1), 0, 0.135);
    for (let i = 0; i < UNIT_MAX_HP; i++) {
      const x = (i - 1) * 0.13;
      circle(c, x, 0.385, 0.054, p.ink);
      circle(c, x, 0.385, 0.037, i < unit.hp ? color : p.floor);
    }
  },
  base(c, _cell, _size, { side, base, palette: p }) {
    const color = team(side, p);
    c.lineJoin = 'round';
    if (base.hp === 0) {
      snowBlock(c, p, -0.45, 0.04, 0.33, 0.23);
      snowBlock(c, p, -0.14, -0.04, 0.39, 0.27);
      snowBlock(c, p, 0.19, 0.11, 0.25, 0.18);
      c.save();
      c.translate(-0.09, -0.17);
      c.rotate(0.95);
      line(c, p.mortar, 0.045, [0, -0.03, 0, 0.31]);
      pennant(c, color, side);
      c.restore();
    } else {
      c.save();
      c.translate(-0.12, -0.48);
      line(c, p.mortar, 0.054, [0, 0, 0, 0.38]);
      pennant(c, color, side);
      c.restore();
      polygon(c, p.shine, [-0.41, 0.29, -0.41, -0.19, -0.24, -0.19, -0.24, -0.08,
        -0.1, -0.08, -0.1, -0.2, 0.08, -0.2, 0.08, -0.08, 0.23, -0.08, 0.23, -0.19, 0.41, -0.19, 0.41, 0.29], p.mortar, 0.066);
      line(c, p.brick, 0.028, [-0.38, 0.06, 0.38, 0.06]);
      for (const x of [-0.25, 0.23]) line(c, p.brick, 0.028, [x, 0.06, x, 0.26]);
      box(c, -0.082, 0.11, 0.164, 0.2, 0.068, p.mortar);
      if (base.hp < BASE_MAX_HP) line(c, p.ink, 0.041, [0.27, -0.13, 0.19, 0, 0.25, 0.06, 0.18, 0.18]);
      if (base.hp <= 2) line(c, p.ink, 0.045, [-0.35, -0.14, -0.28, 0.02, -0.33, 0.09, -0.23, 0.23]);
    }
    box(c, -0.45, 0.34, 0.9, 0.12, 0.03, p.mortar);
    for (let i = 0; i < BASE_MAX_HP; i++)
      box(c, -0.42 + i * 0.17, 0.365, 0.15, 0.067, 0.014, i < base.hp ? color : p.floor);
  },
  bullet(c, _cell, size, { palette: p }) {
    c.save();
    c.shadowColor = p.frame;
    c.shadowOffsetY = size * 0.055;
    c.shadowBlur = size * 0.07;
    circle(c, 0, 0, 0.165, p.ink);
    c.restore();
    circle(c, 0, -0.006, 0.117, p.shine);
    line(c, p.bevel, 0.026, [0.015, 0.072, 0.058, 0.054, 0.077, 0.012]);
  },
  fog: neutral.paint.fog,
  effects: {
    muzzle(c, _cell, _size, { progress, dir, side, palette: p }) {
      c.rotate(angle[dir!]);
      c.translate(mitten.x, mitten.y);
      c.rotate(-1.55 + 2.15 * progress);
      const reach = 0.22 * Math.sin(Math.PI * progress);
      c.lineCap = 'round';
      line(c, p.ink, 0.145, [0, 0, reach, 0]);
      line(c, team(side!, p), 0.105, [0, 0, reach, 0]);
      circle(c, reach, 0, 0.074, p.mortar);
    },
    hit(c, _cell, _size, { progress, baseHit, palette: p }) {
      if (baseHit?.hp === 0) {
        // A fallen parapet drops onto the rubble already present in the snapshot.
        c.save();
        c.globalAlpha *= 1 - progress;
        c.translate(0.1 * progress, -0.15 + 0.38 * progress * progress);
        c.rotate(progress * 0.65);
        snowBlock(c, p, -0.34, -0.16, 0.32, 0.24);
        snowBlock(c, p, 0.01, -0.2, 0.33, 0.26);
        c.restore();
      }
      spray(c, p, progress);
    },
    shards(c, _cell, _size, { progress, palette: p }) {
      c.globalAlpha *= 1 - progress;
      for (let i = 0; i < 6; i++) {
        const a = i * Math.PI / 3 + 0.24;
        const distance = 0.15 + 0.59 * progress;
        c.save();
        c.translate(Math.cos(a) * distance, Math.sin(a) * distance + 0.26 * progress * progress);
        c.rotate(a + progress);
        snowBlock(c, p, -0.11, -0.08, 0.22, 0.175);
        c.restore();
      }
    },
    death(c, _cell, _size, { progress, side, palette: p }) {
      c.globalAlpha *= 1 - progress;
      c.translate(0.19 * progress, -0.44 * Math.sin(Math.PI * progress));
      c.rotate(0.8 * progress);
      box(c, -0.2, -0.33, 0.38, 0.14, 0.06, team(side!, p));
      circle(c, -0.07, -0.36, 0.06, team(side!, p));
    },
    respawn(c, _cell, _size, { progress, side, palette: p }) {
      c.globalAlpha *= 1 - progress;
      c.strokeStyle = team(side!, p);
      c.lineWidth = 0.055;
      c.beginPath();
      c.ellipse(0, 0.18, 0.18 + 0.35 * progress, 0.09 + 0.12 * progress, 0, 0, Math.PI * 2);
      c.stroke();
    },
    clash(c, _cell, _size, { progress, palette: p }) { spray(c, p, progress); },
  },
  icon(c, cell, size, params) {
    const { name, color } = params;
    if (name === 'mark') {
      c.lineCap = 'round';
      snowflake(c, color);
    } else if (name === 'red' || name === 'blue') {
      c.translate(-0.36, -0.37);
      c.scale(2.25, 2.25);
      line(c, color, 0.052, [0, 0, 0, 0.34]);
      pennant(c, color, name);
    } else neutral.paint.icon(c, cell, size, params);
  },
};

export const snow: Theme = {
  id: 'snow',
  names: {
    product: '校园雪仗（暂定名）',
    shortProduct: '校园雪仗',
    defenseHint(tick) {
      return this.scriptLabel('rusher') + ' ' + tick + ' 回合就推倒了你的' + this.base + '。试试在战术里安排一名' + this.unit + '守家，或者等它靠近再反击。';
    },
    replayTitle: '雪仗回放',
    trialTitle: '雪仗试打',
    trialIntro: '选择两队脚本，在本机打一场雪仗并观看回放。',
    tacticPlaceholder: '用一段话描述你的雪仗战术，比如：一个人守雪堡，另一个人躲进松林偷袭……',
    examples: [
      { label: '一攻一守', tactic: '一个队员守在自家雪堡前，另一个绕开对手，去推倒对方雪堡。' },
      { label: '松林伏击', tactic: '两名队员分别躲进附近的松林，等对手进入射线后再扔雪球。' },
      { label: '双人推进', tactic: '两名队员从不同路线向对方雪堡推进，一人开路，另一人掩护。' },
      { label: '守堡反击', tactic: '队员分守雪堡两侧，看见对手靠近就扔雪球，体力低时退回松林。' },
    ],
    unit: '队员', base: '雪堡', bullet: '雪球', side: sideNames,
    terrain: ['雪地', '雪墙', '冰墙', '冰湖', '松林'],
    terrainHints: ['队员可自由通行。', '挡雪球，被砸一次就塌。', '挡雪球，砸不坏。',
      '不能踩，雪球能飞过。', '能藏身，对方贴身 1 格内才看得见。', '耐久 5，被砸 5 次就垮。'],
    unitLabel: (id) => `${sideNames[id[0] === 'r' ? 'red' : 'blue']} ${id.slice(1)} 号`,
    scriptLabel(id, withId) {
      const label = scripts.get(id);
      return label && withId ? `${label}（${id}）` : label ?? id;
    },
    hp: '体力', baseHp: '耐久', kills: '砸出局数', respawnsLeft: '可重新上场', alive: '在场',
    death: '出局', respawn: '重新上场', cooldown: '团雪球', fire: '扔雪球',
    hints: {
      unit: '每队 2 人。',
      hp: '体力 3，被砸中 3 次出局。',
      respawn: '出局 20 回合后回出发点重新上场，每人共 3 条命。',
      fire: '雪球朝队员面向的方向每回合飞 2 格。团雪球需要时间，每 3 回合最多扔 1 个。',
    },
    reason: { base: '推倒雪堡', annihilation: '全员出局', score: '比分', draw: '平局' },
    log: {
      hitUnit: (shooter, target, damage) => `${shot(shooter)}砸中 ${target}（体力 −${damage}）`,
      hitBase: (shooter, side, damage) => `${shot(shooter)}砸中 ${side} 的雪堡（耐久 −${damage}）`,
      breakWall: (shooter) => shot(shooter) + '砸塌了雪墙',
      unitState: (unit, action) => `${unit} ${action}`,
      baseVictory: (winner, opponent) => `${winner} 推倒了 ${opponent} 的雪堡`,
    },
  },
  colors: { light, dark },
  paint,
};
