# 体验验收门禁（EXPERIENCE-ACCEPTANCE）

- 生效：v1.5 起（T-20261204-09）；关联 `docs/PLAYER-FEEDBACK-2026-12-04.md` §4 流程复盘、`AGENTS.md` §4。
- v1.5-A 落地 40 个永久快照场景；v1.5-B（T-20261204-03/04/05）新增 13 个场景（战报 7 + 军师推演 3 + 收藏/结算/下一件 3），共 53 个。
  原标注「批次 B T-04 待做」的播报/特效项已在 v1.5-B 升级并回填本表。
- v1.7 新增 12 个场景（时间档 5 + 段位/结算 3 + 战败复盘 4），共 65 个；时间档/子段/复盘均由 Lead 在 T-20261205-02 与批次 C 落地，快照与 E2E 断言回填本表。
- v1.8 新增 1 个场景（`collection-native`：APK 原生模式棋缘页，stub 注入 `window.XiangqiNative` 复现），共 66 个；
  契约 §23 / `test/apk-native.test.js`。APK 壳内 WebView 行为（文件选择器/分享）无法无头覆盖，需真机人工验收。
- v1.9 调整：新增 `undo-low-level`（悔棋修复）/ `time-move-countdown` / `time-move-low` / `result-move-timeout`（每步限时）4 个；
  随「悔棋之约」下线删除 `undo-honor-confirm`；共 **69 个**（all 双跑 sha256 零差异、单场景=all 逐字节一致）。
- 目的：**玩家可感知的瞬时状态必须有永久快照场景 + 汇报贴图**。
  逻辑测试/浏览器 E2E 全绿 ≠ 玩家看得见、看得懂；没有截图证据的功能视为未验收。
- 场景名 = `tools/snapshot.mjs --scenario <name>` 的 `name`，也是截图文件名 `shots/<name>.png`。场景名冻结，不改名。

## 1. 瞬时状态视觉清单

| 状态 | 永久 snapshot 场景名 | 视觉验收标准 | 证据路径 | 自动化断言 |
| --- | --- | --- | --- | --- |
| 将军（我方将死对方） | `game-check-give` + `battle-check-give` | **v1.5-B**：屏幕中上 1/3 战报大字「将！」+ 描边/光晕 + 全屏轻抖动 + 特效层（默认快门闪白；可换墨溅/金印/涟漪）；HUD 不再有「被将军」小胶囊，不压时钟；仍保留 toast 与音效。同 seed 抖动可复现（test/ui.test.js） | `shots/game-check-give.png` / `shots/battle-check-give.png` | 场景存在；battleInfo().active.kind='check-give'；battle-fx 模板/抖动确定性单测 |
| 被将军（对方将军我方） | `game-check` + `battle-check-take` | **v1.5-B**：战报大字「解将！」（冷银蓝调）+ 抖动 + 特效；HUD 双层红边 + 页脚「你正被将军，请解将」（优先级高于落子无悔常驻文案）；任何元素不得盖住时钟 | `shots/game-check.png` / `shots/battle-check-take.png` | 场景存在；battleInfo().active.kind='check-take'；footerInfo 优先级单测；时钟完整断言 |
| 吃子 | `game-capture` + `battle-capture` | **v1.5-B**：吃大子（车/炮/马）时战报大字「吃！」+「得马/得炮/得车」小字 + 吃子特效；AI 吃我方大子播「失子！」；吃士相兵不播报（防刷屏）；交叉点吃子粒子与信息区被吃子列表保留 | `shots/game-capture.png` / `shots/battle-capture.png` | 场景存在；battleInfo().active.kind='capture'；吃子统计入 captures 单测 |
| 绝杀 | `game-checkmate` + `battle-mate` | **v1.5-B**：真实将死着法播报「绝杀！」大字（最上层，高于结算卡）+ 特效；结算大卡同时显示「将死对手，拿下本局」 | `shots/game-checkmate.png` / `shots/battle-mate.png` | 场景存在；battleInfo().active.kind='mate'；真实一步杀回归单测 |
| 和棋（三次重复） | `result-draw-repetition` + `battle-draw` | **v1.5-B**：真实和棋时先播报战报「和棋」+ 原因小字（三次重复局面/自然限着已满）；结算大字原因 + 规则说明 + 「本局棋谱」入口 | `shots/result-draw-repetition.png` / `shots/battle-draw.png` | 场景存在；battle 播报和棋原因单测；棋谱面板/导出 moves 断言 |
| 和棋（自然限着） | `result-draw-move50` | 结算大字原因「自然限着已满」+ 「本局棋谱」入口 | `shots/result-draw-move50.png` | 同上；构造 60 回合局面单测 |
| 长将判负 | `result-longcheck` | 负局结算大字「长将判负」+ 规则说明；长将为负局，无「本局棋谱」按钮（棋谱入口仅和棋） | `shots/result-longcheck.png` | 实战长将回归测试（3 次重复 + historyChecks）；结算尾行不与难度票标题重叠 |
| 超时（每步超时，v1.9.2） | `battle-timeout` + `result-move-timeout` | v1.9.2 起总时间耗尽**不判负**：进入每步保底 30 秒（HUD 红方 00:00 + 「保底 30s」）；保底单步再超时才结算「每步超时」；战报大字「超时」 | `shots/battle-timeout.png` / `shots/result-move-timeout.png` | 场景 `time-floor` 存在；单测「总时间用尽不判负 + 保底 30s」；E2E 真实触发保底→moveTimeout |
| 减弱动态效果 | `battle-mate-reduced` | 设置「对局动效」关闭后：战报大字只做淡入、无屏幕抖动、粒子减量；battleInfo().shake = {0,0,0} | `shots/battle-mate-reduced.png` | 场景存在；reduced 时 shake 恒 0 单测（test/ui.test.js） |
| 军师推演 · ① | `forecast-step1` | 棋盘上我方第 1 步：金色实线粗箭头 + 起点环 + 终点准星 + 序号①；底部面板只剩结论/棋理/重播/收起 | `shots/forecast-step1.png` | 场景存在；forecastInfo().reveal=1 / steps=3 单测 |
| 军师推演 · ② | `forecast-step2` | 第 2 步对方应手：冷银蓝虚线 + 序号②（前 2 步点亮） | `shots/forecast-step2.png` | 场景存在；步数与侧别单测 |
| 军师推演 · ③ | `forecast-step3` | 第 3 步我方后续：金色细虚线 + 序号③；吃子红爆点/将军「将」角标；3 步全亮 + 重播可用 | `shots/forecast-step3.png` | 场景存在；合法性与吃子/将军标记单测（test/ai.test.js/test/ui.test.js） |
| 特效皮肤 · 收藏 | `collection-effects` | 收藏页第 4 类「特效」：闪击（默认）/墨溅/金印/涟漪 4 套播报特效，名称/条件/已装备可见，点按已解锁即装备 | `shots/collection-effects.png` | 场景存在；特效 id ↔ battle-fx BATTLE_EFFECTS 对齐单测；装备后 effectInfo().applied 变化 |
| 下一件外观 · 收藏 | `collection-next-cosmetic` | 收藏页顶部「下一件外观 · 名称 · 进度条 have/need」（单局最多解锁 1 件后制造期待感；全收集显示「外观全收集」） | `shots/collection-next-cosmetic.png` | 场景存在；progress.nextCosmetic() 进度单测 |
| 结算 · 单局 1 件外观 | `result-unlock-next` | 本局收获单局最多 1 件外观 + 「下一件外观」进度条；其余达标件进入后续对局解锁队列 | `shots/result-unlock-next.png` | 场景存在；单局 cosmetics.length=1 / 前 5 局 ≤3 单测（test/app.test.js） |
| 无悔引导 · 首次进第 4 阶 | `no-undo-guide-card` | 半屏「棋士之约」卡片：金印 + 两行正向文案 + 「知道了」；不与页脚/toast 重叠 | `shots/no-undo-guide-card.png` | 场景存在；「只出现一次 + 设置可关闭」条件单测；browser E2E |
| 无悔引导 · 点击说明 | `no-undo-guide-tap` | 点击锁形「落子无悔」按钮弹出完整说明面板（不是 2 行 toast），不压页脚 | `shots/no-undo-guide-tap.png` | 场景存在；说明面板布局单测 |
| 无悔按钮锁态 | `no-undo-guide-lock` | 按钮为锁形图标 + 角标「约」；1-3 阶仍显示「悔棋」，第 4 阶起切换 | `shots/no-undo-guide-lock.png` | `NO_UNDO_FROM_LEVEL` 单测；按钮 label/图标单测 |
| 装备态 · 对局 HUD | `play-hud-frame` | 装备 `frame.gold` 后 HUD 玩家头像外圈绘制对应头像框；30px 卡内为简化版、不糊 | `shots/play-hud-frame.png` | 场景存在；HUD 使用 `equipped.frame` 单测；frame token 解析/降级单测 |
| 装备态 · 收藏（皮肤+头像框） | `collection-skins-frames` | 收藏页棋盘/棋子/头像框三分类完整；已装备项有「已装备 · 对局可见」标注 | `shots/collection-skins-frames.png` | 场景存在；收藏数据渲染单测 |
| 装备态 · 主菜单印章 | `menu-frame` | 主菜单印章外圈按已装备头像框绘制 | `shots/menu-frame.png` | 场景存在；菜单使用 `equipped.frame` 单测 |
| 装备态 · 棋力档案印章 | `collection-profile-frame` | 棋力档案称号卡印章外圈按已装备头像框绘制 | `shots/collection-profile-frame.png` | 场景存在；档案使用 `equipped.frame` 单测 |

| 时间档 · 快棋 | `time-fast` | HUD 副标题「快棋 5分 · 每步60s」；双方卡 05:00；玩家卡「步 30s」（开局）；当前行棋方高亮 | `shots/time-fast.png` | 场景存在；timeInfo().control.main=300/moveLimit=60/openingMoveLimit=30/floorLimit=30 单测 |
| 时间档 · 标准 | `time-standard` | 15分 · 每步 120s（开局 30s）；HUD 双方 15:00 + 「步 30s」 | `shots/time-standard.png` | 同上（900/120/30/30） |
| 时间档 · 长考 | `time-long` | 30分 · 每步 180s（开局 30s）；HUD 双方 30:00 + 「步 30s」 | `shots/time-long.png` | 同上（1800/180/30/30） |
| 低时间告警 | `time-low` | 当前行棋方总时间 ≤30s 橙色呼吸、≤10s 红色放大；不遮挡对方时钟/棋手名 | `shots/time-low.png` | 场景存在；setClock + hudInfo().clockLow 单测 |
| 每步上限倒计时 | `time-move-countdown` | 玩家卡时钟下方「步 24s」（≤10s 橙/≤5s 红字呼吸）；副标题「每步60s」；只在玩家回合走 | `shots/time-move-countdown.png` | 场景存在；moveClockInfo/hudInfo().moveLimit/moveActive 单测 |
| 每步上限告急 | `time-move-low` | 「步 4s」红字呼吸 + toast「每步限时还剩 5 秒，抓紧落子」；不遮挡时钟/按钮 | `shots/time-move-low.png` | 场景存在；tickMoveClock 告警/暂停条件单测（test/app.test.js） |
| 总时间用尽 · 保底 | `time-floor` | 红方 00:00 不结算，玩家卡「保底 30s」；AI 卡正常计时；HUD 不误报低时间红字 | `shots/time-floor.png` | 场景存在；单测「总时间用尽不判负 + move.limit=30」；E2E 真实触发 |
| 保底单步超时判负 | `result-move-timeout` | 结算「惜败一局 · 每步超时 · 每步限时用尽 · 本局判负」 | `shots/result-move-timeout.png` | 场景存在；E2E 保底耗尽触发 moveTimeout 判负 |
| 悔棋（v1.9 修复 / v1.9.1 根因） | `undo-low-level` | 即使已达成「一子定乾坤」，1-3 阶点「悔棋」只回退**一个回合**（玩家一手 + AI 回应；toast 已悔棋），不弹重开确认、不跳回开局 | `shots/undo-low-level.png` | 场景存在；test/app.test.js 多回合（4 手→2 手+FEN）与 clean5 两场景 + 真实点击 E2E |
| 设置 · 背景音乐 | `collection-profile` | 棋缘设置面板第 3 行「背景音乐」（原悔棋之约行）：5 行开关布局不溢出、不压导出按钮；点按切换 | `shots/collection-profile.png` | 场景存在；test/ui.test.js 5 开关 + E2E music.debugInfo().running |
| 段位积分 · 结算 | `result-points` | 结算卡「段位 II 56/100 · +156」行（左棋力/右段位）；段位推进/通关横幅优先级正确 | `shots/result-points.png` | 场景存在；resultInfo().points 单测（before/after/gained/segment） |
| 段位通关 · 解锁下一阶 | `result-clear` | 横幅优先展示「通关 · 解锁第 N 阶 · 棋士名」；挑战下一阶按钮出现 | `shots/result-clear.png` | 场景存在；clear3 解锁路径单测 + E2E |
| 选关页 · 三段进度 | `levels-segments` | 每阶 3 小段进度条 + 当前段 I/II/III + points/300；时间档倍率提示（快 ×1.3 / 标 ×1.0 / 长 ×0.75）；锁定阶显示解锁条件 | `shots/levels-segments.png` | 场景存在；segmentInfo/segment 单测 |
| 战败复盘 · 打开 | `review-open` | 深色木纹面板：标题「复盘 · 第 N 阶 · 棋士」+ 结果副标题；22px 复盘棋盘；红方视角评估曲线；棋谱列表；胜负手 chips；上一步/下一步/关闭 | `shots/review-open.png` | 场景存在；buildReview 曲线/胜负手单测；play.debug.reviewInfo |
| 战败复盘 · 逐步回放 | `review-step` | 当前步棋谱行金底高亮 + 棋盘最后一步金框/起点环 + 曲线当前步竖线 | `shots/review-step.png` | 同上；setReviewStep 边界单测 |
| 战败复盘 · 胜负手 | `review-key-moment` | 「第 1 手 · 败着」chip 选中暖红底；点 chip 跳到对应 ply | `shots/review-key-moment.png` | 同上；E2E 真实点 chip 跳转 |
| 战败复盘 · 军师指点 | `review-hint` | 玩家手显示「军师指点」按钮；worker 返回后棋盘金色箭头 + 建议着法文案；loading 显示「军师推演中…」 | `shots/review-hint.png` | 同上；E2E 真实 worker 返回 hint |
| APK 原生模式 · 棋缘 | `collection-native` | 棋缘页底部按钮：左「导出对局数据」、右「导入存档」（不再显示局域网「上传对局数据」）；副文案「导出到手机可分享给开发者 · 导入旧存档」；布局不压设置面板/页脚 | `shots/collection-native.png` | 场景存在（stub bridge）；`test/apk-native.test.js` 断言 native 检测/导出包/导入恢复；真机安装人工验收 |

## 2. 流程规则（必须执行）

- **回归测试不得写成「验证现状」**（F-20261205-08 事故）：玩家可见 bug 的回归测试必须
  1) 先在**修复前代码上跑红**（保留失败输出/提交对照），修复后跑绿；
  2) 覆盖**非退化场景**——若 bug 只在多步/多次操作后出现，测试必须摆出该多步状态
  （例：悔棋只摆 1 个回合时，buggy 与正确行为都回到开局，测试全绿但玩家仍复现；必须摆 ≥2 回合）；
  3) 断言**玩家可观察结果**（FEN/手数/界面状态），而不是只断言「不崩溃/函数被调用」。

1. **装备 → 各场景联动检查**：任何装备/解锁改动必须检查 5 类场景：
   对局 HUD（`play-hud-frame`）→ 结算（`result-*`）→ 选关（`levels`）→ 收藏（`collection-skins-frames`）→ 主菜单（`menu-frame`）；
   不允许只做一处（v1.4 头像框只在菜单/档案生效、对局 HUD 缺失即为漏检）。
2. **AI 文案必须 phase 断言**：`phase=endgame` 时 lesson 全文不得出现「开局」；opening/midgame/endgame 三套用词集中管理，
   新增/改文案先补断言（v1.4 残局说「开局」即为漏检）。
3. **每个玩家可感知功能 = 1 张永久快照 + 1 句验收标准**：不允许「顺手做了」；没有快照场景的功能视为未做。
4. **汇报必须贴截图路径**（`shots/<场景>.png`），否则视为未验收；只贴测试输出不算。
5. **新增状态必须进 `tools/snapshot.mjs` 永久场景**：新增 `SCENARIOS` 条目，固定 seed/摆拍（`play.debug`），同 seed 可复现。
6. **玩家真实数据**：每次提交前 `npm run feedback-report`（`--moves` 可看逐手棋谱）汇总玩家上传快照，
   汇报引用快照数与关键结论（分阶/难度票/认真局），不直接把原始 JSON 贴给玩家。

## 3. 验收命令

```bash
npm test                                       # 逻辑/布局/文案断言（含 phase 断言、HUD 不重叠）
node tools/snapshot.mjs --scenario game-check,game-check-give,game-capture,game-checkmate --dpr 2
node tools/snapshot.mjs --scenario result-draw-repetition,result-draw-move50,result-longcheck,record-panel --dpr 2
node tools/snapshot.mjs --scenario no-undo-guide-card,no-undo-guide-tap,no-undo-guide-lock --dpr 2
node tools/snapshot.mjs --scenario undo-low-level,time-move-countdown,time-move-low,result-move-timeout --dpr 2
node tools/snapshot.mjs --scenario play-hud-frame,collection-skins-frames,menu-frame,collection-profile-frame --dpr 2
npm run browser-verify                         # dev 5175 真浏览器 E2E
npm run feedback-report                        # 或 --file data/feedback-preview.jsonl --moves

# v1.5-B 批次 B
node tools/snapshot.mjs --scenario battle-check-give,battle-check-take,battle-capture,battle-mate,battle-draw,battle-timeout,battle-mate-reduced --dpr 2
node tools/snapshot.mjs --scenario forecast-step1,forecast-step2,forecast-step3 --dpr 2
node tools/snapshot.mjs --scenario collection-effects,collection-next-cosmetic,result-unlock-next --dpr 2

# v1.7 批次 C + 战败复盘
node tools/snapshot.mjs --scenario time-fast,time-standard,time-long,time-low,time-floor --dpr 2
node tools/snapshot.mjs --scenario result-points,result-clear,levels-segments --dpr 2
node tools/snapshot.mjs --scenario review-open,review-step,review-key-moment,review-hint --dpr 2

# v1.8 APK 原生模式（stub window.XiangqiNative）
node tools/snapshot.mjs --scenario collection-native --dpr 2
```

- 截图统一落 `shots/`；缺图 = 未验收。
- 所有场景固定 seed 可复现；同 seed 两次截图除随机粒子/时间戳外应像素一致。

## 4. 场景落地与归属

- v1.5-A 场景由 **qa-dev 在 T-20261204-09 落地**；v1.5-B 新增 13 个场景由 Lead 在 T-20261204-03/04/05 落地、**qa-dev 独立复核**（单场景 vs all 逐字节一致、无存档污染）。
- 场景名以上表为准，不改名；新增状态按需扩表（先改本文件再改 `tools/snapshot.mjs`）。
- 场景实现参考 `tools/snapshot.mjs` 现有 `SCENARIOS` 写法：`setup(app, game)` 摆拍 + `frames(game, n)` 推进渲染帧；
  需要打开面板/弹层的场景用 `play.debug` 的确定性钩子，不依赖真实对局时序。
- 现有同名场景（`game-check` / `play-hud-frame` / `menu-frame` / `collection-skins-frames` / `collection-profile-frame` /
  `no-undo-guide` / `no-undo-guide-tap`）是本清单的证据基线，T-09 按上表补齐/调整。
