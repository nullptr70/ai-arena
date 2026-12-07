import type { Dir, GameEvent, MatchResult, UnitId } from '@arena/engine';
import type { Names } from '../theme/types.ts';
import { seesActor } from '../render/vision.ts';
import type { FrameView } from '../render/vision.ts';

const dirName: Record<Dir, string> = { up: '上', down: '下', left: '左', right: '右' };
export function resultText(result: MatchResult, names: Names) {
  const reason = {
    base: names.base + '被摧毁',
    annihilation: '一方' + names.unit + '全灭',
    score: '比分领先',
    draw: '双方比分持平',
  };
  return {
    winner: result.winner ? names.side[result.winner] + '获胜' : '平局',
    reason: reason[result.reason],
  };
}
export function eventText(
  e: GameEvent,
  names: Names,
  shooters: ReadonlyMap<number, UnitId>,
  view?: FrameView,
): string {
  const actor = 'bullet' in e ? (seesActor(shooters.get(e.bullet), view) ?? names.bullet) : names.bullet;
  switch (e.type) {
    case 'move':
      return e.unit + ' 移至 (' + e.to.x + ', ' + e.to.y + ')';
    case 'turn':
      return e.unit + ' 转向' + dirName[e.dir];
    case 'fire':
      return e.unit + ' 发射' + names.bullet;
    case 'hitUnit':
      return actor + ' 击中 ' + e.unit + '（−' + e.damage + '）';
    case 'hitBase':
      return actor + ' 击中' + names.side[e.side] + names.base + '（−' + e.damage + '）';
    case 'hitWall':
      return e.destroyed ? actor + ' 击碎' + names.terrain[1] : names.terrain[2] + '挡住' + names.bullet;
    case 'bulletOut':
      return names.bullet + '飞出地图';
    case 'bulletClash':
      return e.bullets.length + ' 颗' + names.bullet + '相撞';
    case 'death':
      return names.unit + ' ' + e.unit + ' 阵亡';
    case 'respawn':
      return names.unit + ' ' + e.unit + ' 复活';
    case 'end': {
      const result = resultText(e.result, names);
      return result.winner + ' · ' + result.reason;
    }
  }
}
