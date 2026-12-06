import type { GameState } from './state.ts';
import { UNIT_ORDER } from './types.ts';

/** 按字段顺序生成 JSON 元组，将其 UTF-16LE 字节（无 BOM）输入 32 位 FNV-1a。 */
export function stateHash(state: GameState): string {
  const { red, blue } = state.bases;
  const { result } = state;
  const text = JSON.stringify([
    state.mapId,
    state.tick,
    state.terrain,
    UNIT_ORDER.map(id => [state.spawns[id].x, state.spawns[id].y]),
    state.units.map(u => [u.id, u.side, u.x, u.y, u.dir, u.hp, u.cooldown, u.alive, u.respawnsLeft, u.respawnAt]),
    state.bullets.map(b => [b.id, b.x, b.y, b.dir, b.owner]),
    state.nextBulletId,
    [[red.x, red.y, red.hp], [blue.x, blue.y, blue.hp]],
    [state.kills.red, state.kills.blue],
    result === null ? null : [result.winner, result.reason, result.tick],
  ]);

  let hash = 0x811c9dc5;
  const prime = 0x01000193;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    hash = Math.imul(hash ^ (code & 0xff), prime);
    hash = Math.imul(hash ^ (code >>> 8), prime);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}
