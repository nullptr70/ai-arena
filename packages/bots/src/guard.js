function onTick(state, memory) {
  const actions = {};
  const field = fieldDirections(state);
  const post = guardPost(state, field);
  // 首个单位守岗，第二个单位与莽夫使用相同的进攻策略。
  for (const unit of state.myUnits) {
    if (!unit.alive) continue;
    const defending = unit.id === state.myUnits[0].id;
    const stuck = countStuck(unit, memory, state.tick);
    const target = defending ? post : state.enemyBase;
    actions[unit.id] = chooseAction(state, unit, target, field, stuck, defending);
  }
  return actions;
}

function guardPost(state, field) {
  // 优先站在基地前方第二格，给基地前沿留出开火距离。
  for (const offset of [2, 1, 3]) {
    const x = state.myBase.x + field.sign * offset;
    for (const dy of [0, -1, 1]) {
      const y = state.myBase.y + dy;
      const tile = state.map[y]?.[x];
      if (tile === 0 || tile === 4) return { x, y };
    }
  }
  return state.myUnits[0];
}

function fieldDirections(state) {
  const sign = state.enemyBase.x > state.myBase.x ? 1 : -1;
  return { sign, forward: sign > 0 ? 'right' : 'left', back: sign > 0 ? 'left' : 'right' };
}

function aim(unit, dir) {
  if (unit.dir !== dir) return dir;
  return unit.cooldown === 0 ? 'fire' : 'stay';
}

// 墙和基地挡住射线，草丛和水面可以射穿。
function clearShot(map, unit, target, field) {
  const dx = target.x - unit.x;
  const dy = target.y - unit.y;
  if ((dx !== 0 && dy !== 0) || (dx === 0 && dy === 0)) return null;
  const sx = dx > 0 ? 1 : dx < 0 ? -1 : 0;
  const sy = dy > 0 ? 1 : dy < 0 ? -1 : 0;
  for (let x = unit.x + sx, y = unit.y + sy; x !== target.x || y !== target.y; x += sx, y += sy) {
    const tile = map[y][x];
    if (tile === 1 || tile === 2 || tile === 5) return null;
  }
  if (dy !== 0) return dy > 0 ? 'down' : 'up';
  return dx * field.sign > 0 ? field.forward : field.back;
}

function approach(state, unit, target, field, stuck) {
  const dx = (target.x - unit.x) * field.sign;
  const dy = target.y - unit.y;
  const horizontal = dx === 0 ? null : dx > 0 ? field.forward : field.back;
  const vertical = dy === 0 ? null : dy > 0 ? 'down' : 'up';
  const wide = (dx < 0 ? -dx : dx) >= (dy < 0 ? -dy : dy);
  const choices = wide ? [horizontal, vertical] : [vertical, horizontal];
  choices.push('up', 'down', field.forward, field.back);

  // 走不通两回合时先试另一方向。没有别的出口时仍可拆墙。
  const avoid = stuck >= 2 ? unit.dir : null;
  let fallback = 'stay';
  for (const dir of choices) {
    if (!dir) continue;
    const x = unit.x + (dir === field.forward ? field.sign : dir === field.back ? -field.sign : 0);
    const y = unit.y + (dir === 'down' ? 1 : dir === 'up' ? -1 : 0);
    const tile = state.map[y]?.[x];
    if (tile !== 0 && tile !== 1 && tile !== 4) continue;
    if (state.myUnits.some(ally => ally.alive && ally.x === x && ally.y === y)) continue;
    const action = tile === 1 ? aim(unit, dir) : dir;
    if (dir !== avoid) return action;
    fallback = action;
  }
  return fallback;
}

function chooseAction(state, unit, target, field, stuck, defending) {
  for (const enemy of state.visibleEnemies) {
    const dir = clearShot(state.map, unit, enemy, field);
    if (dir) return aim(unit, dir);
  }
  if (defending) {
    if (unit.x === target.x && unit.y === target.y) {
      return unit.dir === field.forward ? 'stay' : field.forward;
    }
  } else {
    const dir = clearShot(state.map, unit, target, field);
    if (dir) return aim(unit, dir);
  }
  return approach(state, unit, target, field, stuck);
}

function countStuck(unit, memory, tick) {
  const last = memory[unit.id];
  const still = last && last.tick === tick - 1 && last.x === unit.x && last.y === unit.y;
  const stuck = still ? last.stuck + 1 : 0;
  memory[unit.id] = { x: unit.x, y: unit.y, tick, stuck };
  return stuck;
}
