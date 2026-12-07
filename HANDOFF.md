# HANDOFF · xiangqi-master · v1.9.2 迭代环路迁移完成（RFC-20261205-02）：verify 只校验证据、快照指纹缓存、联系表按需、回接 7.9k；待发布前补 browser E2E 与真机复核

## 0. 新会话开场白

读 HANDOFF.md 和 AGENTS.md，运行 npm run forge:status；从 §2「目标与下一步」继续。
团队模式、模块化、快速迭代、技能套件迭代、上下文纪律约束见 AGENTS.md；本文件由 node bin/forge.mjs handoff 生成，不要手改。

## 1. 状态一句话

xiangqi-master v1.9.1（game）· v1.9.2 迭代环路迁移完成（RFC-20261205-02）：verify 只校验证据、快照指纹缓存、联系表按需、回接 7.9k；待发布前补 browser E2E 与真机复核
- 目标：active 7 个 · 开放 P0/P1 债务 1 个 · 健康数据 ok
- 交接：branch feat/loop-speedup-20261207 · head bf5aa55 · 工作区 有未提交改动

## 2. 目标与下一步

1. 【已完成】G40 v1.9.2 迭代环路迁移（RFC-20261205-02）：verify 证据校验 + 快照缓存 + 联系表按需 + 回接 <=8k（P0）
2. 【进行中】G12 v1.3 线上观察 + >=20 局新数据 -> L6-L10 校准（P12）
3. 【进行中】G19 v1.5-C 系统：时间 3 档 + 段位积分 + 横屏（P19）
4. 【进行中】G22 v1.5.0 首日观察 + 存档兼容保障（P22）
5. 【进行中】G27 v1.6.0 首日观察 + 玩家反馈收集 + 回滚预案（P27）
6. 【进行中】G35 v1.8 APK 真机验收与分发（P35）
7. 【进行中】G36 浏览器版 v1.8.0 发布 8080（待用户确认）（P36）
8. 【已完成】G38 v1.9 悔棋修复 + 每步限时倒计时 + BGM（P38）
9. 【进行中】G39 v1.9.0 APK 真机复核 + 玩家分发（P39）

### 下一步

1. 发布前按 full gate 补 browser E2E（playwright chromium）并复核 APK
2. v1.9.0/v1.9.1 APK 真机复核（悔棋/倒计时/BGM/杀进程存档）→ 玩家分发 → 浏览器版发布确认
3. T-08 横屏适配（批次 C 收尾，契约 §20）
4. 数据回收：玩家回传对局 JSON → import-player-data → tuning-report；>=20 局评估 L6-L10 校准
5. game-forge/xiangqi 二次回归：用 game-forge 模板 snapshot-check 在真实项目录 cold/warm 数字写回模板

## 3. 最近迭代

### 2026-12-07 · retro R-20261207-01
- 摘要：L2 迭代环路迁移（RFC-20261205-02）：verify 只校验证据（97 检查 1.2s）、快照指纹缓存（冷 16.6s/热 0.39s/0 渲染）、联系表 --contact 按需（35MB 不再每轮付）、回接 17.6k→7.86k tok；两轮复测 27.25s / 11.04s；217 tests。
- 提交：10 个（36ad5a7..HEAD）
- 完成：feat(loop): 迭代环路迁移——verify 只校验证据 + 快照指纹缓存 + 联系表按需 + 回接 7.9k（RFC-20261205-02）；chore(handoff): 交接包对齐提交后状态（dirty 否）；chore(kit): 升级 game-forge 0.7.1 兼容——determinism 误报修复 + keyFiles 12 + 交接刷新；chore(feedback): F-20261205-08 关闭（任务 T-20261205-06）+ 根因/证据落盘；fix(play): 悔棋一次整局跳回开局根因修复 + 多回合回归门禁（F-20261205-08 v1.9.1）；chore(health): v1.9.0 浏览器候选 8000 E2E 全绿 + 预览信息（8080 仍 v1.7.0）；chore(release): v1.9.0 版本、文档与交接（真机闪退修复/悔棋/每步限时/BGM）；feat(audio): 程序化古风 BGM + settings v5 背景音乐开关；feat(game): v1.9 悔棋修复（下线悔棋之约）+ 每步限时倒计时（契约 §24）；fix(apk): 荣耀 MagicOS 启动闪退（hideSystemBars 时序 NPE）+ 诊断日志 + 启动时序构建守卫
- 摩擦：[tooling/med] verify 在 Windows 用 import(绝对路径) 必炸（ESM 要求 file://），新 clone 缺 dist 又让 LAN 检查空转 5 端口×5s——跨平台/冷环境必须先修，否则证据校验跑不到；[tooling/med] Node 24.9 无内置 json test reporter；node --test 默认发现会扫进 tools/android/test（缺 APK 产物必红）——证据入口必须显式列 test/*.test.js + TAP 解析；[context/med] 回接 17.6k 的大头不是 HANDOFF 而是 state 的 39 个 goals 与 AGENTS 版本历史；先迁冷存档再调 handoff 预算，一步到 7.86k；[product/med] 35MB contact.png 每轮生成约 9s 且只给人看；把人眼产物从门禁路径拆出去（--contact）收益最大
- 决策：ADR-0001、ADR-0002、ADR-0003
- 下一步：发布前按 full gate 补 browser E2E（playwright chromium）并复核 APK；v1.9.0/v1.9.1 APK 真机复核（悔棋/倒计时/BGM/杀进程存档）→ 玩家分发 → 浏览器版发布确认；T-08 横屏适配（批次 C 收尾，契约 §20）；数据回收：玩家回传对局 JSON → import-player-data → tuning-report；>=20 局评估 L6-L10 校准；game-forge/xiangqi 二次回归：用 game-forge 模板 snapshot-check 在真实项目录 cold/warm 数字写回模板

## 4. 风险与技术债

- P1 D-001：真实玩家对局数据尚未产生第一批线上上传（通道已交付：LAN POST /api/feedback + tuning-report + 固定导出名）（ai/data，lead，计划 v1.4）
- 风险：【v1.9.0 真机未验】v1.8.2 已真机确认可玩（修复启动闪退）；v1.9.0 新增悔棋/每步倒计时/BGM 待用户真机复核；BGM 为程序化合成、听感主观，可用设置关闭
- 风险：【每步限时参数】快 20/标 30/长 60 秒为默认值，可能偏紧或偏松；唯一来源 src/config.js TIME_CONTROLS.moveLimit，调整后需重跑快照与 E2E
- 风险：【APK 启动期红线】hideSystemBars 等 WindowInsets 调用必须在 setContentView 后 + peekDecorView 判空（荣耀 MagicOS NPE 事故）；构建守卫 verifyStartupSafety 与 test/apk-shell.test.js 已就位
- 开放反馈（high/med）：
  - F-20261205-04（high）生产浏览器发版不稳定：IP 变化/服务随会话停导致玩家侧"自己停下"，要求安卓 APK + 内置对局导出回收反馈
  - F-20261204-10（med）P2-10 缺少横屏适配（检测横屏自动调整布局）

## 5. 关键决策

- ADR-0001 ADR-0001 · 四域并行 + 契约先行 + 双通道验收
- ADR-0002 ADR-0002 · 第二轮方向：AI 数据校准 + 人格化受限成长 + 公平收藏
- ADR-0003 ADR-0003 · v1.4：军师点拨 + 外观扩充 + 落子无悔

## 6. 验证与健康

- 检查：aiBench ok · 32 局面 PASS，move 0（2026-12-07 复跑）；aiCalibrate ok · PASS 42.0s/120s（v1.7-A；本轮 AI 未改，未重跑）；aiPlayoff ok · 20 局得分率 72.5%（v1.7-A；本轮未重跑）；apk ok · apksigner v2/v3 PASS；真机安装/分发待人工；bench ok · 2.04ms/帧（dpr2 90 帧，2026-12-07 桌面；<12ms 门禁）；browser ok · v1.8.0 候选 E2E 全绿（本机本轮未重跑浏览器；真机验收另行）；build ok · npm run build 0.9s；dist 供 LAN/APK 使用；coachHint ok · 3 步推演 + phase 文案断言；默认 findBestMove 零变化；dataPersistence ok · 存档包导入导出单测通过；APK 固定端口 18765，杀进程重开待真机复核；determinism ok · 69 场景 sha256 一致（单跑=all 由 meta 校验，不再双跑）；feedback ok · v1.4 反馈 11 条：A/B 批关闭 8；C 批 3 条 planned；forgeKit ok · game-forge 0.8.0 · forge check ok（0 error；2 条 head 漂移 warning 改后即消）；forgeKitGate ok · 本仓库已迁：verify 证据校验 + snapshot 指纹缓存（RFC-20261205-02 完成）；lanFeedback ok · 2 份玩家真实上传未动；POST /api/feedback 本轮 verify 通过；loopSpeedup ok · verify 1.3s；快照冷 16.6s/热 0.39s；联系表默认不生成（--contact 按需）；preview ok · 8000 预览 v1.7.0（IP 随 DHCP 变化）；release ok · 8080 仍 v1.7.0；回滚目标 v1.6.0 保留；review ok · 复盘 8 单测 + 面板绘制/热区/确定性；snapshot ok · 69 场景 dpr2；每场景 sha256 逐字节一致；输入未变热跑 0 渲染；test ok · 217/217（本机 8.5s，npm run test:report 证据）；uiSkins ok · ui 28 项：外观/对比度/段位/时间档/复盘面板；verify ok · 97 检查全绿；只校验 TAP + 快照 sha256 证据，不重跑 test/snapshot
- 健康数据 gitHead：bf5aa55（与当前 HEAD 一致）

## 7. 仓库地图

- docs/CONTRACT.md — 冻结接口契约（v1.4 增量在 §14）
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
- src/ai/coach.js — v1.4 军师点拨：buildHintLesson/analyzeHint 纯函数（契约 §14.1）

## 8. 协作约束摘要

- 团队模式：一个会话 = Lead + 按需创建的队友；Lead 负责契约/集成/验收/发布，执行按任务卡交给队友。
- 写域隔离：rules 冻结非必要不改；AI（src/ai）与 UI（src/render + 指定 scenes）各一队友；其余 Lead。跨域先发消息。
- 契约先行：docs/CONTRACT.md 冻结接口；破坏性变更先改契约再改代码，并通知 Lead。
- 快速迭代：每个提交可运行；先无头截图/真浏览器 E2E 验收再提交；小步 commit。
- 上下文纪律：下次要用的信息进 project/ 或测试；队友只拿 task pack，不给整个仓库。
- 公平红线：外观/称号/成就不得影响棋局与信息量；不做对局内动态放水/加难。
- 生产红线：8080 只读 dist；发布只用 npm run deploy 并经用户确认；开发服务器 5175 不对外。

## 9. 交接元数据

- git：branch feat/loop-speedup-20261207 · head bf5aa55 · dirty true
- versions：xiangqi-master 1.9.1 · node 24
- toolkit：game-forge 0.8.0
- generatedAt：2026-12-07T19:36:39+08:00
- stats：lines 97 · tokenEstimate 3040

