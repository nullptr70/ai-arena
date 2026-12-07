# 脚本标准库

## 坐标系

在 `onTick(state, memory)` 中直接调用全局 `api`。地图为 15×15，按 `state.map[y][x]` 取地形。双方都用绝对坐标 0–14，x 向右增大，y 向下增大，`up` 使 y 减 1。以下 `u` 是己方活着的单位，`Pos` 是带整数 x、y 的对象。单位和基地都可以当作 Pos。

## 红蓝通用

用 `Math.sign(state.enemyBase.x - state.myBase.x)` 求朝敌方的水平步长，红方为 1，蓝方为 −1。推进或撤退时用这个步长，让同一脚本适用于双方。寻路出现同代价选择时，方向顺序为上、下、朝敌方、朝己方。

## 函数

| 签名与返回值 | 行为 | 例子 |
|---|---|---|
| `api.dist(a, b) → number` | 两点的曼哈顿距离，即横向与纵向间隔之和。 | `api.dist({x:2,y:1}, {x:0,y:4})` 得 5。 |
| `api.path(from, to) → Dir[] 或 null` | 返回总代价最低的方向序列。空地、草丛代价 1，砖墙代价 4，路线含穿过砖墙的那一步。钢墙、水面、基地、界外及其他活着的己方单位和可见敌人占的格不可进入，起点占位除外。目标不可进入时取总代价最低的可达相邻格。同格或已到合适邻格返回空数组，无路返回 null。本回合去同一目标复用距离场。 | `const steps = api.path(u, state.enemyBase)` |
| `api.moveToward(unit, target) → Action` | 沿上述路线走第一步。前方是砖墙时先转向，已朝墙且冷却为 0 则开火，冷却中等待。无路或已到达返回 `'stay'`。 | `actions[u.id] = api.moveToward(u, state.enemyBase)` |
| `api.canHit(unit, target) → boolean` | 两端同行或同列且不同格时检查射线。中间的砖墙、钢墙、基地、活队友和可见敌人挡射线，水面和草丛允许子弹通过。端点、朝向和冷却不参与遮挡判断。 | `api.canHit(u, state.enemyBase)` |
| `api.aimAt(unit, target) → Action 或 null` | 射线不通返回 null。需瞄准时返回方向，单位会转身并尝试沿射线前进一格。已经对准时，冷却为 0 返回 `'fire'`，否则返回 `'stay'`。 | `actions[u.id] = api.aimAt(u, enemy) ?? 'stay'` |
| `api.nearest(from, list) → 元素或 null` | 按曼哈顿距离选最近的原元素。跳过 `alive === false`，等距时取列表中靠前者。无候选返回 null。 | `const enemy = api.nearest(u, state.visibleEnemies)` |
| `api.nearestBush(unit) → Pos 或 null` | 按当前可步行的步数找最近的空闲草丛，只走空地和草丛，绕开活队友和可见敌人。脚下是草丛时返回脚下，没有可达草丛时返回 null。 | `const cover = api.nearestBush(u)` |
| `api.isDangerous(pos) → boolean` | 可见敌弹停在 pos 时返回 true。可见敌弹沿当前方向前进 1–4 格会经过 pos，或可见敌人朝向 pos、与其同行或同列、距离 1–4 且冷却为 0 时，如果中间没有砖墙、钢墙或基地，也返回 true。其余返回 false。 | `api.isDangerous({x:u.x, y:u.y-1})` |
| `api.random() → number` | 返回区间 [0, 1) 内的小数，即一个无符号 32 位整数除以 4294967296。同 seed、同阵营的调用序列可复现，双方序列不同。 | `const patrol = api.random() < 0.25` |

## 常见错误

- 每个活单位每回合只执行一个动作。方向动作同时尝试移动，没有原地转身指令。
- 返回以己方单位 id 为键的普通对象，跳过阵亡单位。开火沿当前朝向，冷却为 0 才能发射。
- 目标是 null 或 undefined 时，`path`、`aimAt` 返回 null，`canHit` 返回 false，`moveToward` 返回 `'stay'`。`dist` 需要两个坐标，空目标会抛 TypeError。
- 坐标必须是整数。传错参数时查看 TypeError 中的函数名和收到的值。瞄准和拆墙建议传入完整 UnitView，以便读取朝向和冷却。
- `memory` 在该方整局内保留。地形、敌人位置和路线会变化，应读取本回合的 state。
- 需要随机选择时调用 `api.random()`。脚本调用 `Math.random()` 会报错。
- 计算量：单回合超过 50 ms 判超时，每局累计超过 4 秒后剩余回合原地不动。寻路结果在同一回合内会复用，不必为同一目标反复调用。
