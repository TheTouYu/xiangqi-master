# HANDOFF · xiangqi-master · v1.7.0 候选已实施并验收（AI 修复/战败复盘/时间档/段位积分，201 测试 · 65 快照 · E2E 全绿）；8080 生产仍 v1.6.0 运行中，发布待用户确认；T-08 横屏下会话第一任务

## 0. 新会话开场白

读 HANDOFF.md 和 AGENTS.md，运行 npm run forge:status；从 §2「目标与下一步」继续。
团队模式、模块化、快速迭代、技能套件迭代、上下文纪律约束见 AGENTS.md；本文件由 node bin/forge.mjs handoff 生成，不要手改。

## 1. 状态一句话

xiangqi-master v1.7.0（game）· v1.7.0 候选已实施并验收（AI 修复/战败复盘/时间档/段位积分，201 测试 · 65 快照 · E2E 全绿）；8080 生产仍 v1.6.0 运行中，发布待用户确认；T-08 横屏下会话第一任务
- 目标：active 4 个 · 开放 P0/P1 债务 1 个 · 健康数据 ok
- 交接：branch master · head e375cb3 · 工作区 有未提交改动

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

1. v1.7.0 发布确认：用户复核发布候选（8000 预览 http://192.168.5.10:8000/ 或构建 .releases/v-2026-12-04T18-05-39-116）→ 确认后 npm run deploy；8080 现为 v1.6.0 运行中（回滚 .releases/v-2026-12-04T16-05-02-943）
2. T-08 横屏适配（批次 C 收尾，决策点 5 已定先对局）：config layoutFor/BOARD_LANDSCAPE/LAYOUT_LANDSCAPE + play 布局参数化 + frame.js 布局注入 + 方向切换 + landscape-* 快照 + E2E；契约 §20
3. L6-L10 再校准：需 ≥20 局真实认真局（现有 2 份上传）；v1.7 AI 修复后首日观察 → npm run playoff / tuning-report / feedback-report 再评估
4. 交付归档：/sdcard/Download/DSH-Go/棋圣象棋/v1.7.0-发布/（tar.gz + 关键截图 + 版本说明 + 二维码）
5. 线上观察 8080 v1.6.0（运行中）：玩家新反馈 F-01/02 已修复，v1.7.0 发布后收集新数据；注意旧档迁移已实测通过
6. 下会话开场：读 HANDOFF.md、AGENTS.md、docs/PLAYER-FEEDBACK-2026-12-04.md，按 §2 继续：v1.7.0 发布确认 → T-08 横屏 → L6-L10 再校准

## 3. 最近迭代

### 2026-12-05 · retro R-20261205-01
- 摘要：v1.6.0（v1.5 批次 B）已发布上线 8080（2026-12-05 00:05 +08）：npm run deploy --keep=8 原子切换 .releases/v-2026-12-04T16-05-02-943（零窗口，未重启 8080），线上 build.json v1.6.0；生产浏览器 E2E 全绿零 console（军师推演 3 步/重播/收起、战报四态、动效开关、特效皮肤、收藏特效分类、结算单局 1 件+下一件进度、v1.5-A 全量）；数据兼容实测：伪 v1.5.0 旧档自动迁移（解锁/胜负/棋力/已装备/旧设置/引导标记保留，自动补 fx.flash 与 motion），刷新后进度/新统计/装备原样；data/feedback.jsonl 2 份玩家上传未动；8000 预览服已停
- 提交：2 个（8dc8a7e..HEAD）
- 完成：chore(handoff): v1.5-B 交接包刷新（health/HEAD 同步，8000 预览待复核）；docs(v1.5-b): 契约 §16 / 体验验收清单 / README / AGENTS / 玩家反馈 §10 回填 + 反馈与任务收口 + 交接包
- 决策：ADR-0001、ADR-0002、ADR-0003
- 下一步：线上观察 v1.6.0 首日反馈；异常可原子回滚 v1.5.0（.releases/v-2026-12-04T13-52-05-391）；批次 C 开工前确认决策点 2/3/5 → T-06 时间档 → T-07 段位积分 → T-08 横屏；交付归档 v1.6.0-发布

### 2026-12-05 · retro R-20261205-02
- 摘要：v1.7 已实施并验收（v1.7.0 候选，未发布）：① 玩家上传对局暴露 AI 两个缺陷已修复——L10 根着法稳定排序（exactRoot=false 时 fail-low 上界 + move 编码 tie-break 污染 PV，导致 23 手被将死）+ 搜索长将重复按 rules.detectDraw 判负（L9 送负），aibench 2/32 同分、calibrate PASS 42s、playoff PASS 72.5%、L10>L9 稳定；② 战败复盘（结算入口 + 22px 棋盘回放 + 红方评估曲线 + 棋谱 + 胜负手 chips + 军师指点 worker）；③ 批次 C：时间档 3 档（5+3/15+5/30+10，双方时间池/加秒/超时判负）+ 段位积分 progress v3（I/II/III×100 分、时间倍率、失败不降段、III 段解锁）+ AI 子段 band 内；④ 横屏 T-08 顺延（play.js 布局全量参数化工作量大，竖屏基线不变）。验收：200 测试 / 65 永久快照 / 开发 5175 与 8000 候选构建浏览器 E2E 全绿（含复盘真实点击+军师指点、超时判负、快棋 3 胜通关、选关段时间档/段位）；v1.7.0 候选构建 .releases/v-2026-12-04T17-54-15-556，8000 预览 http://192.168.5.10:8000/，8080 生产仍 v1.6.0 运行中待用户确认发布。
- 提交：10 个（8d01aa6..HEAD）
- 完成：docs(v1.7): 契约 §17-§22 / 体验验收 65 场景 / TUNING AI 修复与段位 / 玩家反馈 §11 / README / AGENTS / 版本 1.7.0；feat(tools): v1.7 永久快照 12 场景 + 浏览器 E2E（时间档/段位/超时/复盘）；feat(game): v1.7 游戏层——战败复盘 + 时间档 3 档 + 段位积分 progress v3；fix(ui): 选关页底部段位行去重——L1-L3 不再重复第二行「新手期·不施压」、成长关闭不重复，仅已复盘/阶段变化（L4+）时在段位行显示成长阶段；levelsInfo 暴露 growthLine/growthStage/growthLabel 门禁；chore(ai): aibench 基线冷却后重建（仅计时基准，move/depth/nodes 不变）；feat(ui): 选关页段位进度与时间档——10 阶行内 IIII/III 三段条+points/300+已通关/通关解锁提示 + 顶部快棋/标准/长考 segmented（5+3/15+5/30+10、×1.3/×1.0/×0.75、持久化，开局按当前档）+ levelsInfo/timeControlInfo debug；feat(ai): v1.7-C 段位细分 I/II/III（评级偏移 + 参数微调，band 内）；fix(ai): L10 根着法排序稳定化 + 长将重复判负（P0/P1）；feat(render): 战败复盘面板——§17.2 冻结导出 / 22px 小棋盘（复用 board+pieces）/ 最后一步金框+起点环 / 军师金箭头+准星 / 红方评估曲线 / 棋谱±3 高亮 / 胜负手 chips / 四按钮；chore(release): v1.6.0 发布 8080（原子切换 + 生产 E2E 全绿 + v1.5.0 旧档迁移/刷新持久化实测）+ 交接包
- 摩擦：[data/med] 玩家真实对局数据（data/feedback.jsonl 第 2 份）直接定位了线上 AI 引擎缺陷，数据闭环价值再次验证；本轮 F-20261205-01/02/03 已归档并关闭；[balance/med] exactRoot=false 根着法排序 bug 说明「null-window 上界 + 并列 tie-break」组合会稳定复现坏着；已加回归矩阵，后续改根搜索必须跑；[tooling/med] test/ui.test.js 复盘像素断言在并发 CPU 高负载下偶发 1 次失败（重跑通过），终验需串行/冷却；[team/med] T-08 横屏未在本会话实施，按决策点 5「先对局」拆为下会话第一任务，避免半成品进发布候选
- 决策：ADR-0001、ADR-0002、ADR-0003
- 下一步：用户确认后 npm run deploy 发布 v1.7.0（回滚 .releases/v-2026-12-04T16-05-02-943）；T-08 横屏为下会话第一任务（契约 §20 草案）；L6-L10 再校准需 ≥20 局真实认真局

## 4. 风险与技术债

- P1 D-001：真实玩家对局数据尚未产生第一批线上上传（通道已交付：LAN POST /api/feedback + tuning-report + 固定导出名）（ai/data，lead，计划 v1.4）
- 风险：【发布候选】v1.7.0 已实施验收但未发布；8080 生产仍 v1.6.0（运行中，uptime 32h+）。发布需用户确认，npm run deploy 原子切换，可回滚 v1.6.0 release
- 风险：【T-08 未做】横屏适配顺延：play.js 竖屏硬编码布局需全量参数化，契约 §20 为草案；下会话第一任务，注意别在未完成时发布半成品
- 风险：【AI 样本】L8/L9 相邻阶自对弈样本小（6-20 局）：L10>L9 稳定、L9>L8 均势开局 4-2 无系统性反转；L8/L9 参数未动，需 ≥20 局真实认真局再校准
- 开放反馈（high/med）：
  - F-20261204-10（med）P2-10 缺少横屏适配（检测横屏自动调整布局）

## 5. 关键决策

- ADR-0001 ADR-0001 · 四域并行 + 契约先行 + 双通道验收
- ADR-0002 ADR-0002 · 第二轮方向：AI 数据校准 + 人格化受限成长 + 公平收藏
- ADR-0003 ADR-0003 · v1.4：军师点拨 + 外观扩充 + 落子无悔

## 6. 验证与健康

- 检查：aiBench ok · npm run aibench PASS 32 局面 · move 2/32（v1.7-A 修复后同分并列 2 处，基线已更新；末次复跑 0/32）；aiCalibrate ok · v1.7-A 修复后 PASS 42.0s/120s；L9→L10 3-2 未反转；WARN L4→L5 67% / L6→L7 1-2 / L7→L8 2-4（小样本观察）；aiPlayoff ok · v1.7-A 修复后 PASS 20 局：新 13 / 旧 4 / 和 3，得分率 72.5%、决出胜率 76.5%；分阶 L10 100%；bench ok · 无头 canvas dpr2 90 帧 5.88ms（<12ms 门禁）；browser ok · 开发 5175 与 8000 v1.7.0 候选构建浏览器 E2E 全绿零 console：选关页时间档真实点选/棋阶行开局、快棋加秒/超时判负/记录 tc、快棋 3 胜通关、复盘真实点击/胜负手/军师指点 worker、v1.5-B 全量；build ok · v1.7.0 候选构建 .releases/v-2026-12-04T18-05-39-116（build.json version=1.7.0 builtAt=2026-12-04T18:05:40Z）；未切换 dist；8080 仍 v1.6.0 运行中；coachHint ok · lesson.steps 3 步结构化推演（回放校验/确定性）；phase 文案中局/残局全文无「开局」；默认 findBestMove 零变化；dataPersistence ok · 真浏览器实测 v1.6.0 旧档（progress.v2+settings.v3）→ v3/v4 迁移：解锁/胜场/通关/棋力/外观/设置保留，赢过即通关 300，时间档补标准；零 console；determinism ok · v1.7 永久快照确定性：13 个新增场景两个独立进程 sha256 逐字节一致（determinism PASS，65 场景套件）；修复 random deviceId / 累积 game.time 两处非确定性的机制保留；feedback ok · v1.4 预览 11 条反馈：A 批关闭 5 条 + B 批关闭 3 条（F-03/04/06）；剩 C 批 3 条（F-08/09/10 planned）；lanFeedback ok · 8080 data/feedback.jsonl 保持 2 份玩家真实上传未动；8000 候选使用独立预览文件；verify 数据通道 PASS；preview ok · 8000 预览服运行中：v1.7.0 候选 .releases/v-2026-12-04T18-05-39-116（http://192.168.5.10:8000/，build.json 1.7.0）；8080 生产 v1.6.0 未动；release ok · 未发布：发布候选 .releases/v-2026-12-04T18-05-39-116（v1.7.0）；8080 仍 v1.6.0 运行中；用户确认后 npm run deploy，回滚目标 .releases/v-2026-12-04T16-05-02-943；review ok · src/game/review.js 单测 8 项 + test/ui.test.js 复盘面板绘制/热区/确定性 + play.debug.reviewInfo 集成测试；snapshot ok · 65 场景 + contact.png（v1.7 新增 12：time-* 5 / result-* 3 / review-* 4）；v1.7 13 场景双进程逐字节一致 determinism PASS；QA 逐张复核 65/65 无 P1/P2；test ok · 201/201（rules 30 · ai 39 · app 60 · growth-view 9 · ui 28 · coach 20 · review 8 · progress 7；含 v1.7 AI 修复/时间档/段位/复盘/迁移断言）；uiSkins ok · test/ui.test.js 28 项：外观/对比度/特效/设置布局 + levels 页段位/时间档布局/像素门禁 + 复盘面板；verify ok · npm run verify PASS（v1.7.0）：6/6 全绿（文件/引擎导出面/201 测试/65 截图 dpr1/LAN 数据通道/feedback-report）
- 健康数据 gitHead：7185333（当前 HEAD e375cb3，已过期：重新验证并更新 health.json）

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

- git：branch master · head e375cb3 · dirty true
- versions：xiangqi-master 1.7.0 · node 24
- toolkit：game-forge 0.6.0
- generatedAt：2026-12-05T02:16:26+08:00
- stats：lines 103 · tokenEstimate 4194

