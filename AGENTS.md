# game · 弈境·中国象棋 · Agent 启动约束

> 本仓库是第二个游戏《弈境·中国象棋》：GameForge 引擎 + 原创规则/搜索引擎 + 局域网生产部署。
> 每个新会话先读 HANDOFF.md → 本文件 → project/state.json，再跑 `npm run forge:status`。
> v1.7.0 已上线 8080（2026-12-05 02:25）：AI 玩家反馈修复（L10 排序 bug / L9 长将）+ 战败复盘 + 时间档 3 档 + 段位积分；
> 批次 C 仅剩横屏 T-08（下会话第一任务）。玩家实测反馈与逐条方案见 `docs/PLAYER-FEEDBACK-2026-12-04.md`。
> **v1.9.x 安卓 APK（玩家正式渠道）**：v1.8.2 修复荣耀真机启动闪退（hideSystemBars 时序 NPE）；
> v1.9.0 修复悔棋（下线「悔棋之约」）+ 每步限时倒计时 + 程序化古风 BGM；v1.9.2 时间控制重做
> （总时间 5/15/30 分包干不判负 + 开局 3 步 30s / 常规 1/2/3 分 + 总时间用尽每步保底 30s，契约 §25）；
> v1.10 练习模式已交付（216 测试全绿；APK v1.10.0 已构建发布；新增 2 个永久快照，快照全量双跑待复验）；8080 仍 v1.7.0；详见 `docs/ANDROID-APK.md`。

## 0. 会话开局（必做）

1. 读 `HANDOFF.md`，再读本文件与 `project/state.json`；
2. `npm run forge:status`（阶段/目标/下一步/任务/健康）；
3. 有任务卡先 `npm run forge -- task pack <id>` 取上下文，只读 pack 指向文件；
4. 向用户复述 1-3 行「当前阶段 + 本轮目标 + 关键约束」再开工。

禁止：通读整个仓库、凭聊天记忆继续、跳过 handoff/state。

## 1. 生产与开发隔离（红线）

- **v1.8 起玩家正式渠道 = 安卓 APK**：游戏与资源全部在 App 本地，**不依赖 8080 / 局域网 / IP**，离线可玩；
  构建 `npm run apk`（产物 `.apk/xiangqi-<version>.apk`，签名/工具链见 `docs/ANDROID-APK.md`）。
  APK 不在局域网里，玩家数据回收走「棋缘 → 导出对局数据 → 分享文件」，开发者用
  `npm run import-player-data -- <file>` 合并进 `data/feedback.jsonl`（与 LAN 通道同构，契约 §23.6）。
- **8080 局域网版 = 开发预览 + 同 WiFi 数据通道**（不再是玩家主渠道）：`http://<手机当前 WiFi IP>:8080/`
  （IP 随 DHCP 会变，以启动日志 / `hostname -I` 为准；最近验证 `http://192.168.5.9:8080/`），
  由 `tools/lan-server.mjs` 只读服务 `dist/` 快照（当前发布 v1.7.0，release `.releases/v-2026-12-04T18-25-05-340`；
  回滚目标 v1.6.0 = `.releases/v-2026-12-04T16-05-02-943`，不丢玩家存档）。
  正在玩的玩家不受源码修改影响；但**不要**在 8080 上直接 `npm run build`（会原地重建 dist，短暂 404 + 版本错配风险）。
- **发新版本只允许**：`npm run deploy` → 构建到 `.releases/<版本>` → 原子切换 `dist` 符号链接（保留最近 2 版，可回滚）。
  首次迁移（dist 真实目录 → 符号链接）有毫秒级窗口，建议玩家少时执行；之后零窗口。发布需用户确认。
- **开发服务器 5175**（`npm run dev`，源码实时热更新）只给开发者用，不要发给玩家。
- **改了 `tools/lan-server.mjs` 必须重启 8080 进程才生效**（dist 内容切换不需要重启；v1.3 发布时踩过：新数据通道需重启后才有）。
- 服务/后台任务随 DSH 会话生命周期；新会话开场先探活：
  `node -e "fetch('http://127.0.0.1:8080/__health').then(r=>r.json()).then(console.log)"`；
  未存活则 `cd /root/workspace/xiangqi-master && npm run serve:lan`（需要 dist 已存在）。
- 交付物目录：`/sdcard/Download/DSH-Go/棋圣象棋/`（zip/截图/二维码）。
- **仓库已设为 public（2026-12-08，用户要求）**：APK 玩家下载渠道 =
  https://github.com/TheTouYu/xiangqi-master/releases/latest （Release 资产匿名可下）。
  公开仓库红线不变：keystore / signing.txt / 玩家原始数据仍在仓库外，不得提交。

## 2. 团队与写域

- 团队模式：Lead 负责架构/契约/集成/验收/发布；执行按任务卡交给队友。
- 写域（一轮内互斥，跨文件先发消息）：
  - `src/rules/**` + `test/rules.test.js`：规则引擎（**已冻结**，非必要不改；改后必须 perft 全绿）
  - `src/ai/**` + `test/ai*.test.js`：AI 搜索/评估/人格/成长（levels.js 唯一调参源）
  - `src/render/**` + `src/scenes/menu.js`、`levels.js`、`collection.js`、`profile.js`：UI/收藏（ui-dev）
  - 其余（`src/app.js`、`src/main.js`、`src/game/**`、`src/scenes/play.js`、`tools/**`、`docs/**`、`project/**`、`test/app.test.js`）：Lead
- 同一写域一个队友；Lead 只改集成接口文件。用 `npm run forge -- task new/claim/close` 管理任务卡。

## 3. 第二轮目标（v1.1 → v1.6 已交付，批次 C 立项中）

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
14. **v1.9.2 时间控制重做（契约 §25，2026-12-06，F-20261206-01）**：
    1) 起因：玩家试玩反馈「时间控制像用脚填的数值」——总时间池与每步上限两套计时互相打架（正常 1-3 分钟思考被
       20/30/60 秒上限压死；总时间池按「上限−加秒」提前见底）。
    2) 新规则：总时间照常扣除（快 5 / 标 15 / 长 30 分钟，每方，**无加秒**）；每步上限只防单步长考（玩家前 3 个回合
       每步 30 秒，第 4 步起按档位 1/2/3 分钟）；**总时间用尽不判负**，改每步保底 30 秒，保底单步再超时才判负。
    3) 代码：`src/config.js` TIME_CONTROLS 增 `moveLimit/openingMoves/openingMoveLimit/floorLimit`、删 `inc`；
       `play.js` `tickClock` 不再 `finishGame('timeout')`，新增 `onPoolEmpty/currentMoveLimit`，HUD 保底态与 debug 面同步；
       选关页标签改「5分/15分/30分」。
    4) 验证：214 测试 / 69 永久快照（新增 `time-floor`；`result-timeout` 下线）/ 浏览器 E2E（用完不结算 → 保底 → moveTimeout）/ verify。
    5) APK v1.9.2 待构建分发；8080 仍 v1.7.0。
15. **v1.10 练习模式（契约 §26，2026-12-08）**：设置 → 棋缘 · 棋力档案第 6 行「练习模式」（**默认关闭**）；
    开启后悔棋/提示不限次数（覆盖第 4 阶「落子无悔」），**练习局不写档案、不计棋力/段位积分、不解锁等级、
    不发成就/外观/称号、不写 AI 成长记忆**，仅作练习；settings v6（迁移链 v6←v5←…←v1）；216 测试全绿；
    永久快照新增 `settings-practice` / `play-practice`；APK v1.10.0（versionCode 11000）已构建发布。

## 4. 验收（每次提交前）

```bash
npm test                                      # 当前 214 项，全绿（rules/ai/app/ui/coach/progress/review/pack/apk-native/music/apk-shell）
node tools/snapshot.mjs --scenario all --dpr 2 # 69 场景 → shots/contact.png，用 read_image 亲眼看（固定 deviceId/today，可复现）
node tools/browser-verify.mjs                  # 真浏览器 E2E（dev 5175；生产用 --url http://127.0.0.1:8080/）
npm run bench -- --frames 90 --dpr 2           # 无头渲染基线（并发会话下 ~6-7ms/帧，>12ms 需解释）
npm run calibrate                              # 相邻阶自对弈门禁（PASS ~59s / 120s 容差；高阶小样本 WARN）
npm run aibench                                # 32 固定局面回归（对比 project/metrics/aibench.json）
npm run playoff                                # 新 vs v1.2.0 快照同时间自对弈（≥20 局、得分率 ≥55% 才 PASS）
npm run tuning-report                          # 汇总 LAN 上传的匿名对局快照（认真局分阶/难度票/复盘记忆）
npm run apk                                    # 构建 + 签名安卓 APK（自验 apksigner/aapt2/启动时序守卫；产物 .apk/）
node --test test/apk-shell.test.js             # 安卓启动期 WindowInsets 时序回归（荣耀 NPE 事故）
npm run import-player-data -- <file.json>      # 合并玩家回传的导出包 → data/feedback.jsonl（契约 §23.6）
npm run verify                                 # 文件/导出面/测试/截图/LAN 数据通道 一键门禁
```

- 改 AI 必须额外跑 `npm run calibrate` + `npm run aibench` + `npm run playoff`（calibrate 快速限时口径下高阶近邻 WARN 只作观察；
  aibench 基线文件要随引擎改进 `--update` 并提交；playoff 用 v1.2.0 快照做同时间对拍，新版变强才允许发布）。
- 改 UI 必须贴截图路径；同 seed 可复现；棋子/棋盘可读性检查。
- 新功能/新状态必须进 `tools/snapshot.mjs` **永久场景**：将军/被将/吃子/绝杀/和棋/无悔引导/装备态进对局 每项都要有截图
  （清单见 docs/PLAYER-FEEDBACK-2026-12-04.md §4，v1.5 落成 docs/EXPERIENCE-ACCEPTANCE.md）；汇报不贴图视为未验收。
- **体验门禁**：任何玩家可感知的 UI/文案改动，先过 `docs/EXPERIENCE-ACCEPTANCE.md` 清单（永久快照 + 汇报贴图 +
  装备→各场景联动 + AI 文案 phase 断言）；每次提交前 `npm run feedback-report` 汇总玩家上传快照并在汇报里引用。
- 小步 commit（`feat(scope): ...`），不提交 `node_modules/ dist/ shots/ .releases/`。

## 5. AI 调参纪律

- `src/ai/levels.js` 是唯一难度源，改参数必须 bump `configVersion`；
- 每次调整记录到 `docs/TUNING.md`（改前/后胜率、样本量、原因、发布版本）；
- 一次只动一档（顺序：blunder/noise → timeMs → book → depth → 引擎代码）；
- 样本 <30 的等级只观察，不据此调参；高阶（L8-L10）强度不得因调低阶而下降（aibench + playoff 门禁）；
- 手机 proot 会热限速（nps 可掉 3-5 倍）：calibrate 墙钟门禁 120s、L10 测试 timeMs<3500 硬 + depth>=5 下限，
  深度回归以 aibench 固定节点基线为准；终验要串行跑、避免并发抢 CPU；
- 规则争议以权威 perft/棋理为准，测试预期错就改测试，不改规则。

## 6. 工程与环境

- 零运行时依赖；浏览器原生 ES Module、无构建步骤；逻辑画布 360×640 竖屏、中文 UI。
- Node 24；无头截图用 `@napi-rs/canvas`（`node_modules/@napi-rs` 是指向 `../game-forge/node_modules/@napi-rs` 的符号链接，
  若 native binding 丢失就重建该链接）；真浏览器用 Playwright（已装 chromium，新一轮机器需 `npx playwright install chromium`）。
- 无头截图字体已注册 Noto CJK；截图里中文变方块先查字体。
- worker 及其 import 链**禁止 top-level await**（会延迟 onmessage 注册、启动期消息丢失）。
- 生产/部署细节：`tools/lan-server.mjs`（ETag/no-cache、CSP、/__health）、`tools/deploy.mjs`（原子发布/回滚）。
- **安卓 APK 工具链（已内建于本机）**：JDK17 arm64（`/usr/lib/jvm/java-17-openjdk-arm64`，java/javac/keytool 在 PATH）；
  Android build-tools 34 在 `/root/android-sdk/android-14`（aapt2 / zipalign 是 x86_64 二进制，
  必须 `/usr/bin/qemu-x86_64-static <bin>` 运行；d8 / apksigner 是 Java 脚本可直接跑）；
  `android.jar` 在 `/root/android-sdk/platform/android-35/android.jar`；
  签名 keystore 在 `$HOME/.xiangqi-apk/release.keystore`（**不可更换**，否则覆盖安装失败/丢玩家存档）。
  细节与排障见 `docs/ANDROID-APK.md`。
- **安卓启动期 NPE 红线（荣耀踩坑）**：`hideSystemBars()` 等 WindowInsets 调用必须在 `setContentView` 之后，且先 `peekDecorView()` 判空
  （荣耀 MagicOS 定制 `PhoneWindow.getInsetsController()` 在 decor 未安装时直接 NPE；v1.8.0 真机启动闪退事故）。
  `tools/build-apk.mjs` 的 `verifyStartupSafety()` 与 `test/apk-shell.test.js` 是回归守卫，改启动流程必跑。

## 7. 交接

用户说「生成 handoff」或上下文接近上限时：
1. 更新 `project/state.json`（goals/nextActions ≤6/knownRisks）；
2. `npm run forge:retro -- --notes "..." --next "..." [--friction "tag: detail"]`；
3. `npm run forge:handoff` → `npm run forge:handoff -- --check` 必须通过；
4. 告诉用户新会话第一句：**「读 HANDOFF.md、AGENTS.md 和 docs/ANDROID-APK.md，按 §2 继续：v1.9.0 APK 真机复核（悔棋/每步倒计时/BGM/杀进程重开存档仍在）→ 玩家分发 → 浏览器版 v1.9.0 发布确认 → T-08 横屏适配」**。

## 8. 协作约束摘要（forge 生成 handoff 使用）

<!-- forge:constraints:start -->
- 团队模式：一个会话 = Lead + 按需创建的队友；Lead 负责契约/集成/验收/发布，执行按任务卡交给队友。
- 写域隔离：rules 冻结非必要不改；AI（src/ai）与 UI（src/render + 指定 scenes）各一队友；其余 Lead。跨域先发消息。
- 契约先行：docs/CONTRACT.md 冻结接口；破坏性变更先改契约再改代码，并通知 Lead。
- 快速迭代：每个提交可运行；先无头截图/真浏览器 E2E 验收再提交；小步 commit。
- 上下文纪律：下次要用的信息进 project/ 或测试；队友只拿 task pack，不给整个仓库。
- 公平红线：外观/称号/成就不得影响棋局与信息量；不做对局内动态放水/加难。
- 生产红线：8080 只读 dist；发布只用 npm run deploy 并经用户确认；开发服务器 5175 不对外。
<!-- forge:constraints:end -->