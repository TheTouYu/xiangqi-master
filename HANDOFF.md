# HANDOFF · xiangqi-master · v1.5 批次 A 已拍板（用户选择「按建议默认值先开」），交接完成，等新会话实施 T-20261204-01/02/09

## 0. 新会话开场白

读 HANDOFF.md 和 AGENTS.md，运行 npm run forge:status；从 §2「目标与下一步」继续。
团队模式、模块化、快速迭代、技能套件迭代、上下文纪律约束见 AGENTS.md；本文件由 node bin/forge.mjs handoff 生成，不要手改。

## 1. 状态一句话

xiangqi-master v1.4.0（game）· v1.5 批次 A 已拍板（用户选择「按建议默认值先开」），交接完成，等新会话实施 T-20261204-01/02/09
- 目标：active 4 个 · 开放 P0/P1 债务 5 个 · 健康数据 ok
- 交接：branch master · head e708744 · 工作区 有未提交改动

## 2. 目标与下一步

1. 【已完成】G1 中国象棋规则引擎（perft 对拍）（P1）
2. 【已完成】G2 10 级 AI（Worker 非阻塞）（P2）
3. 【已完成】G3 生产级 UI + 解锁 + 局域网部署（P3）
4. 【已完成】G4 双通道验收 + 原子发布工具链（P4）
5. 【已完成】G5 P1 数据闭环：本地记录/难度票/导出 + LAN POST /api/feedback + tuning-report 均已交付（v1.3）（P5）
6. 【已完成】G6 P1.5 AI 人格化与受限成长（评分带/手风/复盘学习）（P6）
7. 【已完成】G7 P2 公平收藏（progress v2/称号/皮肤/成就/棋缘页/棋士录）（P7）
8. 【已完成】G8 v1.2 收获感知 + 悔棋之约 + AI 首轮强化（v1.2.0 已发布）（P8）

### 下一步

1. 用户已拍板：按建议默认值实施 v1.5 批次 A（悔棋之约用 A+C 方案：重开二次确认 + 设置可关闭；B/C 的时间档/段位曲线/特效强度/横屏范围/新皮肤条件届时再确认）；新会话直接从 T-20261204-01/02/09 开工
2. 批次 A（P0）：T-20261204-01 接口修复 + T-20261204-02 规则沟通修复 + T-20261204-09 体验门禁/feedback-report；每步出截图并用 8000 预览复核，再谈发布
3. 批次 B：T-20261204-03 军师 3 步棋盘推演 + T-20261204-04 战报特效 + T-20261204-05 解锁稀缺性
4. 批次 C：T-20261204-06 时间限制 3 档 → T-20261204-07 AI 段位积分（依赖计时）→ T-20261204-08 横屏
5. 数据：用 npm run feedback-report（v1.5 新建）与 tuning-report 汇总新增玩家上传；多局真实数据后再评估 L6-L10 校准
6. 发布：8080 仍 v1.3.0；v1.4.0 已构建待发布（需用户确认）；8000 预览服为本会话临时服务

## 3. 最近迭代

### 2026-12-04 · retro R-20261204-02
- 摘要：v1.4.0 预览实测反馈归档并立项 v1.5：玩家 10 条反馈（无悔引导/对局头像框/将军提示遮挡/解锁稀缺性/悔棋变重开/军师阶段文案错+3步预测可视/和棋无解释/时间限制/段位细分/横屏）→ 11 条 feedback + docs/PLAYER-FEEDBACK-2026-12-04.md（逐条根因/证据/方案/验收）+ 9 张任务卡（批次 A P0 / B 体验 / C 系统）。根因已定位：clean5 在第4阶起 undo 恒0→第5阶无提示胜利自动立约；coach.js:402「活子」tip 硬编码开局；单局 clear2 同时解锁 3 件外观；对局 HUD 未接头像框；被将军 chip 遮时钟；导出缺 moves 无法复盘和棋。补拍证据：no-undo-guide/tap、play-hud-frame、game-check。
- 提交：2 个（b8c11b6..HEAD）
- 完成：chore(handoff): v1.4.0 交接包同步（125 测试/26 截图/verify 全绿，待用户确认发布）；feat(v1.4): 军师点拨 L10 教学 + 外观可读性/扩充/头像框 + 第 4 阶起落子无悔
- 摩擦：[team/med] 小功能（无悔引导）只测逻辑/E2E，未进永久快照场景、汇报没贴图，玩家先发现；[team/med] UI 装备态未做「装备→对局」联动检查，头像框只在菜单/档案生效；[content/med] coach 阶段文案硬编码「开局」且 phase 字段未用；解锁条件重叠导致单局 3 件外观；[tooling/med] 导出/上传快照缺逐手 moves，和棋（repetition）无法复盘；上传 JSON 需可读汇总；[docs/med] 验收未包含瞬时状态视觉清单（将军/吃子/绝杀/无悔引导/装备态）
- 决策：ADR-0001、ADR-0002、ADR-0003
- 下一步：等用户拍板 6 个决策点后实施 v1.5 批次 A（T-20261204-01/02/09 先修 P0，每步出截图并用 8000 预览复核）；批次 B/C 见 docs/PLAYER-FEEDBACK-2026-12-04.md

### 2026-12-04 · v1.3.0 重新发布 8080（LAN IP 变更）
- 发布前门禁：npm test 94/94 全绿；npm run verify 5/5（含 LAN 数据通道 POST /api/feedback 落盘校验）。
- 原子发布：npm run deploy → .releases/v-2026-12-04T02-22-22-098 → dist 符号链接原子切换；8080 服务进程未重启（uptime 连续 ≈ 16.6h），已打开的页面不受影响，刷新进入新构建。
- 线上验证：/build.json 显示 v1.3.0 / builtAt 2026-12-04T02:22:22Z；浏览器 E2E 全绿（成长面板/锁阶/换低一阶/难度票/成就/收获/一键装备/Worker 回着/上传通道/导出数据，零 console 错误）。
- LAN IP 变更：手机 WiFi DHCP 由 192.168.5.6 → 192.168.5.10；服务绑定 0.0.0.0 无需改动，局域网地址更新为 http://192.168.5.10:8080/。
- 交付：重新生成局域网二维码（指向新 IP）；v1.3.0 安装包已归档到 /sdcard/Download/DSH-Go/棋圣象棋/。
- 回滚：上一构建 .releases/v-2026-12-03T09-41-53-608（内容同为 v1.3.0；更早 v1.2.0 release 已按 keep=2 清理）。

## 4. 风险与技术债

- P0 D-011：【P0】悔棋之约静默触发：clean5 在第 4 阶起 undo 恒为 0，导致第 5 阶无提示获胜即自动立约，1-3 阶悔棋静默变成无确认重开（ux/rules-copy，lead，计划 v1.5 批次 A（T-20261204-02））
- P0 D-012：【P0】和棋无原因说明、无逐手棋谱：exportData/上传快照缺 moves，真实和棋（reason=repetition）无法复盘（data/ux，lead，计划 v1.5 批次 A（T-20261204-02 / T-20261204-09））
- P1 D-001：真实玩家对局数据尚未产生第一批线上上传（通道已交付：LAN POST /api/feedback + tuning-report + 固定导出名）（ai/data，lead，计划 v1.4）
- P1 D-013：【P1】体验验收缺口：瞬时状态（将军/吃子/绝杀/无悔引导）与「装备态进入对局」未纳入视觉门禁，小功能只测逻辑/E2E（process/ux，lead，计划 v1.5（T-20261204-09））
- P1 D-014：【P1】军师点拨阶段文案错误：coach.js 的「活子」tip 硬编码「开局」，lesson.phase 计算后未用于文案与 UI；ai-controller 未透传 ply（ai/copy，ai-dev，计划 v1.5 批次 B（T-20261204-03））
- 风险：【P0】悔棋之约静默触发：第 4 阶起 undo 恒 0 → 第 5 阶无提示获胜即 clean5 → 1-3 阶悔棋变无确认重开（玩家已报告，待 v1.5-A 修）
- 风险：【P0】和棋（三次重复/60 回合）只有「和棋」二字，无原因/无棋谱；上传快照缺 moves，真实和棋无法复核（v1.5-A 修）
- 风险：军师点拨残局出现「开局」字样：coach.js:402「活子」tip 硬编码；phase 字段未用于文案；3 步预测仍为文字（v1.5-B 修）
- 开放反馈（high/med）：
  - F-20261204-01（high）P0-1 无悔引导 UI 差且上轮无截图证据（小功能未做视觉核验）
  - F-20261204-02（high）P0-2 对局 HUD 头像没有装备头像框
  - F-20261204-03（high）P1-3 将军/被将提示小气且遮挡时钟；要大气文案+特效+抖动+新特效类型+3 个新皮肤条件

## 5. 关键决策

- ADR-0001 ADR-0001 · 四域并行 + 契约先行 + 双通道验收
- ADR-0002 ADR-0002 · 第二轮方向：AI 数据校准 + 人格化受限成长 + 公平收藏
- ADR-0003 ADR-0003 · v1.4：军师点拨 + 外观扩充 + 落子无悔

## 6. 验证与健康

- 检查：aiBench ok · npm run aibench PASS 32 局面 1805ms · move 变化 0/32（v1.4 未调参，configVersion 仍 4）；aiCalibrate ok · v1.3 数据保留：PASS 58.9s/120s；v1.4 未调参未重跑；aiPlayoff ok · v1.3 数据保留：PASS 30 局 65.0%；v1.4 未调参未重跑；bench ok · 无头软件 canvas dpr2；并发会话负载下测（v1.2 空闲 2.96ms），<12ms 门禁内，空闲可复测；browser ok · dev(5175) v1.4 E2E：军师点拨真实 Worker 面板(hintLevel=10/hintUses=2)、第 4 阶落子无悔引导、收藏三分类/头像框、上传 405 优雅、导出 xiangqi-数据.json、零 console 错误；build ok · v1.3.0 线上 8080；v1.4.0 已构建待用户确认发布（npm run deploy；可回滚 v1.3.0）；coachHint ok · analyzeHint ≈3.1s（L10 2900ms + forecast ~110ms）；worker coach 通道；30s 超时兜底；默认 findBestMove 零变化；lanFeedback ok · 线上启用：POST /api/feedback 写 data/feedback.jsonl；浏览器 E2E 上传 ok count=1（测试数据已清理），feedbackCount=0；verify 自检通过；playerFeedback ok · v1.4.0 预览实测：11 条 feedback 已 triage 到 9 张 v1.5 任务卡；2 份玩家上传快照（data/feedback-preview.jsonl）；逐条根因/证据见 docs/PLAYER-FEEDBACK-2026-12-04.md；release ok · 2026-12-03 发布 v1.3.0：npm run deploy 原子切换 + 8080 server 重启加载数据通道 + 生产浏览器 E2E 复验；snapshot ok · 29 场景 + contact.png（v1.4 26 + 新增反馈取证 no-undo-guide / no-undo-guide-tap / play-hud-frame；含 hint-coach/skin-*/collection-skins-*/menu-frame）；test ok · 125/125（rules 30 · ai 29 · app 40 · growth-view 9 · ui 9 · coach 14；含 v1.4 军师点拨/落子无悔/头像框/可读性门禁）；uiSkins ok · test/ui.test.js 9 项：8 棋盘/8 棋子/6 头像框 id 对齐 + WCAG 对比度门禁（字色最低 4.97≥4.0；外缘最低 1.83≥1.6）；v15Plan ok · v1.5 批次 A（P0 修复 T-01/02/09）→ B（军师 3 步推演 T-03 / 战报特效 T-04 / 解锁稀缺 T-05）→ C（时间限制 T-06 / 段位积分 T-07 / 横屏 T-08）；verify ok · npm run verify PASS（v1.4.0）：文件/导出面/125 测试/29 截图/LAN 数据通道 全绿
- 快照：29 个 · shots/contact.png
- 健康数据 gitHead：23f34f7（当前 HEAD e708744，已过期：重新验证并更新 health.json）

## 7. 仓库地图

- docs/CONTRACT.md — 冻结接口契约（v1.4 增量在 §14）
- docs/ROADMAP-v1.1.md — 第二轮路线图：数据校准 + 人格化成长 + 公平收藏
- src/rules/index.js — 规则引擎（perft 对拍；冻结）
- src/ai/levels.js — 十阶唯一调参源：身份/评分带/learn + configVersion=4 + HINT_LEVEL_ID
- src/ai/persona.js — 今日手风/硬评分带/人格 profile
- src/ai/growth.js — 受限成长：杀型/复盘/坏着/换谱/衰减
- src/scenes/play.js — 对局：棋士 HUD/落印结算/本局收获弹层/一键装备/悔棋之约
- src/game/progress.js — 存档 v2：进度/历史/成就/收藏/棋力/AI记忆/未读/导出
- src/scenes/collection.js — 棋缘：档案/收藏/棋士录/荣誉 + 成长时间线 + 未读
- src/render/skins.js — 棋盘/棋子皮肤 token（缓存按 id 失效）
- tools/calibrate.mjs — 相邻阶自对弈门禁（快速限时/节点预算）
- tools/aibench.mjs — 固定局面回归基线（aibench.json）

## 8. 协作约束摘要

- 团队模式：一个会话 = Lead + 按需创建的队友；Lead 负责契约/集成/验收/发布，执行按任务卡交给队友。
- 写域隔离：rules 冻结非必要不改；AI（src/ai）与 UI（src/render + 指定 scenes）各一队友；其余 Lead。跨域先发消息。
- 契约先行：docs/CONTRACT.md 冻结接口；破坏性变更先改契约再改代码，并通知 Lead。
- 快速迭代：每个提交可运行；先无头截图/真浏览器 E2E 验收再提交；小步 commit。
- 上下文纪律：下次要用的信息进 project/ 或测试；队友只拿 task pack，不给整个仓库。
- 公平红线：外观/称号/成就不得影响棋局与信息量；不做对局内动态放水/加难。
- 生产红线：8080 只读 dist；发布只用 npm run deploy 并经用户确认；开发服务器 5175 不对外。

## 9. 交接元数据

- git：branch master · head e708744 · dirty true
- versions：xiangqi-master 1.4.0 · node 24
- toolkit：game-forge 0.6.0
- generatedAt：2026-12-04T19:10:05+08:00
- stats：lines 111 · tokenEstimate 3659

