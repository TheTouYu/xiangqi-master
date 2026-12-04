# HANDOFF · xiangqi-master · v1.6.0（v1.5 批次 B）已实施并终验，8000 预览待玩家复核；发布待用户确认（8080 仍 v1.5.0）

## 0. 新会话开场白

读 HANDOFF.md 和 AGENTS.md，运行 npm run forge:status；从 §2「目标与下一步」继续。
团队模式、模块化、快速迭代、技能套件迭代、上下文纪律约束见 AGENTS.md；本文件由 node bin/forge.mjs handoff 生成，不要手改。

## 1. 状态一句话

xiangqi-master v1.6.0（game）· v1.6.0（v1.5 批次 B）已实施并终验，8000 预览待玩家复核；发布待用户确认（8080 仍 v1.5.0）
- 目标：active 4 个 · 开放 P0/P1 债务 1 个 · 健康数据 ok
- 交接：branch master · head 8dc8a7e · 工作区 有未提交改动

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

1. 8000 预览复核 → 用户确认后 npm run deploy 发布 v1.6.0（可回滚 v1.5.0）；批次 C：T-06 时间档 → T-07 段位积分 → T-08 横屏（先确认决策点 2/3/5）；数据汇总线上 2 份玩家上传
2. 8000 预览复核：http://192.168.5.10:8000/（v1.6.0 构建 .releases/preview-v1.6.0）→ 用户确认后 npm run deploy 发布 v1.6.0（可回滚 .releases/v-2026-12-04T13-52-05-391 = v1.5.0，不丢玩家存档）
3. 批次 C 开工前确认决策点 2/3/5（时间档 5+3/15+5/30+10、段位积分不掉段、横屏范围先对局）→ T-20261204-06 时间限制 3 档 → T-20261204-07 段位积分 progress v3 → T-20261204-08 横屏
4. 数据：npm run feedback-report / tuning-report 汇总 8080 玩家上传（现有 2 份真实快照，含 moves 可逐手复盘；发布后观察首批反馈）
5. 交付归档：/sdcard/Download/DSH-Go/棋圣象棋/v1.6.0-预览/（tar.gz + 关键截图 + 版本说明）
6. v1.6.0 发布后首日线上观察；异常原子回滚 v1.5.0（.releases/v-2026-12-04T13-52-05-391）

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
  - F-20261204-03（high）P1-3 将军/被将提示小气且遮挡时钟；要大气文案+特效+抖动+新特效类型+3 个新皮肤条件
  - F-20261204-04（high）P1-4 解锁稀缺性：一把同时解锁 3 个外观
  - F-20261204-06（high）P1-6 军师点拨阶段文案错（残局说开局）+ 需要 3 步双方预测棋盘可视化

## 5. 关键决策

- ADR-0001 ADR-0001 · 四域并行 + 契约先行 + 双通道验收
- ADR-0002 ADR-0002 · 第二轮方向：AI 数据校准 + 人格化受限成长 + 公平收藏
- ADR-0003 ADR-0003 · v1.4：军师点拨 + 外观扩充 + 落子无悔

## 6. 验证与健康

- 检查：aiBench ok · npm run aibench PASS 32 局面 2032ms · move 变化 0/32（AI 未调参，configVersion 仍 4）；aiCalibrate ok · v1.3 数据保留：PASS 58.9s/120s；v1.5-A 未调参未重跑；aiPlayoff ok · v1.3 数据保留：PASS 30 局 65.0%；v1.5-A 未调参未重跑；bench ok · 无头 canvas dpr2 90 帧 3.98ms（<12ms 门禁；v1.4 并发负载 6-7ms）；browser ok · 生产 8080 v1.5.0 E2E 全绿、零 console 错误：引导卡/说明面板/悔棋之约两分支/和棋原因+棋谱/长将判负/HUD frame.gold/将军提示/导出 moves（--skip-upload 未写玩家数据）；build ok · v1.5.0 已上线 8080（.releases/v-2026-12-04T13-52-05-391）；v1.4.0 未单独发布，并入 v1.5.0；coachHint ok · coach phase 文案修正 + ply 全链路透传（ai-controller/worker/analyzeHint）；中局/残局全文无「开局」；默认 findBestMove 零变化；dataPersistence ok · 生产真浏览器实测：进度→刷新原样；伪 v1.3 老档 settings.v2+progress.v2 → 自动迁移（进度/棋力/旧开关保留，honor/guide 默认开）；lanFeedback ok · 线上 data/feedback.jsonl 发布前后 feedbackCount=1 未动；8000 预览 data/feedback-preview.jsonl 保留玩家 2 份快照；verify LAN 自检通过；playerFeedback ok · v1.4 预览 11 条反馈：P0 五项 + 流程整改已在 v1.5-A 修复关闭 5 条；剩余 B（T-03/04/05）与 C（T-06/07/08）见 docs/PLAYER-FEEDBACK §9.4；release ok · 2026-12-04 21:52 发布 v1.5.0：npm run deploy --keep=8 原子切换（零窗口、未重启 8080），生产浏览器 E2E 复验，旧版 settings.v2/progress.v2 自动迁移；snapshot ok · 40 场景 + contact.png（v1.5-A：新增 11 场景，单场景与 all 逐字节一致；meta.git cf2e82b）；test ok · 147/147（rules 30 · ai 29 · app 48 · growth-view 9 · ui 11 · coach 20；含 v1.5-A P0 修复/审计修复/长将回归）；uiSkins ok · test/ui.test.js 11 项：8 棋盘/8 棋子/6 头像框 id 对齐 + WCAG 对比度门禁 + 迷你头像框 26/30px 降级 + 设置四开关布局；v15Plan ok · 批次 A 已交付并发布 v1.5.0；批次 B/C 待开工，需先确认决策点 4/6（B）与 2/3/5（C）；verify ok · npm run verify PASS（v1.5.0）：81 检查 0 失败（文件/导出面/147 测试/40 截图/LAN 数据通道/feedback-report）
- 快照：40 个 · shots/contact.png
- 健康数据 gitHead：9cb3d71（当前 HEAD 8dc8a7e，已过期：重新验证并更新 health.json）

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

- git：branch master · head 8dc8a7e · dirty true
- versions：xiangqi-master 1.6.0 · node 24
- toolkit：game-forge 0.6.0
- generatedAt：2026-12-04T23:49:03+08:00
- stats：lines 107 · tokenEstimate 3541

