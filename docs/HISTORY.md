# 历史归档（版本里程碑 / 已完成目标 / state.metrics）

> 本文件是回接上下文的冷存档：AGENTS/state 只留当前约束与 active 目标，历史在这里查。
> 生成：2026-12-07（RFC-20261205-02 L2 迁移，reentryTokens 目标 <=8000）。

## 1. 版本历史（AGENTS §3 原文迁移）

### 第二轮目标（v1.1 → v1.6 已交付，批次 C 立项中）

1. **P1 数据闭环**：每局记录 + 结算难度反馈（太难/刚好/太简单）+ 局域网 `POST /api/feedback` + 本地导出 + `tuning-report` 工具。
2. **P1 校准门禁**：`calibrate`（目标胜率带 × bot 玩家模型）、`aibench`（局面基线）、levels `configVersion`。
3. **P1.5 人格化与受限成长**：每阶评分带/风格/开局池/每日状态波动；输局后坏着记忆 + 开局换谱 + 杀法防守；
   硬边界（第 N 阶任何状态 < 第 N+1 阶下界）、可关闭、玩法说明披露。
4. **P2 公平收藏**：progress v2 + 称号 + 棋盘/棋子皮肤 + 印章 + 20 成就 + 装扮页 + AI 棋士录。
5. **红线**：外观/称号/成就不得影响棋局与信息量；不做对局内动态放水/加难；不联网上传个人信息（仅局域网匿名）。
6. **v1.2 已交付（v1.2.0 已上线 8080）**：结算后自动弹「本局收获」+ 一键装备、未读红点/成长时间线、
   棋士画像首次击败解锁、导出对局数据 JSON；达成「一子定乾坤」后「悔棋」变「重开」（悔棋之约）；
   AI 引擎评估/搜索增强 + 十阶重调（configVersion=3，L4-L7 明显变强），新增 `npm run calibrate` / `npm run aibench` 门禁。
7. **v1.3 已交付并上线 8080（v1.3.0，2026-12-03）**：
   1) **AI 再强化**：configVersion=4；eval 热路径重写（评估语义不变、同节点更快）、`exactRoot` 短时限全窗（≤400ms）、
      L6-L10 减失误/加深/评分带上移（L1-L3 不动）；新增 `npm run playoff`（新 vs v1.2.0 快照同时间自对弈，30 局得分率 65% PASS）；
      calibrate/aibench/L10 时限全过，详见 docs/TUNING.md「v1.3 实测数据」。
   2) **棋士成长可视化**：纯函数 view-model `src/game/ai-growth-view.js`（契约 §13）+ 选关页行内成长胶囊/阶段进度条/
      独立「成长」热区 + 成长详情面板 + 顶部成长总览横幅；结算同阶连败 ≥2 给「换低一阶建议」。
   3) **数据通道（P1 收尾）**：导出名固定 `xiangqi-数据.json`；`tools/lan-server.mjs` 新增 `POST /api/feedback`
      （匿名快照 → data/feedback.jsonl，仅局域网）+ 棋缘「上传对局数据」按钮 + `npm run tuning-report` 汇总。
8. **v1.4 已交付待发布（2026-12-04）**：
   1) **军师点拨**：提示固定第 10 阶（HINT_LEVEL_ID=10）+ `src/ai/coach.js` 纯函数中文教学 lesson
      （走法/结论/2-3 条真实事实理由/预计变化/棋理）+ worker `coach` 消息 + 对局底部卷轴面板（契约 §14.1/§14.4）；
      每局仍 3 次；reasons 必须由真实局面事实推导（test/ai.test.js 门禁）；不改变对局 AI。
   2) **外观可读性 + 扩充**：8 棋盘/8 棋子/6 头像框；棋子字底衬/字晕/加粗描边；`test/ui.test.js` WCAG 对比度门禁
      （字色≥4.0、外缘×每个棋盘底色≥1.6）；收藏页棋盘/棋子/头像框三分类 + 主菜单与棋力档案印章头像框。
   3) **第 4 阶起落子无悔**：`NO_UNDO_FROM_LEVEL=4` 唯一来源；按钮「落子无悔」+ 正向引导 toast / 开局 / 页脚三处软披露；
      1-3 阶保留悔棋与「悔棋之约」；菜单玩法说明与选关页同步披露。
9. **v1.5 立项（2026-12-04，基于 v1.4.0 预览实测反馈）**：玩家 10 条反馈 + 流程改进已归档为 11 条 feedback、
   9 张任务卡，逐条根因/证据/方案/验收见 `docs/PLAYER-FEEDBACK-2026-12-04.md`。分三批：
   - **A（P0 修复，先行）**：无悔引导升级/对局 HUD 头像框/被将军 chip 移除/手风重复/初始空白（T-01）；
     悔棋之约二次确认·显式立约·可关闭 + 和棋原因说明 + 棋谱导出 moves（T-02）；体验验收门禁与 feedback-report（T-09）。
   - **B（体验升级）**：军师点拨 phase 修正 + 3 步双方棋盘推演可视化（T-03）；战报大字/特效/屏幕抖动 + 3 个新皮肤条件（T-04）；
     外观解锁稀缺性（单局最多 1 件 + 条件曲线重排，T-05）。
   - **C（系统级）**：时间限制 3 档（T-06）→ AI 每阶 3 难度段 × 3 时间档积分（T-07，依赖 T-06）→ 横屏适配（T-08）。
   - 6 个决策点待用户拍板（悔棋之约方案/时间档参数/段位积分曲线/特效强度/横屏范围/新皮肤条件，见文档 §6）。
   - 对局中断恢复、PWA 离线、L6-L10 再校准、成长可视化二期顺延 v1.7。
10. **v1.5-B 已实施（v1.6.0 候选，待 8000 预览复核 + 发布确认）**：
    1) **军师 3 步双方推演**：`src/ai/coach.js` lesson 增量 `steps`（①最佳着法 + ②③forecast，逐步 applyMove 回放校验、确定性；
       不新增搜索、不改对局 AI）；新增 `src/render/forecast-layer.js` 棋盘推演层（①金实线/②银蓝虚线/③金细虚线 + 序号 +
       吃子红爆点/「将」「杀」角标 + 可重播），底部面板精简为「结论 + 棋理 + 重播/收起」（契约 §16.1/§16.3）。
    2) **战报大字 + 特效/抖动**：新增 `src/render/battle-fx.js`（将军「将！」/被将「解将！」/吃大子「吃！」/被吃「失子！」/
       绝杀「绝杀！」/和棋/超时；4 特效皮肤 闪击/墨溅/金印/涟漪；确定性屏幕抖动；终局播报先于结算 0.62s 入场）；
       设置新增「对局动效」（motion，默认开）关闭即减弱动态（0 抖动/粒子减量/推演静态）（契约 §16.2/§16.5）。
    3) **解锁稀缺性 + 3 特效皮肤**：单局最多解锁 1 件外观（稀有度升序）、条件曲线拉长（前 5 局 ≤3 件）、
       收藏页/结算「下一件外观」进度条；新增第 4 类外观「特效」（默认闪击 + 墨溅/金印/涟漪，
       条件 = 累计吃子 20 / 累计 3 次绝杀 / 单局被将 10 次后反杀）（契约 §16.4）。
    4) 验收：**164 测试全绿**、**53 个永久快照场景**（v1.5-A 40 + 本批 13，单场景与 all 逐字节一致）、
       浏览器 E2E 覆盖战报/推演/动效/特效/单局 1 件、aibench 0/32、`npm run verify` 全绿（契约 §16.7）。
    5) 未发布：8080 仍 v1.5.0；v1.6.0 构建 8000 预览待用户复核后 `npm run deploy`；批次 C 待决策点 2/3/5。

11. **v1.7 已发布上线 8080（v1.7.0，2026-12-05 02:25）**：
    1) **AI 修复**：L10 根着法排序稳定化（fail-low 上界 + move 编码 tie-break 污染 PV 的 P0 bug，玩家 23 手被将死）；
       搜索长将重复按 `rules.detectDraw` 判长将方负（L9 送负）；aibench 2/32 同分、calibrate/playoff PASS，L8/L9 参数未动。
    2) **战败复盘**：结算「复盘本局」入口 + 22px 复盘棋盘 + 红方评估曲线 + 棋谱列表 + 胜负手 chips + 军师指点（worker 第 10 阶）；
       `src/game/review.js` 纯函数、只读（契约 §17）。
    3) **批次 C**：时间档 3 档（5+3/15+5/30+10，双方时间池/加秒/超时判负，契约 §18）；段位积分 progress v3
       （每阶 I/II/III 三段 × 100 分、时间倍率、失败不降段、III 段打满解锁，契约 §19）；AI 子段强度夹在本阶 band 内。
    4) **横屏 T-08 顺延**下个会话第一任务（竖屏基线不变，契约 §20 草案保留）。
    5) **v1.7.0 已发布上线 8080**（2026-12-05 02:25，.releases/v-2026-12-04T18-25-05-340，原子切换零窗口）：201 测试 / 65 永久快照 / 生产 E2E 全绿 / verify 全绿 / 旧档迁移实测通过；回滚目标 .releases/v-2026-12-04T16-05-02-943（v1.6.0）。
12. **v1.8 安卓 APK 正式渠道（契约 §23）**：
    1) **APK**：WebView 壳 + 内嵌本地 HTTP 资源服务（保证 ESM/Worker 正常），全屏竖屏、屏幕常亮、双击退出；
       工具链全在手机内（JDK17 arm64 + build-tools 34 + qemu 跑 aapt2/zipalign），一键 `npm run apk` 出签名包。
    2) **存档包 xiangqi-pack-v1**：`feedback`（= progress.exportData 匿名快照）+ `save`（progress v3 + settings v4）；
       浏览器与 APK 共用导出/导入，老玩家可把浏览器进度迁到 APK。
    3) **APK 原生桥 `XiangqiNative`**：`getVersion/saveFile/shareFile/toast`；APK 棋缘页第二按钮由「上传对局数据」
       换成「导入存档」；导出走系统分享/下载目录，玩家把 JSON 发回开发者。
    4) **数据回收**：`npm run import-player-data -- <files>`（按 exportedAt 去重，格式与 LAN 通道一致）
       → `tuning-report` / `feedback-report` 照常出报告。
    5) 验证：206 测试全绿（含 `test/pack.test.js` / `test/apk-native.test.js`）；APK 构建脚本自验
       `apksigner verify` + `aapt2 dump badging` + assets/www 校验；真机安装/游玩由用户人工确认。
13. **v1.9 真机反馈修复与新功能（契约 §24，2026-12-05）**：
    1) **荣耀真机启动闪退修复（v1.8.2）**：v1.8.0 在 `setContentView()` 前调 `hideSystemBars()`，荣耀 MagicOS 的
       `PhoneWindow.getInsetsController()` 在 decor 未安装时直接解引用 mDecor → NPE → 启动闪退（AOSP 不抛，所以桌面自测全过）。
       修复 = 调用后移 + `peekDecorView()` 判空 + try/catch；构建脚本 `verifyStartupSafety()` 守卫 + `test/apk-shell.test.js` 回归；
       诊断版 APK 真机日志实锤（见 `docs/ANDROID-APK.md` §12）。真机覆盖安装后确认可玩。
    2) **悔棋修复（F-20261205-05）**：下线「悔棋之约」——玩家反复反馈「点悔棋直接重开」；1-3 阶「悔棋」恒为悔棋，
       第 4 阶起落子无悔不变；设置面板原「悔棋之约」行改为「背景音乐」；`play.debug.undoInfo()` 替代 `honorInfo()`。
    3) **每步限时倒计时（F-20261205-07）**：时间档新增 `moveLimit`（快 20/标 30/长 60 秒）；玩家行棋时 HUD 玩家卡
       「步 Ns」（≤10s 橙/≤5s 红字呼吸），≤10s/≤5s toast；归零 `moveTimeout` 判负；AI 落子/悔棋/开局重置，确认弹层/引导卡暂停。
    4) **背景音乐（F-20261205-06）**：`src/game/music.js` 零资产程序化五声音阶古风循环（BPM76 / 16 小节 / 音量克制 /
       场景自适应 / 页面隐藏暂停 / Node no-op）；settings v5 增 `music`（默认开，迁移链 v5←v4←…←v1）。
    5) 验证：213 测试 / 69 永久快照（all 双跑 sha256 零差异、单场景=all）/ 浏览器 E2E 全绿（含 BGM running、悔棋只回退、
       每步倒计时与 moveTimeout）/ verify 6-6 / APK `.apk/xiangqi-1.9.0.apk`（sha256 9fe52840…, versionCode 10900）。

## 2. 已完成目标归档（G1-G38，标题原文）

- G1 · 中国象棋规则引擎（perft 对拍）
- G2 · 10 级 AI（Worker 非阻塞）
- G3 · 生产级 UI + 解锁 + 局域网部署
- G4 · 双通道验收 + 原子发布工具链
- G5 · P1 数据闭环：本地记录/难度票/导出 + LAN POST /api/feedback + tuning-report 均已交付（v1.3）
- G6 · P1.5 AI 人格化与受限成长（评分带/手风/复盘学习）
- G7 · P2 公平收藏（progress v2/称号/皮肤/成就/棋缘页/棋士录）
- G8 · v1.2 收获感知 + 悔棋之约 + AI 首轮强化（v1.2.0 已发布）
- G9 · v1.3 AI 再强化：引擎评估热路径 + 短时限根全窗 + L6-L10 重调（configVersion=4，playoff 65%）
- G10 · v1.3 棋士成长可视化：选关页行内成长态 + 成长详情面板 + 顶部成长总览（契约 §13）
- G11 · v1.3.0 发布 8080（2026-12-03 原子切换 + 浏览器 E2E 复核 + 数据通道启用）
- G13 · v1.4 军师点拨：提示固定第 10 阶（HINT_LEVEL_ID=10）+ src/ai/coach.js 中文教学 lesson + worker coach 通道 + 底部面板
- G14 · v1.4 外观：可读性修复（字衬/字晕/对比度门禁）+ 8 棋盘/8 棋子/6 头像框 + 收藏页三分类 + 主菜单/档案印章头像框
- G15 · v1.4 落子无悔：NO_UNDO_FROM_LEVEL=4 + 正向引导文案 + 菜单/选关页披露（1-3 阶保留悔棋之约）
- G16 · v1.4 预览体验反馈归档：11 条 feedback + docs/PLAYER-FEEDBACK-2026-12-04.md（逐条根因/证据/方案/验收）+ 9 张 v1.5 任务卡
- G17 · v1.5 批次 A（P0 修复）已实施并终验：无悔引导/HUD 头像框/将军提示/手风重复/开局空态 + 悔棋之约二次确认可关闭 + 和棋原因与棋谱导出 + 体验门禁 40 场景/feedback-report
- G18 · v1.5 批次 B（体验）：军师 3 步棋盘推演 + 战报大字/特效/抖动 + 3 特效皮肤 + 外观解锁稀缺性
- G20 · v1.5-A 终验：147 测试 / 40 快照场景（单跑=all 字节一致）/ 8000 E2E 全绿 / verify 81 检查 / aibench 零变化 / bench 3.98ms
- G21 · v1.5.0 发布 8080（2026-12-04 原子切换 .releases/v-2026-12-04T13-52-05-391 + 生产浏览器 E2E 全绿 + 存档刷新/老档迁移实测）
- G23 · 交接：HANDOFF.md / retro×2 / health / 任务关闭 / 发布包归档，供新会话直接开工批次 B
- G24 · v1.5-B 终验：164 测试 / 53 永久快照场景（单场景=all 逐字节一致）/ 浏览器 E2E（dev+8000 构建）全绿 / aibench 0/32 / verify 6/6 / bench 4.85ms
- G25 · v1.6.0 8000 预览构建（.releases/preview-v1.6.0）+ 玩家复核确认发布
- G26 · v1.6.0 发布 8080（2026-12-05 00:05 原子切换 .releases/v-2026-12-04T16-05-02-943 + 生产 E2E 全绿 + v1.5.0 旧档迁移/刷新持久化实测）
- G28 · v1.7-B 时间档 3 档（5+3/15+5/30+10）：双方时间池/加秒/超时判负/HUD 双时钟/选关页选择；契约 §18
- G29 · v1.7-C 段位积分 progress v3：每阶 I/II/III×100 分 + 时间倍率 + 失败不降段 + III 段解锁；AI 子段 band 内；契约 §19
- G30 · v1.7.0 候选验收：200 测试 / 65 永久快照 / 浏览器 E2E 全绿（选关段时间档/段位、超时、快棋 3 胜通关、复盘）
- G31 · v1.7.0 发布 8080（.releases/v-2026-12-04T18-25-05-340 原子切换 + 生产 E2E 全绿 + 旧档迁移实测 + 玩家数据 2 份未动）
- G32 · v1.8 APK 打包流水线：WebView 壳 + 固定端口 18765 本地资源服务 + XiangqiNative 桥 + 一键签名构建（tools/android、tools/build-apk.mjs、docs/ANDROID-APK.md）
- G33 · v1.8 存档包 xiangqi-pack-v1（feedback 快照 + 完整存档/设置）+ 浏览器/APK 导出导入 + 棋缘 APK 模式导入入口（契约 §23）
- G34 · v1.8 APK 验收：apksigner v2/v3 PASS / badging 正确 / assets 含导出导入 / 桌面 socket 对拍 PASS / 206 测试 / verify 6-6 / 候选 8000 E2E 全绿 / 66 场景 dpr2 双跑零差异
- G37 · v1.8.2 荣耀真机启动闪退修复（hideSystemBars 移到 setContentView 后 + peekDecorView 判空；诊断版 APK 日志确诊；verifyStartupSafety 构建守卫 + test/apk-shell.test.js）
- G38 · v1.9 悔棋修复（下线悔棋之约：1-3 阶悔棋恒为悔棋）+ 每步限时倒计时（20/30/60s + moveTimeout 判负）+ 程序化古风 BGM（settings v5 music）

## 3. state.metrics 归档（2026-12-07）

原 project/state.json 的 metrics 字段（约 10KB）与 project/metrics/health.json 重复，已迁出到
project/metrics/state-metrics-archive-2026-12-07.json；后续验收数字只写 health.json。
