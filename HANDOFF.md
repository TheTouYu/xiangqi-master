# HANDOFF · xiangqi-master · v1.2.0 已发布；v1.3 启动：AI 再强化（真实对局参考）+ 棋士成长可视化（选关页一眼可见）

## 0. 新会话开场白

读 HANDOFF.md 和 AGENTS.md，运行 npm run forge:status；从 §2「目标与下一步」继续。
团队模式、模块化、快速迭代、技能套件迭代、上下文纪律约束见 AGENTS.md；本文件由 node bin/forge.mjs handoff 生成，不要手改。

## 1. 状态一句话

xiangqi-master v1.2.0（game）· v1.2.0 已发布；v1.3 启动：AI 再强化（真实对局参考）+ 棋士成长可视化（选关页一眼可见）
- 目标：active 3 个 · 开放 P0/P1 债务 1 个 · 健康数据 ok
- 交接：branch master · head aceedf7 · 工作区 有未提交改动

## 2. 目标与下一步

1. 【已完成】G1 中国象棋规则引擎（perft 对拍）（P1）
2. 【已完成】G2 10 级 AI（Worker 非阻塞）（P2）
3. 【已完成】G3 生产级 UI + 解锁 + 局域网部署（P3）
4. 【已完成】G4 双通道验收 + 原子发布工具链（P4）
5. 【进行中】G5 P1 数据闭环：本地记录/难度票/导出已完成；LAN /api/feedback + tuning-report 待做（P5）
6. 【已完成】G6 P1.5 AI 人格化与受限成长（评分带/手风/复盘学习）（P6）
7. 【已完成】G7 P2 公平收藏（progress v2/称号/皮肤/成就/棋缘页/棋士录）（P7）
8. 【已完成】G8 v1.2 收获感知 + 悔棋之约 + AI 首轮强化（v1.2.0 已发布）（P8）

### 下一步

1. v1.3：AI 再强化（引擎+L6-L10，参考认真局；新旧自对弈≥20局+calibrate/aibench+L10时限）与棋士成长可视化（先冻结纯函数 view-model 契约，再 ui-dev 选关页展示评级/成长偏移/复盘次数/杀型/手风/成长阶段）；固定导出路径或补 LAN 上传
2. 先读玩家真实数据：/sdcard/Download/xiangqi-v1.2-数据.json（备份 /sdcard/Download/DSH-Go/棋圣象棋/玩家数据-2026-12-03.json）；认真局=每手≥3s（14 局：L6 1W1L、L7 1W、L8 1W3L、L9 0W6L），快速局忽略；复盘见 docs/PLAYER-DATA-2026-12-03.md
3. AI 再强化：以认真局为参考，继续引擎/搜索/评估增强与 L6-L10 重调（L1-L3 保持新手友好）；目标新配置 vs v1.2 同时间自对弈 ≥20 局胜率明显 >50%，并过 npm run calibrate + npm run aibench + L10<3.5s；记录 docs/TUNING.md
4. 成长可视化：新增纯函数 view-model 模块（建议 src/game/ai-growth-view.js，只读 levels/band + progress.aiMemory + persona profile），选关页每行/详情突出展示：当前评级/成长偏移、已复盘 N 次、学会的杀型/换谱、今日手风、成长阶段/进度条；只展示、不影响棋局与信息量
5. 模块化实施：先改 docs/CONTRACT.md 冻结 view-model 字段与选关交互，再按写域并行 ai-dev（src/ai/**+test/ai）与 ui-dev（src/render/** + scenes levels/menu/collection），Lead 负责 progress/app/play/集成/测试/发布
6. 数据通道：固定导出文件名/路径（如 /sdcard/Download/xiangqi-数据.json）或实现 LAN POST /api/feedback + tuning-report，避免再遇到浏览器缓存 URI 不可读

## 3. 最近迭代

### 2026-12-03 · retro R-20261203-05
- 摘要：v1.3 启动：读取玩家导出真实对局数据（23 局；认真局=每手≥3s 共 14 局：L6 1W1L、L7 1W、L8 1W3L、L9 0W6L；快速局忽略），复盘落盘 docs/PLAYER-DATA-2026-12-03.md；玩家确定下一轮只做两件事：① AI 再强化 ② 选关页棋士成长可视化（一眼看到 AI 当前成长状态）。v1.2.0 生产正常，本轮无代码改动；玩家数据已备份到交付目录。
- 提交：2 个（8129d12..HEAD）
- 完成：chore(handoff): v1.2.0 健康数据与交接同步；feat(v1.2): 让收获被看见 + 悔棋之约 + AI 引擎与十阶强化（v1.2.0）
- 摩擦：[tooling/med] 玩家粘贴的 file:///Android/data/mark.via 缓存 URI 不可读；实际导出文件在 /sdcard/Download/xiangqi-v1.2-数据.json 可读，需固定导出路径或 LAN 上传；[content/med] 认真局样本仅 14 局（>=3s/手，集中 L6-L9），低于 30 局，AI 调参只作方向参考；快速局不可用；[team/med] v1.3 两件事跨 AI/UI 写域，需先冻结 growth view-model 契约再并行，避免跨域返工
- 决策：ADR-0001、ADR-0002
- 下一步：v1.3：AI 再强化（引擎+L6-L10，参考认真局；新旧自对弈≥20局+calibrate/aibench+L10时限）与棋士成长可视化（先冻结纯函数 view-model 契约，再 ui-dev 选关页展示评级/成长偏移/复盘次数/杀型/手风/成长阶段）；固定导出路径或补 LAN 上传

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
- 风险：玩家数据获取方式脆弱：粘贴的 file:///Android/data/mark.via 缓存不可读；本次实际导出在 /sdcard/Download 可读；下轮需固定导出路径或 LAN 上传
- 风险：认真局样本仅 14 局（>=3s/手，集中 L6-L9，未达 30），AI 调参只作方向参考、勿过度拟合；快速局不可用
- 风险：成长可视化若设计过度可能泄露 AI 内部信息或变成数值攀比；只展示玩家已能感知的成长（复盘/杀型/手风/评级带），不透露搜索细节

## 5. 关键决策

- ADR-0001 ADR-0001 · 四域并行 + 契约先行 + 双通道验收
- ADR-0002 ADR-0002 · 第二轮方向：AI 数据校准 + 人格化受限成长 + 公平收藏

## 6. 验证与健康

- 检查：aiBench ok · npm run aibench PASS 32 局面 2456ms · move 变化 0；aiCalibrate ok · npm run calibrate PASS 49.3s（硬门禁 L10 3:1 L9；高阶小样本 WARN）；bench ok · 无头软件 canvas dpr2；browser ok · dev(5175)+生产(8080) v1.2 E2E · worker=true · 收获弹层/一键装备/未读/导出下载 · 零 console 错误；build ok · dist v1.2.0 · .releases 原子发布（保留 v1.1.0 可回滚）；snapshot ok · 17 场景 + contact.png（含本局收获/一键装备）；test ok · 82/82（rules 30 · ai 24 · app 28）；verify ok · 文件/导出面/测试/截图 全绿
- 快照：17 个 · shots/contact.png
- 健康数据 gitHead：aceedf7（与当前 HEAD 一致）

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

- git：branch master · head aceedf7 · dirty true
- versions：xiangqi-master 1.2.0 · node 24
- toolkit：game-forge 0.2.0
- generatedAt：2026-12-03T16:30:38+08:00
- stats：lines 103 · tokenEstimate 2855

