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
