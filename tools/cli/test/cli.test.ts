import { expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  createGame, getMap, mirrorPos, runReplay, stateHash, Terrain,
} from '@arena/engine';
import type { BulletState, Dir, GameState, UnitView } from '@arena/engine';
import { renderAscii } from '../src/ascii.ts';
import { runMatch } from '../src/runner.ts';
import type { MatchRecord } from '../src/runner.ts';

const match = { mapId: 'arena-01', seed: 1, red: 'rusher', blue: 'guard' };
const root = join(import.meta.dir, '../../..');

function cli(...args: string[]) {
  const proc = Bun.spawnSync([process.execPath, 'run', ...args], { cwd: root, stdout: 'pipe', stderr: 'pipe' });
  return { code: proc.exitCode, stdout: proc.stdout.toString(), stderr: proc.stderr.toString() };
}

test('修改显示帧不会影响对局，实时终局与回放的结果和哈希相同', async () => {
  const record = await runMatch(match, frame => { frame.bases.red.hp = 0; });
  const final = runReplay(record.replay);
  expect(record.finalHash).toBe(stateHash(final));
  expect(final.result).toEqual(record.result);
});

test('脚本每回合抛错时可打完整局，该方全员待机，另一方照常执行', async () => {
  const faulty = { name: 'faulty', source: "function onTick() { throw new Error('x'); }" };
  const other = { name: 'other', source: "function onTick() { return { b2: 'up' }; }" };
  const record = await runMatch({ ...match, red: faulty, blue: other });
  const turns = record.result.tick + 1;
  expect(record.red).toBe(faulty.name);
  expect(record.blue).toBe(other.name);
  expect(record.errors).toEqual({ red: turns, blue: 0 });
  expect(record.replay.actions).toBe('sssu'.repeat(turns));
});

test('双方 memory 各自延续，修改视角只影响本次调用，沙盒提供九个标准库函数', async () => {
  const bot = { name: 'counter', source: `function onTick(state, memory) {
    const n = memory.calls || 0;
    if (n !== state.tick || state.myBase.hp !== 5 || Object.keys(api).length !== 9 || typeof process !== 'undefined') throw new Error('边界异常');
    memory.calls = n + 1;
    state.myBase.hp = -1;
    const u = state.myUnits[0];
    u.hp = 0;
    return { [u.id]: n === 0 ? 'down' : 'stay' };
  }` };
  const record = await runMatch({ ...match, red: bot, blue: bot });
  expect(record.errors).toEqual({ red: 0, blue: 0 });
  expect(record.replay.actions).toBe('dsds' + 'ssss'.repeat(record.result.tick));
});

test('ASCII 显示地形、基地和活单位，单位盖住子弹，阵亡单位不占格', () => {
  const state = createGame(getMap(match.mapId));
  state.bullets = [
    { id: 0, x: 2, y: 4, dir: 'up', owner: 'red' },
    { id: 1, x: 12, y: 10, dir: 'up', owner: 'blue' },
  ];
  Object.assign(state.units[3]!, { alive: false, hp: 0 });
  state.terrain[0]![2] = Terrain.Water;
  state.tick = 13;
  state.kills.red = 1;
  state.bases.blue.hp = 4;
  const lines = renderAscii(state).split('\n');
  expect(lines).toHaveLength(16);
  expect(lines.slice(0, -1).every(row => row.length === 15)).toBe(true);
  expect(lines[0]).toBe('..~............');
  expect(lines[4]).toBe('..1.#.....#.3..');
  expect(lines[7]).toBe('R#..*..X..*..#B');
  expect(lines[10]).toBe('..2.#.....#.o..');
  expect(lines[15]).toBe('tick=13  基地血量 红=5 蓝=4  击杀 红=1 蓝=0');
});

test('CLI 写出对局、按间隔显示画面，校验命令报告动作或结果的改动', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'arena-cli-'));
  try {
    const path = join(dir, 'match.json');
    const played = cli('match', '--red', 'rusher', '--blue', 'rusher', '--every', '100', '--out', path);
    expect(played.code).toBe(0);
    const record: MatchRecord = await Bun.file(path).json();
    const periods = Array.from(played.stdout.matchAll(/^已结算 (\d+) 回合$/gm), m => Number(m[1]));
    expect(periods).toEqual(Array.from({ length: Math.floor(record.result.tick / 100) }, (_, i) => (i + 1) * 100));
    expect(played.stdout).toContain('终局画面\n' + renderAscii(runReplay(record.replay)));
    expect(played.stdout).toContain('finalHash=' + record.finalHash);
    expect(played.stdout).toContain('每回合 CPU 平均/最大（ms）');
    const ok = cli('replay:verify', path);
    expect(ok.code).toBe(0);
    expect(ok.stdout.trim()).toBe('replay OK ' + record.finalHash);

    // 只改最后一回合第一位：移动会改变位置或朝向，后续也没有机会走回原状态。
    const offset = record.replay.actions.length - 4;
    const altered = record.replay.actions.slice(0, offset) + 'u' + record.replay.actions.slice(offset + 1);
    expect(altered).not.toBe(record.replay.actions);
    await Bun.write(path, JSON.stringify({ ...record, replay: { ...record.replay, actions: altered } }));
    const badHash = cli('replay:verify', path);
    expect(badHash.code).toBe(1);
    expect(badHash.stderr).toContain('finalHash 不一致');

    await Bun.write(path, JSON.stringify({ ...record, result: { ...record.result, tick: -1 } }));
    const badResult = cli('replay:verify', path);
    expect(badResult.code).toBe(1);
    expect(badResult.stderr).toContain('result 不一致');

    await Bun.write(path, JSON.stringify({ ...record, replay: { ...record.replay, actions: 's?sX' } }));
    const badReplay = cli('replay:verify', path);
    expect(badReplay.code).toBe(1);
    expect(badReplay.stderr).toContain('非法字符');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('未知脚本或地图输出中文错误并以 2 退出', () => {
  const bot = cli('match', '--red', 'constructor', '--blue', 'guard');
  expect(bot.code).toBe(2);
  expect(bot.stderr).toContain('未知脚本');
  const map = cli('match', '--red', 'guard', '--blue', 'rusher', '--map', 'missing');
  expect(map.code).toBe(2);
  expect(map.stderr).toContain('未知地图');
});

const reflectedDir: Record<Dir, Dir> = { left: 'right', right: 'left', up: 'up', down: 'down' };

function unitFields(u: UnitView) {
  return { x: u.x, y: u.y, dir: u.dir, hp: u.hp, alive: u.alive, cooldown: u.cooldown, respawnsLeft: u.respawnsLeft };
}

function bulletKey(b: Pick<BulletState, 'x' | 'y' | 'dir'>) {
  return `${b.x},${b.y},${b.dir}`;
}

function checkMirror(state: GameState, tick: number) {
  const context = `第 ${tick} 回合`;
  for (const [r, b] of [[0, 2], [1, 3]] as const) {
    const red = state.units[r]!;
    expect(unitFields(state.units[b]!), context).toEqual({
      ...unitFields(red), ...mirrorPos(red), dir: reflectedDir[red.dir],
    });
  }
  expect(state.bases.blue, context).toEqual({ ...mirrorPos(state.bases.red), hp: state.bases.red.hp });
  expect(state.kills.red, context).toBe(state.kills.blue);
  for (const row of state.terrain) expect(row, context).toEqual(row.slice().reverse());
  const red = state.bullets.filter(b => b.owner === 'red');
  const blue = state.bullets.filter(b => b.owner === 'blue');
  // id 按创建顺序全局分配。按位置与方向比较多重集合，保留重复子弹。
  const reflected = red.map(b => bulletKey({ ...mirrorPos(b), dir: reflectedDir[b.dir] }));
  expect(blue.map(bulletKey).sort(), context).toEqual(reflected.sort());
}

test('rusher 对 rusher 每回合左右镜像对称，终局为平局', async () => {
  let turns = 0;
  const record = await runMatch({ ...match, blue: 'rusher' }, state => {
    checkMirror(state, turns);
    turns++;
  });
  expect(turns).toBe(record.result.tick + 1);
  expect(record.result).toEqual({ winner: null, reason: 'draw', tick: turns - 1 });
});
