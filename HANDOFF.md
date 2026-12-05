# HANDOFF · xiangqi-master · v1.8.0 安卓 APK 已构建并自验（.apk/xiangqi-1.8.0.apk，真机安装待用户复核）；8080 仍 v1.7.0；下一步：真机验收（杀进程重开存档仍在/导出/导入/离线）+ 浏览器版 v1.8.0 发布确认 + T-08 横屏

## 0. 新会话开场白

读 HANDOFF.md 和 AGENTS.md，运行 npm run forge:status；从 §2「目标与下一步」继续。
团队模式、模块化、快速迭代、技能套件迭代、上下文纪律约束见 AGENTS.md；本文件由 node bin/forge.mjs handoff 生成，不要手改。

## 1. 状态一句话

xiangqi-master v1.8.0（game）· v1.8.0 安卓 APK 已构建并自验（.apk/xiangqi-1.8.0.apk，真机安装待用户复核）；8080 仍 v1.7.0；下一步：真机验收（杀进程重开存档仍在/导出/导入/离线）+ 浏览器版 v1.8.0 发布确认 + T-08 横屏
- 目标：active 6 个 · 开放 P0/P1 债务 1 个 · 健康数据 ok
- 交接：branch master · head 6167279 · 工作区 有未提交改动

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

1. 真机验收 APK（杀进程重开存档仍在/导出/导入/离线）→ 玩家分发 → 用户确认后发布浏览器版 v1.8.0 到 8080 → T-08 横屏
2. 真机验收 v1.8.0 APK：安装 → 玩一局 → 杀进程重开确认进度仍在（固定端口 origin 的最终验证）→ 导出（保存/分享）→ 用浏览器版导出的存档包导入迁移 → 飞行模式可玩；有问题同签名重出包
3. 玩家分发：/sdcard/Download/DSH-Go/棋圣象棋/v1.8.0-APK-发布/（APK + 安装与反馈说明 + 更新说明 + SHA256SUMS + 棋缘APK模式截图）；微信传 APK 可能被拦，QQ/文件管理更稳
4. 浏览器版 v1.8.0 发布确认：候选 .candidates/v1.8.0（8000 E2E 全绿），用户确认后 npm run deploy → 8080；发布后老玩家可在浏览器版导出存档包迁到 APK
5. 数据回收：玩家回传 xiangqi-对局数据.json → npm run import-player-data -- <files> → tuning-report / feedback-report；累计 ≥20 局真实认真局后再评估 L6-L10 校准
6. T-08 横屏适配（批次 C 收尾，契约 §20）：play.js 布局参数化 + 方向切换 + landscape 快照/E2E；APK 当前锁定竖屏

## 3. 最近迭代

### 2026-12-05 · retro R-20261205-02
- 摘要：v1.7 已实施并验收（v1.7.0 候选，未发布）：① 玩家上传对局暴露 AI 两个缺陷已修复——L10 根着法稳定排序（exactRoot=false 时 fail-low 上界 + move 编码 tie-break 污染 PV，导致 23 手被将死）+ 搜索长将重复按 rules.detectDraw 判负（L9 送负），aibench 2/32 同分、calibrate PASS 42s、playoff PASS 72.5%、L10>L9 稳定；② 战败复盘（结算入口 + 22px 棋盘回放 + 红方评估曲线 + 棋谱 + 胜负手 chips + 军师指点 worker）；③ 批次 C：时间档 3 档（5+3/15+5/30+10，双方时间池/加秒/超时判负）+ 段位积分 progress v3（I/II/III×100 分、时间倍率、失败不降段、III 段解锁）+ AI 子段 band 内；④ 横屏 T-08 顺延（play.js 布局全量参数化工作量大，竖屏基线不变）。验收：200 测试 / 65 永久快照 / 开发 5175 与 8000 候选构建浏览器 E2E 全绿（含复盘真实点击+军师指点、超时判负、快棋 3 胜通关、选关段时间档/段位）；v1.7.0 候选构建 .releases/v-2026-12-04T17-54-15-556，8000 预览 http://192.168.5.10:8000/，8080 生产仍 v1.6.0 运行中待用户确认发布。
- 提交：10 个（8d01aa6..HEAD）
- 完成：docs(v1.7): 契约 §17-§22 / 体验验收 65 场景 / TUNING AI 修复与段位 / 玩家反馈 §11 / README / AGENTS / 版本 1.7.0；feat(tools): v1.7 永久快照 12 场景 + 浏览器 E2E（时间档/段位/超时/复盘）；feat(game): v1.7 游戏层——战败复盘 + 时间档 3 档 + 段位积分 progress v3；fix(ui): 选关页底部段位行去重——L1-L3 不再重复第二行「新手期·不施压」、成长关闭不重复，仅已复盘/阶段变化（L4+）时在段位行显示成长阶段；levelsInfo 暴露 growthLine/growthStage/growthLabel 门禁；chore(ai): aibench 基线冷却后重建（仅计时基准，move/depth/nodes 不变）；feat(ui): 选关页段位进度与时间档——10 阶行内 IIII/III 三段条+points/300+已通关/通关解锁提示 + 顶部快棋/标准/长考 segmented（5+3/15+5/30+10、×1.3/×1.0/×0.75、持久化，开局按当前档）+ levelsInfo/timeControlInfo debug；feat(ai): v1.7-C 段位细分 I/II/III（评级偏移 + 参数微调，band 内）；fix(ai): L10 根着法排序稳定化 + 长将重复判负（P0/P1）；feat(render): 战败复盘面板——§17.2 冻结导出 / 22px 小棋盘（复用 board+pieces）/ 最后一步金框+起点环 / 军师金箭头+准星 / 红方评估曲线 / 棋谱±3 高亮 / 胜负手 chips / 四按钮；chore(release): v1.6.0 发布 8080（原子切换 + 生产 E2E 全绿 + v1.5.0 旧档迁移/刷新持久化实测）+ 交接包
- 摩擦：[data/med] 玩家真实对局数据（data/feedback.jsonl 第 2 份）直接定位了线上 AI 引擎缺陷，数据闭环价值再次验证；本轮 F-20261205-01/02/03 已归档并关闭；[balance/med] exactRoot=false 根着法排序 bug 说明「null-window 上界 + 并列 tie-break」组合会稳定复现坏着；已加回归矩阵，后续改根搜索必须跑；[tooling/med] test/ui.test.js 复盘像素断言在并发 CPU 高负载下偶发 1 次失败（重跑通过），终验需串行/冷却；[team/med] T-08 横屏未在本会话实施，按决策点 5「先对局」拆为下会话第一任务，避免半成品进发布候选
- 决策：ADR-0001、ADR-0002、ADR-0003
- 下一步：用户确认后 npm run deploy 发布 v1.7.0（回滚 .releases/v-2026-12-04T16-05-02-943）；T-08 横屏为下会话第一任务（契约 §20 草案）；L6-L10 再校准需 ≥20 局真实认真局

### 2026-12-05 · retro R-20261205-03
- 摘要：v1.8.0 安卓 APK 正式渠道已构建并验收：WebView 壳 + 固定端口 18765 本地资源服务（localStorage origin 稳定=重启不丢档）+ XiangqiNative 桥 + 存档包 xiangqi-pack-v1（导出于导入/迁移）+ 棋缘 APK 模式导入入口 + 玩家回传合并工具；.apk/xiangqi-1.8.0.apk（518352B, sha256 bc6f0ba5…b31a, v2/v3 签名 PASS）已进交付目录。验收：206 测试 / verify 6-6 / 候选 8000 E2E 全绿 / 66 场景 dpr2 双跑零差异（顺带修复 collection-profile* Date.now 时间戳排序不稳定）；8080 仍 v1.7.0 未动，玩家数据 2 份未动
- 提交：8 个（d0d5801..HEAD）
- 完成：chore(handoff): v1.7.0 发布交接包（8080 已上线 + 回滚方案 + T-08 下会话第一任务）；chore(health): v1.7.0 发布验收（生产 E2E 全绿 + 旧档迁移 PASS + 玩家数据 2 份未动 + 回滚保留）；chore(release): v1.7.0 发布上线 8080（原子切换 .releases/v-2026-12-04T18-25-05-340）；chore(health): 同步 8000 预览与快照确定性状态；chore(handoff): v1.7.0 候选交接包同步（201 测试）；chore(handoff): v1.7.0 候选交接包（AI 修复/复盘/时间档/段位积分验收，发布待确认，T-08 下会话第一任务）；chore(health): v1.7.0 候选验收数据（201 测试/65 快照/E2E/迁移/bench/候选构建）；fix(game): settings v3→v4 迁移链补全 + v1.7 收尾（反馈/任务/状态/retro）
- 摩擦：[tooling/med] 手机是 arm64，Android build-tools 只有 x86_64 二进制，aapt2/zipalign 需 qemu-x86_64-static 转译；d8/apksigner 走 JDK17 arm64；[tooling/med] APK 本地服务必须固定端口（18765），随机端口会让 WebView localStorage origin 每启动变化 = 存档全丢；已加构建守卫与桌面 socket 对拍；[team/med] 队友首版出现随机端口 P0，Lead 审阅代码时发现并回传修复，未流入发布包
- 决策：ADR-0001、ADR-0002、ADR-0003
- 下一步：真机验收 APK（杀进程重开存档仍在/导出/导入/离线）→ 玩家分发 → 用户确认后发布浏览器版 v1.8.0 到 8080 → T-08 横屏

## 4. 风险与技术债

- P1 D-001：真实玩家对局数据尚未产生第一批线上上传（通道已交付：LAN POST /api/feedback + tuning-report + 固定导出名）（ai/data，lead，计划 v1.4）
- 风险：【APK 真机未验】.apk/xiangqi-1.8.0.apk 签名/结构/桌面自测全过，但真机安装、WebView 行为、文件选择器、分享面板、音频解锁未实测；重点验收「杀进程重开存档仍在」（固定端口最终验证）
- 风险：【旧 WebView】Android 7/8 且 WebView < Chromium 89 不支持 import maps 会白屏；安装说明已提示更新 Android System WebView
- 风险：【端口 fallback】18765 被占用会回退 18766-18770，此时 origin 变化旧存档暂不可见（数据不删），属极端情况
- 开放反馈（high/med）：
  - F-20261205-04（high）生产浏览器发版不稳定：IP 变化/服务随会话停导致玩家侧"自己停下"，要求安卓 APK + 内置对局导出回收反馈
  - F-20261204-10（med）P2-10 缺少横屏适配（检测横屏自动调整布局）

## 5. 关键决策

- ADR-0001 ADR-0001 · 四域并行 + 契约先行 + 双通道验收
- ADR-0002 ADR-0002 · 第二轮方向：AI 数据校准 + 人格化受限成长 + 公平收藏
- ADR-0003 ADR-0003 · v1.4：军师点拨 + 外观扩充 + 落子无悔

## 6. 验证与健康

- 检查：aiBench ok · npm run aibench PASS 32 局面 · move 2/32（v1.7-A 修复后同分并列 2 处，基线已更新；末次复跑 0/32）；aiCalibrate ok · v1.7-A 修复后 PASS 42.0s/120s；L9→L10 3-2 未反转；WARN L4→L5 67% / L6→L7 1-2 / L7→L8 2-4（小样本观察）；aiPlayoff ok · v1.7-A 修复后 PASS 20 局：新 13 / 旧 4 / 和 3，得分率 72.5%、决出胜率 76.5%；分阶 L10 100%；apk ok · apksigner/badging/unzip/zipalign PASS；桌面 JVM socket 对拍与 AssetPaths 29 项自检 PASS；真机安装待人工；bench ok · 无头 canvas dpr2 90 帧 5.88ms（<12ms 门禁）；browser ok · v1.8.0 候选 .candidates/v1.8.0 经 8000 E2E 全绿：Worker 模式、无页面脚本错误、时间档/段位/复盘/v1.5-B 全量；--skip-upload 未写玩家数据；build ok · v1.8.0 APK：.apk/xiangqi-1.8.0.apk（518352B，sha256 bc6f0ba5…b31a），v2/v3 签名 PASS；8080 仍 v1.7.0 未动；coachHint ok · lesson.steps 3 步结构化推演（回放校验/确定性）；phase 文案中局/残局全文无「开局」；默认 findBestMove 零变化；dataPersistence ok · v1.8 存档包导入导出单测通过（进度/设置恢复）；APK 固定端口 18765 保证 origin 稳定——真机「杀进程重开」待用户验收；determinism ok · v1.7 永久快照确定性：13 个新增场景两个独立进程 sha256 逐字节一致（determinism PASS，65 场景套件）；修复 random deviceId / 累积 game.time 两处非确定性的机制保留；feedback ok · v1.4 预览 11 条反馈：A 批关闭 5 条 + B 批关闭 3 条（F-03/04/06）；剩 C 批 3 条（F-08/09/10 planned）；lanFeedback ok · data/feedback.jsonl 发布前后保持 2 份玩家真实上传（feedbackCount 2→2）；生产 E2E 自动 --skip-upload 未写入；8000 候选使用独立预览文件；preview ok · 8000 预览服运行中：v1.7.0（http://192.168.5.10:8000/，与 8080 同内容）；8080 已为发布版；release ok · 2026-12-05 02:25 发布 v1.7.0：npm run deploy --keep=8 原子切换；回滚目标 v1.6.0(.releases/v-2026-12-04T16-05-02-943) 保留；8000 预览服仍运行同内容；review ok · src/game/review.js 单测 8 项 + test/ui.test.js 复盘面板绘制/热区/确定性 + play.debug.reviewInfo 集成测试；snapshot ok · 66 场景 + contact.png dpr2（新增 collection-native）；两次独立 --scenario all 双跑 sha256 零差异；修复 collection-profile* 时间戳排序不稳定；test ok · 206/206（新增 pack 3 + apk-native 1 + progress 存档导出 1）；uiSkins ok · test/ui.test.js 28 项：外观/对比度/特效/设置布局 + levels 页段位/时间档布局/像素门禁 + 复盘面板；verify ok · npm run verify PASS（v1.8.0）：6/6 全绿（文件含 APK 门禁/引擎导出面/206 测试/66 截图 dpr1/LAN 数据通道/feedback-report）
- 健康数据 gitHead：6167279（v1.8 提交前 HEAD）（与当前 HEAD 一致）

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

- git：branch master · head 6167279 · dirty true
- versions：xiangqi-master 1.8.0 · node 24
- toolkit：game-forge 0.7.0
- generatedAt：2026-12-05T13:18:49+08:00
- stats：lines 105 · tokenEstimate 4513

