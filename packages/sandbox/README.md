# 脚本沙盒

每个脚本使用 quickjs-emscripten 0.32.0 官方 WASM，独占一个模块实例、运行时和线性内存。一方耗尽内存时，另一方仍有完整配额。
QuickJS 的内存软上限默认为 8 MiB，可拦截单笔大分配。Emscripten 构建对累计的小额分配记账不准，这类分配由 WASM 硬上限兜底。
每页 64 KiB，初始 256 页。默认硬上限为 256 页（16 MiB），含解释器自身和脚本数据，可用 `wasmPages` 配置。
加载脚本单独限时 50 ms。每个脚本每回合默认最多运行 50 ms（`tickCpuMs`），每局累计预算为 4000 ms（`matchCpuMs`）。只读属性 `BotRunner.cpuUsedMs` 累加各回合的 `TickResult.cpuMs`，不计加载耗时。
宿主用单调时钟计时，取单回合上限与本局剩余预算的较小值设置截止时间，QuickJS 在执行期间检查它。单回合超时按 R14 处理，该方本回合全部 stay。累计预算用尽后，剩余回合直接返回 timeout，该方继续 stay，对方照常执行。
宿主只驱动同步回合，Promise 回调留在各自运行时的队列中。销毁运行器时释放 context 和 runtime，并解除对模块和内存的引用。
