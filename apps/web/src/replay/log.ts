import type { Dir, GameEvent, MatchResult, UnitId } from '@arena/engine';
import type { Names } from '../theme/types.ts';
import { seesActor } from '../render/vision.ts';
import type { FrameView } from '../render/vision.ts';

const dirName: Record<Dir, string> = { up: '上', down: '下', left: '左', right: '右' };
export function resultText(result: MatchResult, names: Names) {
  return {
    winner: result.winner ? names.side[result.winner] + '获胜' : '平局',
    reason: names.reason[result.reason],
  };
}
export function eventText(
  e: GameEvent,
  names: Names,
  shooters: ReadonlyMap<number, UnitId>,
  view?: FrameView,
): string {
  const actor = 'bullet' in e ? seesActor(shooters.get(e.bullet), view) : undefined;
  const shooter = actor && names.unitLabel(actor);
  switch (e.type) {
    case 'move':
      return names.unitLabel(e.unit) + ' 移至 (' + e.to.x + ', ' + e.to.y + ')';
    case 'turn':
      return names.unitLabel(e.unit) + ' 转向' + dirName[e.dir];
    case 'fire':
      return names.unitLabel(e.unit) + ' ' + names.fire;
    case 'hitUnit':
      return names.log.hitUnit(shooter, names.unitLabel(e.unit), e.damage);
    case 'hitBase':
      return names.log.hitBase(shooter, names.side[e.side], e.damage);
    case 'hitWall':
      return e.destroyed ? names.log.breakWall(shooter) : names.terrain[2] + '挡住' + names.bullet;
    case 'bulletOut':
      return names.bullet + '飞出地图';
    case 'bulletClash':
      return e.bullets.length + ' 颗' + names.bullet + '相撞';
    case 'death':
      return names.log.unitState(names.unitLabel(e.unit), names.death);
    case 'respawn':
      return names.log.unitState(names.unitLabel(e.unit), names.respawn);
    case 'end': {
      const { winner, reason } = e.result;
      if (reason === 'base' && winner && names.log.baseVictory)
        return names.log.baseVictory(names.side[winner], names.side[winner === 'red' ? 'blue' : 'red']);
      const result = resultText(e.result, names);
      return result.winner === result.reason ? result.winner : result.winner + ' · ' + result.reason;
    }
  }
}
