# HANDOFF · xiangqi-master · v1.5.0（批次 A P0 修复）已发布 8080；玩家存档在同源 localStorage 自动兼容（刷新不丢、老档自动迁移）；下一批：批次 B

## 0. 新会话开场白

读 HANDOFF.md 和 AGENTS.md，运行 npm run forge:status；从 §2「目标与下一步」继续。
团队模式、模块化、快速迭代、技能套件迭代、上下文纪律约束见 AGENTS.md；本文件由 node bin/forge.mjs handoff 生成，不要手改。

## 1. 状态一句话

xiangqi-master v1.5.0（game）· v1.5.0（批次 A P0 修复）已发布 8080；玩家存档在同源 localStorage 自动兼容（刷新不丢、老档自动迁移）；下一批：批次 B
- 目标：active 4 个 · 开放 P0/P1 债务 1 个 · 健康数据 ok
- 交接：branch master · head 252e270 · 工作区 有未提交改动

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

1. 首日线上观察：让玩家刷新进 v1.5.0 试玩；异常用原子回滚 ln -sfn .releases/v-2026-12-04T02-22-22-098 后 mv -T 到 dist（v1.3.0 保留）
2. 用 npm run feedback-report / tuning-report 汇总玩家上传（v1.5 起快照含 moves，可逐手复盘）；多局真实数据后再评估 L6-L10 校准
3. 批次 B（T-20261204-03/04/05）：军师 3 步双方棋盘推演 + 战报大字/特效/抖动/新特效类型 + 3 个新皮肤条件 + 外观解锁稀缺性（单局≤1/曲线重排）；开前确认决策点 4/6
4. 批次 C（T-20261204-06/07/08）：时间限制 3 档 → AI 每阶 3 段×3 时间档积分（progress v3）→ 横屏适配；开前确认决策点 2/3/5
5. 交付归档：/sdcard/Download/DSH-Go/棋圣象棋/v1.5.0-发布/（release zip + 关键截图 + 版本说明）；8000 预览服可在确认后停止
6. 交接：本会话如结束按 HANDOFF.md 开局；批次 B/C 仍需先处理 docs/PLAYER-FEEDBACK-2026-12-04.md §6 的 5 个待拍板决策点

## 3. 最近迭代

### 2026-12-04 · retro R-20261204-03
- 摘要：v1.5 批次 A（P0 修复）完成并终验：无悔引导卡/锁形按钮+说明面板、对局 HUD 迷你头像框、被将军 chip 移除与将军判定方向 bug 修复、手风重复、开局空态、悔棋之约二次确认+设置可关闭、和棋原因大字+本局棋谱面板、moves 导出/上传、军师 phase 文案+ply 透传、体验门禁（40 永久场景 + feedback-report + AGENTS 门禁）。终验：npm test 147/147、snapshot 40/40 dpr2、verify 81 检查 0 失败、8000 浏览器 E2E 全绿零 console、aibench 32 局面零变化、bench 3.98ms/帧。发布前独立 verifier 审计 pass-with-risks（0 P0），2 个 P1（第4阶起被将页脚不可达 / 快照存档污染+恒真断言）与 6 个 P2 已修复并入回归。8000 预览 v1.5.0 待用户复核，8080 仍 v1.3.0。
- 提交：17 个（1786f8c..HEAD）
- 完成：fix(v1.5-a): 审计修复——被将提示优先级/高亮红边/文案区分、开局提示按悔棋之约状态、锁形图标留白、看棋谱冻结收获浮层、快照场景确定性重置；chore(v1.5-a): 关闭 5 条已修反馈（无悔引导/对局头像框/悔棋之约/和棋原因/moves 与体验门禁）；docs(v1.5-a): 体验验收清单补长将/现状标注 + state 记录批次 A 完成与预览待复核；feat(v1.5-a): 长将判负永久场景 + 将军提示/长将浏览器 E2E 断言；fix(v1.5-a): 长将判负结算尾行与难度票标题重叠（prominent 原因下尾行不再跟随下移）；docs(v1.5-a): 批次 A 实施记录（逐条状态/将军修复/验证/下一步）；feat(v1.5-a): 永久快照场景与浏览器 E2E 证据；fix(v1.5-a): 将军判定方向修复（将军提示/棋谱!/长将判负接线）+ 长将回归测试；chore(v1.5): 版本号 1.5.0（批次 A 待预览复核）；docs(v1.5-a): CONTRACT §15 增量契约 + tuning-report 棋谱摘要 + 开局提示不压字
- 摩擦：[team/med] 首轮永久快照场景受前序场景存档污染（seedGrowth 的 recordWin(5) 触发 clean5），单跑与 all 产物不一致；已改为对局/结算场景开跑前统一 reset 并加单跑/all 字节一致校验；[tooling/med] 内部 verify 全绿仍可能自欺（恒真断言 checkChip=false、截图与单跑不一致）；本轮 fresh-context verifier 抓出 2 个 P1，发布前保留独立审计角色；[tooling/med] verify 的 [4/6] 快照用 dpr1 会覆盖 dpr2 证据，流程固定为 verify 后再跑 dpr2 终图；[perception/med] 第4阶起被将页脚被「落子无悔」文案挡住→玩家只能靠 1.4s toast；已把被将提示优先级提到常驻文案前并加高亮双层红边
- 决策：ADR-0001、ADR-0002、ADR-0003
- 下一步：用户 8000 预览复核（v1.5.0）→ 确认后 npm run deploy 发布 8080（当前生产 v1.3.0，可回滚）；批次 B：T-20261204-03 军师 3 步棋盘推演 / T-20261204-04 战报大字+特效+抖动+3 新皮肤 / T-20261204-05 解锁稀缺性（开前确认决策点 4/6）；批次 C：T-20261204-06 时间限制 3 档 → T-20261204-07 段位积分 → T-20261204-08 横屏（开前确认决策点 2/3/5）；发布后：交付物归档 + feedback-report/tuning-report 汇总玩家上传（v1.5 起含 moves 可逐手复盘）

### 2026-12-04 · v1.3.0 重新发布 8080（LAN IP 变更）
- 发布前门禁：npm test 94/94 全绿；npm run verify 5/5（含 LAN 数据通道 POST /api/feedback 落盘校验）。
- 原子发布：npm run deploy → .releases/v-2026-12-04T02-22-22-098 → dist 符号链接原子切换；8080 服务进程未重启（uptime 连续 ≈ 16.6h），已打开的页面不受影响，刷新进入新构建。
- 线上验证：/build.json 显示 v1.3.0 / builtAt 2026-12-04T02:22:22Z；浏览器 E2E 全绿（成长面板/锁阶/换低一阶/难度票/成就/收获/一键装备/Worker 回着/上传通道/导出数据，零 console 错误）。
- LAN IP 变更：手机 WiFi DHCP 由 192.168.5.6 → 192.168.5.10；服务绑定 0.0.0.0 无需改动，局域网地址更新为 http://192.168.5.10:8080/。
- 交付：重新生成局域网二维码（指向新 IP）；v1.3.0 安装包已归档到 /sdcard/Download/DSH-Go/棋圣象棋/。
- 回滚：上一构建 .releases/v-2026-12-03T09-41-53-608（内容同为 v1.3.0；更早 v1.2.0 release 已按 keep=2 清理）。

## 4. 风险与技术债

- P1 D-001：真实玩家对局数据尚未产生第一批线上上传（通道已交付：LAN POST /api/feedback + tuning-report + 固定导出名）（ai/data，lead，计划 v1.4）
- 风险：【线上观察】v1.3.0 → v1.5.0 已直接切换；首日若玩家反馈异常，可原子回滚到 .releases/v-2026-12-04T02-22-22-098（v1.3.0），不丢玩家存档（存档在玩家浏览器 localStorage，与版本无关）
- 风险：【存档注意】玩家存档=同源 localStorage（xiangqi:*），发布/刷新不丢；但手机 WiFi IP 变化会改变 origin → 换地址访问看不到老存档（建议路由固定 IP）；浏览器清数据/隐私模式会丢
- 风险：【B 待做】战报大字/屏幕特效/抖动/新特效类型 + 3 个新皮肤条件（T-04）；第 4 阶起被将目前靠高亮红边+页脚+1.9s toast，仍非「大气播报」
- 开放反馈（high/med）：
  - F-20261204-03（high）P1-3 将军/被将提示小气且遮挡时钟；要大气文案+特效+抖动+新特效类型+3 个新皮肤条件
  - F-20261204-04（high）P1-4 解锁稀缺性：一把同时解锁 3 个外观
  - F-20261204-06（high）P1-6 军师点拨阶段文案错（残局说开局）+ 需要 3 步双方预测棋盘可视化

## 5. 关键决策

- ADR-0001 ADR-0001 · 四域并行 + 契约先行 + 双通道验收
- ADR-0002 ADR-0002 · 第二轮方向：AI 数据校准 + 人格化受限成长 + 公平收藏
- ADR-0003 ADR-0003 · v1.4：军师点拨 + 外观扩充 + 落子无悔

## 6. 验证与健康

- 检查：aiBench ok · npm run aibench PASS 32 局面 1805ms · move 变化 0/32（v1.4 未调参，configVersion 仍 4）；aiCalibrate ok · v1.3 数据保留：PASS 58.9s/120s；v1.4 未调参未重跑；aiPlayoff ok · v1.3 数据保留：PASS 30 局 65.0%；v1.4 未调参未重跑；bench ok · 无头软件 canvas dpr2；并发会话负载下测（v1.2 空闲 2.96ms），<12ms 门禁内，空闲可复测；browser ok · dev(5175) v1.4 E2E：军师点拨真实 Worker 面板(hintLevel=10/hintUses=2)、第 4 阶落子无悔引导、收藏三分类/头像框、上传 405 优雅、导出 xiangqi-数据.json、零 console 错误；build ok · v1.3.0 线上 8080；v1.4.0 已构建待用户确认发布（npm run deploy；可回滚 v1.3.0）；coachHint ok · analyzeHint ≈3.1s（L10 2900ms + forecast ~110ms）；worker coach 通道；30s 超时兜底；默认 findBestMove 零变化；lanFeedback ok · 线上启用：POST /api/feedback 写 data/feedback.jsonl；浏览器 E2E 上传 ok count=1（测试数据已清理），feedbackCount=0；verify 自检通过；playerFeedback ok · v1.4.0 预览实测：11 条 feedback 已 triage 到 9 张 v1.5 任务卡；2 份玩家上传快照（data/feedback-preview.jsonl）；逐条根因/证据见 docs/PLAYER-FEEDBACK-2026-12-04.md；release ok · 2026-12-03 发布 v1.3.0：npm run deploy 原子切换 + 8080 server 重启加载数据通道 + 生产浏览器 E2E 复验；snapshot ok · 29 场景 + contact.png（v1.4 26 + 新增反馈取证 no-undo-guide / no-undo-guide-tap / play-hud-frame；含 hint-coach/skin-*/collection-skins-*/menu-frame）；test ok · 125/125（rules 30 · ai 29 · app 40 · growth-view 9 · ui 9 · coach 14；含 v1.4 军师点拨/落子无悔/头像框/可读性门禁）；uiSkins ok · test/ui.test.js 9 项：8 棋盘/8 棋子/6 头像框 id 对齐 + WCAG 对比度门禁（字色最低 4.97≥4.0；外缘最低 1.83≥1.6）；v15Plan ok · v1.5 批次 A（P0 修复 T-01/02/09）→ B（军师 3 步推演 T-03 / 战报特效 T-04 / 解锁稀缺 T-05）→ C（时间限制 T-06 / 段位积分 T-07 / 横屏 T-08）；verify ok · npm run verify PASS（v1.4.0）：文件/导出面/125 测试/29 截图/LAN 数据通道 全绿
- 快照：29 个 · shots/contact.png
- 健康数据 gitHead：23f34f7（当前 HEAD 252e270，已过期：重新验证并更新 health.json）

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

- git：branch master · head 252e270 · dirty true
- versions：xiangqi-master 1.5.0 · node 24
- toolkit：game-forge 0.6.0
- generatedAt：2026-12-04T21:57:38+08:00
- stats：lines 107 · tokenEstimate 3897

