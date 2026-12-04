# HANDOFF · xiangqi-master · v1.5.0（批次 A）已发布上线 8080；线上观察中；下一步批次 B（用户已示意继续，决策点 4/6 按建议默认值先开）

## 0. 新会话开场白

读 HANDOFF.md 和 AGENTS.md，运行 npm run forge:status；从 §2「目标与下一步」继续。
团队模式、模块化、快速迭代、技能套件迭代、上下文纪律约束见 AGENTS.md；本文件由 node bin/forge.mjs handoff 生成，不要手改。

## 1. 状态一句话

xiangqi-master v1.5.0（game）· v1.5.0（批次 A）已发布上线 8080；线上观察中；下一步批次 B（用户已示意继续，决策点 4/6 按建议默认值先开）
- 目标：active 4 个 · 开放 P0/P1 债务 1 个 · 健康数据 ok
- 交接：branch master · head 3f974f5 · 工作区 干净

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

1. 线上观察（首日）：玩家刷新进 v1.5.0 后收集反馈；异常用原子回滚 .releases/v-2026-12-04T02-22-22-098（v1.3.0，回滚不丢玩家存档）
2. 批次 B 开工（用户已示意继续）：T-20261204-03 军师 3 步双方棋盘推演 / T-20261204-04 战报大字+特效+抖动+3 新皮肤条件 / T-20261204-05 解锁稀缺性；决策点 4（特效强度：建议默认开 + 设置「减弱动态效果」可关）与 6（3 个新皮肤条件按 §6 示例）按建议默认值先开，若用户另有偏好再改
3. 批次 C（B 后）：T-20261204-06 时间限制 3 档 → T-20261204-07 段位积分（progress v3）→ T-20261204-08 横屏；开前确认决策点 2/3/5
4. 数据：npm run feedback-report / tuning-report 汇总线上玩家上传（v1.5 起含 moves 可逐手复盘）；多局真实数据后再评估 L6-L10 校准
5. 交付归档：/sdcard/Download/DSH-Go/棋圣象棋/v1.5.0-发布/（tar.gz + 关键截图 + 版本说明）；8000 预览服在交接时停止（生产 8080 已是同内容 v1.5.0）
6. 下个会话开场：读 HANDOFF.md、AGENTS.md，按 §2 从「批次 B」继续（决策点 4/6 用建议默认值）

## 3. 最近迭代

### 2026-12-04 · retro R-20261204-04
- 摘要：v1.5.0 正式发布上线：npm run deploy --keep=8 原子切换 .releases/v-2026-12-04T13-52-05-391（零窗口、未重启 8080），线上 build.json v1.5.0；生产浏览器 E2E 全绿零 console。数据兼容实测：玩家刷新进度不丢（同源 localStorage），v1.3 老档 settings.v2→v3 自动迁移（进度/棋力/旧开关保留、honor/guide 默认开）；data/feedback.jsonl 反馈 1→1 未动，8000 预览保留玩家 2 份快照。发布包+截图+版本说明归档 /sdcard/Download/DSH-Go/棋圣象棋/v1.5.0-发布/；回滚目标 v1.3.0 保留。
- 提交：3 个（cf2e82b..HEAD）
- 完成：chore(release): v1.5.0 发布 8080（原子切换 + 生产 E2E + 存档刷新/老档迁移实测）；chore(handoff): v1.5-A 终验交接包（head 同步）；chore(v1.5-a): 收尾——retro R-20261204-03 + 关闭已解决债务 + state/handoff 同步（终验全绿待发布确认）
- 摩擦：[tooling/med] 手机环境无 zip 命令，发布包改用 tar.gz 归档（用 zip||tar 兼容写法）；[tooling/med] deploy 默认 --keep=2 会清掉生产回滚版（尤其 preview 构建堆积时）；发布多预览构建时务必显式 --keep=8 保留 v1.3.0 回滚；[product/med] v1.4.0 最终未单独发布，直接并入 v1.5.0；后续版本交接需说明跳过原因，避免玩家与文档版本混淆
- 决策：ADR-0001、ADR-0002、ADR-0003
- 下一步：批次 B 开工（用户已示意继续）：T-20261204-03 军师 3 步双方棋盘推演 / T-20261204-04 战报大字+特效+抖动+3 新皮肤条件 / T-20261204-05 解锁稀缺性；决策点 4（特效强度：建议默认开+设置「减弱动态效果」可关）与 6（3 个新皮肤条件按 §6 示例）按建议默认值先开，如用户另有偏好再改；批次 C：T-20261204-06 时间限制 3 档 → T-20261204-07 段位积分（progress v3）→ T-20261204-08 横屏；开前确认决策点 2/3/5；线上观察：玩家刷新后反馈 + npm run feedback-report / tuning-report 汇总上传（v1.5 起含 moves 可逐手复盘）；异常可原子回滚 .releases/v-2026-12-04T02-22-22-098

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

- 检查：aiBench ok · npm run aibench PASS 32 局面 2032ms · move 变化 0/32（AI 未调参，configVersion 仍 4）；aiCalibrate ok · v1.3 数据保留：PASS 58.9s/120s；v1.5-A 未调参未重跑；aiPlayoff ok · v1.3 数据保留：PASS 30 局 65.0%；v1.5-A 未调参未重跑；bench ok · 无头 canvas dpr2 90 帧 3.98ms（<12ms 门禁；v1.4 并发负载 6-7ms）；browser ok · 生产 8080 v1.5.0 E2E 全绿、零 console 错误：引导卡/说明面板/悔棋之约两分支/和棋原因+棋谱/长将判负/HUD frame.gold/将军提示/导出 moves（--skip-upload 未写玩家数据）；build ok · v1.5.0 已上线 8080（.releases/v-2026-12-04T13-52-05-391）；v1.4.0 未单独发布，并入 v1.5.0；coachHint ok · coach phase 文案修正 + ply 全链路透传（ai-controller/worker/analyzeHint）；中局/残局全文无「开局」；默认 findBestMove 零变化；dataPersistence ok · 生产真浏览器实测：进度→刷新原样；伪 v1.3 老档 settings.v2+progress.v2 → 自动迁移（进度/棋力/旧开关保留，honor/guide 默认开）；lanFeedback ok · 线上 data/feedback.jsonl 发布前后 feedbackCount=1 未动；8000 预览 data/feedback-preview.jsonl 保留玩家 2 份快照；verify LAN 自检通过；playerFeedback ok · v1.4 预览 11 条反馈：P0 五项 + 流程整改已在 v1.5-A 修复关闭 5 条；剩余 B（T-03/04/05）与 C（T-06/07/08）见 docs/PLAYER-FEEDBACK §9.4；release ok · 2026-12-04 21:52 发布 v1.5.0：npm run deploy --keep=8 原子切换（零窗口、未重启 8080），生产浏览器 E2E 复验，旧版 settings.v2/progress.v2 自动迁移；snapshot ok · 40 场景 + contact.png（v1.5-A：新增 11 场景，单场景与 all 逐字节一致；meta.git cf2e82b）；test ok · 147/147（rules 30 · ai 29 · app 48 · growth-view 9 · ui 11 · coach 20；含 v1.5-A P0 修复/审计修复/长将回归）；uiSkins ok · test/ui.test.js 11 项：8 棋盘/8 棋子/6 头像框 id 对齐 + WCAG 对比度门禁 + 迷你头像框 26/30px 降级 + 设置四开关布局；v15Plan ok · 批次 A 已交付并发布 v1.5.0；批次 B/C 待开工，需先确认决策点 4/6（B）与 2/3/5（C）；verify ok · npm run verify PASS（v1.5.0）：81 检查 0 失败（文件/导出面/147 测试/40 截图/LAN 数据通道/feedback-report）
- 快照：40 个 · shots/contact.png
- 健康数据 gitHead：9cb3d71（当前 HEAD 3f974f5，已过期：重新验证并更新 health.json）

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

- git：branch master · head 3f974f5 · dirty false
- versions：xiangqi-master 1.5.0 · node 24
- toolkit：game-forge 0.6.0
- generatedAt：2026-12-04T22:15:45+08:00
- stats：lines 107 · tokenEstimate 3635

