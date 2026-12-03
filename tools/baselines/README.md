# AI 基线快照（回归对拍用，勿修改）

本目录是 **v1.2.0 已发布版本**的 `src/ai/` 源码快照，用于 v1.3 的「新旧引擎同时间自对弈」门禁（`node tools/playoff.mjs`）。

- 来源：`.releases/v-2026-12-03T08-14-13-605/src/ai/`（即 8080 生产 v1.2.0 的构建产物，等价于 git 1e79277 时的 src/ai）。
- 唯一改动：3 个文件（index.js / growth.js / worker.js）中跨目录 import 规则引擎的路径
  `../rules/index.js` → `../../../src/rules/index.js`（规则引擎自 v1.0 冻结，未变）。
- 用途：`tools/playoff.mjs` 在 worker 中同时 import 本快照与现行 `src/ai/`，两边使用**相同 timeMs、
  相同局面、相同 RNG seed** 对弈，衡量 v1.3 引擎+配置相对 v1.2 的真实提升。
- 不要编辑本目录；未来版本需要新基线时，从对应 release 的 dist 重新快照。
