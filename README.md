# AI Arena

在仓库根目录运行 `bun install` 安装依赖，运行 `bun run check` 依次执行类型检查、引擎确定性检查和全部测试。

## 目录约定

- `packages/engine/src/` 存放服务器与浏览器共用的纯 TypeScript 引擎，整数除法统一使用 `idiv`。
- `packages/*/test/` 存放各包的 Bun 测试。
- `scripts/` 存放仓库检查脚本及其测试。
- `apps/*` 用于应用，`tools/*` 用于独立工具。
- `docs/tasks/` 存放任务单。
