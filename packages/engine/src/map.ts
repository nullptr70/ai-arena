import { MAP_SIZE, SIDE_UNITS, Terrain } from './types.ts';
import type { MapDef, Pos, TerrainCode } from './types.ts';

const terrainBySymbol = new Map<string, TerrainCode>([
  ['.', Terrain.Empty], ['#', Terrain.Brick], ['X', Terrain.Steel],
  ['~', Terrain.Water], ['*', Terrain.Bush], ['R', Terrain.Base], ['B', Terrain.Base],
  ['1', Terrain.Empty], ['2', Terrain.Empty], ['3', Terrain.Empty], ['4', Terrain.Empty],
]);
const markers = ['R', 'B', '1', '2', '3', '4'] as const;
type Marker = (typeof markers)[number];
const mirrorPairs = [['R', 'B'], ['1', '3'], ['2', '4']] as const;
const neighbors = [{ x: 0, y: -1 }, { x: 0, y: 1 }, { x: -1, y: 0 }, { x: 1, y: 0 }];

export function mirrorPos(p: Pos): Pos {
  return { x: MAP_SIZE - 1 - p.x, y: p.y };
}

function trimLineEnd(line: string): string {
  let end = line.length;
  while (end > 0 && (line[end - 1] === ' ' || line[end - 1] === '\r')) end--;
  return line.slice(0, end);
}

function validId(id: string): boolean {
  for (const ch of id) {
    if (!(ch >= 'a' && ch <= 'z') && !(ch >= '0' && ch <= '9') && ch !== '-') return false;
  }
  return id.length > 0;
}

function readHeader(lines: string[], end: number, errors: string[]) {
  const fields = new Map<string, string>();
  for (let i = 0; i < end; i++) {
    const line = lines[i]!;
    const colon = line.indexOf(':');
    const key = line.slice(0, colon).trim();
    if (colon < 0 || key === '') {
      errors.push(`第 ${i + 1} 行：地图头部须为 key: value 格式`);
      continue;
    }
    const value = line.slice(colon + 1).trim();
    fields.set(key, value);
    if (key === 'id' && !validId(value)) {
      errors.push(`第 ${i + 1} 行：id 必须非空，只能包含小写字母、数字和连字符 -`);
    }
    if (key === 'name' && value === '') errors.push(`第 ${i + 1} 行：缺少地图名称 name`);
  }
  for (const key of ['id', 'name']) {
    if (!fields.has(key)) errors.push(`第 ${end + 1} 行：地图头部缺少 ${key}`);
  }
  return { id: fields.get('id') ?? '', name: fields.get('name') ?? '' };
}

function isMarker(symbol: string): symbol is Marker {
  return markers.some(marker => marker === symbol);
}

function reachableFromBase(terrain: TerrainCode[][], base: Pos): Set<number> {
  // 从敌方基地向外搜索一次，结果供两个出生点共用。基地只作起点，不作通道。
  const visited = new Set<number>();
  const queue = [base];
  for (let head = 0; head < queue.length; head++) {
    const current = queue[head]!;
    for (const offset of neighbors) {
      const x = current.x + offset.x;
      const y = current.y + offset.y;
      const cell = terrain[y]?.[x];
      if (cell !== Terrain.Empty && cell !== Terrain.Bush && cell !== Terrain.Brick) continue;
      const key = y * MAP_SIZE + x;
      if (visited.has(key)) continue;
      visited.add(key);
      queue.push({ x, y });
    }
  }
  return visited;
}

type MapResult = { map: MapDef; errors: [] } | { map?: undefined; errors: string[] };

function readMap(src: string): MapResult {
  const errors: string[] = [];
  const lines = src.split('\n').map(trimLineEnd);
  const separator = lines.indexOf('');
  const headerEnd = separator < 0 ? lines.length : separator;
  const header = readHeader(lines, headerEnd, errors);
  if (separator < 0) errors.push(`第 ${headerEnd + 1} 行：头部与网格之间缺少空行`);

  const firstGridLine = headerEnd + 2;
  const rows = lines.slice(headerEnd + 1);
  while (rows.at(-1) === '') rows.pop();
  if (rows.length < MAP_SIZE) {
    errors.push(`第 ${firstGridLine + rows.length} 行：网格行数应为 ${MAP_SIZE} 行，实际只有 ${rows.length} 行`);
  }

  const terrain: TerrainCode[][] = [];
  const locations: Record<Marker, Pos[]> = { R: [], B: [], '1': [], '2': [], '3': [], '4': [] };
  let gridComplete = rows.length >= MAP_SIZE;
  for (const [y, row] of rows.entries()) {
    const line = firstGridLine + y;
    if (y >= MAP_SIZE) {
      if (row !== '') errors.push(`第 ${line} 行：网格行数超过 ${MAP_SIZE} 行，网格之后只能有空行`);
      continue;
    }
    const symbols = Array.from(row);
    if (symbols.length !== MAP_SIZE) {
      errors.push(`第 ${line} 行：网格行宽须为 ${MAP_SIZE} 个字符，实际有 ${symbols.length} 个`);
      gridComplete = false;
    }
    const cells: TerrainCode[] = [];
    for (const [x, symbol] of symbols.entries()) {
      const cell = terrainBySymbol.get(symbol);
      if (cell === undefined) {
        errors.push(`第 ${line} 行第 ${x + 1} 列：非法字符「${symbol}」`);
        gridComplete = false;
      } else {
        cells[x] = cell;
        if (isMarker(symbol)) locations[symbol].push({ x, y });
      }
    }
    terrain.push(cells);
  }

  for (const symbol of markers) {
    const positions = locations[symbol];
    if (positions.length === 0) errors.push(`网格缺少标记 ${symbol}，必须恰好出现一次`);
    for (const p of positions.slice(1)) {
      errors.push(`第 ${firstGridLine + p.y} 行第 ${p.x + 1} 列：标记 ${symbol} 重复，必须恰好出现一次`);
    }
  }

  for (const [y, row] of terrain.entries()) {
    for (let x = 0; x < MAP_SIZE - 1 - x; x++) {
      const opposite = MAP_SIZE - 1 - x;
      const left = row[x];
      const right = row[opposite];
      if (left !== undefined && right !== undefined && left !== right) {
        errors.push(`第 ${firstGridLine + y} 行：第 ${x + 1} 列与第 ${opposite + 1} 列的地形不镜像对称`);
      }
    }
  }
  for (const [left, right] of mirrorPairs) {
    if (locations[left].length !== 1 || locations[right].length !== 1) continue;
    const expected = mirrorPos(locations[left][0]!);
    const actual = locations[right][0]!;
    if (expected.x !== actual.x || expected.y !== actual.y) {
      errors.push(`第 ${firstGridLine + actual.y} 行第 ${actual.x + 1} 列：标记 ${right} 与 ${left} 的位置不镜像对称`);
    }
  }
  for (const red of locations.R) {
    if (red.x >= mirrorPos(red).x) errors.push(`第 ${firstGridLine + red.y} 行：红方基地 R 必须在左半边（x ≤ 6）`);
  }

  const [red] = locations.R;
  const [blue] = locations.B;
  const [r1] = locations['1'];
  const [r2] = locations['2'];
  const [b1] = locations['3'];
  const [b2] = locations['4'];
  const starts = { r1, r2, b1, b2 };
  if (gridComplete) {
    for (const side of ['red', 'blue'] as const) {
      const enemyBases = side === 'red' ? locations.B : locations.R;
      if (enemyBases.length !== 1) continue;
      const reachable = reachableFromBase(terrain, enemyBases[0]!);
      for (const unit of SIDE_UNITS[side]) {
        const p = starts[unit];
        if (p && !reachable.has(p.y * MAP_SIZE + p.x)) {
          errors.push(`第 ${firstGridLine + p.y} 行：出生点 ${unit} 无法到达敌方基地的相邻格（不连通）`);
        }
      }
    }
  }
  if (errors.length || !red || !blue || !r1 || !r2 || !b1 || !b2) return { errors };
  return { map: { ...header, terrain, bases: { red, blue }, spawns: { r1, r2, b1, b2 } }, errors: [] };
}

export function validateMap(src: string): string[] {
  return readMap(src).errors;
}

export function parseMap(src: string): MapDef {
  const result = readMap(src);
  if (!result.map) throw new Error(result.errors.join('\n'));
  return result.map;
}
