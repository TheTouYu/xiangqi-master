# HANDOFF · xiangqi-master · v1.0 已上线（局域网 8080 冻结生产版）；第二轮 v1.1 启动：AI 数据校准 + 人格化受限成长 + 公平收藏

## 0. 新会话开场白

读 HANDOFF.md 和 AGENTS.md，运行 npm run forge:status；从 §2「目标与下一步」继续。
团队模式、模块化、快速迭代、技能套件迭代、上下文纪律约束见 AGENTS.md；本文件由 node bin/forge.mjs handoff 生成，不要手改。

## 1. 状态一句话

xiangqi-master v1.0.0（game）· v1.0 已上线（局域网 8080 冻结生产版）；第二轮 v1.1 启动：AI 数据校准 + 人格化受限成长 + 公平收藏
- 目标：active 4 个 · 开放 P0/P1 债务 3 个 · 健康数据 ok
- 交接：branch master · head fb7c744 · 工作区 有未提交改动

## 2. 目标与下一步

1. 【已完成】G1 中国象棋规则引擎（perft 对拍）（P1）
2. 【已完成】G2 10 级 AI（Worker 非阻塞）（P2）
3. 【已完成】G3 生产级 UI + 解锁 + 局域网部署（P3）
4. 【已完成】G4 双通道验收 + 原子发布工具链（P4）
5. 【进行中】G5 v1.1 P1：AI 数据采集与校准闭环（反馈/目标带/calibrate）（P5）
6. 【进行中】G6 v1.1 P1.5：AI 人格化与受限成长（评分带/波动/复盘学习）（P6）
7. 【进行中】G7 v1.1 P2：公平收藏（progress v2/称号/皮肤/成就/棋士录）（P7）
8. 【进行中】G8 v1.1 验收与原子发布（P8）

### 下一步

1. 开场确认生产 8080 存活（未存活则 npm run serve:lan）；取任务包 npm run forge -- task pack T-20261203-01（数据闭环），UI 并行取 T-20261203-06；开发用 npm run dev（5175），绝不直接动 dist
2. P1 数据闭环：对局记录 + 结算难度票 + LAN POST /api/feedback + 本地导出 + tuning-report（越早越好）
3. P1 校准门禁：calibrate/aibench 升级 + levels configVersion + docs/TUNING.md
4. P1.5 人格化：levels 评分带/风格/开局池 + src/ai/persona.js + worker 协议 + calibrate 方差矩阵
5. 并行 P2 收藏底座：progress v2 + cosmetics 引擎 + 称号 + render/skins.js + 装扮页骨架（写域分离）
6. 每步 npm test/snapshot/browser E2E 后 commit；v1.1 完成经用户确认再用 npm run deploy 原子上线

## 3. 最近迭代

### 2026-12-03 · retro R-20261203-01
- 摘要：第一轮 v1.0 全部交付并上线局域网（8080 生产冻结版，原子发布工具就绪）；用户试玩后确认第二轮方向：AI 数据校准闭环 + 人格化受限成长 + 公平收藏体系，任务卡 8 张已建
- 提交：5 个（journal:2026-12-03..HEAD）
- 完成：docs: v1.1 增补 AI 人格化与受限成长设计（状态波动/复盘学习/评分带）；docs: v1.1 路线图草案（AI 数据校准闭环 + 公平仪式感留存体系）；feat(deploy): 原子版本发布 npm run deploy + ETag/no-cache 缓存策略 + 发布隔离文档；feat(deploy): 局域网生产服务器 serve:lan (0.0.0.0:8080) + README/二维码；feat: 弈境·中国象棋 v1.0.0
- 摩擦：[tooling/med] module worker 的 top-level await 会丢启动期消息，已在契约/AGENTS 中记为红线；[docs/med] 兵/卒吃法争议以权威 perft 定案，测试预期错时改测试不改规则
- 决策：ADR-0001、ADR-0002

### 2026-12-03 · v1.0 首轮交付（中国象棋 + 10 级 AI + 解锁进度）
- 规则引擎 src/rules/index.js：FEN、伪合法/合法着法、make/unmake、将军/照面/将死/困毙、重复局面/长将/60 回合、中文记谱、isSquareAttacked。
- 10 级 AI src/ai/*：PVS 迭代加深 + 置换表 + 静止搜索 + 空着裁剪 + LMR + 杀手/历史 + 开局库 + Worker；L10 本机 2.9s 内 depth 7（初始）/9（中局）。
- 应用：菜单、选关（10 阶、锁/已通关/胜场）、对局（点选落子/动画/将军/计时/棋谱/吃子/悔棋/提示/认输/退出确认）、结算（败/和/胜、解锁下一阶、棋圣加冕）、进度/设置持久化、WebAudio 合成音效、PWA manifest + 图标。
- 工具链：dev server（5175）、无头截图套件、verify 自检、simulate 自对弈、bench、build 独立 dist、Playwright 浏览器端到端。
- npm test：53/53（rules 30 · ai 12 · app 11）
- perft 44/1920/79666；规则↔AI 快路径 50 局面 diff=0
- 无头截图 8 场景 + contact.png；软件 canvas dpr2 平均 ~7.8ms/帧

## 4. 风险与技术债

- P1 D-001：玩家反馈数据尚未采集，AI 难度无法按真实胜率校准（ai/data，lead，计划 v1.1 P1）
- P1 D-002：自适应/成长可能被玩家认为“被针对”，尚未有披露/开关/硬边界（ai，ai-dev，计划 v1.1 P1.5）
- P1 D-003：首次原子发布迁移（dist 真实目录 → 符号链接）尚未执行（deploy，lead，计划 v1.1 上线时）
- 风险：真实玩家反馈数据尚未采集，目标胜率带只能先用 bot 模型校准
- 风险：AI 自适应/成长可能引发“被针对”观感：必须披露 + 开关 + 评分带硬边界
- 风险：L10 约 2.9s/步，长局体感与耗电未真机复核

## 5. 关键决策

- ADR-0001 ADR-0001 · 四域并行 + 契约先行 + 双通道验收
- ADR-0002 ADR-0002 · 第二轮方向：AI 数据校准 + 人格化受限成长 + 公平收藏

## 6. 验证与健康

- 检查：bench ok · 无头软件 canvas dpr2；browser ok · dev(5175)+dist(8080) 双通道 E2E · worker=true · 零 console 错误；build ok · dist v1.0.0 · 51 文件 · 1.6MB；snapshot ok · 9 场景 + contact.png；test ok · 54/54（rules 30 · ai 12 · app 12）；verify ok · 文件/导出面/测试/截图 全绿
- 快照：9 个 · shots/contact.png
- 健康数据 gitHead：afe628e（当前 HEAD fb7c744，已过期：重新验证并更新 health.json）

## 7. 仓库地图

- docs/CONTRACT.md — 冻结接口契约（规则/AI/渲染/调试钩子）
- docs/ROADMAP-v1.1.md — 第二轮路线图：AI 数据校准 + 人格化受限成长 + 公平收藏
- src/rules/index.js — 规则引擎（perft 44/1920/79666 对拍；改前必须跑全测试）
- src/ai/levels.js — 10 级难度唯一调参源（configVersion；改后必跑 calibrate/aibench）
- src/scenes/play.js — 对局场景：AI 回合/计时/悔棋/提示/结算/解锁/难度反馈（将加）
- src/game/progress.js — 进度/解锁存档（将升 v2：成就/收藏/对局历史）
- src/app.js — 应用总装与场景导航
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

- git：branch master · head fb7c744 · dirty true
- versions：xiangqi-master 1.0.0 · node 24
- toolkit：game-forge 0.2.0
- generatedAt：2026-12-03T13:43:48+08:00
- stats：lines 100 · tokenEstimate 2270

