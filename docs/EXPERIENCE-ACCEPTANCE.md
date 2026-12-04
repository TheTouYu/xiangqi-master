# 体验验收门禁（EXPERIENCE-ACCEPTANCE）

- 生效：v1.5 起（T-20261204-09）；关联 `docs/PLAYER-FEEDBACK-2026-12-04.md` §4 流程复盘、`AGENTS.md` §4。
- v1.5-A 已落地 40 个永久快照场景（含本表全部行）；表中标注「批次 B T-04 待做」的播报/特效项随 T-20261204-04 升级，届时同步改本表。
- 目的：**玩家可感知的瞬时状态必须有永久快照场景 + 汇报贴图**。
  逻辑测试/浏览器 E2E 全绿 ≠ 玩家看得见、看得懂；没有截图证据的功能视为未验收。
- 场景名 = `tools/snapshot.mjs --scenario <name>` 的 `name`，也是截图文件名 `shots/<name>.png`。场景名冻结，不改名。

## 1. 瞬时状态视觉清单

| 状态 | 永久 snapshot 场景名 | 视觉验收标准 | 证据路径 | 自动化断言 |
| --- | --- | --- | --- | --- |
| 将军（我方将死对方） | `game-check-give` | **v1.5-A 现状**：走子将军触发「将军！」toast + 音效 + 将帅红雾 ring + 棋谱「!」；不与 HUD 时钟/头像框/操作区重叠。大气播报大字/抖动 = 批次 B T-04 待做（届时升级本行） | `shots/game-check-give.png` | 场景存在且出图；将军 toast/checkSide/长将接线回归单测（test/app.test.js） |
| 被将军（对方将军我方） | `game-check` | **v1.5-A 现状**：HUD **不再有**红色「被将军」小胶囊；高亮双层红边 + 页脚「你正被将军，请解将」（优先级高于落子无悔/悔棋之约，第 4 阶起也可见）+ toast「你被将军，请解将」；任何元素不得盖住时钟。播报/大字 = 批次 B T-04 待做 | `shots/game-check.png` | 场景存在；footerInfo 优先级单测；场景单跑与 all 产物逐字节一致；时钟完整断言 |
| 吃子 | `game-capture` | **v1.5-A 现状**：交叉点吃子粒子 + 信息区被吃子列表可见，不遮挡 HUD。播报「吃！」= 批次 B T-04 待做 | `shots/game-capture.png` | 场景存在且出图；吃子记录单测 |
| 绝杀 | `game-checkmate` | **v1.5-A 现状**：将死局面/结算大卡与「将死」原因语义一致。播报「绝杀！」大字 = 批次 B T-04 待做 | `shots/game-checkmate.png` | 场景存在；终局状态单测 |
| 和棋（三次重复） | `result-draw-repetition` | 结算大字原因「三次重复局面」+ 规则说明 + 「本局棋谱」入口；入口可打开棋谱 | `shots/result-draw-repetition.png` | reason→中文映射单测；棋谱面板开/关断言；导出/上传含 `moves` 断言 |
| 和棋（自然限着） | `result-draw-move50` | 结算大字原因「自然限着已满」+ 「本局棋谱」入口 | `shots/result-draw-move50.png` | 同上；构造 60 回合局面单测 |
| 长将判负 | `result-longcheck` | 负局结算大字「长将判负」+ 规则说明；长将为负局，无「本局棋谱」按钮（棋谱入口仅和棋） | `shots/result-longcheck.png` | 实战长将回归测试（3 次重复 + historyChecks）；结算尾行不与难度票标题重叠 |
| 无悔引导 · 首次进第 4 阶 | `no-undo-guide-card` | 半屏「棋士之约」卡片：金印 + 两行正向文案 + 「知道了」；不与页脚/toast 重叠 | `shots/no-undo-guide-card.png` | 场景存在；「只出现一次 + 设置可关闭」条件单测；browser E2E |
| 无悔引导 · 点击说明 | `no-undo-guide-tap` | 点击锁形「落子无悔」按钮弹出完整说明面板（不是 2 行 toast），不压页脚 | `shots/no-undo-guide-tap.png` | 场景存在；说明面板布局单测 |
| 无悔按钮锁态 | `no-undo-guide-lock` | 按钮为锁形图标 + 角标「约」；1-3 阶仍显示「悔棋」，第 4 阶起切换 | `shots/no-undo-guide-lock.png` | `NO_UNDO_FROM_LEVEL` 单测；按钮 label/图标单测 |
| 装备态 · 对局 HUD | `play-hud-frame` | 装备 `frame.gold` 后 HUD 玩家头像外圈绘制对应头像框；30px 卡内为简化版、不糊 | `shots/play-hud-frame.png` | 场景存在；HUD 使用 `equipped.frame` 单测；frame token 解析/降级单测 |
| 装备态 · 收藏（皮肤+头像框） | `collection-skins-frames` | 收藏页棋盘/棋子/头像框三分类完整；已装备项有「已装备 · 对局可见」标注 | `shots/collection-skins-frames.png` | 场景存在；收藏数据渲染单测 |
| 装备态 · 主菜单印章 | `menu-frame` | 主菜单印章外圈按已装备头像框绘制 | `shots/menu-frame.png` | 场景存在；菜单使用 `equipped.frame` 单测 |
| 装备态 · 棋力档案印章 | `collection-profile-frame` | 棋力档案称号卡印章外圈按已装备头像框绘制 | `shots/collection-profile-frame.png` | 场景存在；档案使用 `equipped.frame` 单测 |

## 2. 流程规则（必须执行）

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
node tools/snapshot.mjs --scenario play-hud-frame,collection-skins-frames,menu-frame,collection-profile-frame --dpr 2
npm run browser-verify                         # dev 5175 真浏览器 E2E
npm run feedback-report                        # 或 --file data/feedback-preview.jsonl --moves
```

- 截图统一落 `shots/`；缺图 = 未验收。
- 所有场景固定 seed 可复现；同 seed 两次截图除随机粒子/时间戳外应像素一致。

## 4. 场景落地与归属

- 上表永久场景由 **qa-dev 在 T-20261204-09 落地**；场景名以上表为准，不改名；新增状态按需扩表（先改本文件再改 `tools/snapshot.mjs`）。
- 场景实现参考 `tools/snapshot.mjs` 现有 `SCENARIOS` 写法：`setup(app, game)` 摆拍 + `frames(game, n)` 推进渲染帧；
  需要打开面板/弹层的场景用 `play.debug` 的确定性钩子，不依赖真实对局时序。
- 现有同名场景（`game-check` / `play-hud-frame` / `menu-frame` / `collection-skins-frames` / `collection-profile-frame` /
  `no-undo-guide` / `no-undo-guide-tap`）是本清单的证据基线，T-09 按上表补齐/调整。
