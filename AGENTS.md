# game · 弈境·中国象棋 · Agent 启动约束

> 本仓库是第二个游戏《弈境·中国象棋》：GameForge 引擎 + 原创规则/搜索引擎 + 局域网生产部署。
> 每个新会话先读 HANDOFF.md → 本文件 → project/state.json，再跑 `npm run forge:status`。
> 第二轮（v1.1）方向见 `docs/ROADMAP-v1.1.md` 与 `project/decisions/ADR-0002-v1.1-direction.md`。

## 0. 会话开局（必做）

1. 读 `HANDOFF.md`，再读本文件与 `project/state.json`；
2. `npm run forge:status`（阶段/目标/下一步/任务/健康）；
3. 有任务卡先 `npm run forge -- task pack <id>` 取上下文，只读 pack 指向文件；
4. 向用户复述 1-3 行「当前阶段 + 本轮目标 + 关键约束」再开工。

禁止：通读整个仓库、凭聊天记忆继续、跳过 handoff/state。

## 1. 生产与开发隔离（红线）

- **生产：`http://192.168.5.6:8080/`**，由 `tools/lan-server.mjs` 只读服务 `dist/` 快照（当前 v1.0.0）。
  正在玩的玩家不受源码修改影响；但**不要**在 8080 上直接 `npm run build`（会原地重建 dist，短暂 404 + 版本错配风险）。
- **发新版本只允许**：`npm run deploy` → 构建到 `.releases/<版本>` → 原子切换 `dist` 符号链接（保留最近 2 版，可回滚）。
  首次迁移（dist 真实目录 → 符号链接）有毫秒级窗口，建议玩家少时执行；之后零窗口。发布需用户确认。
- **开发服务器 5175**（`npm run dev`，源码实时热更新）只给开发者用，不要发给玩家。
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

## 3. 第二轮目标（v1.1 → v1.2 已交付，v1.3 进行中）

1. **P1 数据闭环**：每局记录 + 结算难度反馈（太难/刚好/太简单）+ 局域网 `POST /api/feedback` + 本地导出 + `tuning-report` 工具。
2. **P1 校准门禁**：`calibrate`（目标胜率带 × bot 玩家模型）、`aibench`（局面基线）、levels `configVersion`。
3. **P1.5 人格化与受限成长**：每阶评分带/风格/开局池/每日状态波动；输局后坏着记忆 + 开局换谱 + 杀法防守；
   硬边界（第 N 阶任何状态 < 第 N+1 阶下界）、可关闭、玩法说明披露。
4. **P2 公平收藏**：progress v2 + 称号 + 棋盘/棋子皮肤 + 印章 + 20 成就 + 装扮页 + AI 棋士录。
5. **红线**：外观/称号/成就不得影响棋局与信息量；不做对局内动态放水/加难；不联网上传个人信息（仅局域网匿名）。
6. **v1.2 已交付（v1.2.0 已上线 8080）**：结算后自动弹「本局收获」+ 一键装备、未读红点/成长时间线、
   棋士画像首次击败解锁、导出对局数据 JSON；达成「一子定乾坤」后「悔棋」变「重开」（悔棋之约）；
   AI 引擎评估/搜索增强 + 十阶重调（configVersion=3，L4-L7 明显变强），新增 `npm run calibrate` / `npm run aibench` 门禁。
7. **v1.3 方向（下一轮只做两件事）**：
   1) **AI 再强化**：以玩家真实对局数据为参考（可读 `/sdcard/Download/xiangqi-v1.2-数据.json`，复盘见 docs/PLAYER-DATA-2026-12-03.md；
      认真局=每手≥3s：L6 1W1L、L7 1W、L8 1W3L、L9 0W6L），继续引擎/搜索/评估增强与 L6-L10 重调；
      要求新旧自对弈（同时间、≥20 局）明显 >50%，并过 calibrate/aibench/L10 时限。
   2) **棋士成长可视化**：选关/选择对手时一眼看到该棋士当前成长状态（评级、成长偏移、已复盘次数、学会的杀型/换谱、
      今日手风、成长阶段/进度条），视觉上突出「AI 会长大」；先冻结纯函数 view-model 契约再并行 UI。
   数据通道：固定导出名/路径或补 LAN `POST /api/feedback`，避免浏览器缓存 URI 不可读的问题。

## 4. 验收（每次提交前）

```bash
npm test                                      # 当前 82 项，全绿
node tools/snapshot.mjs --scenario all --dpr 2 # 17 场景 → shots/contact.png，用 read_image 亲眼看
node tools/browser-verify.mjs                  # 真浏览器 E2E（dev 5175；生产用 --url http://127.0.0.1:8080/）
npm run bench -- --frames 90 --dpr 2           # 无头渲染基线（当前 ~3ms/帧，>12ms 需解释）
npm run calibrate                              # 相邻阶自对弈门禁（PASS 49s；高阶小样本 WARN）
npm run aibench                                # 32 固定局面回归（对比 project/metrics/aibench.json）
npm run verify                                 # 文件/导出面/测试/截图 一键门禁
```

- 改 AI 必须额外跑 `npm run calibrate` + `npm run aibench`（calibrate 快速限时口径下高阶近邻 WARN 只作观察；aibench 基线文件要随引擎改进 `--update` 并提交）。
- 改 UI 必须贴截图路径；同 seed 可复现；棋子/棋盘可读性检查。
- 小步 commit（`feat(scope): ...`），不提交 `node_modules/ dist/ shots/ .releases/`。

## 5. AI 调参纪律

- `src/ai/levels.js` 是唯一难度源，改参数必须 bump `configVersion`；
- 每次调整记录到 `docs/TUNING.md`（改前/后胜率、样本量、原因、发布版本）；
- 一次只动一档（顺序：blunder/noise → timeMs → book → depth → 引擎代码）；
- 样本 <30 的等级只观察，不据此调参；高阶（L8-L10）强度不得因调低阶而下降（aibench 门禁）；
- 规则争议以权威 perft/棋理为准，测试预期错就改测试，不改规则。

## 6. 工程与环境

- 零运行时依赖；浏览器原生 ES Module、无构建步骤；逻辑画布 360×640 竖屏、中文 UI。
- Node 24；无头截图用 `@napi-rs/canvas`（`node_modules/@napi-rs` 是指向 `../game-forge/node_modules/@napi-rs` 的符号链接，
  若 native binding 丢失就重建该链接）；真浏览器用 Playwright（已装 chromium，新一轮机器需 `npx playwright install chromium`）。
- 无头截图字体已注册 Noto CJK；截图里中文变方块先查字体。
- worker 及其 import 链**禁止 top-level await**（会延迟 onmessage 注册、启动期消息丢失）。
- 生产/部署细节：`tools/lan-server.mjs`（ETag/no-cache、CSP、/__health）、`tools/deploy.mjs`（原子发布/回滚）。

## 7. 交接

用户说「生成 handoff」或上下文接近上限时：
1. 更新 `project/state.json`（goals/nextActions ≤6/knownRisks）；
2. `npm run forge:retro -- --notes "..." --next "..." [--friction "tag: detail"]`；
3. `npm run forge:handoff` → `npm run forge:handoff -- --check` 必须通过；
4. 告诉用户新会话第一句：**「读 HANDOFF.md 和 AGENTS.md，按 §3（第 7 条）继续 v1.3 迭代：AI 再强化 + 棋士成长可视化」**。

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
