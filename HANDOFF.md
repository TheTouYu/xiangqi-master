# HANDOFF · xiangqi-master · v1.4.0 已交付待发布（军师点拨 L10 教学 + 外观可读性/扩充/头像框 + 第 4 阶起落子无悔）

## 0. 新会话开场白

读 HANDOFF.md 和 AGENTS.md，运行 npm run forge:status；从 §2「目标与下一步」继续。
团队模式、模块化、快速迭代、技能套件迭代、上下文纪律约束见 AGENTS.md；本文件由 node bin/forge.mjs handoff 生成，不要手改。

## 1. 状态一句话

xiangqi-master v1.4.0（game）· v1.4.0 已交付待发布（军师点拨 L10 教学 + 外观可读性/扩充/头像框 + 第 4 阶起落子无悔）
- 目标：active 1 个 · 开放 P0/P1 债务 1 个 · 健康数据 ok
- 交接：branch master · head b8c11b6 · 工作区 有未提交改动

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

1. 经用户确认后 npm run deploy 发布 v1.4.0 到 8080，并用 browser-verify --url http://127.0.0.1:8080/ 复核；线上观察军师点拨 ~3s 等待与 L10 开局首着反直觉、第 4 阶起落子无悔的玩家反馈；收集新认真局后评估 L6-L10 校准
2. 发布 v1.4.0 到 8080（npm run deploy 原子切换；需用户确认；发布后 /build.json + 生产 E2E 复核，保留 v1.3.0 release 可回滚）
3. 线上观察军师点拨：~3s 等待体感、L10 首着可能反直觉（实测开局 炮八进七 并如实解释为兑子抢先）；只调文案不改 AI
4. 观察第 4 阶起落子无悔对 L4+ 挫败/重开行为的影响，收集难度票与玩家反馈（LAN 上传 / tuning-report）
5. 观察新外观解锁/装备率与棋子可读性反馈；board.gold×piece.ivory 对比度余量最小，后续改色需重跑 test/ui.test.js
6. 收集 ≥20 局新认真局后评估 L6-L10 再校准（不因提示文案而调 AI）

## 3. 最近迭代

### 2026-12-04 · retro R-20261204-01
- 摘要：v1.4 交付：军师点拨（提示固定 L10 + coach.js 中文教学 lesson + 底部卷轴面板）+ 外观可读性修复/扩充（8 棋盘/8 棋子/6 头像框 + WCAG 对比度门禁 + 收藏三分类 + 主菜单/档案印章头像框）+ 第 4 阶起落子无悔（正向引导，1-3 阶保留悔棋之约）。终验 npm test 125/125、snapshot 26 场景、aibench 0/32、browser-verify 零错误、npm run verify PASS；v1.4.0 待用户确认发布 8080
- 提交：3 个（037959d..HEAD）
- 完成：chore(release): v1.3.0 重新发布 8080（原子构建 v-2026-12-04T02-22-22-098 + LAN IP 更新 + 交付归档）；chore(release): v1.3.0 上线 8080（数据通道启用 + 服务器重启）；chore(handoff): v1.3.0 交接包同步（全门禁通过，待用户确认发布）
- 摩擦：[perf/med] 军师点拨单次约 3.0s（L10 2900ms+推演），玩家可能嫌慢，需线上观察；[product/med] L10 开局提示可能反直觉（炮八进七），lesson 如实解释兑子；产品若要求常规首着需另决策；[perception/med] board.gold×piece.ivory 外缘对比度余量最小 1.83/1.6，改色需重跑 test/ui.test.js
- 决策：ADR-0001、ADR-0002、ADR-0003
- 下一步：经用户确认后 npm run deploy 发布 v1.4.0 到 8080，并用 browser-verify --url http://127.0.0.1:8080/ 复核；线上观察军师点拨 ~3s 等待与 L10 开局首着反直觉、第 4 阶起落子无悔的玩家反馈；收集新认真局后评估 L6-L10 校准

### 2026-12-04 · v1.3.0 重新发布 8080（LAN IP 变更）
- 发布前门禁：npm test 94/94 全绿；npm run verify 5/5（含 LAN 数据通道 POST /api/feedback 落盘校验）。
- 原子发布：npm run deploy → .releases/v-2026-12-04T02-22-22-098 → dist 符号链接原子切换；8080 服务进程未重启（uptime 连续 ≈ 16.6h），已打开的页面不受影响，刷新进入新构建。
- 线上验证：/build.json 显示 v1.3.0 / builtAt 2026-12-04T02:22:22Z；浏览器 E2E 全绿（成长面板/锁阶/换低一阶/难度票/成就/收获/一键装备/Worker 回着/上传通道/导出数据，零 console 错误）。
- LAN IP 变更：手机 WiFi DHCP 由 192.168.5.6 → 192.168.5.10；服务绑定 0.0.0.0 无需改动，局域网地址更新为 http://192.168.5.10:8080/。
- 交付：重新生成局域网二维码（指向新 IP）；v1.3.0 安装包已归档到 /sdcard/Download/DSH-Go/棋圣象棋/。
- 回滚：上一构建 .releases/v-2026-12-03T09-41-53-608（内容同为 v1.3.0；更早 v1.2.0 release 已按 keep=2 清理）。

## 4. 风险与技术债

- P1 D-001：真实玩家对局数据尚未产生第一批线上上传（通道已交付：LAN POST /api/feedback + tuning-report + 固定导出名）（ai/data，lead，计划 v1.4）
- 风险：军师点拨单次约 3.0s（L10 2900ms + 推演 ~0.1s）：浏览器 worker 不阻塞 UI、30s 超时兜底；玩家可能嫌慢，必要时可降 hint 时间或加进度反馈（不改 AI）
- 风险：L10 开局提示可能反直觉（首次实测 炮八进七，lesson 如实写「吃对方马 / 兑子抢先」）；若产品希望「常规首着」需另做决策，不能偷偷调 AI
- 风险：棋盘金漆御盘 × 象牙本色外缘对比度余量最小（1.83-1.85，门禁 1.6），后续改 board.gold / piece.ivory 必须重跑 test/ui.test.js

## 5. 关键决策

- ADR-0001 ADR-0001 · 四域并行 + 契约先行 + 双通道验收
- ADR-0002 ADR-0002 · 第二轮方向：AI 数据校准 + 人格化受限成长 + 公平收藏
- ADR-0003 ADR-0003 · v1.4：军师点拨 + 外观扩充 + 落子无悔

## 6. 验证与健康

- 检查：aiBench ok · npm run aibench PASS 32 局面 1805ms · move 变化 0/32（v1.4 未调参，configVersion 仍 4）；aiCalibrate ok · v1.3 数据保留：PASS 58.9s/120s；v1.4 未调参未重跑；aiPlayoff ok · v1.3 数据保留：PASS 30 局 65.0%；v1.4 未调参未重跑；bench ok · 无头软件 canvas dpr2；并发会话负载下测（v1.2 空闲 2.96ms），<12ms 门禁内，空闲可复测；browser ok · dev(5175) v1.4 E2E：军师点拨真实 Worker 面板(hintLevel=10/hintUses=2)、第 4 阶落子无悔引导、收藏三分类/头像框、上传 405 优雅、导出 xiangqi-数据.json、零 console 错误；build ok · v1.3.0 线上 8080；v1.4.0 已构建待用户确认发布（npm run deploy；可回滚 v1.3.0）；coachHint ok · analyzeHint ≈3.1s（L10 2900ms + forecast ~110ms）；worker coach 通道；30s 超时兜底；默认 findBestMove 零变化；lanFeedback ok · 线上启用：POST /api/feedback 写 data/feedback.jsonl；浏览器 E2E 上传 ok count=1（测试数据已清理），feedbackCount=0；verify 自检通过；release ok · 2026-12-03 发布 v1.3.0：npm run deploy 原子切换 + 8080 server 重启加载数据通道 + 生产浏览器 E2E 复验；snapshot ok · 26 场景 + contact.png（新增 hint-coach / skin-iron-night / skin-porcelain-snow / skin-amber-ink / collection-skins-pieces/frames / collection-profile-frame / menu-frame）；test ok · 125/125（rules 30 · ai 29 · app 40 · growth-view 9 · ui 9 · coach 14；含 v1.4 军师点拨/落子无悔/头像框/可读性门禁）；uiSkins ok · test/ui.test.js 9 项：8 棋盘/8 棋子/6 头像框 id 对齐 + WCAG 对比度门禁（字色最低 4.97≥4.0；外缘最低 1.83≥1.6）；verify ok · npm run verify PASS：文件/导出面/125 测试/26 截图/LAN 数据通道 全绿
- 快照：26 个 · shots/contact.png
- 健康数据 gitHead：b8c11b6（与当前 HEAD 一致）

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

- git：branch master · head b8c11b6 · dirty true
- versions：xiangqi-master 1.4.0 · node 24
- toolkit：game-forge 0.6.0
- generatedAt：2026-12-04T16:47:27+08:00
- stats：lines 103 · tokenEstimate 3038

