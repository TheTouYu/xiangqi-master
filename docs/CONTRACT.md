# 弈境·中国象棋 CONTRACT（冻结接口契约 v1）

> 本文件是 4 个并行工作域之间的**唯一真相源**。接口只能增量扩展，不得改名/改语义。
> 破坏性变更必须先发消息给 Lead（target: lead）并同步本文件 §变更记录。

## 0. 仓库与运行

- 游戏仓库：`/root/workspace/xiangqi-master`（cwd），引擎依赖 `../game-forge`（挂载为 /`forge/`）。
- 浏览器：`npm run dev` → http://127.0.0.1:5173/（逻辑画布 360×640，竖屏手机）。
- 无头：`node tools/snapshot.mjs`，截图进 `shots/`。
- 测试：`npm test`（node --test test/*.test.js）。
- 零运行时依赖；浏览器原生 ES Module，无构建步骤。中文 UI，ASCII 才进资产。
- 不使用 git（Lead 统一提交）；`src/rules/`、`src/ai/`、`src/scenes/`+`src/render/` 是三个队友的独占写域，互不越界。
- Node 环境禁止 DOM API；模块顶层不得访问 window/document/AudioContext/Worker。

## 1. 棋盘与棋子模型（src/rules 与 src/ai 共用）

- 90 格：`sq = y * 9 + x`，x∈0..8 从左到右，y∈0..9 从上到下；y=0 是黑方底线，y=9 是红方底线。
- `pos.board` 为 `Int8Array(90)`（或等价的 90 长整型索引）。0=空。
- 棋子码：1=帅/将(K)，2=仕/士(A)，3=相/象(B)，4=马(N)，5=车(R)，6=炮(C)，7=兵/卒(P)。
  **红方为正、黑方为负**（-1..-7）。红方视角棋盘上方是黑。
- `Pos = { board: Int8Array(90), turn: 'red'|'black', halfmove: number, fullmove: number }`
  - `halfmove`：距上次吃子/兵移动的半回合数（用于 60 回合自然限着）。
  - `fullmove`：回合数，从 1 开始，红走完不变、黑走完 +1（与 FEN 一致）。
- `Move = { from: number, to: number, piece: number, captured: number }`（captured=0 表示空）。
- FEN：标准中国象棋 FEN，起始局面：
  `rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w - - 0 1`
- 坐标名：`squareName(sq)` = 'a0'..'i9'（x 字母，y 数字）；`squareFromName` 反向。

## 2. src/rules/index.js 公开 API（rules-dev 负责）

```js
export const RED='red', BLACK='black';
export const PIECE = { KING:1, ADVISOR:2, ELEPHANT:3, HORSE:4, ROOK:5, CANNON:6, PAWN:7 };
export const INITIAL_FEN = 'rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w - - 0 1';

createPosition() -> Pos                       // 起始局面
parseFen(fen) -> Pos                          // 非法 FEN 抛 Error
toFen(pos) -> string
clonePosition(pos) -> Pos                     // 深拷贝
pieceAt(pos, sq) -> number
sideOf(piece) -> 'red'|'black'|null
sideSign(side) -> 1|-1                        // red=1, black=-1
opposite(side) -> 'red'|'black'

generatePseudoMoves(pos, side = pos.turn) -> Move[]   // 不检查送将/照面
generateMoves(pos) -> Move[]                          // 仅合法着法（含将帅照面判定）
isLegalMove(pos, move) -> boolean                     // 全合法性（含送将）
makeMove(pos, move) -> undo                   // 原地修改 pos；move 须为伪合法着法
unmakeMove(pos, undo) -> void                 // 精确还原
applyMove(pos, move) -> Pos                   // clone + makeMove（不校验，UI 先 isLegalMove）
isInCheck(pos, side) -> boolean               // side 的将/帅是否被将
isSquareAttacked(pos, sq, bySide) -> boolean  // sq 是否被 bySide 攻击（快路径，AI 可用）
findKing(pos, side) -> number                 // 找不到返回 -1
kingsFacing(pos) -> boolean                   // 将帅照面（非法局面判定用）
getGameStatus(pos) -> { status:'playing'|'checkmate'|'stalemate', winner:'red'|'black'|null, check:boolean }
    // checkmate = 被将死；stalemate = 困毙；无子可动方输，winner 为另一方
positionKey(pos) -> string                    // 含行棋方，用于重复局面检测
detectDraw(pos, keys, checks) -> null | { reason:'repetition'|'longcheck'|'move50', winner:'red'|'black'|null }
    // keys: 历史所有局面 positionKey（含当前），旧→新
    // checks: 与 keys 对应的"产生该局面的一步是否将军"，checks[0]=false
    // repetition: 当前 key 第 3 次出现，且本轮循环内全是同一方连续将军 → winner=另一方('longcheck')，否则 null 和棋
    // move50: pos.halfmove >= 120 → 和棋
moveToChinese(pos, move) -> string            // 中文记谱：红'炮八平五'，黑'炮2平5'。pos 为走子前局面
pieceLabel(piece) -> string                   // '帅','仕','相','马','车','炮','兵','将','士','象','马','车','炮','卒'
```

### 规则正确性硬指标（test/rules.test.js 必须通过）

- 起始局面 `generateMoves` 长度 = 44；perft(2)=1920，perft(3)=79666（固定值，权威数据）。
- 马腿/象眼/塞象眼、炮翻山、兵过河横走、九宫限制、将帅照面、送将非法、困毙判负、被将时只能应将。
- 中文记谱 12 个标准用例（开局炮二平五/炮八平五/马二进三/车一平二/兵七进一；黑方 炮8平5/马8进7/卒7进1 等），含前后同线子消歧（如两车同线『前车进一』）。
- FEN 往返一致；makeMove/unmakeMove 序列后 positionKey 与 FEN 完全还原。
- 性能：起始局面 generateMoves 循环 1000 次 < 1.5s（Node）。

## 3. src/ai/index.js 公开 API（ai-dev 负责）

```js
export const LEVELS = [
  { id:1, name:'新手', subtitle:'...', depth:1, timeMs:40,  blunder:0.35, noise:180 },
  // ... 共 10 条，id 1..10：
  // 新手 / 入门 / 业余 / 三级棋士 / 二级棋士 / 一级棋士 / 棋协大师 / 国家大师 / 特级大师 / 棋圣
  // 建议强度映射（可微调）：L1 随机+浅搜；L2 入门；L3 业余（默认解锁到 3）；
  // L4-L10 逐级加 depth/time 并减失误率；L9-L10 depth 8-10 / timeMs 2200-3000，必须"强力"
];
getLevel(id) -> levelConfig|null               // 兜底 L1
findBestMove(pos, levelId, options = {}) -> {
  move: { from, to } | null,                   // 无合法着法返回 null
  score: number, depth: number, nodes: number, timeMs: number, mate: number|null
}
// options: { keys?: string[], timeMs?: number, maxDepth?: number, seed?: number, blunder?: boolean }
// - 必须同步返回；不得修改传入 pos。
// - 必须保证返回 move 是 generateMoves(pos) 中的合法着法。
// - seed 固定时，同一局面同一 level 返回同一着法（可复现）。
// - blunderRate 小的等级：以种子随机按概率从候选着法中挑较差的一步（L1 明显可赢，L10 不失误）。
// - 高等级开启：迭代加深 + 置换表 + 静止搜索 + 杀手/历史启发 + 空着裁剪；残局不得因重复局面送和。
export function evaluate(pos) -> number        // 当前行棋方视角的厘兵分（正=好）
```

### src/ai/worker.js（ai-dev 负责，浏览器非阻塞搜索）

```js
// module worker；消息协议（冻结）：
// 主线程 → worker: { id:number, type:'search', fen:string, levelId:number, keys?:string[] }
//                  { id:number, type:'cancel' }
// worker → 主线程: { id, type:'result', fen, move:{from,to}|null, stats:{score,depth,nodes,timeMs,mate} }
//                  { id, type:'error', message }
```

## 4. 应用外壳 src/app.js（Lead 负责）

```js
createApp({ canvas, assetsBase, loaders, headless, seed, width, height, dpr, font }) -> Promise<{
  game, app: game.app
}>
game.addScene('menu'|'levels'|'play', ...); createApp 内 setScene('menu')
game.app = {
  view: { width:360, height:640 },
  progress, settings, audio, ai,
  go(sceneName),                       // game.fadeTo(sceneName, {duration:.18})
  startMatch(levelId),                 // app.match = { levelId }; go('play')
  match: { levelId } | null,
  backToLevels(), backToMenu(),
}
```

## 5. src/config.js 布局（Lead 负责，UI/play 共用，冻结）

```js
export const VIEW = { width: 360, height: 640 };
export const BOARD = { x:36, y:104, cell:36, cols:9, rows:10, width:288, height:324, pieceRadius:15.5 };
export const LAYOUT = {
  hud:      { x:12, y:6,  w:336, h:80 },
  board:    { x:22, y:92, w:316, h:340 },   // 木质棋盘外框
  info:     { x:12, y:440,w:336, h:100 },   // 被吃子 + 记谱
  actions:  { y:552, h:36, w:76, gap:8, x0:18, items:['undo','hint','resign','exit'] },
  footer:   { y:604 },
};
squarePoint(sq) -> {x,y}                 // 棋盘交叉点屏幕坐标
pointSquare(x,y) -> number|null          // 命中半径 0.46*cell，无则 null
export const LEVEL_UNLOCK_DEFAULT = 3;   // 默认解锁 1..3
```

## 6. src/game/ 模块（Lead 负责）

- `progress.js`：`createProgress(game)` → `{ unlocked, maxUnlocked, wins:{}, losses:{}, bestWinMoves:{}, isUnlocked(id), recordWin(id)->{unlockNew:boolean, unlockedLevel:number|null}, recordLoss(id), reset(), resumeLevel }`
- `settings.js`：`createSettings(game)` → `{ sound:boolean, toggleSound(), muted }`
- `audio.js`：`createChessAudio(game)` → `{ play(name), names }`，name ∈ select/move/capture/check/win/lose/unlock/click；WebAudio 合成，Node/未解锁 no-op。
- `ai-controller.js`：`createAiController(game)` → `{ think(fen, levelId, {keys, timeoutMs}) -> Promise<{move,stats}>, cancel(), isWorker }`

## 7. 场景 API（ui-dev: menu/levels + render；Lead: play）

```js
// src/scenes/menu.js:      createMenuScene(game) -> scene{enter,exit,update,draw}
// src/scenes/levels.js:    createLevelSelectScene(game) -> scene{...}
// src/scenes/play.js:      createPlayScene(game) -> scene{...,debug}   （Lead）
// src/render/frame.js（ui-dev 负责）:
createFrameRenderer(game) -> {
  draw(r, model),                         // 棋盘+棋子+选中+落点+最后一步+将军提示+走子动画
  update(dt, model),                      // 内部特效/动画时钟
  notify(event, payload),                 // 'select'|'move'|'capture'|'check'|'unlock'
  reset(),
}
// model（Lead 传，冻结）:
// { pos, selected:number|null, targets:number[], lastMove:{from,to}|null,
//   checkSide:'red'|'black'|null, anim:null|{from,to,piece,captured,elapsed,duration},
//   capturedByRed:[pieceCode], capturedByBlack:[pieceCode] }
```
menu/levels 只用 `game.app`（progress/audio/go/startMatch/settings）与 `game.input.taps`，不 import play。

## 8. 调试钩子（快照用，Lead 在 play scene 实现）

```js
play.debug = {
  status() -> { levelId, turn, fen, status, inCheck, mode, selected, targets },
  setLevel(id), loadFen(fen), playUserMove(from,to), aiStep(),
  finish(kind),  // 'win'|'lose'|'draw' 直接触发结算
  setAnimating(bool),     // 关/开动画便于截图
  setThinking(bool),
  openConfirm(kind), closeOverlay(),
}
```
快照场景：menu, levels, game-start, game-check, ai-thinking, hint, game-midgame, result-win, result-lose。

## 9. 验收命令

```bash
npm test                       # rules + ai + app 测试全绿
node tools/snapshot.mjs        # 无头截图 9 场景 → shots/contact.png
npm run dev                    # 浏览器人工可玩
```

## 10. 变更记录（增量，向后兼容）

### v1.0 首轮交付（2026-12-03）
- §3 等级强度最终值：L1 depth1/40ms、L2 depth2/70ms、L3 depth3/140ms、L4 depth4/260ms、
  L5 depth5/420ms、L6 depth6/650ms、L7 depth7/1000ms、L8 depth8/1800ms、L9 depth9/2400ms、L10 depth10/2900ms；
  L5-L7 命中开局库（src/ai/book.js，36 主线/227 局面），L8-L10 纯搜索。
- §3 worker 实现约束（重要）：worker 及其 import 链**禁止 top-level await**（TLA 会延迟
  onmessage 注册，导致 worker 启动期消息丢失、主线程超时后退化同步搜索）。rules 必须静态 import。
- §7 渲染实现拆分为 src/render/{theme,board,pieces,frame}.js，公开入口仍是 frame.js 的
  createFrameRenderer；静态棋盘与棋子贴图应缓存到离屏 canvas（无可用的 OffscreenCanvas /
  document 时逐帧绘制兜底，Node 无头必须能跑）。
- §8 调试钩子增补：play.debug.setAutoAi(false)（测试/截图禁自动 AI 走子）、setHint(from,to)、
  setCaptured(red[],black[])、model()；scene 上另有 undo()/requestHint() 供工具使用。
- §9 工具/脚本增补：npm run simulate / bench / build / browser:verify / verify；dist 为独立静态产物。
- 规则说明（已与权威 perft 对齐）：兵/卒“吃子方法与走法相同”，正前方一格可吃敌子，过河后可横走吃子。
- 结算：第 10 阶胜利显示「棋圣加冕 / 十阶通关」，不再提示解锁。

---

## 11. v1.1 增量契约（「弈境·棋缘」第二轮，向后兼容）

> 本轮主题：仪式感 + 公平收藏 + 会成长的 AI 棋士。以下接口全部为增量，v1.0 接口不得改名/改语义。

### 11.1 AI 侧（src/ai，ai-dev）

- `src/ai/levels.js`：每阶新增身份字段 `master`（道号）、`style`（aggressive|solid|counter|tricky|chaotic）、`styleLabel`、`motto`、`repertoire[]`、`rating`、`band:[lo,hi]`、`learn:{rate,cap,decayGames,maxLines}|null`、`disclosure`；导出 `LEVELS_CONFIG_VERSION=2`。
  硬约束：`band[i].hi < band[i+1].lo`；L1-L3 的 `learn=null`（新手期不施压）。
- `src/ai/persona.js`（纯函数）：`daySeed(day, deviceId)`、`getDailyMood(level,{day,deviceId})`、
  `clampRating(level, rating)`、`buildProfile(level,{day,deviceId,memory,learningEnabled})`、`strengthIndex(level, params)`。
  `buildProfile` 返回 `{levelId, levelName, master, style, styleLabel, motto, disclosure, rating, band,
  mood:{key,label,qi,quote}, growth:{reviews,ratingOffset,hasLine,motif,label,learned},
  params:{timeMs,depth,blunder,noise}, guard, avoidBook, badMoves[], motifKey}`；params 必须落在硬边界内。
- `src/ai/growth.js`（纯函数）：`detectMotif(finalPos)`、`learnFromLoss({level,moves,finalPos,playerWon})`、
  `mergeInsight(memory, insight, level)`、`buildBadMoves(memory, level)`、`decayMemory(memory, level, gamesSince)`、`summary(memory)`。
  memory 为 JSON 可序列化对象，由 `app.progress.setAiMemory(levelId, memory)` 持久化，形状由 growth.js 定义。
- `findBestMove(pos, levelId, options)` 兼容扩展：`options.persona = {timeMs,depth,blunder,noise,seed,avoidBook,badMoves,motifKey}`；
  未传 persona 时行为与 v1.0 完全一致。
- worker 协议增量：`{id,type:'search',fen,levelId,keys,persona?}`（persona 可选，缺省=原行为）；响应不变。

### 11.2 应用侧（src/game / src/scenes/play.js / src/app.js，Lead）

- `progress` v2（本地键 `progress.v2`，自动迁移 v1）：保留 v1 方法，新增
  `title`、`achievementList()/achievementState()/hasAchievement()`、`matchHistory`、`cosmetics{owned,equipped}`、
  `cosmeticList(type)`、`equipCosmetic(id)`、`aiMemory(id)/setAiMemory(id, memory)`、`totalAiReviews()`、
  `player{rating,rd,games,delta,label,recommendLevel,form}`、`stats`、`feedbackStats`、
  `recordMatch({levelId,kind,reason,plies,seconds,undo,hint,ts?,day?})`、`recordFeedback(kind)`、`reset(mode)`（'progress'|'all'）。
- `src/game/cosmetics.js`（静态数据 + 纯函数）：`BOARDS`、`PIECES`、`TITLES`、`ACHIEVEMENTS`、
  `titleFor(clearedCount)`、`evaluateAchievements(snapshot)`、`evaluateCosmetics(snapshot, owned)`。
  皮肤 id 冻结：`board.wood/ink/jade/night/snow/gold`、`piece.ivory/ebony/jade/cinnabar/glass`。
- `src/game/player-model.js`：`OPPONENT_RATINGS`、`applyResult`、`playerLabel`、`recommendLevel`、`formText`。
- `src/game/settings.js` v2（键 `settings.v2`）：`sound`、`aiLearn`、`mood` 及 toggle；默认全开。
- `createApp` 新增：`app.deviceId`、`app.today()`、`app.aiProfile(levelId)`、`app.openCollection(tab)`、场景 `collection`。
- `src/scenes/play.js`：棋士 HUD（道号/风格/今日手风/已复盘）、结算仪式（落印/称号/成就/棋力/复盘/难度票）、
  `play.debug` 保留并扩展 `ceremony(kind)`、`resultInfo()`、`setFeedback(kind)`、`setProfile(profile)`。
- 音效新增：`stamp / gong / chime / paper / learn`。
- 版本：应用 `1.1.0`；存档 schema `2`（键 `progress.v2` / `settings.v2`）；AI `LEVELS_CONFIG_VERSION=2`。
- 难度反馈 v1.1 只写本地 `matchHistory[].fb` + `feedbackStats`；局域网 `POST /api/feedback` 上传与 `tuning-report` 工具留给下一轮（P1 剩余项）。
- 无头快照场景新增：`collection-profile / collection-skins / collection-grove / collection-honor / result-win（仪式） / board-skin-ink`。


---

## 12. v1.2 增量契约（「让收获被看见」+ AI 强化，向后兼容）

> 主题：解锁/成就必须主动呈现给玩家（结算后自动弹「本局收获」+ 一键装备），
> 收藏侧可回看成长；同时提升中段 AI 真实棋力（十阶重调与引擎强化）。

### 12.1 progress v2.1（src/game/progress.js，Lead）

- `unseen -> { achievements:[{id,name,icon,desc,at}], cosmetics:[{id,name,type,desc,at}], masters:[{id:'master.N',levelId,at}], total }`
  - 默认外观（board.wood/piece.ivory）永远不算未读；
  - 旧 v2 存档迁移时把「已解锁内容」视为已读，只有更新后新解锁的才计入未读。
- `markSeen(type, id)` / `markAllSeen()`，type ∈ 'achievement'|'cosmetic'|'master'（master 接受 'master.N' 或 levelId）。
- `timeline(limit=10) -> [{kind:'achievement'|'cosmetic'|'master'|'match', name, desc, at, levelId?, result?, feedback?}]`（时间倒序）。
- `recentMatches(n=8) -> [{t,l,k,reason,p,s,u,h,fb,rt}]`（不含 restart 记录）。
- `exportData() -> object`：本地数据快照（对局历史/成就/收藏/AI 记忆/棋力），无个人信息，供玩家备份或离线分析。
- `hasHonor() -> boolean`：是否已达成「一子定乾坤」（clean5）；用于悔棋之约。
- `recordRestart(levelId) -> count`：悔棋之约触发的重开计数（stats.restarts），不进入战绩/时间线。
- `recordMatch()` 返回值新增 `firstClear:boolean`、`masters:[{id,levelId,at}]`（首次通关解锁棋士画像）。
- 存储新增 `seen`（已读标记）、`cosmeticAt`（外观解锁时间）、`masterAt`（画像解锁时间）；stats 新增 `restarts`。

### 12.2 play.js（Lead）

- 结算后若有新收获，约 2.2s 自动弹出「本局收获」浮层：
  外观卡片带「装备」按钮（调用 progress.equipCosmetic，立即显示新皮肤小样预览）；
  棋士画像卡带「看看」直跳棋缘-棋士录；成就/称号卡展示；最多 3 张 + 「另 N 项已收入棋缘」。
  关闭时对所有收获调用 markSeen 清未读；结算面板横幅变为「本局收获 N 项 · 点此查看并装备」可再次打开。
- 悔棋之约：`progress.hasHonor()` 为 true 时，对局内「悔棋」按钮变为「重开」，点击立即重开本局
  （记录 recordRestart，不判负、不进入战绩）；达成 clean5 的当局限时展示「棋士之约」说明。
- 新增音效复用 stamp/chime/paper；不新增音频接口。
- `play.debug` 新增：`rewardInfo()`（open/items/rect/button/preview/seen/honorEarned/collectionTab）、
  `openRewards()/closeRewards()/equipReward(id)/setAutoRewards(on)`；`resultInfo()` 增加 rewards/rewardsOpen/honorActive/honorEarned。

### 12.3 AI v1.2（src/ai，ai-dev）

- `LEVELS_CONFIG_VERSION = 3`：L2-L9 真实棋力上移（L4-L7 明显），L1 保持新手友好，L10 单步仍 <3.5s。
- 引擎评估/搜索强化（同时间预算更强），无 persona 时仍保持确定性；persona/成长/硬边界契约不变。
- 新增 `tools/calibrate.mjs`（快速自对弈相邻阶胜率矩阵）与 `tools/aibench.mjs`（固定局面回归基线），
  package.json 增加 `npm run calibrate` / `npm run aibench` 脚本（Lead）。
- 评级表 `LEVELS[i].rating` 与 `src/game/player-model.js` 的 `OPPONENT_RATINGS` 严格同步；
  band 仍满足 `band[i].hi < band[i+1].lo`。

### 12.4 版本

- 应用 `1.2.0`；存档 schema 仍为 2（v2.1 字段向后兼容，旧档自动补默认值）；无破坏性 API 变更。

---

## 13. v1.3 增量契约：棋士成长可视化（向后兼容）

> 主题：选关/选择对手时**一眼看到该棋士当前成长状态**（评级、成长偏移、已复盘次数、学会的杀型/换谱、
> 今日手风、成长阶段 + 进度条），把「AI 会长大」变成可见的产品叙事。只展示，**不影响棋局与信息量**。
> 本节全部是增量接口，§1-§12 不得改名/改语义。

### 13.1 src/game/ai-growth-view.js（Lead 负责，纯函数）

```js
buildGrowthView({ levelId, day?, deviceId?, memory?, learningEnabled?, record? }) -> GrowthView
growthStage(level, { ratingOffset, reviews, learnable, learningEnabled }) -> { key, label, nextLabel, progress, capped }
summarizeGrowth(views) -> { masters, reviewedMasters, totalReviews, motifs:[{key,label,levelId}], headline, subline }
```

GrowthView 字段（冻结；新字段只能增量追加）：
- `levelId, levelName, master, style, styleLabel, motto, disclosure`
- `learnable:boolean`：levels[].learn != null（L1-L3 为 false）。
- `enabled:boolean`：learnable && learningEnabled（设置里关掉 AI 复盘成长时为 false）。
- `rating:{ base, current, offset, cap, band:[lo,hi], ceiling, nextBandMin, pct }`
  - `current` = persona 夹带后的本阶有效评分；`ceiling` = 本阶成长硬上限（< 下一阶下界）；
    `nextBandMin` = 下一阶 band 下界（L10 为 null）；`pct∈[0,1]` 为 current 在本阶 band 内位置。
- `growth:{ reviews, memoryReviews, ratingOffset, cap, progress, hasLine, lines, badMoves,
  motif:{key,label}|null, bookLabel, label, stage:{key,label,nextLabel,progress,capped} }`
  - `stage.key ∈ 'off' | 'rookie' | 'meet' | 'observe' | 'grow' | 'sharp' | 'peak'`
    （关闭 / 新手期不施压 / 尚未复盘 / 揣摩中 / 渐入佳境 / 锋芒渐露 / 本阶巅峰）。
- `form:{ key:'good'|'normal'|'low', label, quote, qi }`：今日手风；是否展示由 UI 按 settings.mood 决定。
- `record:{ wins, losses, cleared, bestMoves:number|null }`。
- `chips:[{key,text,tone}]`：≤5 条、按优先级排列，**UI 每行最多取前 4 条**；tone ∈ 'good'|'normal'|'warn'|'dim'。
- `detailRows:[{label,value,tone?}]`：6-8 行，成长详情面板直接渲染。
- `hint:string`：一句公平披露 / 成长解释。

约束：纯函数（不读 DOM/存档、不用 Math.random、不抛异常）；输入缺失/脏数据必须降级到安全值；
`rating.current` 永远落在 `[band[0], ceiling]` 且严格小于下一阶 band 下界（硬边界）。

### 13.2 app 增量（src/app.js，Lead）

- `app.growthView(levelId) -> GrowthView`：内部读取 progress.aiMemory(levelId) / settings.aiLearn /
  app.today() / app.deviceId / 胜负数与通关状态，再调用 buildGrowthView。
- `app.growthOverview() -> summarizeGrowth(LEVELS.map(...))`：选关页顶部成长总览用。
- 快照/测试允许直接覆写 `app.deviceId` 与 `app.today`（保证截图里今日手风确定）。

### 13.3 选关页（src/scenes/levels.js，ui-dev）

- 行内「一眼」：评级 + 成长（+N / 待复盘 / 成长关闭）+ 学会的杀型或换谱 + 今日手风（受 settings.mood）+
  成长阶段进度条；**行点击仍是开始对弈**（保持 v1.2 交互，不增加开局操作成本）。
- 成长详情入口：行内新增独立热区（≥28×28，与行点击不冲突），打开「棋士成长」面板；
  面板展示 detailRows + 「开始对弈」按钮 + 公平披露 hint。
- 顶部横幅：成长总览（app.growthOverview()），突出「AI 会长大」；无成长数据时优雅降级为披露文案。
- `levels.debug`（快照/测试用）：
  - `openGrowth(levelId) / closeGrowth()`
  - `growthInfo() -> { open, levelId, chips, detailRows, stage, hint, panel:{x,y,w,h}|null,
    startButton:{x,y,w,h}|null, closeButton:{x,y,w,h}|null }`
  - `growthButtonRect(levelId) -> {x,y,w,h}|null`（行内成长热区，供真浏览器 E2E 点击）。
- 建议对 buildProfile/buildGrowthView 按 enter/数据变化缓存，不要每帧 10 次重算；360×640 不溢出、中文不压字。

### 13.4 v1.3 验收

- `npm test` 全绿（新增 test/growth-view.test.js：L1 不施压 / 成长进度与杀型 / 硬边界 / 关闭态 / 脏数据降级）。
- `node tools/snapshot.mjs --scenario levels,levels-growth --dpr 2` 截图检查（新增 levels-growth 场景）。
- 公平红线：只展示，不改棋局规则/信息量；L1-L3 显示「新手期 · 不施压」。

### 13.5 v1.3 数据通道（LAN 匿名上传，Lead 负责）

> 背景：v1.2 玩家数据靠浏览器下载再人工粘贴（file:// 缓存 URI 不可读）。v1.3 起补局域网自动汇总通道，
> 与「导出对局数据」同源同内容（`progress.exportData()`），**匿名、仅局域网、只落本机文件**。

- `tools/lan-server.mjs` 新增 `POST /api/feedback`：
  - 请求体：`progress.exportData()` 的 JSON（必须含 `app:'xiangqi-master'`、`schemaVersion:number`、
    `exportedAt:string`、`matchHistory:array`）；上限 512KB；不合法 → 400 JSON。
  - 成功 → `{ok:true, stored:true, count}`；快照以 JSON Lines 追加到 `data/feedback.jsonl`
    （可用 `FEEDBACK_FILE` 环境变量覆盖）；`/__health` 增加 `feedbackCount`。
  - 隐私红线：不记录 IP/身份/设备信息，不联网外发；玩家可只导出不上传。
- `src/app.js` 新增 `app.uploadFeedback() -> Promise<{ok:boolean, count?:number, status?:number, error?:string}>`：
  POST 同源 `/api/feedback`；开发服务器/离线时优雅失败（不重试、不抛异常）。
- `tools/tuning-report.mjs`（`npm run tuning-report`）：读取 `data/feedback.jsonl`，按「认真局=每手≥3s」
  汇总分阶胜负/难度票/AI 复盘记忆/快照对比，可 `--out` 生成 Markdown 报告、`--json` 机器读。
- 棋缘页「上传对局数据」按钮（ui-dev）：存在 `app.uploadFeedback` 时展示；成功后 toast 上传份数，失败提示可继续用导出。

### 13.6 AI v1.3（configVersion=4，向后兼容）

- `LEVELS_CONFIG_VERSION = 4`；L1-L3 参数完全不动（新手友好），L4-L10 按玩家认真局数据重调：
  L6-L10 减 blunder/noise、L8-L10 加深、rating/band 上移；band 仍满足 `band[i].hi < band[i+1].lo`。
- 引擎：`evaluate` 语义与 `findBestMove` 签名/同步语义不变；eval 热路径零分配重写（同节点更快），
  `exactRoot` 短时限阈值 120ms → 400ms（仅影响 ≤400ms 的 persona/工具场景，真实 L4+ 对局不受影响）。
- `src/game/player-model.js` 的 `OPPONENT_RATINGS` 同步为 `[1285,1420,1550,1700,1845,1985,2120,2250,2355,2455]`
  （唯一本写域外同步改动；test/app.test.js 有断言）。
- 门禁：`npm test` + `npm run playoff`（新 vs v1.2.0 快照同时间自对弈）+ `npm run calibrate` + `npm run aibench`；
  调参记录见 docs/TUNING.md「v1.3 实测数据（configVersion=4）」

---

## 14. v1.4 增量契约：「军师点拨」+ 外观扩充 + 落子无悔（向后兼容）

> 主题三件事：① 提示升级为**最强棋力（第 10 阶 L10）+ 可学习讲解**（军师点拨）；
> ② 外观可读性修复、扩充可解锁皮肤、新增**头像框**；③ 第 4 阶起**取消悔棋**并给正向引导。
> 红线不变：外观只展示、不影响棋局与信息量；提示不改变对局 AI 强度；不做动态放水。
> 本节全部是增量接口，§1-§13 不变。

### 14.1 AI：军师点拨（src/ai，ai-dev）

- `src/ai/levels.js` 新增 `export const HINT_LEVEL_ID = 10;`（提示固定用第 10 阶参数；LEVELS/configVersion 不动）。
- 新增纯函数模块 `src/ai/coach.js`：
  `buildHintLesson(pos, analysis, opts?) -> Lesson`。不读 DOM/存储、不用 Math.random、不抛异常（异常降级为安全 lesson）；
  同一 `(pos, analysis)` 输出确定。opts 可选 `{ ply?:number }`（用于开局/中局/残局阶段判断）。
- analysis 形状（worker 分析输出，见下）：
  `{ best:{from,to,score,mate}, topMoves:[{from,to,score}], forecast:[{side,from,to,score}],
     depth, nodes, timeMs, inCheck }`
  - `best`：L10 搜索最佳着法（与对局同级参数，timeMs 用 L10 的 timeMs）。
  - `topMoves`：L10 根着法前 2-3 条（用于讲「为什么是这手」）。
  - `forecast`：0-2 步浅层推演（对手最可能应手 + 我方后续，depth≥4 / 每步 ≤150ms，确定性搜索）。
- Lesson 字段（冻结；只可增量追加）：
  ```
  { from, to, notation,            // 中文记谱（红方视角）
    verdict,                       // 一句话结论，≤16 字，例「抢占中路，先手在握」
    tags: string[],                // 1-3 个，∈ '先手'|'制中'|'得子'|'解围'|'成杀'|'稳势'|'活子'|'护子'
    reasons: [{ icon:'攻'|'守'|'变'|'理', text }],  // 2-3 条，每条 ≤22 字；必须由真实局面事实推出
    line: [{ side:'red'|'black', notation }],       // 0-4 步预计变化
    tip,                           // 一句可迁移棋理，≤24 字
    phase: 'opening'|'midgame'|'endgame',
    mate: number|null, score:number }
  ```
  约束：reasons 每条必须对应可验证事实（将军/吃子价值/将死/解围/护子/占线/活子之一），不得编造；
  合作目标「玩家看完能理解为什么这样落子」，文案简洁、正向，不贬低玩家。
- `src/ai/worker.js` 新增消息：`{id,type:'coach',fen,keys?}` →
  回复 `{id,type:'result',coach:true,move,lesson,stats}`；默认 levelId=HINT_LEVEL_ID。search/cancel 语义不变。
- 兼容：`findBestMove` 默认返回与行为不变（可选 options.topMoves 只影响返回字段）；
  `npm run aibench` 必须仍 0 步差异。不 bump LEVELS_CONFIG_VERSION（不调参）。
- `src/game/ai-controller.js`（Lead）新增 `coach(pos, options?)`：
  Promise<{move,lesson,stats,cancelled}>；浏览器走 worker 'coach'，Node/Worker 不可用时同步兜底；超时/异常降级。

### 14.2 对局规则：落子无悔（src/config.js，Lead）

- `export const NO_UNDO_FROM_LEVEL = 4;`（唯一来源；菜单玩法说明/选关页/对局文案都引用它）。
- levelId >= NO_UNDO_FROM_LEVEL：悔棋不可用；按钮 label「落子无悔」；点击给出正向引导 toast，
  回退/快照/计数一律不变化。1-3 阶保持悔棋与「悔棋之约」。
- play.debug 新增 `rulesInfo() -> { noUndo:boolean, noUndoFromLevel:number, hintLevel:10, hintUses, coachOpen:boolean }`。

### 14.3 收藏数据：扩充皮肤 + 头像框（src/game/cosmetics.js / progress.js，Lead）

新增 id（旧 id/条件/名称/desc 不改；顺序：新项追加在各自数组末尾）：

| 类型 | id | 名称 | 条件 |
| --- | --- | --- | --- |
| pieces | `piece.porcelain` | 月白青瓷 | 通关 4 阶 |
| pieces | `piece.iron` | 玄铁银钩 | 累计胜 15 局 |
| pieces | `piece.amber` | 琥珀鎏金 | 通关 8 阶 |
| board | `board.bamboo` | 竹影清风 | 通关 5 阶 |
| board | `board.dusk` | 赤霞晚照 | 累计胜 20 局 |
| frame | `frame.simple` | 素心环 | 默认拥有 |
| frame | `frame.cloud` | 流云纹 | 通关 2 阶 |
| frame | `frame.bamboo` | 竹节环 | 累计胜 8 局 |
| frame | `frame.gold` | 鎏金蟠龙 | 通关 6 阶 |
| frame | `frame.star` | 星穹环 | 达成「五连胜」成就 |
| frame | `frame.crane` | 仙鹤衔芝 | 通关 10 阶 |

- cosmetics.js：新增 `FRAMES` 数组（字段同棋盘/棋子：id/name/desc/conditionText/condition）；
  `export const COSMETIC_TYPES = ['board','pieces','frame'];`；`cosmeticDefs(type)`/`cosmeticDef(id)`/
  `evaluateCosmetics(snapshot, owned)` 支持 frame（解锁顺序 board → pieces → frame，旧测试顺序不变）。
- progress.js：`cosmetics.equipped -> { board, pieces, frame }`（默认 frame.simple）；
  sanitize 补默认拥有 `frame.simple`；`equipCosmetic('frame.*')` 可用；`cosmeticList('frame')` 可用；
  未读/时间线/导出对 frame 与其它外观同规则。存档 schema 仍为 2（增量字段，旧档自动迁移）。

### 14.4 渲染接口（src/render，UI 负责）

- 新增 `src/render/avatar-frames.js`：
  `FRAME_TOKENS`（id 必须与 cosmetics FRAMES 一一对应，启动期自检）、`frameTokenById(id)`、
  `drawAvatarFrame(ctx, cx, cy, size, tokenOrId, opts={angle, alpha, glow})`。
  头像框只画在印章/头像**外圈**，不遮挡字；50px 与 70px 下都清晰；纯装饰。
- 新增 `src/render/coach-panel.js`：
  `drawCoachPanel(ctx, { lesson, remaining, t, enterT }) -> { panel:{x,y,w,h}, dismiss:{x,y,w,h} } | null`
  （lesson 为空返回 null）。画在逻辑画布底部 y∈[446,620]、x=10,w=340 区域，不遮挡棋盘（y<444）；
  入场 0.18s 上滑淡入；内容：标题「军师点拨」+ 剩余次数 + 关闭 ×（dismiss 热区 ≥32×32）、
  走法记谱 + verdict、2-3 条理由、预计变化、棋理 tip；360×640 不溢出、不压字。
- 收藏页「收藏」tab 改为分类切换（棋盘 / 棋子 / 头像框），旧卡片交互保留（点按已解锁即装备）；
  「棋力档案」称号卡印章外圈按已装备头像框绘制；主菜单印章同样按已装备头像框绘制。
- 可读性硬门禁（test/ui.test.js）：每个棋子 token 的字色对子面中位色对比度 ≥ 4.0（大字标准 3.0 上再加严）；
  棋子外缘色对**每个**棋盘中心区底色对比度 ≥ 1.6；新增/改色后仍满足。用 WCAG 相对亮度公式，纯函数可测。
- 菜单玩法说明 / 选关页：披露「第 4 阶起落子无悔」与「提示=军师点拨（L10 棋力 + 讲解）」，文案正向。

### 14.5 play.js（Lead）

- 提示流程：点击提示 → 先置 hinting（按钮禁用、页脚「军师推演中…」）→ `app.ai.coach(pos,{keys})`；
  返回后画棋盘箭头 + 底部军师点拨面板（hint 保持到玩家落子或面板关闭后约 4s）。
  提示次数仍为每局 3 次；失败给正向文案，不扣次数以外的任何东西。
- 落子无悔：见 §14.2；开局 3.4s intro 文案与页脚、按钮 label 同步；「悔棋之约」（clean5）低阶文案保持，
  高阶（clean5 只在第 5 阶达成）文案改为说明「低阶对局悔棋化为重开」，不再误导为当前局可用。
- play.debug 新增（快照/测试）：`setCoach(lesson|null, remaining?)`（确定性摆拍，同时设箭头）、`rulesInfo()`。

### 14.6 v1.4 验收

- `npm test` 全绿（新增 test/ui.test.js 可读性门禁、test/coach.test.js 面板布局、ai.test.js 军师点拨）。
- `npm run snapshot --scenario all --dpr 2` 新增场景：军师点拨、收藏-头像框、各棋子皮肤可读性（棋盘上实拍）。
- `npm run aibench` PASS（默认对局着法零变化）；不调参 → 不需要 calibrate/playoff（在记录里说明）。
- `npm run browser-verify`（dev 5175）：提示/军师面板/装备头像框/第 5 阶无悔按钮 可点、零 console 错误。
- 公平红线复核：外观和解说只展示，不改规则/信息量/AI 强度。。

---

## 15. v1.5-A 增量契约（P0 修复批次，向后兼容）

> 范围：T-01 接口/UI 修复 + T-02 规则沟通修复 + T-09 体验验收门禁。不改规则引擎、不改 AI 强度
> （configVersion 仍为 4）；外观与文案只展示、不加成、不改变任何信息量。

### 15.1 设置 v3（src/game/settings.js）

- 键 `settings.v3`；从 `settings.v2`/`settings.v1` 迁移（缺失字段默认 `true`，迁移后清理旧键）。
- 字段：`sound` / `aiLearn` / `mood` / **`honor`（悔棋之约，默认开）** / **`guide`（对局指引/首次说明卡，默认开）**。
- API：`honor`、`guide` getter；`setHonor(on)`、`toggleHonor()`、`setGuide(on)`、`toggleGuide()`。
- UI：棋缘「棋力档案 → 设置」四行开关（AI 复盘成长 / 今日手风 / 悔棋之约 / 对局指引），360×640 不溢出、不压导出/上传按钮；
  `collection.debug.settingsInfo() -> { learn, mood, honor, guide, toggles: { learn, mood, honor, guide } }`。

### 15.2 数据通道：逐手棋谱 moves（src/game/progress.js）

- `recordMatch(record.moves?: string[])`：中文记谱数组（单局最多 200 手，超长截断；非字符串丢弃）。
- 对局历史条目可选字段 `moves: string[]`；为控制存档体积，**只保留最近 20 局**的棋谱（更早条目删除 `moves`，其它统计不变）。
- `exportData()` 的 `matchHistory` 自动包含 `moves`（无个人信息）；`POST /api/feedback` 快照同源。
- `tools/tuning-report.mjs`：新增「逐手棋谱」摘要（可复盘局数/总手数 + 最近 5 局棋谱）；JSON 输出 `latest.moves = { games, plies, recent: [{ levelId, kind, reason, plies, moves }] }`。
- `tools/feedback-report.mjs`（v1.5 新增）：玩家上传快照的中文可读汇总（`--file/--json/--out/--moves/--min-serious`），见 §15.6。

### 15.3 对局行为（src/scenes/play.js）

- **棋士之约首次说明卡**：第 `NO_UNDO_FROM_LEVEL`(4) 阶及以上**首次**进入时弹一次半屏卡片（金印 + 标题 + 3 行正向文案 + 「知道了」），
  本地键 `guide.noUndo.v1` 持久化；`settings.guide === false` 时不弹。卡片打开时棋盘/按钮输入被阻断，任意点击关闭。
- **落子无悔按钮**：第 4 阶+ 底栏按钮为「落子无悔」，带**锁形图标 + 右上角「约」角标**；点击打开完整说明面板（不再用 2 行 toast），
  不改变棋局；`debug` 可确定性打开/关闭。
- **悔棋之约**（`settings.honor` 默认开）：达成 clean5 且设置开启时，1-3 阶「悔棋」语义为「重开」；
  **点击必须二次确认**（「落子无悔之约」：确认重开 / 继续对局）。确认后才 `recordRestart` 并重开本局；取消则棋局完全不变。
  设置关闭后 1-3 阶悔棋恢复普通回退，clean5 成就/纪念保留。
- **对局 HUD 头像框**：玩家卡片头像外圈绘制已装备头像框（`progress.cosmetics.equipped.frame`，28px 简化版
  `drawAvatarFrameMini`）；AI 侧使用默认 `frame.simple`。仅装饰，不改变识别与信息量。
- **移除「被将军」HUD 小胶囊**（原遮挡时钟）：改整卡红边强调 + 页脚「你正被将军，请解将」；大气战报/抖动由 v1.5-B 接管。
- **HUD 手风文案**：直接使用 persona 的 `mood.label`（已是「手风正顺」），禁止再拼「手风」前缀；HUD 副标题单一来源 `hudSubParts()`。
- **开局信息区空态**：0 手时信息区显示「开局提示」卡（操作/军师/悔棋规则 3 行），不再大块空白；页脚下移到 y=628，短提示 toast(y=586..616) 不再压页脚。
- **和棋/长将结算**：`reason` 为 `repetition`/`move50`/`longcheck` 时，标题下方用大字显示原因标题
  （三次重复局面 / 自然限着已满 / 长将判负）+ 一行规则说明；和棋结算按钮为再战一局 / 返回选关 / **本局棋谱**。
- **本局棋谱面板**：`recordOpen` 状态；4 列 × 16 行分页（◀/▶）、「收起棋谱」；展示逐手记谱 + 和棋原因 + 总手数/用时。
- **重复局面提示**：同一局面第 2 次出现时 toast「局面第二次出现 · 再重复一次将判和」；第 3 次按规则判和。
- **军师提示透传**：`app.ai.coach(pos, { keys, ply: moveLog.length })`（v1.5-A 附带的 phase 文案修正见 §15.7）。

### 15.4 play.debug 新增/扩展（快照与测试用，只读或确定性摆拍）

```js
play.debug = {
  // 新增
  hudInfo()    -> { subParts, playerFrame, aiFrame, moodLabel, noUndo, honorActive, checkChip:false, clockRed, clockBlack },
  honorInfo()  -> { achieved, enabled, active, confirmType, mode, restarts },
  guideInfo()  -> { open, helpOpen, seen, enabled, card, button, helpCard, helpButton, lock },
  recordInfo() -> { open, page, pages, total, front, close, prev, next },
  toastInfo()  -> { text, ttl },
  setGuideSeen(seen), openGuide(), closeGuide(), openUndoHelp(), closeUndoHelp(),
  openRecord(), closeRecord(), setRecordPage(n),
  // 扩展
  finish(kind, keepPosition?, reason?),   // 第三参数可选结算原因（repetition/move50/longcheck…）
  resultInfo() -> 新增 reasonTitle / reasonText / movesCount / recordButton,
  rulesInfo()  -> 新增 honorEnabled / honorActive,
}
```

### 15.5 渲染增补（src/render/avatar-frames.js）

- 新增 `drawAvatarFrameMini(ctx, cx, cy, size, tokenOrId, opts = {}) -> token`：对局 HUD 30px 卡片用的简化头像框
  （≤2 环 + ≤4 个简化纹样，线宽 ≥0.8px，默认无 glow，未知 id 回退、非法 size/ctx 不绘制不抛）。
- `drawAvatarFrame`（50/70px 原版）行为不变，仅装饰、不遮挡字。

### 15.6 验收（v1.5-A）

- `npm test` 全绿；新增/更新：`test/app.test.js`（悔棋之约二次确认/设置关闭/HUD 头像框与手风/无悔引导卡/说明面板/moves 导出与体积控制/和棋原因与棋谱面板/重复局面提示）。
- `node tools/snapshot.mjs --scenario all --dpr 2`：场景名与清单见 `docs/EXPERIENCE-ACCEPTANCE.md`
  （game-check / game-check-give / game-capture / game-checkmate / result-draw-repetition / result-draw-move50 /
  no-undo-guide-card / no-undo-guide-tap / no-undo-guide-lock / undo-honor-confirm / play-hud-frame / record-panel 等）。
- `node tools/browser-verify.mjs --url <8000 预览>`：HUD 头像框、无悔引导卡、锁形按钮说明、悔棋之约两分支、和棋原因+棋谱入口、导出含 moves，零 console 错误。
- `npm run feedback-report`：读取 LAN 上传快照输出中文可读汇总；`npm run tuning-report` 支持棋谱摘要。
- `npm run verify` 全绿（含 feedback-report 自检与体验清单文件门禁）。
- AI：不调参 → `npm run aibench` 必须 PASS 且 32 局面零变化；coach phase 文案修正不改默认对局着法（见 §15.7）。
- 公平红线复核：头像框/文案只展示，不影响棋局、不改变可见信息量。

### 15.7 v1.5-A 附带：军师点拨阶段文案（T-03 前半）

- `src/ai/coach.js`：`makeTip` 等阶段相关文案按 `phase`（opening/midgame/endgame）选词，midgame/endgame 的 lesson 全文不得出现「开局」；
  `computePhase` 保持 ply 优先、子力兜底。
- `play.js → ai-controller.coach(pos,{keys,ply}) → worker coach 消息 → analyzeHint(pos,{keys,ply})` 透传 `ply = moveLog.length`。
- 测试断言：`test/coach.test.js` 覆盖 phase 文案与 ply 透传；不改变难度/搜索参数。

### 15.8 修复记录（v1.5-A 附带）

- **将军/长将接线修复**：commitMove 在 applyMove 后用 isInCheck(pos, opposite(pos.turn)) 判将军，方向错误（合法着法下恒 false），
  导致 v1.0 起「将军！」提示/音效、棋谱「!」标记、historyChecks → 长将判负全链路失效。已改为 isInCheck(pos, pos.turn)，
  并把 frame.notify(check, { side: pos.turn }) 指向被将方；新增 test/app.test.js 回归（将军提示/checkSide + 长将判负真实触发）。
  规则引擎未改（detectDraw 纯函数早已覆盖），只修通对局接线；AI 强度/默认着法不受影响。

---

## 16. v1.5-B 增量契约（体验升级批次，向后兼容）

> 主题：① 军师点拨从「文字」升级为**3 步双方棋盘推演**（①②③ 箭头/吃子/将军标记，可重播）；
> ② **战报大字 + 屏幕特效/抖动**（将军/被将/吃大子/绝杀/和棋/超时），特效可换肤、可减弱动态；
> ③ 外观**解锁稀缺性**（单局最多 1 件 + 条件曲线拉长 + 下一件进度）+ 3 个新特效皮肤。
> 红线不变：外观/特效/战报只改变展示，不影响规则、AI 强度、可见信息量；不做动态放水。
> 本节全部为增量接口，§1-§15 不变。

### 16.1 AI：军师推演 steps（src/ai/coach.js，ai-dev）

- Lesson 增量字段（契约 §14.1 允许增量追加）：
  `steps: Array<Step>`，0-3 项，Step 形状：
  `{ side:'red'|'black', from:number, to:number, notation:string, captured:number|null, capturedLabel:string|null, check:boolean, mate:boolean }`
  - 第 1 项 = `analysis.best`（提示着法）；第 2-3 项 = `analysis.forecast` 依序（最多 2 步）；
  - 逐步用 rules.applyMove 回放校验：不合法 / 侧别不连续 / 记谱为空 → 截断，不编造后续；
  - `captured`：走子前目标格棋子编码（无则 null）；`capturedLabel`：`rules.pieceLabel(captured)`；
  - `check`：走子后对方（新的 pos.turn）被将军；`mate`：走子后对方被将死/困毙且走子方胜；
  - 同一 `(pos, analysis, opts)` 输出确定；不新增搜索、不改变默认对局 AI/着法（aibench 必须 0/32）。
- `safeLesson()` 增加 `steps: []`；`analyzeHint()` 返回的 `analysis` 形状不变。
- test/ai.test.js：steps 长度 1-3、侧别交替、from/to 合法、吃子/将军标记与真实 applyMove 结果一致、两次调用完全一致、analyzeHint/buildHintLesson 同源一致。

### 16.2 渲染：战报大字 + 特效（src/render/battle-fx.js，ui-dev）

冻结导出：

```js
export const BATTLE_EFFECTS = Object.freeze(['flash-cut', 'ink-splash', 'seal-burst', 'ripple']);
export const BATTLE_DEFAULT_EFFECT = 'flash-cut';
// 与 cosmetics.EFFECTS 一一映射（契约 §16.4）：fx.flash→flash-cut / fx.ink→ink-splash /
// fx.seal→seal-burst / fx.ripple→ripple。setBattleEffect 两者都接受；
// battleFxInfo().effect 返回最近一次设置的 id（所以 play.debug 会拿到 fx.*）。
export const BATTLE_DURATION = 1.15;      // 单条播报时长（秒）
export const BATTLE_BIG_MAX = 4;          // 大字最多 4 个字符
export function battleTemplate(kind, opts = {}) -> { kind, big, small, tone } | null
export function createBattleFx(opts = {}) -> state       // 纯数据状态（非 canvas）
export function setBattleReduced(state, reduced) -> state
export function setBattleEffect(state, effectId) -> effectId  // 非法回退默认
export function pushBattleFx(state, event) -> boolean     // event: {kind, label?, reasonText?, effect?}
export function updateBattleFx(state, dt) -> active|null
export function battleShakeOffset(state) -> { x: number, y: number, rot: number }
export function drawBattleFx(ctx, state, opts = {}) -> { big: {x,y,w,h}, ttl: number } | null
export function battleFxInfo(state) -> { active, queue, reduced, effect, shake }
```

- 模板（kind 冻结；tone ∈ 'gold'|'red'|'ice'|'dim'）：
  | kind | 大字 | 小字 |
  | --- | --- | --- |
  | `check-give` | 将！ | 一将抢先 · 对手须应 |
  | `check-take` | 解将！ | 你被将军 · 先解围再反击 |
  | `capture` | 吃！ | 得 + label（车/炮/马） |
  | `capture-taken` | 失子！ | 对手吃了你的 + label |
  | `mate` | 绝杀！ | 将军无解 · 胜负已定 |
  | `draw` | 和棋 | reasonText（三次重复局面/自然限着已满/长将判负） |
  | `timeout` | 超时 | 时间用尽 · 本局判负 |
- 队列：同 kind 在 0.35s 内再次 push 则重置当前（不叠加）；队列最多 2 条；单条 ttl = BATTLE_DURATION。
- 抖动：`battleShakeOffset` 确定性（禁止 Math.random，用 state.seq + 时间推导）；峰值 |x|,|y| ≤ 6px、|rot| ≤ 0.02rad；`reduced=true` 时恒返回 `{x:0,y:0,rot:0}`。
- 特效层（effect 由特效皮肤决定）：`flash-cut` 全屏快门闪白；`ink-splash` 墨溅飞溅粒子；`seal-burst` 金印放射 + 方印轮廓；`ripple` 同心圆涟漪。粒子用 theme.mulberry32(state.seq) 等确定性随机。
- 布局：360×640 大字中心 (180, 232)，最大字号 ~46px，双描边 + 光晕；小字在 262；不压 HUD 时钟（HUD 底 ≤90）。
- 模块不读 DOM/存储、不 import skins.js；异常不抛；无 canvas 环境（纯函数测试）安全。

### 16.3 渲染：军师推演层（src/render/forecast-layer.js，ui-dev）

冻结导出：

```js
export const FORECAST_REVEAL_INTERVAL = 0.35;
export const FORECAST_TITLE = '军师推演 · 3 步';
export function normalizeForecastSteps(steps) -> Step[]          // 过滤非法，最多 3
export function revealStepCount(t, opts = {}) -> 0..3           // opts.reduced → 3；opts.forced 0-3 优先
export function layoutForecast(steps) -> { title: {x,y,text}, arrows: [...] }  // 纯数据
export function drawForecastLayer(ctx, opts = {}) -> { title, drawn: number } | null
```

- opts：`{ steps, revealT = 0, reduced = false, forced = null, alpha = 1 }`；`opts.forced` 为数字时固定揭示步数（快照/测试）。
- 视觉：① 我方金色实线粗箭头 + 起点环 + 终点准星；② 对方冷银蓝虚线；③ 我方金色细虚线；序号 ①②③ 画在箭头中点；吃子目标格红色爆点 + capturedLabel 小字；`check` → 目标格「将」角标；`mate` → 「杀」角标；棋盘上缘内侧半透明标题「军师推演 · 3 步」。
- 不遮棋子识别：箭头线宽 ≤3、端点半径 ≤方格外接；拿不到 canvas 时纯函数不抛。

### 16.4 数据：外观（src/game/cosmetics.js + src/game/progress.js，Lead）

- 新增第 4 类外观 `effect`（特效皮肤）：只决定战报播报特效样式，不影响棋局/信息量。
  | id | 名称 | conditionText | condition |
  | --- | --- | --- | --- |
  | `fx.flash` | 闪击 | 默认拥有 | `{type:'default'}` |
  | `fx.ink` | 墨溅 | 累计吃子 20 | `{type:'stat',key:'capturesTotal',count:20}` |
  | `fx.seal` | 金印 | 累计 3 次绝杀 | `{type:'stat',key:'matesTotal',count:3}` |
  | `fx.ripple` | 涟漪 | 单局被将军 10 次后反杀 | `{type:'stat',key:'checkComebackWins',count:1}` |
- `COSMETIC_TYPES = ['board','pieces','frame','effect']`；每个 cosmeticDef 增加 `rarity`（默认拥有 0，常规 1-5）。
- 条件曲线重排（稀缺性；前 5 局最多解锁 3 件、单局 ≤1）：
  - board：ink→通关 3；jade→累计胜 6；night→无提示且无悔棋胜 3 局（stat cleanWins）；snow→连续 3 天每日首胜；gold→通关 10；bamboo→通关 5；dusk→累计胜 25（其余不变）
  - pieces：ebony→三连胜；jade→累计胜 10；cinnabar→一子定乾坤；glass→通关 7；porcelain→通关 4；iron→累计胜 15；amber→通关 8（其余不变）
  - frame：cloud→累计胜 5；bamboo→累计胜 12；gold→通关 6；star→五连胜；crane→通关 10（其余不变）
- `evaluateCosmetics(snapshot, owned, opts?)`：满足条件项按 (rarity 升序, COSMETIC_TYPES 顺序, 定义顺序) 排序，**默认只解锁第 1 件**；`opts.max` 可放宽（仅测试/造档用）。返回数组形状不变。
- `conditionProgress(condition, snapshot) -> { have, need, ratio } | null`；
  `nextCosmetic(snapshot, owned) -> { id, name, type, conditionText, have, need, ratio, rarity } | null`（未拥有中排序最前的一项）。
- progress `stats` 新增：`capturesTotal` / `matesTotal` / `cleanWins` / `checkComebackWins`（非负整数，旧档默认 0）。
- `recordMatch(record)` 新增可选字段：`captures`（本局玩家吃子数）、`mateDelivered`（本局玩家将死/困毙对手）、`checked`（本局玩家被将军次数）；
  派生：`cleanWins` = 胜局且 hint=0 且 undo=0；`checkComebackWins` = 胜局且 checked ≥ 10。
- `buildSnapshot` 暴露上述 stats；`progress.nextCosmetic()`；`cosmetics.equipped.effect`（默认 fx.flash）；
  `sanitizeCosmetics` 补默认拥有 `fx.flash`，`cosmeticList('effect')` 可用，旧档自动迁移。
- 红线：特效/外观只改变展示，不影响规则、AI、可见信息量。

### 16.5 play.js 与设置（Lead）

- 战报触发（只加视觉，不改对局逻辑）：
  - 走子后对方被将：玩家将军 → `check-give`；AI 将军 → `check-take`，且本局 `checked++`；
  - 吃大子（车/炮/马，value ≥ 400）：玩家吃 → `capture`（label）；AI 吃 → `capture-taken`（label）；
  - 终局：玩家将死/困毙对手 → `mate`；和棋 → `draw`（reasonText）；认输不播报（结算卡已有）。
- 绘制顺序：战报层最后绘制（高于结算/弹层），1.15s 后消失；画面抖动 = battleShakeOffset 作用于整场景内容。
- 减弱动态：设置 `motion`（默认 true）关闭后 reduced=true（0 抖动、粒子减量、推演直接静态全显）。
- 军师推演：lesson 有 `steps` 时绘制 forecast-layer（棋盘层），底部面板只保留 结论/棋理/重播/收起；
  `drawCoachPanel` 返回 `{ panel, dismiss, replay }`；点重播重新 1→2→3 揭示；点收起关闭。
- 结算收获：单局最多 1 件外观；`resultExt.nextCosmetic` = progress.nextCosmetic()（结算/收获弹层展示「下一件外观」进度条）。
- 新数据：`recordMatch({ captures, mateDelivered, checked })`；`equipped.effect` 传给 battle-fx。
- 设置 v3 增量字段 `motion`（默认 true）：sanitize 迁移默认 true；getter `motion`；`setMotion(on)` / `toggleMotion()`。
- `play.debug` 新增（快照/测试确定性钩子）：
  ```js
  battleInfo() -> { active:{kind,big,small,ttl}|null, queue:number, reduced:boolean, effect:string, shake:{x,y,rot} }
  battleFx(kind, opts?) -> boolean      // 注入播报；opts {label, reasonText, clear:true}
  battleClear() -> true
  forecastInfo() -> { steps:number, reveal:number, forced:number|null, title:string, replay:rect|null, stepsData:[...] }
  setForecastReveal(n) -> number|null   // null=恢复时间驱动
  replayForecast() -> boolean
  effectInfo() -> { equipped, applied }
  ```
- `hudInfo()` 增量 `motion`（旧字段不改）。

### 16.6 收藏页与设置 UI（src/scenes/collection.js，ui-dev）

- 收藏页分类切换增加第 4 类「特效」：4 类等分、360×640 不溢出；卡片显示名称/desc/条件/已装备，点按已解锁即装备（同现有交互）。
- 收藏页任意分类顶部显示「下一件外观 · 名称 · 进度条 have/need」（progress.nextCosmetic()；全解锁显示「外观全收集」）。
- 棋力档案设置增加第 5 行「对局动效」（关闭 = 减弱动态效果）；布局 360×640 不溢出、不压导出/上传按钮。
  `collection.debug.settingsInfo()` 增加 `motion`。
- test/ui.test.js 增加断言：特效分类/卡片、下一件进度、5 行设置布局。

### 16.7 v1.5-B 验收

- `npm test` 全绿；`npm run aibench` PASS 且 0/32 变化（coach 只加返回字段，不调参）。
- 永久快照（名称冻结）：`battle-check-give` / `battle-check-take` / `battle-capture` / `battle-mate` / `battle-draw` / `battle-timeout`、
  `forecast-step1` / `forecast-step2` / `forecast-step3`、`collection-effects`、`result-unlock-next`、`battle-mate-reduced`。
- 真浏览器 E2E：提示 → 推演层 3 步 → 重播 → 收起；将军/被将战报大字；设置关动效后 `battleInfo().reduced === true` 且 shake 为 0；
  收藏装备特效后 `effectInfo().applied` 变化；零 console 错误。
- `docs/EXPERIENCE-ACCEPTANCE.md` 更新对应行（播报/推演/特效皮肤），`npm run verify` 全绿。
---

## 17. v1.7-A 增量契约：战败复盘（复盘子系统，向后兼容）

> 主题：玩家对局结束后（尤其战败）可进入「复盘」：棋盘逐步回放、棋谱列表、红方视角评估曲线、胜负手标记、当前手军师指点。
> 红线：复盘只读本局已产生的数据 + 公开评估函数，不改变对局、AI 强度、解锁与可见信息量；不联网、不读 DOM/存储。
> 本节为增量接口，§1-§16 不变。

### 17.1 纯函数 src/game/review.js（Lead）

```js
export const REVIEW_KEY_MOMENT_MIN_DELTA = 120; // 厘兵
export const REVIEW_MAX_KEY_MOMENTS = 3;
export const REVIEW_MAX_PLIES = 400;
export function buildReview(input) -> ReviewModel | null
// input: {
//   moves: [{ side: 'red'|'black', from: number, to: number, notation: string, captured: number, check: boolean }],
//   result?: { kind: 'win'|'lose'|'draw', reason: string },
//   levelId?: number, levelName?: string, timeControl?: string,
// }
// ReviewModel: {
//   plies: [{ index, side, from, to, notation, captured, check, eval }],
//   curve: number[],                 // 红方视角厘兵；长度 = plies.length + 1（含初始局面）
//   keyMoments: [{ ply, side, notation, kind: 'blunder'|'miss'|'mate', delta, label }],
//   summary: { finalEval, worstPly, blunderCount },
//   meta: { levelId, levelName, timeControl, result },
// }
```

- 重放：从 `rules.createPosition()` 起逐步 `applyMove`；任一步非法 → 返回 null（不编造），超过 400 手返回 null。
- 评估：每步后用 `ai/index.js` 公开的 `evaluate(pos)`（行棋方视角）换算红方视角 `evalRed = evaluate(pos) * (pos.turn === 'red' ? 1 : -1)`，四舍五入并夹在 ±2000；`curve[0]` 为初始局面。
- keyMoments：对红方（玩家）每一步算 `delta = curve[i-1] - curve[i]`（正 = 玩家让红方变差）；过滤 delta ≥ 120，按 delta 降序取前 3，再按 ply 升序输出；`delta >= 400` → blunder，否则 miss；label = `第 N 手 · 败着` / `第 N 手 · 失着`；若终局玩家被将死/困毙，追加/替换最后一手为 kind='mate'（每项唯一 ply，最多 3 项）。
- 纯函数、确定性、无 Math.random、无 DOM/存储；异常输入不抛。

### 17.2 渲染 src/render/review-panel.js（ui-dev，新文件）

冻结导出：

```js
export const REVIEW_PANEL = Object.freeze({ x: 16, y: 44, w: 328, h: 552 });
export function reviewLayout() -> { panel, board: {x,y,cell}, curve: {x,y,w,h}, buttons: {prev,next,close,hint}, moveList: {x,y,w,rows}, chipsY }
export function reviewButtonRects(model) -> { prev, next, close, hint }   // hint 仅当当前步是玩家手
export function drawReviewPanel(ctx, model) -> { panel, board, curve, buttons, hint } | null
```

- model：`{ view, review, step, pos, lastMove, hint, hintLoading, reduced, title, subtitle }`；`step` ∈ 0..plies.length（0=初始局面）；`pos` 为 step 后局面；`hint` = `{ from, to, notation, text } | null`。
- 视觉：深色木质面板 + 金色描边；顶部 `复盘 · 第 N 阶 · 棋士名` + 结果副标题（如 `负 · 将死 · 23 手`）；
  棋盘 22px 格（198×220）用 `render/board.js` + `render/pieces.js` 现有绘制（不改 frame.js），最后一步金框 + 起点环；hint 金色箭头 + 准星；
  评估曲线高 34px：中轴 + 红方视角曲线（红优金 / 红劣青）+ 当前步竖线 + 胜负手红点；
  棋谱列表显示当前步附近（±3 手）并对当前步高亮；胜负手 chips 横向最多 3 个（如 `第 23 手 · 败着`），选中高亮；
  底部按钮：`‹ 上一步` / `下一步 ›` / `军师指点`（仅玩家手，loading 时 `军师推演中…`）/ `关闭`；
  360×640 不溢出；纯函数拿不到 canvas 时不抛。

### 17.3 play.js 入口与状态（Lead）

- 结算面板内新增「复盘本局」入口胶囊（所有结果可复盘；`REVIEW_ENTRY = { x: 236, y: 116, w: 92, h: 28 }`，绘制在结算卡内右上角，不占用现有底部按钮）。
- 状态：`reviewOpen` / `reviewStep` / `reviewHint` / `reviewHintLoading` / `reviewModel` / `reviewMoves`；打开时冻结 `reviewMoves = moveLog.map(...)`，惰性 `buildReview` 一次并缓存；关闭清空。
- 交互：上一步/下一步；点胜负手 chip 跳到该 ply；点军师指点先查缓存，未命中调 `app.ai.coach(posBefore, { keys: keysUntil(ply-1), ply: ply-1 })`（worker，最多一次/手，失败显示「军师暂未看透这手」不阻塞）；复盘不改变对局/进度/存档。
- `play.debug` 增量（快照/E2E 确定性）：
  ```js
  reviewInfo() -> { open, step, total, keyMoments:[{ply,kind,label,delta}], curve:[...], notation,
                    hint:{from,to,notation,text}|null, hintLoading, entryRect, buttons:{prev,next,close,hint} }
  openReview() / closeReview() / setReviewStep(n) / reviewJump(ply) / setReviewHint(hint|null)
  ```
- 复盘只读红线：不改变 `result`、进度、解锁、存档；关闭后状态归零。

### 17.4 复盘验收

- `npm test`：buildReview 单测（合法/非法输入、curve 长度与首值、胜负手阈值/排序/去重、确定性）；play 集成（入口、步进边界、跳转、关闭、setReviewHint 摆拍）。
- 永久快照（名称冻结）：`review-open`（负局初始复盘）、`review-step`（第 3 手 + 曲�线）、`review-key-moment`（败着手 + chip 高亮）、`review-hint`（注入 lesson 箭头与文案）。
- 真浏览器 E2E：负局结算 → 复盘 → 上一步/下一步 → 跳胜负手 → 军师指点（等待 worker）→ 关闭；零 console 错误。

---

## 18. v1.7-B 增量契约：标准时间限制 3 档（向后兼容）

> 主题：对 AI 对局支持 3 档标准时间控制 + 双方独立时间池 + 走子加秒 + 超时判负；HUD 双方时钟。
> **v1.9.2 起时间规则以 §25 为准**：加秒与总时间超时判负已下线，改为总时间包干 + 每步上限 + 保底 30 秒。
> 决策默认值（按 docs/PLAYER-FEEDBACK-2026-12-04.md §6 建议）：5+3 / 15+5 / 30+10；旧档默认「标准」。

### 18.1 src/config.js（Lead）

```js
export const TIME_CONTROLS = Object.freeze([
  { id: 'fast', name: '快棋', short: '快', main: 300, inc: 3 },
  { id: 'standard', name: '标准', short: '标', main: 900, inc: 5 },
  { id: 'long', name: '长考', short: '长', main: 1800, inc: 10 },
]);
export const DEFAULT_TIME_CONTROL = 'standard';
export function timeControlById(id) -> control   // 非法回退 standard
```

### 18.2 设置 v4（src/game/settings.js，Lead）

- KEY 升 `settings.v4`，迁移 v3/v2/v1；新增 `timeControl`（默认 'standard'，sanitize 回退）；`getter timeControl`、`setTimeControl(id) -> id`。
- 其它字段与默认值不变。

### 18.3 play.js 时间池（Lead）

- 对局状态：`clock = { red: { main, inc, initial }, black: { main, inc, initial } }`，由 `timeControlById(app.match && app.match.timeControl || settings.timeControl)` 初始化（`app.startMatch(levelId, { timeControl })` 可覆盖）。
- 倒计时：仅在「轮到该方且非 confirm/over」时按 dt 扣该方 main；AI 思考期间扣黑方；`main <= 0` → `finishGame(该方红?lose:win, 'timeout')`。
- 加秒：每步合法走子后 `mover.main += inc`（次数可超初始，正常规则）。
- 记录：`recordMatch({ timeControl, seconds: 双方已用主时间之和, tcPlan: {main, inc} })`；matchHistory 每项新增 `tc`（'fast'|'standard'|'long'）与 `s` 不变。
- 结算：`RESULT_REASONS.timeout = { title: '超时判负', text: '时间用尽 · 本局判负' }`；战报 kind 'timeout' 复用。
- HUD：双方各自时钟（`mm:ss`），当前行棋方高亮 + 低时间（≤30s）红字呼吸、≤10s 数字放大；+inc 小字。
- 规则：复盘/悔棋不返还时间；重开重置时间池；切后台浏览器 rAF 暂停 → 时间自然暂停（不做额外暂停 UI）。
- 关卡选择页（ui-dev）：顶部 3 档切换（快棋/标准/长考，当前档高亮并显示 `5分+3秒` 等），点击后 `app.startMatch(levelId)` 使用所选档；设置页可选默认档。
- `play.debug` 增量：`timeInfo() -> { control:{id,name,main,inc}, red:{main,inc}, black:{main,inc}, active, lowSide }`；`setClock(redMain, blackMain)`；`setTimeControl(id)`。

### 18.4 验收

- 单测：档位映射/默认值/旧档迁移；加秒、超时判负、秒数记录；`timeControl` 持久化。
- 永久快照：`time-fast` / `time-standard` / `time-long`（HUD 三档）、`time-low`（低时间告警）、`result-timeout`。
- 浏览器 E2E：选快棋 → 开局 → `setClock(1, 999)` 后等超时 → 结算超时判负；刷新后设置仍为所选档。

---

## 19. v1.7-C 增量契约：AI 挡位细分 + 段位积分（progress v3，向后兼容）

> 主题：每阶拆 3 段（I/II/III），胜利按时间档倍率得分，推进段位；快棋升得快、长考慢；失败扣进度不降段；解锁下一阶 = 本阶 III 段打满并在 III 段击败。
> 子段强度在本阶硬评分带内（沿用 §13 硬边界），不越阶、不动态放水。

### 19.1 数据 progress v3（src/game/progress.js，Lead）

- SCHEMA 升 3；新增 `levelPoints: number[11]`（0..300，索引 1..10）与 `levelCleared: { [id]: true }`；旧档迁移：`wins[id] > 0` → points=300 & cleared=true，否则 points=0；`unlocked` 保留。
- API 增量：
  ```js
  levelPoints(id) -> number          // 0..300
  segment(id) -> 1|2|3               // floor(points/100)+1，300 仍为 3
  segmentInfo(id) -> { points, segment, segPoints, cleared, nextAt }
  clearedCount()                      // 改为基于 levelCleared（迁移后与旧行为一致）
  ```
- `recordMatch(record)` 增量字段 `timeControl`：
  - 时间倍率 `TIME_POINT_MULT = { fast: 1.3, standard: 1.0, long: 0.75 }`；
  - 对手强度系数 `strengthFactor = clamp(1 + (level.rating - playerRatingBefore) / 1000, 0.8, 1.2)`（playerRatingBefore 用 recordMatch 前的 player.rating）；
  - 胜：`gain = round(100 * mult * strengthFactor)`（最少 1）；`before = levelPoints`；points = min(300, points + gain)；
  - 负：`points = max(segStart, points - 20)`（segStart = (segment-1)*100，不降段）；和棋不变；
  - 解锁：若 `before` 的 segment === 3 且 points 达到 300 → `levelCleared[id]=true`，并按原逻辑解锁 `min(10, id+1)`；
  - 返回增量：`{ pointsGained, segmentBefore, segmentAfter, levelCleared, unlockedLevel }`（旧字段保留）；
  - matchHistory 每项新增 `pts`（本局得分，负局为负）与 `tc`。
- 兼容：`wins/losses/bestMoves/clearedLevels` 等旧字段/API 保留；称号/成就/外观条件中的 clearedCount 语义不变。
- `buildSnapshot` / `exportData` 增加 `levelPoints` / `levelCleared`（导出兼容）。

### 19.2 AI 子段（src/ai/levels.js / persona.js，ai-dev）

- `buildProfile(level, { segment })` 接受 `segment` ∈ 1|2|3（缺省 1），返回增量：
  - `ratingOffset` 增加段位偏移 `SEGMENT_RATING_OFFSET = [0, 20, 40]`（先加成长偏移，再 `clampRating` 夹进本阶 band；绝不越过下一阶下界）；
  - 参数微调（保持本阶 band 内、确定性）：`timeMs` × [0.92, 1.0, 1.08]（L10 III 段仍须 < 3500ms 单步门禁）、`blunder` × [1.15, 1.0, 0.85]、`noise` × [1.1, 1.0, 0.9]；depth 不变；L1-L3 无 learn 也允许段位偏移（ratingOffset 仅展示/强度索引用途，不改新手强度下限）。
  - `profile.segment` = 归一化后的 1|2|3；`strengthIndex` 断言：同阶 I ≤ II ≤ III，且 III < 下一阶 I。
- app.aiProfile(levelId, { segment }) 透传；play.js 用 `app.progress.segment(levelId)` 传入。

### 19.3 选关页与结算 UI（ui-dev + Lead）

- 选关页（ui-dev）：每阶显示 3 小段进度条 + 当前段罗马数字 + `points/300`；锁定阶显示「通关第 N 阶解锁」；顶部/底部提示时间档倍率（快 ×1.3 / 标 ×1.0 / 长 ×0.75）。
- 结算（Lead play.js）：加分行（`+130 分 · 快棋 ×1.3`）、段位推进提示（`晋升 二级棋士 II` / `再赢一局升段`）、解锁下一阶条件提示；`resultInfo()`/`resultExt.points` 暴露。
- `play.debug` 增量：`pointsInfo() -> { before, after, gained, segment, segmentBefore, cleared, nextAt }`。

### 19.4 验收

- 单测：旧档迁移（已通关→300/cleared、未通关→0）；快棋 130 升段、标准 100 升段、长考 75 需两胜；失败扣 20 不降段；III 段满 300 才解锁下一阶；AI 硬边界不破（test/ai.test.js）。
- 永久快照：`levels-segments`（选关页三段进度）、`result-points`（结算加分/升段）、`result-unlock`（解锁提示）。
- 浏览器 E2E：旧档迁移后选关页段位正确；快棋胜一局后段位推进与结算一致。

---

## 20. v1.7-D 增量契约：横屏对局适配（先覆盖对局场景，向后兼容）

> 主题：横屏（innerWidth > innerHeight）时对局场景切 640×360 布局：棋盘居左、右侧信息栏；方向切换自动重排；竖屏 360×640 基线不回归。
> 本期范围：只做对局场景（含结算弹层）；菜单/选关/收藏维持竖屏（横屏下居中留边，不报错）。

### 20.1 src/config.js 布局工厂（Lead）

```js
export const VIEW_LANDSCAPE = { width: 640, height: 360 };
export const BOARD_LANDSCAPE = { x: 18, y: 18, cell: 32, cols: 9, rows: 10, width: 288, height: 320, pieceRadius: 14 };
export const LAYOUT_LANDSCAPE = {
  hud:     { x: 330, y: 8,   w: 298, h: 112 },  // 双方棋士卡 + 时钟
  board:   { x: 10, y: 12,  w: 304, h: 336 },  // 棋盘外框
  info:    { x: 330, y: 126, w: 298, h: 88 },  // 棋谱
  actions: { x0: 330, y: 222, h: 36, w: 68, gap: 8 },
  footer:  { x: 330, y: 334, w: 298, h: 20 },
};
export function layoutFor(landscape) -> { landscape, VIEW, BOARD, LAYOUT, squarePoint, pointSquare, actionRect }
// 竖屏返回值与现有 VIEW/BOARD/LAYOUT 完全一致（像素级基线不变）。
```

### 20.2 应用与场景（Lead：app.js/play.js；ui-dev：frame.js）

- main.js：`fitCanvas` 按 `app.view` + 方向计算 CSS 尺寸；横屏时 canvas CSS 填满屏幕；方向变化时调用 `app.applyOrientation()`。
- app.js：`app.applyOrientation()` 根据 `window.innerWidth/innerHeight` 决定对局场景方向：在 play 场景时 `game.resize(640,360)` 并更新 `app.view`；回到其他场景恢复 360×640。`app.view` 仍为当前逻辑视口。
- play.js：所有绘制/命中改为消费 `playLayout()`（按 `app.view` 返回 layoutFor）；结算/弹层坐标按 640×360 提供横屏版本（同屏不溢出）。frame.js：`createFrameRenderer(game, opts?)` 可选传入 layout（BOARD/LAYOUT），缺省沿用 `config.BOARD`（竖屏零变化）。
- `play.debug` 增量：`layoutInfo() -> { landscape, view, board:{x,y,cell}, hud:{...}, actions:[rect...] }`。

### 20.3 验收

- 单测：layoutFor(false) 与现有常量逐字段一致；layoutFor(true) 尺寸合法、无重叠；actionRect 横屏 4 按钮不越界。
- 永久快照：`landscape-play`（640×360 对局开局）、`landscape-play-check`（将军/战报横屏）、`landscape-result`（横屏结算）。
- 浏览器 E2E：在 640×360 视口打开对局（`?orientation=landscape` 或 Playwright viewport 640×360），棋盘/时钟/按钮可见且点击命中正确；切回竖屏无报错、基线不变。

---

## 21. v1.7 版本

- 版本号 1.7.0；`src/version.js`（若存在）与 build.json 同步；发布仍按 §13.5/部署红线执行。


---

## 22. v1.7 实现记录（Lead 集成，回填契约）

### 22.1 战败复盘（§17 实际落地）

- play.js：结算面板右上「复盘本局」入口 `REVIEW_ENTRY = {x:236, y:116, w:92, h:28}`；**有棋谱才显示/可点**（调试空局不显示）；`mode==='over'` 时优先拦截复盘点击。
- 状态/交互：`reviewOpen/reviewStep/reviewHint/reviewHintLoading/reviewHintCache`；上一步/下一步、胜负手 chip 跳转、军师指点（worker coach，按 ply 缓存）、关闭（面板外点击 / Escape / 关闭按钮）；复盘只读，不改变对局、进度、解锁与存档。
- `play.debug`（实际）：`reviewInfo()`（open/step/total/modelValid/keyMoments/curve/notation/lastMove/hint/hintLoading/entryRect/panel/buttons）、`openReview()/closeReview()/setReviewStep(n)/reviewJump(ply)/setReviewHint(hint|null)`。
- `resultInfo()` 增量：`reviewAvailable` / `reviewEntry`。
- 渲染 model 增量：`game`（复盘棋盘读取已装备外观；缺省默认外观）。

### 22.2 时间档（§18 实际落地）

- `app.startMatch(levelId, { timeControl })`（缺省用 settings.timeControl）；play 以 `app.match.timeControl` 或 settings 初始化；`timeControlById` 非法回退标准。
- clock：`{ main, inc, initial, used }`；对局进行中只扣当前行棋方（confirm/结算暂停），走子后给走子方加秒；耗尽 → `finishGame(对侧胜,'timeout')`；`result.seconds = 双方 used 之和`；matchHistory 每项 `tc`。
  **（v1.9.2 起被 §25 覆盖：无 inc、耗尽不判负改保底 30s。）**
- `RESULT_REASONS.timeout`；HUD 副标题显示「快棋 5+3」；低时间 ≤30s 橙呼吸、≤10s 红放大；玩家卡内 `+Ns` 小字。
- `play.debug`：`timeInfo()` / `setClock(redMain, blackMain)` / `setTimeControl(id)`；`hudInfo()` 增量 `clockRedMain/clockBlackMain/clockLow/timeControl/timeControlName/timeMain/timeInc`；`resultInfo()` 增量 `timeControl/timeControlName/clockRed/clockBlack`。
- settings v4：KEY=`settings.v4`，`timeControl` 默认 `standard`，旧档（v1-v3）自动迁移。

### 22.3 段位积分（§19 实际落地）

- progress v3：KEY=`progress.v3`、SCHEMA=3；新增 `levelPoints[11]`（0..300）与 `levelCleared`；旧档（schema<3）赢过即 300/cleared，`unlocked` 保留。
- API：`levelPoints(id)` / `segment(id)` / `segmentInfo(id)` / `levelPointsMap()` / `levelClearedMap()`；`recordMatch` 返回增量 `points:{before,after,gained,segmentBefore,segmentAfter,cleared,clearedNow,nextAt,max}` 与 `levelCleared`；matchHistory 每项 `pts`；exportData 增量 `levelPoints/levelCleared`。
- 得分：`100 × 时间倍率(fast 1.3 / standard 1.0 / long 0.75) × 强度系数`，强度系数 = clamp(1 + (对手 rating - 赛前玩家 rating)/1000, 0.8, 1.2)，至少 1 分、上限 300；负局扣 20 且不低于本段起点（不降段）；和棋不变；**解锁下一阶 = 本局开始前处于 III 段且本局后到达 300**。
- `recordWin(id)`（测试/造档便捷）：直接通关（300/cleared/解锁下一阶），并补一次成就/外观评估（因为强制通关发生在 recordMatch 评估之后）。
- 棋士画像（首次击败）仍按 `wins` 判定，与 `cleared` 区分：unseen masters / markAllSeen / 时间线已改；exportData.clearedLevels 仍为通关列表。
- play：结算卡「棋力…」行右侧显示「段位 X pp/100 · ±分」；通关/升段横幅优先于普通胜场；`debug.pointsInfo()`。
- 选关页（ui-dev）：`levelsInfo()` / `timeControlInfo()` / `setTimeControl(id)` / `timeBarRect(i)` / `segmentBarRect(levelId,k)`（详见 src/scenes/levels.js）。

### 22.4 横屏（§20）本期未实施（顺延）

- 原因：play.js 为竖屏硬编码布局，完整横屏需要对局场景全量布局参数化 + frame.js 布局注入 + 应用方向切换 + 结算弹层适配；工作量独立且需单独验收。
- 决策点 5 已定「先对局」；`layoutFor / BOARD_LANDSCAPE / LAYOUT_LANDSCAPE` 尚未落地，竖屏 360×640 基线保持不变。
- T-08 顺延为下个会话第一任务（见 HANDOFF.md / project/state.json）。

---

## 23. v1.8 增量契约：安卓 APK（玩家正式渠道）+ 存档包/原生桥（向后兼容）

### 23.1 定位

- v1.8 起，**玩家正式渠道 = 安卓 APK**（游戏与资源全部在 App 本地，离线可玩，不依赖局域网服务器/IP）。
- 8080 局域网版保留为**开发预览 + 局域网数据通道**（同 WiFi 时可继续「上传对局数据」）。
- APK 构建/签名规则见 `docs/ANDROID-APK.md`；玩家数据回收见 §23.6。

### 23.2 存档包格式（浏览器与 APK 共用）

```jsonc
{
  "app": "xiangqi-master",
  "format": "xiangqi-pack-v1",      // 固定标识；旧版「对局数据」没有它 → 导入明确拒绝
  "schemaVersion": 3,               // progress SCHEMA（当前 3）
  "exportedAt": "2026-12-05T...Z",
  "build": { "version": "1.8.0", "runtime": "browser" | "android-apk" },
  "feedback": { /* = progress.exportData()：与 LAN POST /api/feedback payload 同构 */ },
  "save": {
    "progress": { /* = progress.exportSave()：progress v3 内部状态 */ },
    "settings": { /* = settings.exportState()：settings v4 */ }
  }
}
```

- 导出入口：棋缘 → 棋力档案 →「导出对局数据」。浏览器下载文件；APK 走原生桥保存/分享。
- 导入入口：仅 APK 显示「导入存档」（`<input type=file>` + WebView 文件选择器），导入成功后整页重载。
- 导入只认 `xiangqi-pack-v1`；进度经 `sanitize` 覆盖，非法返回 `{ok:false,error}`，**不得静默清档**。
- 红线不变：包内只有匿名对局数据与本地存档，无个人信息、无账号标识；导出/分享由玩家主动触发。

### 23.3 app 增量 API（向后兼容）

- `app.nativeBridge()` → `window.XiangqiNative` 或 `null`（浏览器/无头环境 null）。
- `app.buildExportPack()` → §23.2 存档包（version 在 APK 内取 bridge.getVersion()，浏览器为 "web"）。
- `app.importPack(pack)` → `{ ok: true, importedAt } | { ok: false, error }`；成功后需整页重载完成 UI 刷新。

### 23.4 progress / settings 增量 API（向后兼容）

- `progress.exportSave()` → 内部存档纯 JSON（`sanitize(state)` 深拷贝）。
- `progress.importSave(raw)` → `boolean`；`sanitize` 后整体覆盖并 flush（旧档 v1/v2/v3 字段面兼容）。
- `settings.exportState()` → 设置纯 JSON；`settings.importState(raw)` → `boolean`（sanitize 后覆盖，音效静音同步）。
- 两处都不改变既有 KEY（`progress.v3` / `settings.v4`）。

### 23.5 安卓原生桥 `window.XiangqiNative`（APK 侧实现，网页侧检测）

| 方法 | 返回 | 说明 |
| --- | --- | --- |
| `getVersion()` | string | APK versionName（如 `1.8.0`） |
| `saveFile(name, content)` | `ok:<路径>` / `err:<原因>` | 写手机「下载」目录（API29+ MediaStore，RELATIVE_PATH=Download/DSH-Go/弈境/） |
| `shareFile(name, content)` | 同上 | 先保存再拉起系统分享（ACTION_SEND application/json）；失败可降级 saveFile |
| `toast(msg)` | void | 原生 Toast（主线程） |

- WebView 必须实现 `WebChromeClient.onShowFileChooser`，否则「导入存档」的文件选择器无法打开。
- 网页侧 MUST 在无 bridge 时保持现有浏览器行为（Blob 下载 / 局域网上传），不得报错崩溃。

### 23.6 玩家数据回收（无局域网通道时）

```bash
npm run import-player-data -- <file1.json> [file2.json ...]   # 追加进 data/feedback.jsonl
npm run tuning-report                                         # 认真局分阶/难度票/AI 记忆汇总
npm run feedback-report                                       # 玩家看得懂的中文报告
```

- 落盘格式与 LAN 通道一致：`{receivedAt, source:"manual-export", payload:<feedback快照>, build?}`；按 `payload.exportedAt` 去重。
- 也兼容直接导入旧格式 `progress.exportData()` 快照文件（§23.2 `feedback` 部分）。

### 23.7 验收门禁

- `npm test` 全绿（含 `test/pack.test.js` / `test/apk-native.test.js`：存档包往返、导入拒绝、原生桥模式 UI/导出）。
- APK 构建产物必须 `apksigner verify` PASS、`aapt2 dump badging` 的 package/versionName/minSdk/launchable-activity 正确、assets/www 含 index.html 与 src/main.js。
- 真机安装/游玩由用户人工确认（WebView 行为无法在无头环境覆盖），至少确认：启动、对局、导出包、导入存档、离线可玩。
- 更新发布：同签名（`$HOME/.xiangqi-apk/release.keystore`）覆盖安装，玩家存档不丢；更换签名 = 必须卸载重装 = 丢存档，禁止。


## 24. v1.9 增量契约：悔棋修复 + 每步限时倒计时 + 背景音乐（向后兼容）

> 起因：玩家真机试玩反馈 F-20261205-05 / 06 / 07（悔棋点成重开反复出现、缺背景音乐、缺每步最长时限）。
> 本版**下线「悔棋之约」**：§15.4 的「1-3 阶悔棋化为重开」语义作废，以 §24.1 为准；其余为向后兼容增量。

### 24.1 悔棋语义（覆盖 §15.4 的悔棋之约）

- 1-3 阶：`悔棋` **恒为悔棋**——只回退 **一个回合**（玩家自己的一手 + AI 的回应），局面精确回到
  「上一回合自己行棋前」，并重置本步倒计时；连续点悔棋逐回合回退，回到开局后不再回退（不产生负手数/不重开）。
  不再因 `progress.hasHonor()` 变成「重开」，点击不再弹「落子无悔之约」确认框。按钮 label 恒为「悔棋」。
  - **F-20261205-08 根因（v1.9.1）**：旧实现 `while (pos.turn !== 'red' && snapshots.length) snap = snapshots.pop()`
    的循环条件读取已失效的 `pos`（循环内只更新 `snap`），条件恒真 → 连点一次就把快照弹空、整局跳回开局。
    修复为读取最新快照 `snap.pos.turn`，并以「4 手→悔棋→2 手 + FEN 精确」的多回合断言为准。
- 第 4 阶起：`落子无悔` 不变（点击打开说明面板，不改棋局）。
- `settings.honor` 字段、`progress.hasHonor()`、`progress.recordRestart()` / `stats.restarts` **仅保留旧存档/历史统计兼容**，
  不再影响对局；设置面板不再提供「悔棋之约」开关（原行位改为「背景音乐」，见 §24.4）。
- 调试面：`play.debug.undoInfo() -> { available, noUndo, label, confirmType, mode, snapshots }`（替代已删除的 `honorInfo()`）。

### 24.2 每步限时（timeControl.moveLimit）

- `src/config.js` 的 `TIME_CONTROLS` 增 `moveLimit`（秒，唯一来源）：**快棋 20 / 标准 30 / 长考 60**。
- 玩家红方行棋（`mode='idle' && pos.turn='red'`）时倒计时；确认弹层/结算/引导卡/落子无悔说明面板期间暂停；
  AI 落子后、悔棋后、开局重置为完整上限。
- 倒计时 ≤10s / ≤5s 各给一次 toast 提醒；归零 → `finishGame('lose', 'moveTimeout')`。
- 结算原因：`RESULT_REASONS.moveTimeout = { title:'每步超时', text:'每步限时用尽 · 本局判负' }`；
  `review-panel` 原因文案「每步超时」；`recordMatch.reason` 允许 `'moveTimeout'`。
- HUD：玩家卡时钟下方「步 Ns」（≤10s 橙 / ≤5s 红字呼吸）；副标题含「每步 Xs」；
  `hudInfo()` 增 `moveLimit / moveLeft / moveActive`；`timeInfo().control.moveLimit`、`timeInfo().move = { limit, left, active }`。
- 调试/摆拍：`play.debug.moveClockInfo() -> { limit, left, active, warnLevel }`、`play.debug.setMoveClock(seconds)`。

### 24.3 背景音乐 BGM（`src/game/music.js`）

- 零音频资产、程序化合成：五声音阶（宫商角徵羽）16 小节循环 + 古筝式拨弦 + 低音持续音，BPM 76，音量克制（不抢音效）。
- `createChessMusic(game)` 返回：`start / stop / setEnabled(on) / setScene(scene) / setVolume(v) / tick(dt) / debugInfo()`。
- 集成：`createApp` 创建 `app.music`；`app.go(scene)` 同步 `setScene`；`main.js` 在音频解锁后 `start()`；
  页面隐藏时暂停调度（回来重新对齐）；Node/无 AudioContext 全 no-op。
- 尊重 `game.audio.muted`（音效开关仍是总静音）；`debugInfo() -> { enabled, started, running, scene, volume, bar, phraseBars, ctxState, nextBarIn, bpm }`（E2E 用）。

### 24.4 settings v5（向后兼容）

- KEY：`settings.v5`；迁移链 `v5 ← v4 ← v3 ← v2 ← v1`（旧键迁移后清理）。
- 字段：`sound` / **`music`（背景音乐，默认开）** / `aiLearn` / `mood` / `guide` / `motion` / `timeControl`；
  **移除 `honor`**（旧档字段忽略、不报错）。
- UI：棋缘 → 棋力档案 → 设置仍 5 行：AI 复盘成长 / 今日手风 / **背景音乐** / 对局指引 / 对局动效。
- 存档包 `save.settings` 为 settings v5；`app.importPack` 导入后同步 `app.music.setEnabled(settings.music)`。

### 24.5 验收门禁

- `npm test` 全绿（新增 `test/music.test.js` 与 `test/apk-shell.test.js`；更新悔棋/每步限时/settings v5/玩法文案断言）。
- 永久快照：新 `undo-low-level` / `time-move-countdown` / `time-move-low` / `result-move-timeout`；原 `undo-honor-confirm` 下线。
- 浏览器 E2E：1-3 阶悔棋只回退（不弹确认、restarts 不变）、每步倒计时与 `moveTimeout`、背景音乐开关与 running、设置面板 5 行。
- **v1.9.1 回归门禁（F-20261205-08）**：悔棋回归必须摆 **≥2 个回合** 再点击，并断言「4 手 → 悔棋 → 2 手且 FEN
  等于上一回合自己行棋前」；只摆 1 回合的测试不能作为回归证据（buggy 与正确行为在退化场景下重合）。
  修复类提交必须保留「修复前跑红 → 修复后跑绿」的记录（见 docs/EXPERIENCE-ACCEPTANCE.md §2 流程规则）。

---

## 25. v1.9.2 增量契约：时间控制重做（覆盖 §18.1/§18.3/§24.2 的时间规则）

> 起因：v1.9 真机试玩反馈 F-20261206-01「时间控制像用脚填的数值」——总时间池与每步上限两套计时互相打架：
> 1-3 分钟的正常思考被 20/30/60 秒上限压死，总时间池又按「上限−加秒」提前见底。
> 本版按玩家口述重定：总时间照常扣、每步上限只防单步长考、总时间用尽不判负改为每步保底 30 秒。
> 本节未列出的字段/行为沿用 §18/§24。

### 25.1 src/config.js（Lead）

```js
export const TIME_CONTROLS = Object.freeze([
  { id: 'fast',     name: '快棋', short: '快', main: 300,  moveLimit: 60,  openingMoves: 3, openingMoveLimit: 30, floorLimit: 30, pointMult: 1.3 },
  { id: 'standard', name: '标准', short: '标', main: 900,  moveLimit: 120, openingMoves: 3, openingMoveLimit: 30, floorLimit: 30, pointMult: 1.0 },
  { id: 'long',     name: '长考', short: '长', main: 1800, moveLimit: 180, openingMoves: 3, openingMoveLimit: 30, floorLimit: 30, pointMult: 0.75 },
]);
```

- `main` 每方总时间（秒），照常扣除；`moveLimit` 常规每步上限；`openingMoves/openingMoveLimit` 开局前 N 个玩家回合每步 30 秒；
  `floorLimit` 总时间用尽后每步保底。**删除 `inc`（每步加秒）**；`pointMult` 与 `DEFAULT_TIME_CONTROL` 不变。

### 25.2 play.js 计时（Lead）

- clock：`{ main, initial, used }`（无 inc）。只扣行棋方总时间；`main=0` **不再** `finishGame('timeout')`。
- 每步上限（玩家）在 `resetMoveClock()` 按优先级取：
  1) 玩家 `clock.red.main <= 0` → `floorLimit`（保底 30s）；
  2) 玩家已走 `< openingMoves` 步（自己的回合）→ `openingMoveLimit`（30s）；
  3) 否则 → `moveLimit`（60/120/180s）。
  倒计时只在 `mode='idle' && pos.turn='red'` 时走；确认弹层/结算/引导卡/落子无悔说明面板暂停；AI 落子/悔棋/开局重置；
  归零 → `finishGame('lose','moveTimeout')`。
- 总时间用尽：`onPoolEmpty(side)` 标记保底态；红方本步立即获得 `floorLimit` 秒并 toast「总时间用尽 · 每步保底 30 秒」，
  之后每步按 `floorLimit`。AI 同样不判负（其单步搜索 ≤2.9s，保底不构成实际限制）。
- HUD：玩家卡「步 Ns」（保底态「保底 30s」）；AI 卡保底态显示「保底 30s」；低时间告警仅 `main>0` 时生效；
  副标题「快棋 5分 · 每步60s」。
- 悔棋/复盘不返还总时间；重开重置时间池与每步上限。
- `RESULT_REASONS.timeout` 文案保留仅用于旧记录/调试兼容，正常对局不再产生。

### 25.3 调试面（快照/E2E）

- `timeInfo().control = { id, name, main, moveLimit, openingMoves, openingMoveLimit, floorLimit, pointMult }`；
  `timeInfo().red/black = { main, initial, used, floor }`；`timeInfo().move = { limit, left, active, floor }`。
- `hudInfo()`：移除 `timeInc`；新增 `timeMoveLimit / timeOpeningLimit / timeFloorLimit / timeFloor`。
- `setClock()` 后按当前阶段 `resetMoveClock()`；`setTimeControl()` 同样重置；`moveClockInfo()` 增 `floor`。

### 25.4 验收

- 单测：三档参数；开局前 3 步 30s → 第 4 步恢复档位上限；总时间用尽不判负 + 保底 30s；保底单步超时判负；记录 `timeControl`。
- 永久快照：`time-fast/time-standard/time-long` 标题改为「X 分包干 + 开局 30 秒 / 每步 N 分钟」；新增 `time-floor`
  （总时间用尽 + 保底 30s）；`result-timeout` 下线（总时间超时已不存在）。
- 浏览器 E2E：快棋参数、无加秒、总时间用尽进入保底（不结算）→ 保底耗尽触发 `moveTimeout`。

---

## 26. v1.10 增量契约：练习模式（向后兼容）

> 起因（用户 2026-12-08）：「设置里面增加练习模式：打开后允许无限次的悔棋和提示」；设置**默认关闭**，
> 用该开关通关的关卡**不参与任何积分和奖励**，仅仅作为练习使用。

### 26.1 settings v6（Lead，src/game/settings.js）

- 存储键 `settings.v6`，迁移链 v6←v5←v4←v3←v2←v1（旧键迁移后清理，老玩家设置不丢）。
- 新增 `practice`（布尔，**默认 false**；缺失/非法 = 关闭）；`setPractice/togglePractice`；
  `exportState` 含该字段，`importState` 走 sanitize。

### 26.2 对局行为（Lead，src/scenes/play.js）

- `practiceOn()` 读取 `app.settings.practice === true`。
- **悔棋**：练习模式覆盖 §14.2「落子无悔」——`noUndoActive()` 恒 false，任意阶（含 4-10 阶）可悔棋；
  语义不变：一次只回退一个回合，不限制次数，不记录重开。
- **提示**：练习模式不消耗每局 3 次配额，可无限次请求军师点拨；HUD 按钮「提示 ∞」，
  提示行「（不限次数）」，军师面板不显示剩余次数。
- **结算（练习局）**：不调用 `progress.recordMatch`、不写 AI 成长/复盘记忆、不发成就/外观/称号、
  不计棋力与段位积分、不解锁下一阶；`result.practice=true`，结算横幅
  「练习局 · 仅供练习，不计积分与奖励」+ 尾行「练习局 · 不计积分、等级与奖励」。
- HUD 页脚「练习模式 · 悔棋/提示不限次数 · 不计积分奖励」；开局空态卡 3 行练习文案；
  第 4 阶落子无悔引导卡在练习模式下不弹。关闭练习模式后同一代码路径恢复原规则。

### 26.3 设置 UI（Lead，src/scenes/collection.js）

- 棋缘 · 棋力档案设置面板第 6 行「练习模式」（默认关闭；desc 明示不计积分/等级/奖励）。
- 布局：成长时间线由最近 5 条压到 4 条（y=300 h=104），设置面板 y=406 h=170，
  六行开关 y=412..542（步进 26）、label y=423..553；导出/上传按钮保持 y=580 不压。

### 26.4 调试面（快照/E2E）

- `rulesInfo()` 新增 `practice / hintUnlimited`（练习模式不扣 `hintUses`）；
- `settingsInfo()` 新增 `practice` 与 `toggles.practice`；`resultInfo()` 新增 `practice`；
- `undoInfo()` 在练习模式下 `noUndo=false / label='悔棋'`。

### 26.5 验收

- 单测：settings v6 默认关闭/持久化/旧档迁移；第 4 阶练习模式悔棋 + 4 次提示不扣次数；
  练习局胜利后 plays/棋力/段位/解锁/成就/外观/统计全部不变；关闭后照常结算。
- 永久快照：新增 `settings-practice`（设置面板 6 行 + 练习开关开）与 `play-practice`
  （第 4 阶悔棋按钮 + 提示 ∞ + 页脚练习文案）；`collection-profile`/`collection-profile-frame` 重绘（6 行）。
- 浏览器 E2E / 真机：设置开启练习模式 → 第 4 阶可悔棋、提示不限 → 胜利结算显示练习局不计分，
  关闭后恢复计分。

