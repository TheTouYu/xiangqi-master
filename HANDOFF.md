# HANDOFF · xiangqi-master · v1.9.2 归约轮：迭代环路迁移（RFC-20261205-02）——verify 只校验证据、快照增量缓存、联系表按需、回接上下文压缩

## 0. 新会话开场白

读 HANDOFF.md 和 AGENTS.md，运行 npm run forge:status；从 §2「目标与下一步」继续。
团队模式、模块化、快速迭代、技能套件迭代、上下文纪律约束见 AGENTS.md；本文件由 node bin/forge.mjs handoff 生成，不要手改。

## 1. 状态一句话

xiangqi-master v1.9.1（game）· v1.9.2 归约轮：迭代环路迁移（RFC-20261205-02）——verify 只校验证据、快照增量缓存、联系表按需、回接上下文压缩
- 目标：active 8 个 · 开放 P0/P1 债务 1 个 · 健康数据 ok
- 交接：branch feat/loop-speedup-20261207 · head fba110b · 工作区 有未提交改动

## 2. 目标与下一步

1. 【进行中】G40 v1.9.2 迭代环路迁移（RFC-20261205-02）：verify 证据校验 + 快照缓存 + 联系表按需 + 回接 <=8k（P0）
2. 【进行中】G12 v1.3 线上观察 + >=20 局新数据 -> L6-L10 校准（P12）
3. 【进行中】G19 v1.5-C 系统：时间 3 档 + 段位积分 + 横屏（P19）
4. 【进行中】G22 v1.5.0 首日观察 + 存档兼容保障（P22）
5. 【进行中】G27 v1.6.0 首日观察 + 玩家反馈收集 + 回滚预案（P27）
6. 【进行中】G35 v1.8 APK 真机验收与分发（P35）
7. 【进行中】G36 浏览器版 v1.8.0 发布 8080（待用户确认）（P36）
8. 【已完成】G38 v1.9 悔棋修复 + 每步限时倒计时 + BGM（P38）
9. 【进行中】G39 v1.9.0 APK 真机复核 + 玩家分发（P39）

### 下一步

1. L2 按 RFC-20261205-02 迁移验收环路：verify 去重复 test/snapshot、快照双跑改增量（snapshot-check 缓存语义）、联系表按需、state/AGENTS 压缩 ≤8k，迁移后按效率基线 §5/§6 复测两轮
2. v1.9.0/v1.9.1 APK 真机复核（悔棋/每步倒计时/BGM/杀进程存档）→ 玩家分发 → 浏览器版发布确认
3. T-08 横屏适配（批次 C 收尾，契约 §20）
4. 数据回收：玩家回传对局 JSON → import-player-data → tuning-report；累计 ≥20 局后评估 L6-L10 校准
5. 七侠 v0.2 按 spec/11 走 M0→M1 垂直切片（跨项目经验上浮验证）

## 3. 最近迭代

### 2026-12-05 · retro R-20261205-04
- 摘要：v1.9 真机反馈闭环：①荣耀70 启动闪退（v1.8.0）用 1.8.1 诊断版 APK 写 MediaStore 日志确诊为 hideSystemBars 在 setContentView 前调用、MagicOS PhoneWindow.getInsetsController() decor 未装 NPE；1.8.2 修复（后移+peekDecorView 判空+try/catch+构建守卫+回归测试）真机确认可玩。②悔棋修复：下线悔棋之约（1-3 阶悔棋恒为悔棋），根因是设计而非偶发 bug。③每步限时倒计时（快20/标30/长60s，moveTimeout 判负）。④程序化五声音阶古风 BGM + settings v5 music 开关。验收：213 测试 / 69 快照（all 双跑零差异、单场景=all）/ 浏览器 E2E 全绿 / verify 6-6 / APK 1.9.0 自验 PASS。
- 提交：4 个（6167279..HEAD）
- 完成：chore(handoff): v1.8.0 交接包刷新（APK 已验待真机 / 浏览器版 v1.8.0 待发布确认 / T-08 顺延）；chore(release): v1.8.0 APK 构建验收与交付 + 快照确定性修复 + 交接（T-03/T-04 待真机验收与浏览器版发布）；feat(pack): v1.8 存档包导出/导入 + APK 原生模式棋缘入口 + 玩家回传合并工具（契约 §23）；feat(apk): v1.8 安卓离线壳（WebView + 固定端口本地服务 + XiangqiNative 桥）+ 一键签名构建
- 摩擦：[tooling/med] 荣耀 MagicOS 的 PhoneWindow.getInsetsController() 在 decor 未安装时 NPE，只在真机暴露（AOSP 不抛），桌面自测/构建自检全过；已加 verifyStartupSafety 构建守卫 + test/apk-shell.test.js 回归；[tooling/med] 手机内无 adb/logcat 权限，靠诊断版 APK 把启动里程碑/崩溃栈写入 MediaStore 下载目录定位启动闪退；Diag 保留为开关（默认关闭，零 I/O）；[team/med] 派出的 audio-dev 50 分钟未落盘，Lead interrupt 后接管实现 BGM；后续队友任务需更小步、要求先落盘最小实现再打磨；[perception/med] 悔棋之约经 v1.5-A 二次确认方案仍未解决玩家认知，最终下线；玩家预期优先于设计坚持，反复出现的反馈应升级为设计回滚而非再加确认
- 决策：ADR-0001、ADR-0002、ADR-0003
- 下一步：v1.9.0 APK 真机复核（悔棋/倒计时/BGM/杀进程存档）→ 玩家分发 → 浏览器版 v1.9.0 发布确认 → T-08 横屏适配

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
- 健康数据 gitHead：fba110b（与当前 HEAD 一致）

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

- git：branch feat/loop-speedup-20261207 · head fba110b · dirty true
- versions：xiangqi-master 1.9.1 · node 24
- toolkit：game-forge 0.8.0
- generatedAt：2026-12-07T19:34:06+08:00
- stats：lines 97 · tokenEstimate 2987

