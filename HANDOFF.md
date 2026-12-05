# HANDOFF · xiangqi-master · v1.9.0 APK 已构建（2026-12-05）：v1.8.2 修复荣耀真机启动闪退（hideSystemBars 时序 NPE，诊断版日志确诊）→ 真机确认可玩；v1.9.0 下线「悔棋之约」修复悔棋 + 每步限时倒计时（快20/标30/长60 秒）+ 程序化古风 BGM（settings v5）；213 测试 / 69 快照 / 浏览器 E2E / verify 6-6 全绿；真机复核与分发待办；8080 仍 v1.7.0

## 0. 新会话开场白

读 HANDOFF.md 和 AGENTS.md，运行 npm run forge:status；从 §2「目标与下一步」继续。
团队模式、模块化、快速迭代、技能套件迭代、上下文纪律约束见 AGENTS.md；本文件由 node bin/forge.mjs handoff 生成，不要手改。

## 1. 状态一句话

xiangqi-master v1.9.0（game）· v1.9.0 APK 已构建（2026-12-05）：v1.8.2 修复荣耀真机启动闪退（hideSystemBars 时序 NPE，诊断版日志确诊）→ 真机确认可玩；v1.9.0 下线「悔棋之约」修复悔棋 + 每步限时倒计时（快20/标30/长60 秒）+ 程序化古风 BGM（settings v5）；213 测试 / 69 快照 / 浏览器 E2E / verify 6-6 全绿；真机复核与分发待办；8080 仍 v1.7.0
- 目标：active 7 个 · 开放 P0/P1 债务 1 个 · 健康数据 ok
- 交接：branch master · head 7da4c6f · 工作区 有未提交改动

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

1. v1.9.0 APK 真机复核（悔棋/倒计时/BGM/杀进程存档）→ 玩家分发 → 浏览器版 v1.9.0 发布确认 → T-08 横屏适配
2. v1.9.0 APK 真机复核：覆盖安装 → 1-3 阶点悔棋只回退（不再重开）→ 每步倒计时与超时判负 → 背景音乐开关/听感 → 杀进程重开存档仍在 → 导出/导入/离线
3. 玩家分发：/sdcard/Download/DSH-Go/棋圣象棋/v1.9.0-APK-发布/（APK + 更新说明 + SHA256SUMS + 关键截图）；旧 v1.8.0/v1.8.1/v1.8.2 APK 可留作历史
4. 浏览器版 v1.9.0 发布 8080（用户确认后构建候选 → 8000 预览 E2E → npm run deploy；回滚目标 v1.7.0 .releases/v-2026-12-04T18-25-05-340）
5. T-08 横屏适配（批次 C 收尾，契约 §20）：play.js 布局参数化 + 方向切换 + landscape 快照/E2E
6. 数据回收：玩家回传 xiangqi-对局数据.json → npm run import-player-data -- <files> → tuning-report；累计 ≥20 局认真局后再评估 L6-L10 校准

## 3. 最近迭代

### 2026-12-05 · retro R-20261205-03
- 摘要：v1.8.0 安卓 APK 正式渠道已构建并验收：WebView 壳 + 固定端口 18765 本地资源服务（localStorage origin 稳定=重启不丢档）+ XiangqiNative 桥 + 存档包 xiangqi-pack-v1（导出于导入/迁移）+ 棋缘 APK 模式导入入口 + 玩家回传合并工具；.apk/xiangqi-1.8.0.apk（518352B, sha256 bc6f0ba5…b31a, v2/v3 签名 PASS）已进交付目录。验收：206 测试 / verify 6-6 / 候选 8000 E2E 全绿 / 66 场景 dpr2 双跑零差异（顺带修复 collection-profile* Date.now 时间戳排序不稳定）；8080 仍 v1.7.0 未动，玩家数据 2 份未动
- 提交：8 个（d0d5801..HEAD）
- 完成：chore(handoff): v1.7.0 发布交接包（8080 已上线 + 回滚方案 + T-08 下会话第一任务）；chore(health): v1.7.0 发布验收（生产 E2E 全绿 + 旧档迁移 PASS + 玩家数据 2 份未动 + 回滚保留）；chore(release): v1.7.0 发布上线 8080（原子切换 .releases/v-2026-12-04T18-25-05-340）；chore(health): 同步 8000 预览与快照确定性状态；chore(handoff): v1.7.0 候选交接包同步（201 测试）；chore(handoff): v1.7.0 候选交接包（AI 修复/复盘/时间档/段位积分验收，发布待确认，T-08 下会话第一任务）；chore(health): v1.7.0 候选验收数据（201 测试/65 快照/E2E/迁移/bench/候选构建）；fix(game): settings v3→v4 迁移链补全 + v1.7 收尾（反馈/任务/状态/retro）
- 摩擦：[tooling/med] 手机是 arm64，Android build-tools 只有 x86_64 二进制，aapt2/zipalign 需 qemu-x86_64-static 转译；d8/apksigner 走 JDK17 arm64；[tooling/med] APK 本地服务必须固定端口（18765），随机端口会让 WebView localStorage origin 每启动变化 = 存档全丢；已加构建守卫与桌面 socket 对拍；[team/med] 队友首版出现随机端口 P0，Lead 审阅代码时发现并回传修复，未流入发布包
- 决策：ADR-0001、ADR-0002、ADR-0003
- 下一步：真机验收 APK（杀进程重开存档仍在/导出/导入/离线）→ 玩家分发 → 用户确认后发布浏览器版 v1.8.0 到 8080 → T-08 横屏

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

- 检查：aiBench ok · npm run aibench PASS 32 局面 · move 2/32（v1.7-A 修复后同分并列 2 处，基线已更新；末次复跑 0/32）；aiCalibrate ok · v1.7-A 修复后 PASS 42.0s/120s；L9→L10 3-2 未反转；WARN L4→L5 67% / L6→L7 1-2 / L7→L8 2-4（小样本观察）；aiPlayoff ok · v1.7-A 修复后 PASS 20 局：新 13 / 旧 4 / 和 3，得分率 72.5%、决出胜率 76.5%；分阶 L10 100%；apk ok · apksigner/badging/unzip/zipalign PASS；桌面 JVM socket 对拍与 AssetPaths 29 项自检 PASS；真机安装待人工；bench ok · 无头 canvas dpr2 90 帧 5.88ms（<12ms 门禁）；browser ok · v1.8.0 候选 .candidates/v1.8.0 经 8000 E2E 全绿：Worker 模式、无页面脚本错误、时间档/段位/复盘/v1.5-B 全量；--skip-upload 未写玩家数据；build ok · v1.8.0 APK：.apk/xiangqi-1.8.0.apk（518352B，sha256 bc6f0ba5…b31a），v2/v3 签名 PASS；8080 仍 v1.7.0 未动；coachHint ok · lesson.steps 3 步结构化推演（回放校验/确定性）；phase 文案中局/残局全文无「开局」；默认 findBestMove 零变化；dataPersistence ok · v1.8 存档包导入导出单测通过（进度/设置恢复）；APK 固定端口 18765 保证 origin 稳定——真机「杀进程重开」待用户验收；determinism ok · v1.7 永久快照确定性：13 个新增场景两个独立进程 sha256 逐字节一致（determinism PASS，65 场景套件）；修复 random deviceId / 累积 game.time 两处非确定性的机制保留；feedback ok · v1.4 预览 11 条反馈：A 批关闭 5 条 + B 批关闭 3 条（F-03/04/06）；剩 C 批 3 条（F-08/09/10 planned）；lanFeedback ok · data/feedback.jsonl 发布前后保持 2 份玩家真实上传（feedbackCount 2→2）；生产 E2E 自动 --skip-upload 未写入；8000 候选使用独立预览文件；preview ok · 8000 预览服运行中：v1.7.0（http://192.168.5.10:8000/，与 8080 同内容）；8080 已为发布版；release ok · 2026-12-05 02:25 发布 v1.7.0：npm run deploy --keep=8 原子切换；回滚目标 v1.6.0(.releases/v-2026-12-04T16-05-02-943) 保留；8000 预览服仍运行同内容；review ok · src/game/review.js 单测 8 项 + test/ui.test.js 复盘面板绘制/热区/确定性 + play.debug.reviewInfo 集成测试；snapshot ok · 66 场景 + contact.png dpr2（新增 collection-native）；两次独立 --scenario all 双跑 sha256 零差异；修复 collection-profile* 时间戳排序不稳定；test ok · 206/206（新增 pack 3 + apk-native 1 + progress 存档导出 1）；uiSkins ok · test/ui.test.js 28 项：外观/对比度/特效/设置布局 + levels 页段位/时间档布局/像素门禁 + 复盘面板；verify ok · npm run verify PASS（v1.8.0）：6/6 全绿（文件含 APK 门禁/引擎导出面/206 测试/66 截图 dpr1/LAN 数据通道/feedback-report）
- 健康数据 gitHead：65635b6（当前 HEAD 7da4c6f，已过期：重新验证并更新 health.json）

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

- git：branch master · head 7da4c6f · dirty true
- versions：xiangqi-master 1.9.0 · node 24
- toolkit：game-forge 0.7.0
- generatedAt：2026-12-05T17:00:38+08:00
- stats：lines 105 · tokenEstimate 4166

