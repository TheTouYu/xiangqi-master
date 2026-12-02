# ADR-0001 · 四域并行 + 契约先行 + 双通道验收

- 状态：已采纳
- 日期：2026-12-03

## 背景
第一轮就要求「生产可用」的中国象棋：规则引擎、10 级 AI、整套 UI、验收流水线，单线程顺序做会超出合理工期。
同时游戏核心（规则正确性、AI 强度）与视觉强耦合会让迭代互相阻塞。

## 决策
1. **四域拆分 + 冻结契约**：Lead 先写 docs/CONTRACT.md（棋盘模型/规则导出/AI 导出/布局/场景/渲染/调试钩子），
   再按写域并行：rules（src/rules+规则测试）、ai（src/ai+AI 测试）、ui（src/render+menu/levels）、Lead（app 外壳、
   play 场景、进度/音效/AI 控制、工具链、集成验收）。写域互斥，Lead 只做集成接口文件。
2. **规则/AI 用权威 perft 对拍**：perft(1/2/3/4)=44/1920/79666/3290240，AI 快路径与规则在 50 随机局面交叉验证。
   争议（兵能否向前吃子）以权威 perft 与棋理为准，不因测试期望或直觉改规则。
3. **AI 浏览器 Worker 非阻塞**：主线程只发 FEN，worker 内跑搜索；Node 无 Worker 时退化为同步搜索（测试/截图用）。
   经验：worker 及其 import 链禁用 top-level await，否则 onmessage 注册被推迟、启动期消息丢失。
4. **双通道验收**：无头 @napi-rs/canvas 截图/测试（快速、可复现）+ Playwright Chromium 真浏览器 E2E
   （module worker、真实点击、localStorage 解锁流程）。无头截图负责视觉回归，浏览器 E2E 负责平台差异。
5. **性能策略**：棋盘静态层与 14 种棋子各自离屏缓存，Node 无 offscreen 时逐帧兜底；一局渲染平均 < 8ms/帧（软件 canvas dpr2）。

## 后果
- 三个队友可在同一文件系统内并行，无需 worktree/分支；冲突只可能发生在契约文件（Lead 独占）。
- 真浏览器 E2E 抓到了单测抓不到的 module-worker 卡死问题，证明双通道必要。
- 成本：契约维护与集成返工；收益：规则/AI/UI 全部一次交付，测试 53 项 + 浏览器验收全绿。
