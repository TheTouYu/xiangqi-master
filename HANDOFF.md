# HANDOFF · xiangqi-master · v1.6.0（v1.5 批次 B）已发布上线 8080（2026-12-05 00:05 +08）；线上观察中；下一步批次 C（决策点 2/3/5 待确认）

## 0. 新会话开场白

读 HANDOFF.md 和 AGENTS.md，运行 npm run forge:status；从 §2「目标与下一步」继续。
团队模式、模块化、快速迭代、技能套件迭代、上下文纪律约束见 AGENTS.md；本文件由 node bin/forge.mjs handoff 生成，不要手改。

## 1. 状态一句话

xiangqi-master v1.6.0（game）· v1.6.0（v1.5 批次 B）已发布上线 8080（2026-12-05 00:05 +08）；线上观察中；下一步批次 C（决策点 2/3/5 待确认）
- 目标：active 4 个 · 开放 P0/P1 债务 1 个 · 健康数据 ok
- 交接：branch master · head 8d01aa6 · 工作区 有未提交改动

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

1. 线上观察（首日）：8080 v1.6.0 已上线；玩家刷新后收集反馈（feedback-report/tuning-report）；异常可原子回滚 v1.5.0（.releases/v-2026-12-04T13-52-05-391，不丢玩家存档）
2. 批次 C 开工前确认决策点 2/3/5（时间档 5+3/15+5/30+10、段位积分不掉段、横屏范围先对局）→ T-20261204-06 时间限制 3 档 → T-20261204-07 段位积分 progress v3 → T-20261204-08 横屏
3. 交付归档：/sdcard/Download/DSH-Go/棋圣象棋/v1.6.0-发布/（tar.gz + 关键截图 + 版本说明）；8000 预览服已停（8080 已是同内容 v1.6.0）
4. L6-L10 再校准：需 ≥20 局真实认真局（现有 2 局玩家上传，含 moves），多局后跑 npm run playoff/feedback-report 再评估
5. 下个会话开场：读 HANDOFF.md、AGENTS.md、docs/PLAYER-FEEDBACK-2026-12-04.md，按 §2 继续：线上观察 + 批次 C（先确认决策点 2/3/5）

## 3. 最近迭代

### 2026-12-04 · v1.3.0 重新发布 8080（LAN IP 变更）
- 发布前门禁：npm test 94/94 全绿；npm run verify 5/5（含 LAN 数据通道 POST /api/feedback 落盘校验）。
- 原子发布：npm run deploy → .releases/v-2026-12-04T02-22-22-098 → dist 符号链接原子切换；8080 服务进程未重启（uptime 连续 ≈ 16.6h），已打开的页面不受影响，刷新进入新构建。
- 线上验证：/build.json 显示 v1.3.0 / builtAt 2026-12-04T02:22:22Z；浏览器 E2E 全绿（成长面板/锁阶/换低一阶/难度票/成就/收获/一键装备/Worker 回着/上传通道/导出数据，零 console 错误）。
- LAN IP 变更：手机 WiFi DHCP 由 192.168.5.6 → 192.168.5.10；服务绑定 0.0.0.0 无需改动，局域网地址更新为 http://192.168.5.10:8080/。
- 交付：重新生成局域网二维码（指向新 IP）；v1.3.0 安装包已归档到 /sdcard/Download/DSH-Go/棋圣象棋/。
- 回滚：上一构建 .releases/v-2026-12-03T09-41-53-608（内容同为 v1.3.0；更早 v1.2.0 release 已按 keep=2 清理）。

### 2026-12-05 · retro R-20261205-01
- 摘要：v1.6.0（v1.5 批次 B）已发布上线 8080（2026-12-05 00:05 +08）：npm run deploy --keep=8 原子切换 .releases/v-2026-12-04T16-05-02-943（零窗口，未重启 8080），线上 build.json v1.6.0；生产浏览器 E2E 全绿零 console（军师推演 3 步/重播/收起、战报四态、动效开关、特效皮肤、收藏特效分类、结算单局 1 件+下一件进度、v1.5-A 全量）；数据兼容实测：伪 v1.5.0 旧档自动迁移（解锁/胜负/棋力/已装备/旧设置/引导标记保留，自动补 fx.flash 与 motion），刷新后进度/新统计/装备原样；data/feedback.jsonl 2 份玩家上传未动；8000 预览服已停
- 提交：2 个（8dc8a7e..HEAD）
- 完成：chore(handoff): v1.5-B 交接包刷新（health/HEAD 同步，8000 预览待复核）；docs(v1.5-b): 契约 §16 / 体验验收清单 / README / AGENTS / 玩家反馈 §10 回填 + 反馈与任务收口 + 交接包
- 决策：ADR-0001、ADR-0002、ADR-0003
- 下一步：线上观察 v1.6.0 首日反馈；异常可原子回滚 v1.5.0（.releases/v-2026-12-04T13-52-05-391）；批次 C 开工前确认决策点 2/3/5 → T-06 时间档 → T-07 段位积分 → T-08 横屏；交付归档 v1.6.0-发布

## 4. 风险与技术债

- P1 D-001：真实玩家对局数据尚未产生第一批线上上传（通道已交付：LAN POST /api/feedback + tuning-report + 固定导出名）（ai/data，lead，计划 v1.4）
- 风险：【线上观察】v1.6.0 已直接切换 8080（v1.5.0→v1.6.0）；首日若玩家反馈异常，可原子回滚 .releases/v-2026-12-04T13-52-05-391（v1.5.0），不丢玩家存档（localStorage 与版本无关）
- 风险：【存档注意】玩家存档=同源 localStorage（xiangqi:*），发布/刷新不丢；手机 WiFi IP 变化会改变 origin（换地址看不到老档）；浏览器清数据/隐私模式会丢
- 风险：【性能】战报特效+推演层已过 bench 4.85ms/帧与生产 E2E；低端真机粒子/抖动体感需首日观察（设置可关「对局动效」）
- 开放反馈（high/med）：
  - F-20261204-08（med）P2-8 缺少标准时间限制系统（3 档时长，与 AI 对决）
  - F-20261204-09（med）P2-9 AI 挡位解锁过粗：每阶拆 3 难度段 × 3 时间档积分升级
  - F-20261204-10（med）P2-10 缺少横屏适配（检测横屏自动调整布局）

## 5. 关键决策

- ADR-0001 ADR-0001 · 四域并行 + 契约先行 + 双通道验收
- ADR-0002 ADR-0002 · 第二轮方向：AI 数据校准 + 人格化受限成长 + 公平收藏
- ADR-0003 ADR-0003 · v1.4：军师点拨 + 外观扩充 + 落子无悔

## 6. 验证与健康

- 检查：aiBench ok · npm run aibench PASS 32 局面 1635ms · move 变化 0/32（coach 只加返回字段，configVersion 仍 4）；aiCalibrate ok · v1.3 数据保留：PASS 58.9s/120s；v1.5-B 未调参未重跑；aiPlayoff ok · v1.3 数据保留：PASS 30 局 65.0%；v1.5-B 未调参未重跑；bench ok · 无头 canvas dpr2 90 帧 4.85ms（<12ms 门禁；并发会话峰值有波动）；browser ok · 生产 8080 v1.6.0 E2E 全绿零 console（--skip-upload）：军师推演 3 步/重播/收起、战报四态、动效开关、特效皮肤、收藏特效分类、结算单局 1 件+下一件进度、v1.5-A 全量；build ok · v1.6.0 已发布上线 8080（.releases/v-2026-12-04T16-05-02-943，2026-12-05 00:05 +08 原子切换、零窗口、未重启 8080）；build.json version=1.6.0 builtAt=2026-12-04T16:05:03Z；coachHint ok · lesson.steps 3 步结构化推演（回放校验/确定性）；phase 文案中局/残局全文无「开局」；默认 findBestMove 零变化；dataPersistence ok · 生产真浏览器实测：伪 v1.5.0 旧档自动迁移（解锁/胜负/棋力/已装备/旧设置/引导标记保留，补 fx.flash+motion+新 stats=0）；刷新后进度/新统计/装备原样，零 console；determinism ok · 同场景两个独立进程与 --scenario all（53 场景 dpr2）sha256 逐字节一致；修复 random deviceId / 累积 game.time 两处非确定性；feedback ok · v1.4 预览 11 条反馈：A 批关闭 5 条 + B 批关闭 3 条（F-03/04/06）；剩 C 批 3 条（F-08/09/10 planned）；lanFeedback ok · 8080 data/feedback.jsonl 发布前后保持 2 份玩家真实上传（feedbackCount 2→2）；E2E --skip-upload 未写入；preview 失败 · 8000 预览服已停（8080 已发布同内容 v1.6.0，预览使命完成）；release ok · 2026-12-05 00:05 发布 v1.6.0：npm run deploy --keep=8 原子切换；回滚目标 v1.5.0(.releases/v-2026-12-04T13-52-05-391) 保留；8000 预览服已停；snapshot ok · 53 场景 + contact.png（v1.5-B 新增 13：battle-* 7 / forecast-step* 3 / collection-effects / collection-next-cosmetic / result-unlock-next；单场景与 all 逐字节一致）；test ok · 164/164（rules 30 · ai 30 · app 55 · growth-view 9 · ui 20 · coach 20；含 v1.5-B 战报/推演/结算/稀缺性/迁移/动效断言）；uiSkins ok · test/ui.test.js 20 项：8/8/6 外观 id 对齐 + WCAG 对比度门禁 + 迷你头像框 + 特效分类/下一件进度 + 设置 5 行布局 + 战报/抖动/推演渲染；verify ok · npm run verify PASS（v1.6.0）：6/6 全绿（文件/引擎导出面/164 测试/53 截图 dpr1/LAN 数据通道/feedback-report）
- 健康数据 gitHead：8d01aa6（与当前 HEAD 一致）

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

- git：branch master · head 8d01aa6 · dirty true
- versions：xiangqi-master 1.6.0 · node 24
- toolkit：game-forge 0.6.0
- generatedAt：2026-12-05T00:10:34+08:00
- stats：lines 104 · tokenEstimate 3293

