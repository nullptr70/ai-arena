import { expect, test } from 'bun:test';
import { getMap, listMapIds, MAP_SIZE, MAP_SOURCES, mirrorPos, parseMap, Terrain, validateMap } from '@arena/engine';

const arena = MAP_SOURCES['arena-01']!;

function editCells(...edits: [x: number, y: number, symbol: string][]): string {
  const lines = arena.split('\n');
  const firstRow = lines.indexOf('') + 1;
  for (const [x, y, symbol] of edits) {
    const row = lines[firstRow + y]!;
    lines[firstRow + y] = row.slice(0, x) + symbol + row.slice(x + 1);
  }
  return lines.join('\n');
}

test('arena-01 的元数据、基地、出生点和地形与训练场一致', () => {
  expect(validateMap(arena)).toEqual([]);
  const map = parseMap(arena);
  expect(map.id).toBe('arena-01');
  expect(map.name).toBe('训练场');
  expect(map.bases).toEqual({ red: { x: 0, y: 7 }, blue: { x: 14, y: 7 } });
  expect(map.spawns).toEqual({
    r1: { x: 2, y: 4 }, r2: { x: 2, y: 10 },
    b1: { x: 12, y: 4 }, b2: { x: 12, y: 10 },
  });
  expect(map.terrain).toHaveLength(MAP_SIZE);
  for (const row of map.terrain) expect(row).toHaveLength(MAP_SIZE);
  for (const { x, y } of Object.values(map.bases)) expect(map.terrain[y]?.[x]).toBe(5);
  for (const { x, y } of Object.values(map.spawns)) expect(map.terrain[y]?.[x]).toBe(0);
  expect(map.terrain[7]?.[7]).toBe(Terrain.Steel);
  expect(map.terrain[7]?.[4]).toBe(Terrain.Bush);
  expect(map.terrain[3]?.[2]).toBe(Terrain.Brick);
  expect(map.terrain[2]?.[7]).toBe(Terrain.Water);
});

test('4.1 头部报告缺失字段、非法 id 和缺少分隔空行', () => {
  expect(validateMap(arena.replace('id: arena-01\n', '')).join('\n')).toContain('缺少 id');
  expect(validateMap(arena.replace('name: 训练场\n', '')).join('\n')).toContain('缺少 name');
  expect(validateMap(arena.replace('训练场', '')).join('\n')).toContain('第 2 行');
  for (const id of ['Arena', 'a_b', 'a中', '']) {
    expect(validateMap(arena.replace('arena-01', id))).toEqual([expect.stringContaining('第 1 行：id')]);
  }
  expect(validateMap(arena.replace('name:', 'name')).join('\n')).toContain('key: value');
  expect(validateMap(arena.replace('\n\n', '\n')).join('\n')).toContain('缺少空行');
});

test('4.2 校验网格行数、每行宽度和网格后的内容', () => {
  expect(validateMap(arena.slice(0, arena.lastIndexOf('\n')))).toEqual([expect.stringContaining('15 行')]);
  expect(validateMap(arena.replace('...............', '..............'))).toEqual([
    expect.stringMatching(/第 4 行.*15 个字符/),
  ]);
  expect(validateMap(arena.replace('\n\n', '\n\n\n')).join('\n')).toContain('第 4 行');
  expect(validateMap(arena + '\n\nextra')).toEqual([expect.stringMatching(/第 20 行.*网格之后只能有空行/)]);
});

test('4.3 非法字符按源文本的行列定位', () => {
  for (const symbol of ['?', ' ', '😀']) {
    expect(validateMap(editCells([4, 7, symbol]))).toEqual([expect.stringContaining('第 11 行第 5 列：非法字符')]);
  }
  expect(validateMap(arena + '\t').join('\n')).toContain('非法字符');
});

test('4.4 缺失与重复的标记分别报告', () => {
  const errors = validateMap(editCells([2, 10, '1']));
  expect(errors).toHaveLength(2);
  expect(errors).toContainEqual(expect.stringContaining('缺少标记 2'));
  expect(errors).toContainEqual(expect.stringMatching(/第 14 行第 3 列.*标记 1 重复/));
});

test('4.5 单侧砖墙被改为空地时，报告对应行的地形不对称', () => {
  expect(validateMap(editCells([2, 3, '.']))).toEqual([expect.stringMatching(/第 7 行.*地形.*对称/)]);
});

test('4.5 地形仍对称时，也要分别检查两对出生点的位置', () => {
  const errors = validateMap(editCells([12, 4, '4'], [12, 10, '3']));
  expect(errors).toEqual([
    expect.stringMatching(/第 14 行.*标记 3 与 1.*镜像/),
    expect.stringMatching(/第 8 行.*标记 4 与 2.*镜像/),
  ]);
});

test('4.5 两个基地也必须互为镜像', () => {
  const errors = validateMap(editCells([14, 7, '.'], [13, 7, 'B']));
  expect(errors).toContainEqual(expect.stringMatching(/第 11 行.*标记 B 与 R.*镜像/));
});

test('4.6 将两座基地左右对调后，地形对称但红方基地不在左半边', () => {
  expect(validateMap(editCells([0, 7, 'B'], [14, 7, 'R']))).toEqual([expect.stringContaining('左半边')]);
  expect(validateMap(editCells([0, 7, '.'], [7, 7, 'R'])).join('\n')).toContain('左半边');
});

test('4.7 钢墙封住对称的两个出生点，另外两个仍可到达敌方基地', () => {
  const src = editCells(
    [1, 4, 'X'], [3, 4, 'X'], [2, 3, 'X'], [2, 5, 'X'],
    [11, 4, 'X'], [13, 4, 'X'], [12, 3, 'X'], [12, 5, 'X'],
  );
  expect(validateMap(src)).toEqual([
    expect.stringMatching(/第 8 行.*r1.*不连通/), expect.stringMatching(/第 8 行.*b1.*不连通/),
  ]);
});

test('4.7 基地周围的砖墙可摧毁，替换为水面后四个出生点都不可达', () => {
  const flooded = editCells(
    [0, 6, '~'], [1, 7, '~'], [0, 8, '~'],
    [14, 6, '~'], [13, 7, '~'], [14, 8, '~'],
  );
  expect(validateMap(flooded)).toEqual(['r1', 'r2', 'b1', 'b2'].map(id => expect.stringContaining(`出生点 ${id} 无法到达`)));
});

test('4.7 检查的是敌方基地，能到达己方基地不能通过校验', () => {
  const edits: [number, number, string][] = [];
  for (let y = 0; y < MAP_SIZE; y++) edits.push([7, y, 'X']);
  expect(validateMap(editCells(...edits))).toEqual(
    ['r1', 'r2', 'b1', 'b2'].map(id => expect.stringContaining(`出生点 ${id} 无法到达敌方基地`)),
  );
});

test('parseMap 的异常消息逐行对应 validateMap 的全部错误', () => {
  const src = editCells([2, 10, '1'], [5, 0, '?']).replace('arena-01', 'Arena');
  const errors = validateMap(src);
  expect(errors).toHaveLength(4);
  expect(() => parseMap(src)).toThrow(new Error(errors.join('\n')));
});

test('左右镜像保持 y，连续两次还原原点', () => {
  const p = { x: 2, y: 4 };
  expect(mirrorPos(p)).toEqual({ x: 12, y: 4 });
  expect(mirrorPos(mirrorPos(p))).toEqual(p);
  expect(mirrorPos({ x: 7, y: 0 })).toEqual({ x: 7, y: 0 });
});

test('内置地图按 id 列出，未知 id 抛错，每次取图可独立修改', () => {
  expect(listMapIds()).toEqual(['arena-01']);
  expect(() => getMap('nope')).toThrow(Error);
  expect(() => getMap('constructor')).toThrow(Error);
  const map = getMap('arena-01');
  expect(map).toEqual(parseMap(arena));
  map.terrain[0]![0] = Terrain.Steel;
  expect(getMap('arena-01').terrain[0]?.[0]).toBe(Terrain.Empty);
});

test('接受 CRLF、行尾空格、附加头部和网格后的空行', () => {
  const src = 'author: 示例\n' + arena;
  const padded = src.split('\n').map(line => line + '  ').join('\r\n') + '\r\n  \r\n';
  expect(parseMap(padded)).toEqual(parseMap(arena));
  expect(parseMap(arena.replace('训练场', '练习: 入门')).name).toBe('练习: 入门');
});
