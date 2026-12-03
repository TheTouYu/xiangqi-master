# HANDOFF · xiangqi-master · v1.1.0 已发布（局域网 8080）：仪式感/公平收藏/AI 棋士人格与受限成长

## 0. 新会话开场白

读 HANDOFF.md 和 AGENTS.md，运行 npm run forge:status；从 §2「目标与下一步」继续。
团队模式、模块化、快速迭代、技能套件迭代、上下文纪律约束见 AGENTS.md；本文件由 node bin/forge.mjs handoff 生成，不要手改。

## 1. 状态一句话

xiangqi-master v1.1.0（game）· v1.1.0 已发布（局域网 8080）：仪式感/公平收藏/AI 棋士人格与受限成长
- 目标：active 1 个 · 开放 P0/P1 债务 2 个 · 健康数据 ok
- 交接：branch master · head c65aad3 · 工作区 有未提交改动

## 2. 目标与下一步

1. 【已完成】G1 中国象棋规则引擎（perft 对拍）（P1）
2. 【已完成】G2 10 级 AI（Worker 非阻塞）（P2）
3. 【已完成】G3 生产级 UI + 解锁 + 局域网部署（P3）
4. 【已完成】G4 双通道验收 + 原子发布工具链（P4）
5. 【进行中】G5 v1.1 P1：AI 数据采集与校准闭环（本地记录/难度票已完成；LAN 上传与 tuning-report 待做）（P5）
6. 【已完成】G6 v1.1 P1.5：AI 人格化与受限成长（评分带/手风/复盘学习）（P6）
7. 【已完成】G7 v1.1 P2：公平收藏（progress v2/称号/6 棋盘/5 棋子/20 成就/棋缘页/棋士录）（P7）
8. 【已完成】G8 v1.1 验收与原子发布（v1.1.0 已上线 8080）（P8）

### 下一步

1. 玩家试玩收集难度票；补 LAN /api/feedback + 导出 + tuning-report + calibrate/aibench 后按目标胜率带调一档；再做中断恢复/离线缓存与收藏扩展
2. 玩家试玩 v1.1 收集难度票；下一轮补 LAN /api/feedback + 导出 + tuning-report + calibrate/aibench，然后按目标胜率带调一档；再做中断恢复/离线缓存与收藏扩展
3. 玩家试玩 v1.1：用结算三档难度票与 matchHistory/feedbackStats 收集真实手感；先观察样本 ≥30 再调 AI
4. 补完 P1 剩余：局域网 POST /api/feedback（匿名、4KB 校验）+ 本地导出 JSON + tools/tuning-report；calibrate/aibench 门禁
5. 有真实反馈后按目标胜率带调参：一次一档（blunder/noise → timeMs → 开局库 → depth），记录 docs/TUNING.md
6. 收藏扩展：通关证书 PNG、换肤过渡、棋缘页滚动与更多皮肤；复盘回放（P3）

## 3. 最近迭代

### 2026-12-03 · retro R-20261203-03
- 摘要：v1.1.0「弈境·棋缘」交付并原子发布：AI 棋士人格（10 阶道号/风格/棋训/今日手风/硬评分带，configVersion=2）+ 受限成长（L4+ 复盘换谱/坏着记忆/杀型防守，可关有披露）+ 公平收藏（6 棋盘/5 棋子/6 称号/20 成就/棋缘四页/AI 棋士录）+ 结算落印仪式与难度票 + 存档 v2 自动迁移。验证：npm test 79/79、verify 全绿、snapshot 15 场景、browser E2E 通过、bench 3.67ms/帧；8080 原子发布 v1.1.0（首次 dist→releases 迁移完成，可回滚）。
- 提交：2 个（1e4d321..HEAD）
- 完成：chore(handoff): v1.1.0 健康数据与交接同步（8080 生产 v1.1.0）；feat(v1.1): 弈境·棋缘 — AI 棋士人格与受限成长 + 公平收藏与落印仪式（v1.1.0）
- 摩擦：[tooling/med] npm test 与 bench/snapshot 并行时旧 L10 时限用例偶发 depth=6，验收需单跑；[team/med] 跨域静态 id 契约只应约束集合，不能按数组顺序校验（skins.js 曾因此启动失败）
- 决策：ADR-0001、ADR-0002
- 下一步：玩家试玩收集难度票；补 LAN /api/feedback + 导出 + tuning-report + calibrate/aibench 后按目标胜率带调一档；再做中断恢复/离线缓存与收藏扩展

### 2026-12-03 · v1.0 首轮交付（中国象棋 + 10 级 AI + 解锁进度）
- 规则引擎 src/rules/index.js：FEN、伪合法/合法着法、make/unmake、将军/照面/将死/困毙、重复局面/长将/60 回合、中文记谱、isSquareAttacked。
- 10 级 AI src/ai/*：PVS 迭代加深 + 置换表 + 静止搜索 + 空着裁剪 + LMR + 杀手/历史 + 开局库 + Worker；L10 本机 2.9s 内 depth 7（初始）/9（中局）。
- 应用：菜单、选关（10 阶、锁/已通关/胜场）、对局（点选落子/动画/将军/计时/棋谱/吃子/悔棋/提示/认输/退出确认）、结算（败/和/胜、解锁下一阶、棋圣加冕）、进度/设置持久化、WebAudio 合成音效、PWA manifest + 图标。
- 工具链：dev server（5175）、无头截图套件、verify 自检、simulate 自对弈、bench、build 独立 dist、Playwright 浏览器端到端。
- npm test：53/53（rules 30 · ai 12 · app 11）
- perft 44/1920/79666；规则↔AI 快路径 50 局面 diff=0
- 无头截图 8 场景 + contact.png；软件 canvas dpr2 平均 ~7.8ms/帧

## 4. 风险与技术债

- P1 D-001：真实玩家反馈尚未跨设备汇总，AI 难度无法按真实胜率校准（本地难度票已采集）（ai/data，lead，计划 v1.2）
- P1 D-008：AI 人格/成长缺 calibrate、aibench 工具与真实样本门禁（ai/calibration，ai-dev，计划 v1.2）
- 风险：AI 人格/成长只有单元级硬边界门禁，缺 calibrate/aibench 与真实玩家样本；真实强度观感待试玩验证
- 风险：AI 复盘成长可能被玩家视为「被针对」：已披露 + 可关 + 硬边界，仍需观察反馈
- 风险：L10 约 2.9s/步，长局体感与耗电未真机复核；无对局中断恢复，刷新/切后台会丢当前局

## 5. 关键决策

- ADR-0001 ADR-0001 · 四域并行 + 契约先行 + 双通道验收
- ADR-0002 ADR-0002 · 第二轮方向：AI 数据校准 + 人格化受限成长 + 公平收藏

## 6. 验证与健康

- 检查：bench ok · 无头软件 canvas dpr2；browser ok · dev(5175) E2E · worker=true · 结算仪式+难度票+棋缘四 Tab · 零 console 错误；build ok · dist v1.1.0 · .releases 原子发布 · 首次迁移完成（旧 dist 保留可回滚）；snapshot ok · 15 场景 + contact.png；test ok · 79/79（rules 30 · ai 24 · app 25）；verify ok · 文件/导出面/测试/截图 全绿
- 快照：15 个 · shots/contact.png
- 健康数据 gitHead：2eb96fe（当前 HEAD c65aad3，已过期：重新验证并更新 health.json）

## 7. 仓库地图

- docs/CONTRACT.md — 冻结接口契约（规则/AI/渲染/场景/调试钩子；v1.1 增量在 §11）
- docs/ROADMAP-v1.1.md — 第二轮路线图：AI 数据校准 + 人格化受限成长 + 公平收藏
- src/rules/index.js — 规则引擎（perft 44/1920/79666 对拍；冻结，改前必须跑全测试）
- src/ai/levels.js — 10 阶唯一调参源：身份/评分带/learn + configVersion=2
- src/ai/persona.js — 今日手风/硬评分带/人格 profile（纯函数，可复现）
- src/ai/growth.js — 受限成长：杀型识别/复盘/坏着记忆/换谱/衰减（纯函数）
- src/scenes/play.js — 对局场景：棋士 HUD/结算落印仪式/成就/棋力/复盘/难度票
- src/game/progress.js — 存档 v2：解锁/对局历史/成就/收藏/棋力/AI 记忆（自动迁移 v1）
- src/game/cosmetics.js — 公平收藏定义：6 棋盘/5 棋子/6 称号/20 成就 + 解锁判定
- src/scenes/collection.js — 棋缘页：棋力档案/收藏/棋士录/荣誉四 Tab
- src/render/skins.js — 棋盘/棋子皮肤 token（离屏缓存按 token.id 失效）
- tools/deploy.mjs — 原子发布：npm run deploy（构建 .releases + 原子切 dist）

## 8. 协作约束摘要

- 团队模式：一个会话 = Lead + 按需创建的队友；Lead 负责契约/集成/验收/发布，执行按任务卡交给队友。
- 写域隔离：rules 冻结非必要不改；AI（src/ai）与 UI（src/render + 指定 scenes）各一队友；其余 Lead。跨域先发消息。
- 契约先行：docs/CONTRACT.md 冻结接口；破坏性变更先改契约再改代码，并通知 Lead。
- 快速迭代：每个提交可运行；先无头截图/真浏览器 E2E 验收再提交；小步 commit。
- 上下文纪律：下次要用的信息进 project/ 或测试；队友只拿 task pack，不给整个仓库。
- 公平红线：外观/称号/成就不得影响棋局与信息量；不做对局内动态放水/加难。
- 生产红线：8080 只读 dist；发布只用 npm run deploy 并经用户确认；开发服务器 5175 不对外。

## 9. 交接元数据

- git：branch master · head c65aad3 · dirty true
- versions：xiangqi-master 1.1.0 · node 24
- toolkit：game-forge 0.2.0
- generatedAt：2026-12-03T14:10:25+08:00
- stats：lines 104 · tokenEstimate 2567

