# HANDOFF · xiangqi-master · v1.2.0 已发布（局域网 8080）：收获被看见（自动弹层/一键装备/未读/悔棋之约）+ AI 引擎与十阶强化

## 0. 新会话开场白

读 HANDOFF.md 和 AGENTS.md，运行 npm run forge:status；从 §2「目标与下一步」继续。
团队模式、模块化、快速迭代、技能套件迭代、上下文纪律约束见 AGENTS.md；本文件由 node bin/forge.mjs handoff 生成，不要手改。

## 1. 状态一句话

xiangqi-master v1.2.0（game）· v1.2.0 已发布（局域网 8080）：收获被看见（自动弹层/一键装备/未读/悔棋之约）+ AI 引擎与十阶强化
- 目标：active 2 个 · 开放 P0/P1 债务 1 个 · 健康数据 ok
- 交接：branch master · head 1e79277 · 工作区 有未提交改动

## 2. 目标与下一步

1. 【已完成】G1 中国象棋规则引擎（perft 对拍）（P1）
2. 【已完成】G2 10 级 AI（Worker 非阻塞）（P2）
3. 【已完成】G3 生产级 UI + 解锁 + 局域网部署（P3）
4. 【已完成】G4 双通道验收 + 原子发布工具链（P4）
5. 【进行中】G5 P1 数据闭环：本地对局记录/难度票/导出已完成；LAN /api/feedback + tuning-report 待做（P5）
6. 【已完成】G6 P1.5 AI 人格化与受限成长（评分带/手风/复盘学习）（P6）
7. 【已完成】G7 P2 公平收藏（progress v2/称号/皮肤/成就/棋缘页/棋士录）（P7）
8. 【已完成】G8 v1.1 验收与原子发布（v1.1.0）（P8）

### 下一步

1. 引导玩家导出对局数据（棋缘→档案→导出 JSON）或补 LAN /api/feedback+tuning-report，攒 ≥30 局真实难度票后再单档校 AI；然后做对局中断恢复/离线缓存/证书动画，并复核 L10 耗电与收获弹层是否打断操作
2. 引导玩家用「棋缘→棋力档案→导出对局数据」导出本地 JSON（或实现 LAN POST /api/feedback + tuning-report），汇总真实难度票与胜负样本
3. 样本 ≥30 后按目标胜率带校验十阶（先 calibrate/aibench 门禁）；中段仍偏难/偏易再单档调参并记 docs/TUNING.md
4. 体验债：对局中断恢复（刷新/切后台不丢局）、Service Worker 离线缓存、L10 思考时间与耗电真机复核
5. 收藏扩展：通关证书 PNG、NEW 首次入场动画/音效、更多皮肤/画像；观察「本局收获」弹层是否打断难度票操作
6. AI 进阶（可选）：坏着挖掘与防守评分偏移、自对弈参数搜索/NNUE-lite；calibrate 高阶对改更长时限口径

## 3. 最近迭代

### 2026-12-03 · retro R-20261203-04
- 摘要：v1.2.0「让收获被看见」已交付并原子发布：结算后自动弹「本局收获」+一键装备+小样预览，棋缘未读红点/成长时间线/棋士画像首次解锁/导出对局 JSON；达成一子定乾坤后「悔棋」变「重开」（悔棋之约）。AI：eval开放线车/将帅压迫、LMR/短时限修复，十阶 configVersion=3（L4-L7 明显加深减失误，rating/band 上移），新增 calibrate（PASS 49.3s，硬门禁 L10 3:1 L9）+ aibench（32 局面 PASS）。验证：npm test 82/82、verify、snapshot 17 场景、dev+生产 8080 浏览器 E2E、bench 2.96ms/帧；8080 已发布 v1.2.0（保留 v1.1.0 可回滚）。
- 提交：1 个（c65aad3..HEAD）
- 完成：docs(v1.1): 复盘/交接包同步 v1.1.0 提交范围与健康数据
- 摩擦：[team/med] AI 强化轮 calibrate 工具反复收敛（快速限时高阶近邻噪声大），需提前固定验收口径与时间盒；[tooling/med] npm test 与 bench/snapshot 并行时 L10 时限用例偶发抖动，验收需单跑；[api/med] 结算后 2.2s 自动弹收获层可能打断玩家点难度票/下一局，需下一轮看真实反馈决定延迟或改横幅
- 决策：ADR-0001、ADR-0002
- 下一步：引导玩家导出对局数据（棋缘→档案→导出 JSON）或补 LAN /api/feedback+tuning-report，攒 ≥30 局真实难度票后再单档校 AI；然后做对局中断恢复/离线缓存/证书动画，并复核 L10 耗电与收获弹层是否打断操作

### 2026-12-03 · v1.0 首轮交付（中国象棋 + 10 级 AI + 解锁进度）
- 规则引擎 src/rules/index.js：FEN、伪合法/合法着法、make/unmake、将军/照面/将死/困毙、重复局面/长将/60 回合、中文记谱、isSquareAttacked。
- 10 级 AI src/ai/*：PVS 迭代加深 + 置换表 + 静止搜索 + 空着裁剪 + LMR + 杀手/历史 + 开局库 + Worker；L10 本机 2.9s 内 depth 7（初始）/9（中局）。
- 应用：菜单、选关（10 阶、锁/已通关/胜场）、对局（点选落子/动画/将军/计时/棋谱/吃子/悔棋/提示/认输/退出确认）、结算（败/和/胜、解锁下一阶、棋圣加冕）、进度/设置持久化、WebAudio 合成音效、PWA manifest + 图标。
- 工具链：dev server（5175）、无头截图套件、verify 自检、simulate 自对弈、bench、build 独立 dist、Playwright 浏览器端到端。
- npm test：53/53（rules 30 · ai 12 · app 11）
- perft 44/1920/79666；规则↔AI 快路径 50 局面 diff=0
- 无头截图 8 场景 + contact.png；软件 canvas dpr2 平均 ~7.8ms/帧

## 4. 风险与技术债

- P1 D-001：真实玩家对局数据仍未汇总到服务器，AI 无法按真实胜率带做数据驱动校准（本地已可导出 JSON）（ai/data，lead，计划 v1.3）
- 风险：calibrate 快速限时下高阶近邻差异小：L7→L8、L8→L9 出现小样本反转（仅 WARN），真实绝对强度只有小样本新旧对比佐证
- 风险：真实玩家数据仍只在各自浏览器本地，未汇总到服务器；本轮 AI 重调依据是单个真人叙事样本，仍需 ≥30 局难度票验证
- 风险：L10 约 2.9s/步，长局体感与耗电未真机复核；无对局中断恢复，刷新/切后台会丢当前局

## 5. 关键决策

- ADR-0001 ADR-0001 · 四域并行 + 契约先行 + 双通道验收
- ADR-0002 ADR-0002 · 第二轮方向：AI 数据校准 + 人格化受限成长 + 公平收藏

## 6. 验证与健康

- 检查：aiBench ok · npm run aibench PASS 32 局面 2456ms · move 变化 0；aiCalibrate ok · npm run calibrate PASS 49.3s（硬门禁 L10 3:1 L9；高阶小样本 WARN）；bench ok · 无头软件 canvas dpr2；browser ok · dev(5175)+生产(8080) v1.2 E2E · worker=true · 收获弹层/一键装备/未读/导出下载 · 零 console 错误；build ok · dist v1.2.0 · .releases 原子发布（保留 v1.1.0 可回滚）；snapshot ok · 17 场景 + contact.png（含本局收获/一键装备）；test ok · 82/82（rules 30 · ai 24 · app 28）；verify ok · 文件/导出面/测试/截图 全绿
- 快照：17 个 · shots/contact.png
- 健康数据 gitHead：1e79277（与当前 HEAD 一致）

## 7. 仓库地图

- docs/CONTRACT.md — 冻结接口契约（v1.2 增量在 §11/§12）
- docs/ROADMAP-v1.1.md — 第二轮路线图：数据校准 + 人格化成长 + 公平收藏
- src/rules/index.js — 规则引擎（perft 对拍；冻结）
- src/ai/levels.js — 十阶唯一调参源：身份/评分带/learn + configVersion=3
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

- git：branch master · head 1e79277 · dirty true
- versions：xiangqi-master 1.2.0 · node 24
- toolkit：game-forge 0.2.0
- generatedAt：2026-12-03T16:15:29+08:00
- stats：lines 103 · tokenEstimate 2679

