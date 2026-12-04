# HANDOFF · xiangqi-master · v1.6.0（v1.5 批次 B）已实施并终验，8000 预览待玩家复核；发布待用户确认（8080 仍 v1.5.0）

## 0. 新会话开场白

读 HANDOFF.md 和 AGENTS.md，运行 npm run forge:status；从 §2「目标与下一步」继续。
团队模式、模块化、快速迭代、技能套件迭代、上下文纪律约束见 AGENTS.md；本文件由 node bin/forge.mjs handoff 生成，不要手改。

## 1. 状态一句话

xiangqi-master v1.6.0（game）· v1.6.0（v1.5 批次 B）已实施并终验，8000 预览待玩家复核；发布待用户确认（8080 仍 v1.5.0）
- 目标：active 4 个 · 开放 P0/P1 债务 1 个 · 健康数据 ok
- 交接：branch master · head e238790 · 工作区 有未提交改动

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

1. 交付归档：/sdcard/Download/DSH-Go/棋圣象棋/v1.6.0-预览/（tar.gz + 关键截图 + 版本说明）；8000 预览服随会话生命周期
2. v1.6.0 发布后首日线上观察：收集 feedback-report/tuning-report 上传；异常原子回滚 v1.5.0（.releases/v-2026-12-04T13-52-05-391）
3. 下个会话开场：读 HANDOFF.md、AGENTS.md、docs/PLAYER-FEEDBACK-2026-12-04.md，按 §2 继续：v1.6.0 发布确认 → 批次 C（先确认决策点 2/3/5）

## 3. 最近迭代

### 2026-12-04 · retro R-20261204-05
- 摘要：v1.5-B（v1.6.0）体验批次交付并终验：军师 3 步双方推演（lesson.steps + forecast-layer ①②③ + 可重播）、战报大字/4 特效/确定性抖动/减弱动效、外观解锁稀缺性（单局≤1/前 5 局≤3/下一件进度）+ 3 特效皮肤；164 测试、53 永久快照（单场景=all 逐字节一致）、浏览器 E2E（dev 5175 + 8000 构建）全绿零 console、aibench 0/32、verify 6/6、bench 4.85ms；8000 预览待用户复核后发布 v1.6.0（8080 仍 v1.5.0）
- 提交：6 个（9cb3d71..HEAD）
- 完成：feat(tools): 53 永久快照场景（含确定性修复）+ v1.5-B 浏览器 E2E + DEV_WATCH 验收模式；版本 1.6.0；feat(game): 外观解锁稀缺性（单局≤1/条件曲线/下一件进度）+ 3 特效皮肤 + 战报与动效接入对局；feat(render): 战报大字/特效/抖动 + 军师 3 步推演层 + 面板精简 + 收藏特效分类与对局动效设置；feat(ai): 军师推演 steps——lesson 增量 3 步结构化着法（回放校验/确定性，不调参）；chore(handoff): v1.5.0 交接包 head 同步；chore(handoff): v1.5.0 发布交接包（retro R-20261204-04 / health / 任务关闭 / 批次 B 默认值决策）
- 摩擦：[tooling/med] snapshot 非确定性两处（random deviceId / 累积 game.time）导致单场景与 all 像素不一致，修复=固定 deviceId/today + 每场景 game.time=0；[tooling/med] dev 5175 live-reload 递归监听会打断 Playwright E2E，需 DEV_WATCH=0 验收模式；[tooling/med] 大文件 read 工具会截断（约 690 行/32KB），整文件 read→write 会截断文件；只能用 edit/增量写入；[product/med] 新外观条件曲线使旧测试断言过期（board.ink clear3 等），造档/断言需同步新曲线；[team/med] 队友并发写文件期间跑全量测试会踩 transient（未定义函数），等收尾再跑终验
- 决策：ADR-0001、ADR-0002、ADR-0003
- 下一步：8000 预览复核 → 用户确认后 npm run deploy 发布 v1.6.0（可回滚 v1.5.0）；批次 C：T-06 时间档 → T-07 段位积分 → T-08 横屏（先确认决策点 2/3/5）；数据汇总线上 2 份玩家上传

### 2026-12-04 · v1.3.0 重新发布 8080（LAN IP 变更）
- 发布前门禁：npm test 94/94 全绿；npm run verify 5/5（含 LAN 数据通道 POST /api/feedback 落盘校验）。
- 原子发布：npm run deploy → .releases/v-2026-12-04T02-22-22-098 → dist 符号链接原子切换；8080 服务进程未重启（uptime 连续 ≈ 16.6h），已打开的页面不受影响，刷新进入新构建。
- 线上验证：/build.json 显示 v1.3.0 / builtAt 2026-12-04T02:22:22Z；浏览器 E2E 全绿（成长面板/锁阶/换低一阶/难度票/成就/收获/一键装备/Worker 回着/上传通道/导出数据，零 console 错误）。
- LAN IP 变更：手机 WiFi DHCP 由 192.168.5.6 → 192.168.5.10；服务绑定 0.0.0.0 无需改动，局域网地址更新为 http://192.168.5.10:8080/。
- 交付：重新生成局域网二维码（指向新 IP）；v1.3.0 安装包已归档到 /sdcard/Download/DSH-Go/棋圣象棋/。
- 回滚：上一构建 .releases/v-2026-12-03T09-41-53-608（内容同为 v1.3.0；更早 v1.2.0 release 已按 keep=2 清理）。

## 4. 风险与技术债

- P1 D-001：真实玩家对局数据尚未产生第一批线上上传（通道已交付：LAN POST /api/feedback + tuning-report + 固定导出名）（ai/data，lead，计划 v1.4）
- 风险：【预览待确认】v1.6.0 已构建 8000 预览（http://192.168.5.10:8000/），8080 生产仍 v1.5.0；发布需用户确认，回滚目标 .releases/v-2026-12-04T13-52-05-391（v1.5.0）
- 风险：【存档注意】玩家存档=同源 localStorage（xiangqi:*），发布/刷新不丢；手机 WiFi IP 变化会改变 origin（换地址看不到老档）；浏览器清数据/隐私模式会丢
- 风险：【验收环境】dev 5175 以 DEV_WATCH=0 验收模式运行中（随会话生命周期）；发布/真机预览前若需热更新要重启 dev server
- 开放反馈（high/med）：
  - F-20261204-08（med）P2-8 缺少标准时间限制系统（3 档时长，与 AI 对决）
  - F-20261204-09（med）P2-9 AI 挡位解锁过粗：每阶拆 3 难度段 × 3 时间档积分升级
  - F-20261204-10（med）P2-10 缺少横屏适配（检测横屏自动调整布局）

## 5. 关键决策

- ADR-0001 ADR-0001 · 四域并行 + 契约先行 + 双通道验收
- ADR-0002 ADR-0002 · 第二轮方向：AI 数据校准 + 人格化受限成长 + 公平收藏
- ADR-0003 ADR-0003 · v1.4：军师点拨 + 外观扩充 + 落子无悔

## 6. 验证与健康

- 检查：aiBench ok · npm run aibench PASS 32 局面 1635ms · move 变化 0/32（coach 只加返回字段，configVersion 仍 4）；aiCalibrate ok · v1.3 数据保留：PASS 58.9s/120s；v1.5-B 未调参未重跑；aiPlayoff ok · v1.3 数据保留：PASS 30 局 65.0%；v1.5-B 未调参未重跑；bench ok · 无头 canvas dpr2 90 帧 4.85ms（<12ms 门禁；并发会话峰值有波动）；browser ok · v1.5-B E2E 全绿零 console：dev 5175 + 8000 预览构建；覆盖推演 3 步/重播/收起、战报四态、动效开关、特效皮肤、收藏特效分类、结算单局 1 件+下一件进度；旧 v1.5-A 步骤全保留；build ok · v1.6.0 预览构建 .releases/preview-v1.6.0（builtAt 2026-12-04T15:41:16Z，端口 8000）；8080 生产仍 v1.5.0，发布待用户确认；coachHint ok · lesson.steps 3 步结构化推演（回放校验/确定性）；phase 文案中局/残局全文无「开局」；默认 findBestMove 零变化；dataPersistence ok · progress v2 增量迁移实测：旧档 cosmetics.equipped.effect 默认 fx.flash、stats 新字段默认 0、已拥有外观不丢；settings.v3 motion 默认开；determinism ok · 同场景两个独立进程与 --scenario all（53 场景 dpr2）sha256 逐字节一致；修复 random deviceId / 累积 game.time 两处非确定性；feedback ok · v1.4 预览 11 条反馈：A 批关闭 5 条 + B 批关闭 3 条（F-03/04/06）；剩 C 批 3 条（F-08/09/10 planned）；lanFeedback ok · 8080 data/feedback.jsonl 现有 2 份玩家真实上传（02:26:37Z / 14:33:28Z）；QA 全程只打 5175/8000，未污染生产；preview ok · 8000 预览：http://192.168.5.10:8000/（v1.6.0 构建）；生产浏览器 E2E 已在构建产物上全绿；release ok · v1.6.0 未发布：8080 仍 v1.5.0（.releases/v-2026-12-04T13-52-05-391）；发布需 8000 预览复核 + 用户确认后 npm run deploy；snapshot ok · 53 场景 + contact.png（v1.5-B 新增 13：battle-* 7 / forecast-step* 3 / collection-effects / collection-next-cosmetic / result-unlock-next；单场景与 all 逐字节一致）；test ok · 164/164（rules 30 · ai 30 · app 55 · growth-view 9 · ui 20 · coach 20；含 v1.5-B 战报/推演/结算/稀缺性/迁移/动效断言）；uiSkins ok · test/ui.test.js 20 项：8/8/6 外观 id 对齐 + WCAG 对比度门禁 + 迷你头像框 + 特效分类/下一件进度 + 设置 5 行布局 + 战报/抖动/推演渲染；verify ok · npm run verify PASS（v1.6.0）：6/6 全绿（文件/引擎导出面/164 测试/53 截图 dpr1/LAN 数据通道/feedback-report）
- 健康数据 gitHead：e238790（与当前 HEAD 一致）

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

- git：branch master · head e238790 · dirty true
- versions：xiangqi-master 1.6.0 · node 24
- toolkit：game-forge 0.6.0
- generatedAt：2026-12-04T23:58:39+08:00
- stats：lines 103 · tokenEstimate 3395

