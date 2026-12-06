import { Terrain } from '@arena/engine';
import type { GameState, TerrainCode, UnitId } from '@arena/engine';

const tiles: Record<TerrainCode, string> = {
  [Terrain.Empty]: '.', [Terrain.Brick]: '#', [Terrain.Steel]: 'X',
  [Terrain.Water]: '~', [Terrain.Bush]: '*', [Terrain.Base]: 'B', // 红方基地单独标记
};
const units: Record<UnitId, string> = { r1: '1', r2: '2', b1: '3', b2: '4' };

export function renderAscii(state: GameState): string {
  const grid = state.terrain.map(row => row.map(tile => tiles[tile]));
  const { red, blue } = state.bases;
  grid[red.y]![red.x] = 'R';
  for (const bullet of state.bullets) grid[bullet.y]![bullet.x] = 'o';
  for (const unit of state.units) {
    if (unit.alive) grid[unit.y]![unit.x] = units[unit.id];
  }
  const lines = grid.map(row => row.join(''));
  lines.push(`tick=${state.tick}  基地血量 红=${red.hp} 蓝=${blue.hp}  击杀 红=${state.kills.red} 蓝=${state.kills.blue}`);
  return lines.join('\n');
}
