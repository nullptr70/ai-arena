(() => {
  'use strict';

  // 地图四周留一圈不可通行格，上下左右的相邻格都能直接用偏移量访问。
  const size = 15;
  const stride = size + 2;
  const cells = stride * stride;
  const tiles = new Uint8Array(cells);
  const costs = new Uint8Array(cells);
  const occupied = new Uint8Array(cells);
  const offsets = [-stride, stride, 1, -1];
  const directions = ['up', 'down', 'right', 'left'];
  const fields = new Map();
  let state;

  function cell(x, y) { return (y + 1) * stride + x + 1; }
  function inside(p) { return p.x >= 0 && p.x < size && p.y >= 0 && p.y < size; }

  function begin(view) {
    state = view;
    const forward = view.enemyBase.x > view.myBase.x ? 1 : -1;
    offsets[2] = forward;
    offsets[3] = -forward;
    directions[2] = forward > 0 ? 'right' : 'left';
    directions[3] = forward > 0 ? 'left' : 'right';
    fields.clear();
    occupied.fill(0);
    for (let y = 0; y < size; y++) {
      for (let x = 0, at = cell(0, y); x < size; x++, at++) {
        const tile = view.map[y][x];
        tiles[at] = tile;
        costs[at] = tile === 1 ? 4 : tile === 0 || tile === 4 ? 1 : 0;
      }
    }
    for (const group of [view.myUnits, view.visibleEnemies]) {
      for (const unit of group) {
        if (unit.alive) {
          const at = cell(unit.x, unit.y);
          occupied[at] = 1;
          costs[at] = 0;
        }
      }
    }
  }

  function invalid(fn, parameter, expected, value) {
    let received;
    try { received = JSON.stringify(value); } catch {}
    if (received === undefined) {
      try { received = String(value); } catch { received = '<无法显示>'; }
    }
    throw new TypeError(`api.${fn} 的 ${parameter} 需要 ${expected}，收到 ${received}`);
  }

  function position(fn, parameter, value) {
    if (!value || typeof value !== 'object' || Array.isArray(value) ||
        !Number.isInteger(value.x) || !Number.isInteger(value.y)) {
      invalid(fn, parameter, '{x, y}', value);
    }
  }

  function distance(a, b) {
    return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
  }

  function dist(a, b) {
    position('dist', 'a', a);
    position('dist', 'b', b);
    return distance(a, b);
  }

  // 整数权重只有 1 和 4，以累计代价分桶实现反向 Dijkstra。
  // 距离包含进入本格的代价。所有前驱进入本格的代价相同，按桶首次发现即为最短。
  // 回溯时选距离最小的邻格即可，被单位占据的起点自身无需入队。
  const unreachable = 65535;
  function distanceField(target) {
    const cached = fields.get(target);
    if (cached) return cached;
    const field = new Uint16Array(cells).fill(unreachable);
    const buckets = [];
    function add(at, score) {
      field[at] = score;
      (buckets[score] ??= []).push(at);
    }
    if (costs[target]) {
      add(target, costs[target]);
    } else {
      for (const offset of offsets) {
        const at = target + offset;
        if (costs[at]) add(at, costs[at]);
      }
    }
    for (let score = 1; score < buckets.length; score++) {
      const bucket = buckets[score];
      if (!bucket) continue;
      for (let i = 0; i < bucket.length; i++) {
        const at = bucket[i];
        for (let d = 0; d < 4; d++) {
          const next = at + offsets[d];
          const cost = costs[next];
          if (cost && field[next] === unreachable) add(next, score + cost);
        }
      }
    }
    fields.set(target, field);
    return field;
  }

  function route(from, to) {
    if (from.x === to.x && from.y === to.y) return [];
    if (!inside(from)) return null;
    if (to.x < -1 || to.x > size || to.y < -1 || to.y > size) return null;
    const target = cell(to.x, to.y);
    let at = cell(from.x, from.y);
    if (tiles[at] !== 0 && tiles[at] !== 1 && tiles[at] !== 4) return null;
    if (!costs[target] && distance(from, to) === 1) return [];
    const field = distanceField(target);
    const steps = [];
    while (field[at] !== costs[at]) {
      let best = unreachable;
      let direction = -1;
      for (let d = 0; d < 4; d++) {
        const score = field[at + offsets[d]];
        if (score < best) {
          best = score;
          direction = d;
        }
      }
      if (direction < 0) return null;
      steps.push(directions[direction]);
      at += offsets[direction];
    }
    return steps;
  }

  function path(from, to) {
    if (to == null) return null;
    position('path', 'from', from);
    position('path', 'to', to);
    return route(from, to);
  }

  function aim(unit, direction) {
    if (unit.dir !== direction) return direction;
    return unit.cooldown === 0 ? 'fire' : 'stay';
  }

  function moveToward(unit, target) {
    if (target == null) return 'stay';
    position('moveToward', 'unit', unit);
    position('moveToward', 'target', target);
    const first = route(unit, target)?.[0];
    if (!first) return 'stay';
    const next = cell(unit.x, unit.y) + offsets[directions.indexOf(first)];
    return tiles[next] === 1 ? aim(unit, first) : first;
  }

  function clearRay(from, target, unitsBlock) {
    if (!inside(from) || !inside(target)) return null;
    let step, dir;
    if (from.y === target.y && from.x !== target.x) {
      step = from.x < target.x ? 1 : -1;
      dir = step > 0 ? 'right' : 'left';
    } else if (from.x === target.x && from.y !== target.y) {
      step = from.y < target.y ? stride : -stride;
      dir = step > 0 ? 'down' : 'up';
    } else return null;
    const end = cell(target.x, target.y);
    for (let at = cell(from.x, from.y) + step; at !== end; at += step) {
      const tile = tiles[at];
      if (tile === 1 || tile === 2 || tile === 5 || (unitsBlock && occupied[at])) return null;
    }
    return dir;
  }

  function shot(fn, unit, target) {
    if (target == null) return null;
    position(fn, 'unit', unit);
    position(fn, 'target', target);
    return clearRay(unit, target, true);
  }

  function canHit(unit, target) { return shot('canHit', unit, target) !== null; }

  function aimAt(unit, target) {
    const dir = shot('aimAt', unit, target);
    return dir === null ? null : aim(unit, dir);
  }

  function nearest(from, list) {
    position('nearest', 'from', from);
    if (!Array.isArray(list)) invalid('nearest', 'list', '数组', list);
    let found = null;
    let best = Infinity;
    for (const item of list) {
      if (item?.alive === false) continue;
      position('nearest', 'list 中的元素', item);
      const steps = distance(from, item);
      if (steps < best) {
        best = steps;
        found = item;
      }
    }
    return found;
  }

  function nearestBush(unit) {
    position('nearestBush', 'unit', unit);
    if (!inside(unit)) return null;
    const start = cell(unit.x, unit.y);
    if (tiles[start] !== 0 && tiles[start] !== 4) return null;
    const queue = [start];
    const seen = new Uint8Array(cells);
    seen[start] = 1;
    for (let i = 0; i < queue.length; i++) {
      const at = queue[i];
      if (tiles[at] === 4) return { x: at % stride - 1, y: Math.floor(at / stride) - 1 };
      for (const offset of offsets) {
        const next = at + offset;
        if (!seen[next] && costs[next] === 1) {
          seen[next] = 1;
          queue.push(next);
        }
      }
    }
    return null;
  }

  function threatens(source, pos) {
    return distance(source, pos) <= 4 && clearRay(source, pos, false) === source.dir;
  }

  function isDangerous(pos) {
    position('isDangerous', 'pos', pos);
    for (const bullet of state.visibleBullets) {
      if (bullet.owner === state.side) continue;
      if ((bullet.x === pos.x && bullet.y === pos.y) || threatens(bullet, pos)) return true;
    }
    for (const enemy of state.visibleEnemies) {
      if (enemy.alive && enemy.cooldown === 0 && threatens(enemy, pos)) return true;
    }
    return false;
  }

  let seed = (__ARENA__.seed ^ (__ARENA__.side === 'red' ? 0 : 0x80000000)) >>> 0;
  const imul = Math.imul;
  function random() {
    seed = (seed + 0x6d2b79f5) >>> 0;
    let n = imul(seed ^ (seed >>> 15), seed | 1);
    n ^= n + imul(n ^ (n >>> 7), n | 61);
    return ((n ^ (n >>> 14)) >>> 0) / 4294967296;
  }

  const api = { dist, path, moveToward, canHit, aimAt, nearest, nearestBush, isDangerous, random };
  for (const fn of Object.values(api)) Object.freeze(fn);
  Object.defineProperty(globalThis, 'api', { value: Object.freeze(api) });
  Object.defineProperty(globalThis, '__arena_begin', { value: Object.freeze(begin) });
})();
