# AI Arena

在仓库根目录运行 `bun install` 安装依赖，运行 `bun run check` 依次执行类型检查、引擎确定性检查和全部测试。

## 目录约定

- `packages/engine/src/` 存放服务器与浏览器共用的纯 TypeScript 引擎，整数除法统一使用 `idiv`。
- `packages/*/test/` 存放各包的 Bun 测试。
- `scripts/` 存放仓库检查脚本及其测试。
- `apps/*` 用于应用，`tools/*` 用于独立工具。
- `docs/tasks/` 存放任务单。

## 命令行对战

- 运行 `bun run match --red rusher --blue guard --seed 1 --every 100 --out match.json`，每 100 回合显示棋盘，并将对局记录写入文件。
- 运行 `bun run replay:verify match.json` 重新推演，校验终局哈希和胜负结果。

## 前端

运行 `bun run web:dev` 在 5173 端口打开回放器，`#/trial` 可在浏览器内试打。
运行 `bun run web:build` 生成可静态部署的 `apps/web/dist`，再用 `bun run web:preview` 在 4173 端口预览。

## 服务端

在仓库根目录参考 `.env.example` 配置 DeepSeek，运行 `bun run server:dev`，默认端口为 8787。
本地试用可运行 `LLM_PROVIDER=mock LLM_MOCK_SCRIPT=apps/server/test/fixtures/ok.json bun run server:dev`。向 `POST /api/generate` 提交战术后，通过 `GET /api/generate/:jobId/events` 读取进度及回放。
