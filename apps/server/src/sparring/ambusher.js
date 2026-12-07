function onTick(state) {
  const actions = {};
  const base = state.myBase;
  const post = { x: base.x + Math.sign(state.enemyBase.x - base.x), y: base.y };
  for (const unit of state.myUnits) {
    if (!unit.alive) continue;
    const target = api.nearest(unit, state.visibleEnemies.filter(enemy => api.canHit(unit, enemy)));
    const shot = api.aimAt(unit, target);
    const position = unit.id === state.myUnits[0].id ? api.nearestBush(unit) : post;
    actions[unit.id] = shot ?? api.moveToward(unit, position);
  }
  return actions;
}
