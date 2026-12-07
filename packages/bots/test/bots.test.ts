import { afterEach, expect, test } from 'bun:test';
import { BOT_SOURCES } from '@arena/bots';
import { buildBotState, createGame, getMap, MAX_TICKS, Terrain } from '../../engine/src/index.ts';
import type { BotState, Side } from '../../engine/src/index.ts';
import { loadSandbox, STDLIB_SOURCE } from '../../sandbox/src/index.ts';
import type { BotRunner } from '../../sandbox/src/index.ts';
import { runMatch } from '../../../tools/cli/src/runner.ts';

const names = ['rusher', 'guard'] as const;
const arena = getMap('arena-01');

const runners: BotRunner[] = [];
async function script(name: string, side: Side = 'red') {
  const runner = await (await loadSandbox()).createBot({
    source: BOT_SOURCES[name]!, seed: 1, side, prelude: STDLIB_SOURCE,
  });
  runners.push(runner);
  expect(runner.loadError).toBeNull();
  return (view: BotState) => {
    const turn = runner.tick(view);
    expect(turn.error).toBeNull();
    return turn.output!;
  };
}
afterEach(() => { for (const runner of runners.splice(0)) runner.dispose(); });

for (const name of names) {
  test(`${name} 导出的源码与手写文件一致，并满足脚本限制`, async () => {
    const source = BOT_SOURCES[name]!;
    expect(source).toBe(await Bun.file(new URL(`../src/${name}.js`, import.meta.url)).text());
    expect(source.length).toBeLessThanOrEqual(2500);
    expect(source).not.toMatch(/Math\.random|Date|eval|Function\s*\(|require|import|export|globalThis|left|right/);
  });

  test(`${name} 只给存活单位下令，优先进攻射线内的敌人`, async () => {
    const view = buildBotState(createGame(arena), 'red');
    const [first, second] = view.myUnits;
    first!.alive = false;
    first!.hp = 0;
    Object.assign(second!, { x: 6, y: 3, dir: 'down' });
    view.visibleEnemies = [{ ...second!, id: 'b1', x: 6, y: 6 }];
    view.map[4]![6] = Terrain.Water;
    view.map[5]![6] = Terrain.Bush;
    const act = await script(name);
    const before = JSON.stringify(view);
    expect(act(view)).toStrictEqual({ r2: 'fire' });
    expect(JSON.stringify(view)).toBe(before);
    for (const wall of [Terrain.Brick, Terrain.Steel, Terrain.Base]) {
      view.map[4]![6] = wall;
      const output = act(view);
      expect(Object.getPrototypeOf(output)).toBe(Object.prototype);
      expect(output).toStrictEqual({ r2: 'right' });
    }
  });
}

test('莽夫按较远的轴移动，卡住两回合后换方向，砖墙前先转向再开火', async () => {
  const act = await script('rusher');
  const view = buildBotState(createGame(arena), 'red');
  const first = view.myUnits[0]!;
  expect(act(view).r1).toBe('right');
  view.tick++;
  expect(act(view).r1).toBe('right');
  view.tick++;
  expect(act(view).r1).toBe('down');
  first.x = 3;
  first.dir = 'up';
  expect(act(view).r1).toBe('right');
  first.dir = 'right';
  expect(act(view).r1).toBe('fire');
  Object.assign(first, { x: 13, y: 2 });
  expect(act(view).r1).toBe('down');
});

test('守方首个单位返回固定岗位并面向来敌，第二个单位继续进攻', async () => {
  for (const side of ['red', 'blue'] as const) {
    const view = buildBotState(createGame(arena), side);
    const [first, second] = view.myUnits;
    const act = await script('guard', side);
    const forward = side === 'red' ? 'right' : 'left';
    const output = act(view);
    expect(output[first!.id]).toBe('down');
    expect(output[second!.id]).toBe(forward);
    first!.y = view.myBase.y;
    first!.dir = 'up';
    expect(act(view)[first!.id]).toBe(forward);
    first!.dir = forward;
    expect(act(view)[first!.id]).toBe('stay');
    view.visibleEnemies = [{ ...first!, id: side === 'red' ? 'b1' : 'r1', y: first!.y - 1 }];
    expect(act(view)[first!.id]).toBe('up');
    first!.dir = 'up';
    expect(act(view)[first!.id]).toBe('fire');
  }
});

test('四种搭配分别运行 seed 1–10，均在回合上限内结束且没有脚本错误', async () => {
  for (const red of names) {
    for (const blue of names) {
      const wins = { red: 0, blue: 0, draw: 0 };
      const reasons = { base: 0, annihilation: 0, score: 0, draw: 0 };
      for (let seed = 1; seed <= 10; seed++) {
        const record = await runMatch({ mapId: arena.id, seed, red, blue });
        expect(record.errors).toEqual({ red: 0, blue: 0 });
        expect(record.result.tick).toBeGreaterThanOrEqual(0);
        expect(record.result.tick).toBeLessThan(MAX_TICKS);
        expect(record.replay.actions.length).toBe((record.result.tick + 1) * 4);
        wins[record.result.winner ?? 'draw']++;
        reasons[record.result.reason]++;
      }
      console.log(`${red} / ${blue}：红胜 ${wins.red}，蓝胜 ${wins.blue}，平局 ${wins.draw}；base ${reasons.base}，annihilation ${reasons.annihilation}，score ${reasons.score}，draw ${reasons.draw}`);
    }
  }
}, 30_000);
