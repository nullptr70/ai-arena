function onTick(state, memory) {
  const actions = {};
  for (const unit of state.myUnits) {
    if (!unit.alive) continue;
    const defend = unit.id === state.myUnits[0].id;
    actions[unit.id] = intercept(state, unit) ?? (defend ? holdPost(state, unit) : advance(state, unit, memory));
  }
  return actions;
}

function holdPost(state, unit) {
  const base = state.myBase;
  const forward = Math.sign(state.enemyBase.x - base.x);
  // 在基地前沿选固定岗位；到岗后面向敌方，瞄准时也可能向前走一格。
  for (const offset of [2, 1, 3]) {
    for (const dy of [0, -1, 1]) {
      const post = { x: base.x + forward * offset, y: base.y + dy };
      const tile = state.map[post.y]?.[post.x];
      if (tile !== 0 && tile !== 4) continue;
      if (api.dist(unit, post) !== 0) return api.moveToward(unit, post);
      const face = api.aimAt(unit, { x: unit.x + forward, y: unit.y });
      return face === 'fire' || face === null ? 'stay' : face;
    }
  }
  return 'stay';
}

function advance(state, unit, memory) {
  const base = state.enemyBase;
  const shot = api.aimAt(unit, base);
  if (shot !== null) return shot;

  // 连续两回合未挪动就先试另一条轴，避免和队友争同一格。
  const last = memory[unit.id];
  const stuck = last && last.tick + 1 === state.tick && last.x === unit.x && last.y === unit.y
    ? last.stuck + 1 : 0;
  memory[unit.id] = { tick: state.tick, x: unit.x, y: unit.y, stuck };
  const dx = base.x - unit.x, dy = base.y - unit.y;
  const across = { x: unit.x + Math.sign(dx), y: unit.y };
  const along = { x: unit.x, y: unit.y + Math.sign(dy) };
  const choices = Math.abs(dx) >= Math.abs(dy) ? [across, along] : [along, across];
  if (stuck >= 2) choices.reverse();
  for (const next of choices) {
    if (api.dist(unit, next) === 0) continue;
    const tile = state.map[next.y]?.[next.x];
    if ((tile === 0 || tile === 1 || tile === 4) &&
        !state.myUnits.some(ally => ally.alive && api.dist(ally, next) === 0)) {
      return api.moveToward(unit, next);
    }
  }
  return api.moveToward(unit, base);
}

function intercept(state, unit) {
  for (const enemy of state.visibleEnemies) {
    const shot = api.aimAt(unit, enemy);
    if (shot !== null) return shot;
  }
  return null;
}
