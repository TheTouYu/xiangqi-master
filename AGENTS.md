# game · 弈境·中国象棋 · Agent 启动约束

> 本仓库是第二个游戏《弈境·中国象棋》：GameForge 引擎 + 原创规则/搜索引擎 + 局域网生产部署。
> 每个新会话先读 HANDOFF.md → 本文件 → project/state.json，再跑 `npm run forge:status`。
> v1.7.0 已上线 8080（2026-12-05 02:25）：AI 玩家反馈修复（L10 排序 bug / L9 长将）+ 战败复盘 + 时间档 3 档 + 段位积分；
> 批次 C 仅剩横屏 T-08（下会话第一任务）。玩家实测反馈与逐条方案见 `docs/PLAYER-FEEDBACK-2026-12-04.md`。
> **v1.9.0 安卓 APK 已构建（2026-12-05，玩家正式渠道）**：v1.8.2 修复荣耀真机启动闪退（hideSystemBars 时序 NPE）；
> v1.9.0 修复悔棋（下线「悔棋之约」，1-3 阶悔棋恒为悔棋）+ 每步限时倒计时（快 20/标 30/长 60 秒）+ 程序化古风 BGM；
> 213 测试 / 69 快照 / 浏览器 E2E / verify 全绿；真机复核与分发待办，8080 仍 v1.7.0；详见 `docs/ANDROID-APK.md` / 契约 §24。

## 0. 会话开局（必做）

1. 读 `HANDOFF.md`，再读本文件与 `project/state.json`；
2. `npm run forge:status`（阶段/目标/下一步/任务/健康）；
3. 有任务卡先 `npm run forge -- task pack <id>` 取上下文，只读 pack 指向文件；
4. 向用户复述 1-3 行「当前阶段 + 本轮目标 + 关键约束」再开工。

禁止：通读整个仓库、凭聊天记忆继续、跳过 handoff/state。

## 1. 生产与开发隔离（红线）

- **v1.8 起玩家正式渠道 = 安卓 APK**：游戏与资源全部在 App 本地，**不依赖 8080 / 局域网 / IP**，离线可玩；
  构建 `npm run apk`（产物 `.apk/xiangqi-<version>.apk`，签名/工具链见 `docs/ANDROID-APK.md`）。
  APK 不在局域网里，玩家数据回收走「棋缘 → 导出对局数据 → 分享文件」，开发者用
  `npm run import-player-data -- <file>` 合并进 `data/feedback.jsonl`（与 LAN 通道同构，契约 §23.6）。
- **8080 局域网版 = 开发预览 + 同 WiFi 数据通道**（不再是玩家主渠道）：`http://<手机当前 WiFi IP>:8080/`
  （IP 随 DHCP 会变，以启动日志 / `hostname -I` 为准；最近验证 `http://192.168.5.9:8080/`），
  由 `tools/lan-server.mjs` 只读服务 `dist/` 快照（当前发布 v1.7.0，release `.releases/v-2026-12-04T18-25-05-340`；
  回滚目标 v1.6.0 = `.releases/v-2026-12-04T16-05-02-943`，不丢玩家存档）。
  正在玩的玩家不受源码修改影响；但**不要**在 8080 上直接 `npm run build`（会原地重建 dist，短暂 404 + 版本错配风险）。
- **发新版本只允许**：`npm run deploy` → 构建到 `.releases/<版本>` → 原子切换 `dist` 符号链接（保留最近 2 版，可回滚）。
  首次迁移（dist 真实目录 → 符号链接）有毫秒级窗口，建议玩家少时执行；之后零窗口。发布需用户确认。
- **开发服务器 5175**（`npm run dev`，源码实时热更新）只给开发者用，不要发给玩家。
- **改了 `tools/lan-server.mjs` 必须重启 8080 进程才生效**（dist 内容切换不需要重启；v1.3 发布时踩过：新数据通道需重启后才有）。
- 服务/后台任务随 DSH 会话生命周期；新会话开场先探活：
  `node -e "fetch('http://127.0.0.1:8080/__health').then(r=>r.json()).then(console.log)"`；
  未存活则 `cd /root/workspace/xiangqi-master && npm run serve:lan`（需要 dist 已存在）。
- 交付物目录：`/sdcard/Download/DSH-Go/棋圣象棋/`（zip/截图/二维码）。

## 2. 团队与写域

- 团队模式：Lead 负责架构/契约/集成/验收/发布；执行按任务卡交给队友。
- 写域（一轮内互斥，跨文件先发消息）：
  - `src/rules/**` + `test/rules.test.js`：规则引擎（**已冻结**，非必要不改；改后必须 perft 全绿）
  - `src/ai/**` + `test/ai*.test.js`：AI 搜索/评估/人格/成长（levels.js 唯一调参源）
  - `src/render/**` + `src/scenes/menu.js`、`levels.js`、`collection.js`、`profile.js`：UI/收藏（ui-dev）
  - 其余（`src/app.js`、`src/main.js`、`src/game/**`、`src/scenes/play.js`、`tools/**`、`docs/**`、`project/**`、`test/app.test.js`）：Lead
- 同一写域一个队友；Lead 只改集成接口文件。用 `npm run forge -- task new/claim/close` 管理任务卡。

## 3. 版本历史与目标归档

- v1.2 → v1.9 的逐版本交付、G1–G38 已完成目标、state.metrics 历史快照：见 docs/HISTORY.md（冷存档，不回接正文）。
- project/state.json 只保留 active 目标；完成一轮后把 done 目标移入 HISTORY。
- 当前阶段与下一步只看 state.nextActions + HANDOFF §2。
## 4. 验收（每次提交前）

按风险选档（spec/07 §2.5）；**同一 suite 一轮只跑一次，verify 只校验证据**（spec/07 §6.5）。

```bash
# fast gate：文档/反馈/无渲染改动的轮次（约 10s）
npm run test:report                            # 全量测试 1 次 → shots/test-report.json + .tap（含输入指纹）
npm run forge -- check                         # 套件检查

# full gate：引擎/UI/发布轮（test 只跑一次）
npm run test:report
node tools/snapshot.mjs --scenario all --dpr 2 # 69 场景 + 每场景 sha256；输入未变热跑 0 渲染，--force 全量
npm run verify                                 # 只校验证据（TAP/快照 sha256/LAN/feedback-report），不重跑 test/snapshot
node tools/browser-verify.mjs                  # 真浏览器 E2E（dev 5175；生产 --url http://127.0.0.1:8080/）
npm run bench -- --frames 90 --dpr 2           # 无头渲染基线（>12ms 需解释）
npm run calibrate && npm run aibench && npm run playoff   # 改 AI 必跑
npm run apk                                    # 发布建包（真机验收另做）
```

- 证据过期会红：测试输入变 → 重跑 `npm run test:report`；渲染输入变 → 重跑 `node tools/snapshot.mjs --scenario all --dpr 2`。不要为了求稳双跑。
- 联系表按需：需要人眼总览时加 `--contact`（35MB，只给人看，不进门禁）。
- 新增/修改永久场景后，用 game-forge 模板 `snapshot-check`（all×2 + 每场景单跑）复核；它抓到过 9 个单跑≠all（settings/分类/时间戳跨场景泄漏）。snapshot 已统一 `resetScenarioState` + 冻结 `Date.now`，场景 setup 不得依赖上一场景状态。
- 改 AI 必须额外跑 calibrate + aibench + playoff；改 UI 必须贴截图路径；新功能/新状态必须进永久场景（清单见 docs/EXPERIENCE-ACCEPTANCE.md）。
- 小步 commit（`feat(scope): ...`），不提交 `node_modules/ dist/ shots/ .releases/`。
## 5. AI 调参纪律

- `src/ai/levels.js` 是唯一难度源，改参数必须 bump `configVersion`；
- 每次调整记录到 `docs/TUNING.md`（改前/后胜率、样本量、原因、发布版本）；
- 一次只动一档（顺序：blunder/noise → timeMs → book → depth → 引擎代码）；
- 样本 <30 的等级只观察，不据此调参；高阶（L8-L10）强度不得因调低阶而下降（aibench + playoff 门禁）；
- 手机 proot 会热限速（nps 可掉 3-5 倍）：calibrate 墙钟门禁 120s、L10 测试 timeMs<3500 硬 + depth>=5 下限，
  深度回归以 aibench 固定节点基线为准；终验要串行跑、避免并发抢 CPU；
- 规则争议以权威 perft/棋理为准，测试预期错就改测试，不改规则。

## 6. 工程与环境

- 零运行时依赖；浏览器原生 ES Module、无构建步骤；逻辑画布 360×640 竖屏、中文 UI。
- Node 24；无头截图用 `@napi-rs/canvas`（`node_modules/@napi-rs` 是指向 `../game-forge/node_modules/@napi-rs` 的符号链接，
  若 native binding 丢失就重建该链接）；真浏览器用 Playwright（已装 chromium，新一轮机器需 `npx playwright install chromium`）。
- 无头截图需要 CJK 字体（Linux Noto / Windows 微软雅黑等系统字体；@napi-rs/canvas 会回退）；中文变方块先查字体注册。
- worker 及其 import 链**禁止 top-level await**（会延迟 onmessage 注册、启动期消息丢失）。
- 生产/部署细节：`tools/lan-server.mjs`（ETag/no-cache、CSP、/__health）、`tools/deploy.mjs`（原子发布/回滚）。
- **安卓 APK 工具链**：JDK17 / Android build-tools / android.jar / qemu 转译 / 签名 keystore 的路径与排障见 docs/ANDROID-APK.md「本机工具链」；改构建流程先读那里。
- **安卓启动期 NPE 红线（荣耀踩坑）**：`hideSystemBars()` 等 WindowInsets 调用必须在 `setContentView` 之后，且先 `peekDecorView()` 判空
  （荣耀 MagicOS 定制 `PhoneWindow.getInsetsController()` 在 decor 未安装时直接 NPE；v1.8.0 真机启动闪退事故）。
  `tools/build-apk.mjs` 的 `verifyStartupSafety()` 与 `test/apk-shell.test.js` 是回归守卫，改启动流程必跑。

## 7. 交接

用户说「生成 handoff」或上下文接近上限时：
1. 更新 `project/state.json`（goals/nextActions ≤6/knownRisks）；
2. `npm run forge:retro -- --notes "..." --next "..." [--friction "tag: detail"]`；
3. `npm run forge:handoff` → `npm run forge:handoff -- --check` 必须通过；
4. 告诉用户新会话第一句：**「读 HANDOFF.md、AGENTS.md 和 docs/ANDROID-APK.md，按 §2 继续：v1.9.0 APK 真机复核（悔棋/每步倒计时/BGM/杀进程重开存档仍在）→ 玩家分发 → 浏览器版 v1.9.0 发布确认 → T-08 横屏适配」**。

## 8. 协作约束摘要（forge 生成 handoff 使用）

<!-- forge:constraints:start -->
- 团队模式：一个会话 = Lead + 按需创建的队友；Lead 负责契约/集成/验收/发布，执行按任务卡交给队友。
- 写域隔离：rules 冻结非必要不改；AI（src/ai）与 UI（src/render + 指定 scenes）各一队友；其余 Lead。跨域先发消息。
- 契约先行：docs/CONTRACT.md 冻结接口；破坏性变更先改契约再改代码，并通知 Lead。
- 快速迭代：每个提交可运行；先无头截图/真浏览器 E2E 验收再提交；小步 commit。
- 上下文纪律：下次要用的信息进 project/ 或测试；队友只拿 task pack，不给整个仓库。
- 公平红线：外观/称号/成就不得影响棋局与信息量；不做对局内动态放水/加难。
- 生产红线：8080 只读 dist；发布只用 npm run deploy 并经用户确认；开发服务器 5175 不对外。
<!-- forge:constraints:end -->