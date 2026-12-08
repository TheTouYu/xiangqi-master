import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { createHeadlessApp, ROOT } from '../tools/lib/common.mjs';

const INITIAL_FEN = 'rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w - - 0 1';

async function boot() {
  const env = await createHeadlessApp({ dpr: 1 });
  return { ...env, app: env.game.app };
}

test('启动：主菜单场景与渲染', async () => {
  const { game } = await boot();
  assert.equal(game.sceneName, 'menu');
  game.step(1 / 60);
  game.render();
  assert.ok(game.canvas.width > 0);
});

test('导航：菜单 → 选关 → 对局', async () => {
  const { game, app } = await boot();
  app.go('levels');
  assert.equal(game.sceneName, 'levels');
  game.step(1 / 60);
  assert.equal(app.startMatch(2), true);
  assert.equal(game.sceneName, 'play');
  assert.equal(game.scene.debug.status().levelId, 2);
  assert.equal(app.startMatch(10), false); // 默认未解锁
});

test('对局：合法落子/行棋方切换/FEN 变化', async () => {
  const { game, app } = await boot();
  app.startMatch(1);
  const scene = game.scene;
  scene.debug.setAutoAi(false);
  scene.debug.loadFen(INITIAL_FEN);
  assert.equal(scene.debug.playUserMove(64, 67), true); // 炮二平五
  let st = scene.debug.status();
  assert.equal(st.turn, 'black');
  assert.equal(st.moveCount, 1);
  assert.notEqual(st.fen, INITIAL_FEN);
  // 非法着法被拒绝
  assert.equal(scene.debug.playUserMove(0, 8), false);
  assert.equal(scene.debug.playUserMove(1, 20), true); // 马8进7
  st = scene.debug.status();
  assert.equal(st.turn, 'red');
  assert.equal(st.moveCount, 2);
});

test('胜负：将死局面判负', async () => {
  const { game, app } = await boot();
  app.startMatch(3);
  const scene = game.scene;
  scene.debug.setAutoAi(false);
  // 三车绝杀：黑将 e0；红车 e1 将军（d1 车保护），d1 车控 d0，f2 车控 f0/f1
  scene.debug.loadFen('4k4/3RR4/5R3/9/9/9/9/9/9/4K4 b - - 0 1');
  const st = scene.debug.status();
  assert.equal(st.status, 'checkmate');
  assert.equal(st.winner, 'red');
});

test('结算：胜利记录胜场与段位积分，III 段打满才解锁下一阶', async () => {
  const { game, app } = await boot();
  app.progress.reset();
  app.match = { levelId: 3 };
  game.setScene('play');
  const scene = game.scene;
  scene.debug.setAutoAi(false);
  scene.debug.finish('win');
  assert.equal(app.progress.winCount(3), 1);
  assert.equal(app.progress.segment(3), 2, '一胜进入 II 段');
  assert.ok(app.progress.levelPoints(3) > 0);
  assert.equal(app.progress.unlocked, 3, 'III 段未打满不解锁');
  // v1.7-C：再赢两局，III 段打满 300 → 通关并解锁第 4 阶
  app.progress.recordMatch({ levelId: 3, kind: 'win', plies: 20, seconds: 60, timeControl: 'fast' });
  app.progress.recordMatch({ levelId: 3, kind: 'win', plies: 20, seconds: 60, timeControl: 'fast' });
  assert.equal(app.progress.segment(3), 3);
  assert.equal(app.progress.isCleared(3), true);
  assert.equal(app.progress.unlocked, 4);
  assert.equal(app.progress.isUnlocked(5), false);
});

test('回归 F-20261205-08：悔棋只回退一个回合（多回合不得整局跳回开局）', async () => {
  const { game, app } = await boot();
  app.startMatch(2);
  const scene = game.scene;
  scene.debug.setAutoAi(false);
  scene.debug.loadFen(INITIAL_FEN);
  // 第 1 回合（玩家红 + AI 黑）→ 记下「上一回合自己行棋前」的局面
  scene.debug.playUserMove(54, 45);
  scene.debug.playUserMove(0, 9);
  const fenAfterRound1 = scene.debug.status().fen;
  // 第 2 回合
  scene.debug.playUserMove(45, 36);
  scene.debug.playUserMove(1, 18);
  assert.equal(scene.debug.status().moveCount, 4);
  // 点一次悔棋：只回退第 2 回合，回到第 1 回合结束（玩家行棋）局面 —— 不得弹一次回到开局
  scene.undo();
  let st = scene.debug.status();
  assert.equal(st.moveCount, 2, '悔棋只回退一个回合（玩家一手 + AI 回应），不得跳回开局');
  assert.equal(st.turn, 'red');
  assert.equal(st.fen, fenAfterRound1, '悔棋后局面应回到上一回合自己行棋前');
  // 连续悔棋：每次只回退一个回合；到开局后不再回退、不产生负手数
  scene.undo();
  st = scene.debug.status();
  assert.equal(st.moveCount, 0, '第二次悔棋回到开局');
  assert.equal(st.fen, INITIAL_FEN, '第二次悔棋回到初始局面');
  scene.undo();
  st = scene.debug.status();
  assert.equal(st.moveCount, 0, '开局再点悔棋不得重开/负手数');
  assert.equal(st.fen, INITIAL_FEN);
});

test('AI 等级表：10 级、默认解锁只看前 3 级（数据）', async () => {
  const mod = await import('../src/ai/index.js');
  assert.equal(mod.LEVELS.length, 10);
  const names = mod.LEVELS.map((l) => l.name);
  assert.deepEqual(names.slice(0, 3), ['新手', '入门', '业余']);
  assert.equal(names[9], '棋圣');
  for (const level of mod.LEVELS) {
    assert.ok(level.timeMs > 0, level.name + ' timeMs');
    assert.ok(level.depth >= 1, level.name + ' depth');
  }
});

// ---------------- 触摸交互（走真实 taps 命中的 HUD/棋盘坐标） ----------------

function tapAt(game, x, y) {
  game.input.setPointer(x, y, true);
  game.step(1 / 60);
  game.input.setPointer(x, y, false);
  game.step(1 / 60);
}

/** 棋盘交叉点逻辑坐标（与 src/config.js 一致） */
function boardPoint(sq) {
  return { x: 36 + (sq % 9) * 36, y: 104 + Math.floor(sq / 9) * 36 };
}

test('触摸：点选红炮 → 落点 → 棋盘落子', async () => {
  const { game, app } = await boot();
  app.startMatch(1);
  const scene = game.scene;
  scene.debug.setAutoAi(false);
  scene.debug.loadFen(INITIAL_FEN);
  const from = boardPoint(70); // 红炮二路
  tapAt(game, from.x, from.y);
  let st = scene.debug.status();
  assert.equal(st.selected, 70);
  assert.ok(st.targets.includes(67), '应包含炮二平五落点');
  const to = boardPoint(67);
  tapAt(game, to.x, to.y);
  st = scene.debug.status();
  assert.equal(st.moveCount, 1);
  assert.equal(st.turn, 'black');
});

test('触摸：悔棋按钮只回退一个回合，认输按钮二次确认', async () => {
  const { game, app } = await boot();
  app.progress.reset();
  app.startMatch(1);
  const scene = game.scene;
  scene.debug.setAutoAi(false);
  scene.debug.loadFen(INITIAL_FEN);
  scene.debug.playUserMove(54, 45);
  scene.debug.playUserMove(0, 9);
  const fenAfterRound1 = scene.debug.status().fen;
  scene.debug.playUserMove(45, 36);
  scene.debug.playUserMove(1, 18);
  assert.equal(scene.debug.status().moveCount, 4);
  tapAt(game, 57, 566); // 悔棋按钮中心：只回退第 2 回合
  assert.equal(scene.debug.status().moveCount, 2);
  assert.equal(scene.debug.status().turn, 'red');
  assert.equal(scene.debug.status().fen, fenAfterRound1);
  // 认输 → 确认
  tapAt(game, 221, 566); // 认输按钮
  assert.equal(scene.debug.status().mode, 'confirm');
  tapAt(game, 114, 420); // 确认按钮
  const st = scene.debug.status();
  assert.equal(st.mode, 'over');
  assert.equal(st.result.kind, 'lose');
  assert.equal(app.progress.lossCount(1), 1);
});

test('AI 回合：玩家落子后电脑在真实场景中回着', async () => {
  const { game, app } = await boot();
  app.startMatch(1);
  const scene = game.scene;
  scene.debug.loadFen(INITIAL_FEN);
  scene.debug.playUserMove(70, 67);
  assert.equal(scene.debug.status().turn, 'black');
  await new Promise((done) => setTimeout(done, 900));
  for (let i = 0; i < 40; i += 1) game.step(1 / 60);
  const st = scene.debug.status();
  assert.ok(st.moveCount >= 2, '电脑应已回着，当前手数 ' + st.moveCount);
  assert.equal(st.turn, 'red');
});

test('胜利结算：结果弹层按钮可点（返回选关）', async () => {
  const { game, app } = await boot();
  app.progress.reset('all');
  app.match = { levelId: 3 };
  game.setScene('play');
  const scene = game.scene;
  scene.debug.setAutoAi(false);
  scene.debug.loadFen(INITIAL_FEN);
  scene.debug.finish('win');
  for (let i = 0; i < 90; i += 1) game.step(1 / 60);
  const info = scene.debug.resultInfo();
  const levelsBtn = info.buttons.find((b) => b.id === 'levels');
  assert.ok(levelsBtn, '结算应有返回选关按钮');
  tapAt(game, levelsBtn.rect.x + levelsBtn.rect.w / 2, levelsBtn.rect.y + levelsBtn.rect.h / 2);
  assert.equal(game.sceneName, 'levels');
  assert.equal(app.progress.unlocked, 3, 'v1.7-C：III 段未打满不解锁下一阶');
  assert.equal(app.progress.segment(3), 2);
});

test('AI 思考中打开确认框会暂停 AI，继续对局后恢复', async () => {
  const { game, app } = await boot();
  app.startMatch(1);
  const scene = game.scene;
  scene.debug.loadFen(INITIAL_FEN);
  scene.debug.playUserMove(70, 67); // 红走，电脑开始思考
  await new Promise((done) => setTimeout(done, 60));
  assert.equal(scene.debug.status().mode, 'thinking');
  tapAt(game, 221, 566); // 认输按钮（同时触发确认并在思考中暂停 AI）
  assert.equal(scene.debug.status().mode, 'confirm');
  await new Promise((done) => setTimeout(done, 900));
  for (let i = 0; i < 30; i += 1) game.step(1 / 60);
  assert.equal(scene.debug.status().moveCount, 1, '确认框打开期间电脑不应落子');
  tapAt(game, 246, 420); // 继续对局
  assert.equal(scene.debug.status().mode, 'thinking');
  await new Promise((done) => setTimeout(done, 900));
  for (let i = 0; i < 40; i += 1) game.step(1 / 60);
  const st = scene.debug.status();
  assert.ok(st.moveCount >= 2, '继续对局后电脑应恢复思考并落子');
  assert.equal(st.turn, 'red');
});

// ===========================================================================
// v1.1「弈境·棋缘」：存档 v2 / 称号 / 成就 / 棋力 / 收藏 / 结算仪式 / 棋缘页
// ===========================================================================

import { createProgress } from '../src/game/progress.js';
import { createSettings } from '../src/game/settings.js';
import {
  BOARDS, PIECES, FRAMES, EFFECTS, COSMETIC_TYPES, TITLES, ACHIEVEMENTS, titleFor,
  evaluateAchievements, evaluateCosmetics, nextCosmetic, conditionProgress,
} from '../src/game/cosmetics.js';
import {
  defaultPlayer, applyResult, playerLabel, recommendLevel, opponentRating, OPPONENT_RATINGS,
} from '../src/game/player-model.js';

function fakeSaveGame(initial) {
  const map = new Map();
  for (const [key, value] of Object.entries(initial || {})) map.set(key, JSON.stringify(value));
  return {
    save: {
      get(key, fallback = null) {
        if (!map.has(key)) return fallback;
        try { return JSON.parse(map.get(key)); } catch (err) { return fallback; }
      },
      set(key, value) { map.set(key, JSON.stringify(value)); return true; },
      delete(key) { map.delete(key); return true; },
      _map: map,
    },
  };
}

test('progress v3：v1 旧档迁移（赢过即通关 300），保留解锁/胜负/最佳手数并写回 v3', () => {
  const game = fakeSaveGame({
    'progress.v1': { unlocked: 5, wins: { 1: 2, 2: 1 }, losses: { 3: 1 }, bestMoves: { 1: 20 }, plays: 4 },
  });
  const progress = createProgress(game);
  assert.equal(progress.unlocked, 5);
  assert.equal(progress.winCount(1), 2);
  assert.equal(progress.lossCount(3), 1);
  assert.equal(progress.bestMoves(1), 20);
  assert.equal(progress.clearedCount(), 2);
  assert.equal(progress.levelPoints(1), 300, '旧档赢过即视为 III 段打满');
  assert.equal(progress.segment(1), 3);
  assert.equal(progress.isCleared(1), true);
  assert.equal(progress.isCleared(3), false, '只输过不算通关');
  assert.equal(progress.title.name, '汉界棋士');
  assert.ok(game.save.get('progress.v3'), '迁移后应写回 progress.v3');
  assert.equal(game.save.get('progress.v1'), null, '旧档应被删除');
});

test('progress v3：recordMatch 驱动段位积分/成就/棋力/每日首胜，通关才晋升称号', () => {
  const game = fakeSaveGame();
  const progress = createProgress(game);
  progress.reset('all');
  const first = progress.recordMatch({ levelId: 3, kind: 'win', reason: 'checkmate', plies: 18, seconds: 80, undo: 0, hint: 0, day: '2026-12-01' });
  assert.equal(first.unlockNew, false, 'III 段未打满不解锁');
  assert.equal(first.unlockedLevel, null);
  assert.equal(first.points.segmentBefore, 1);
  assert.equal(first.points.segmentAfter, 2);
  assert.ok(first.points.gained > 0);
  assert.equal(first.titleUp, null, '未通关不晋升称号');
  assert.equal(first.dailyFirstWin, true);
  assert.ok(first.achievements.some((a) => a.id === 'first_win'));
  assert.ok(first.achievements.some((a) => a.id === 'quick_mate'));
  assert.ok(first.ratingDelta > 0, '赢棋棋力应上涨');
  assert.equal(progress.player.games, 1);
  // 同一天再赢：不算每日首胜
  const second = progress.recordMatch({ levelId: 4, kind: 'win', plies: 40, seconds: 90, day: '2026-12-01' });
  assert.equal(second.dailyFirstWin, false);
  assert.equal(progress.stats.winStreak, 2);
  // 次日首胜：连续天数 +1
  const third = progress.recordMatch({ levelId: 4, kind: 'win', plies: 42, seconds: 95, day: '2026-12-02' });
  assert.equal(third.dailyFirstWin, true);
  assert.equal(progress.stats.daily.streak, 2);
  // 通关 1 阶后称号晋升
  const clear1 = progress.recordWin(1);
  assert.ok(clear1 && clear1.kind === 'win');
  assert.equal(progress.isCleared(1), true);
});

test('progress v2：无提示/无悔棋/第 5 阶全清 与 棋士复盘成就联动', () => {
  const game = fakeSaveGame();
  const progress = createProgress(game);
  progress.reset('all');
  // 先写入一次棋士复盘记忆，再结算，first_review 应解锁
  progress.setAiMemory(6, { reviews: 1, lines: [], badMoves: [], motif: { key: 'mabao', label: '马后炮' } });
  assert.equal(progress.aiMemory(6).reviews, 1);
  assert.equal(progress.totalAiReviews(), 1);
  const res = progress.recordMatch({ levelId: 5, kind: 'win', plies: 44, seconds: 120, undo: 0, hint: 0, day: '2026-12-03' });
  const ids = res.achievements.map((a) => a.id);
  assert.ok(ids.includes('clean5'), '应解锁一子定乾坤: ' + ids.join(','));
  assert.ok(ids.includes('first_review'), '应解锁他学了一手: ' + ids.join(','));
  assert.equal(progress.stats.clean5, true);
  assert.equal(progress.stats.noHintWins, 1);
  assert.equal(progress.stats.noUndoWins, 1);
});

test('progress v2：收藏解锁与装备只允许已拥有项', () => {
  const game = fakeSaveGame();
  const progress = createProgress(game);
  progress.reset('all');
  assert.equal(progress.cosmetics.equipped.board, 'board.wood');
  assert.equal(progress.cosmetics.equipped.pieces, 'piece.ivory');
  assert.equal(progress.equipCosmetic('board.ink'), false, '未解锁不能装备');
  // v1.5-B 条件曲线：通关 3 阶才解锁水墨宣纸（board.ink）；v1.7-C 用 recordWin 造「已通关」
  progress.recordWin(1);
  progress.recordWin(2);
  assert.ok(!progress.cosmetics.owned.includes('board.ink'), '通关 2 阶不应再解锁水墨宣纸（条件为 3 阶）');
  progress.recordWin(3);
  assert.ok(progress.cosmetics.owned.includes('board.ink'));
  assert.equal(progress.equipCosmetic('board.ink'), true);
  assert.equal(progress.cosmetics.equipped.board, 'board.ink');
  const list = progress.cosmeticList('board');
  assert.equal(list.length, BOARDS.length);
  assert.ok(list.find((c) => c.id === 'board.ink').equipped);
});

test('progress v2：难度反馈与对局历史', () => {
  const game = fakeSaveGame();
  const progress = createProgress(game);
  progress.reset('all');
  progress.recordMatch({ levelId: 2, kind: 'lose', plies: 30, seconds: 70, day: '2026-12-01' });
  const stats = progress.recordFeedback('tooHard');
  assert.equal(stats.tooHard, 1);
  assert.equal(progress.matchHistory.length, 1);
  assert.equal(progress.matchHistory[0].fb, 'tooHard');
  assert.equal(progress.recordFeedback('nonsense'), null);
});

test('player-model：胜强敌涨分、标签与推荐阶确定性', () => {
  const start = defaultPlayer();
  assert.equal(start.rating, 1200);
  const win = applyResult(start, { opponentRating: 1800, score: 1 });
  assert.ok(win.delta > 10, '赢强敌应涨分，实际 ' + win.delta);
  const lose = applyResult(start, { opponentRating: 1260, score: 0 });
  assert.ok(lose.delta < 0);
  assert.equal(playerLabel(1200), '弈林新客');
  assert.equal(playerLabel(2200), '弈林宗师');
  assert.equal(recommendLevel(1200), 1);
  assert.ok(recommendLevel(2400) >= 9);
  assert.equal(OPPONENT_RATINGS.length, 10);
  assert.equal(opponentRating(1), OPPONENT_RATINGS[0]);
});

test('cosmetics：称号随通关阶数晋升，成就条件确定性', () => {
  assert.equal(titleFor(0).name, '初入弈境');
  assert.equal(titleFor(1).name, '楚河新客');
  assert.equal(titleFor(6).name, '弈林宗师');
  assert.equal(titleFor(10).name, '十阶棋圣');
  assert.equal(TITLES.length, 6);
  assert.equal(ACHIEVEMENTS.length, 20);
  assert.equal(BOARDS.length, 8);
  assert.equal(PIECES.length, 8);
  assert.equal(FRAMES.length, 6);
  assert.equal(EFFECTS.length, 4, 'v1.5-B 新增 4 个特效皮肤（含默认闪击）');
  assert.deepEqual(COSMETIC_TYPES, ['board', 'pieces', 'frame', 'effect']);
  const snap = {
    winsTotal: 1, plays: 1, clearedCount: 1, maxWinStreak: 1, noHintWins: 1,
    noUndoWins: 0, quickMateWins: 0, clean5: false, aiReviews: 0,
    achievements: {}, winsByLevel: { 1: 1 }, dailyStreak: 1, dailyFirstWin: true,
  };
  const unlocked = evaluateAchievements(snap).map((a) => a.id);
  assert.deepEqual(unlocked.sort(), ['daily1', 'first_win', 'no_hint'].sort());
  const owned = ['board.wood', 'piece.ivory', 'frame.simple', 'fx.flash'];
  const cosmetics = evaluateCosmetics(Object.assign({}, snap, { clearedCount: 3 }), owned).map((c) => c.id);
  assert.ok(cosmetics.includes('board.ink'), '通关 3 阶应解锁水墨宣纸');
  const already = evaluateCosmetics(Object.assign({}, snap, { clearedCount: 3 }), owned.concat('board.ink')).map((c) => c.id);
  assert.ok(!already.includes('board.ink'), '已拥有的外观不应重复解锁');
  // v1.5-B：默认单局最多解锁 1 件（按稀有度升序）；opts.max 仅供造档/测试放宽
  const many = Object.assign({}, snap, {
    clearedCount: 10, winsTotal: 30, maxWinStreak: 6, cleanWins: 3,
    capturesTotal: 30, matesTotal: 5, checkComebackWins: 1,
    achievements: { clean5: 1, streak5: 1 },
  });
  assert.equal(evaluateCosmetics(many, owned).length, 1, '默认单局只解锁 1 件外观');
  assert.ok(evaluateCosmetics(many, owned, { max: 99 }).length > 1, 'opts.max 可放宽（测试/造档）');
  // nextCosmetic：未拥有中稀有度最低的一项 + 进度
  const next = nextCosmetic(Object.assign({}, snap, { clearedCount: 2 }), owned);
  assert.equal(next.id, 'board.ink');
  assert.equal(next.have, 2);
  assert.equal(next.need, 3);
  assert.equal(next.ratio, 2 / 3);
  assert.equal(conditionProgress({ type: 'wins', count: 5 }, { winsTotal: 5 }).ratio, 1);
  assert.equal(conditionProgress({ type: 'default' }, snap), null);
});

test('settings v6：音效/背景音乐/AI 复盘成长/今日手风/对局指引/对局动效/练习模式开关持久化', () => {
  const game = fakeSaveGame();
  const settings = createSettings(game);
  assert.equal(settings.sound, true);
  assert.equal(settings.music, true, 'v1.9 背景音乐默认开启');
  assert.equal(settings.aiLearn, true);
  assert.equal(settings.mood, true);
  assert.equal(settings.guide, true);
  assert.equal(settings.motion, true);
  assert.equal(settings.practice, false, 'v1.10 练习模式默认关闭');
  assert.equal(settings.toggleMusic(), false);
  assert.equal(settings.toggleAiLearn(), false);
  assert.equal(settings.toggleMood(), false);
  assert.equal(settings.toggleGuide(), false);
  assert.equal(settings.toggleMotion(), false);
  assert.equal(settings.togglePractice(), true, '练习模式可开启');
  const again = createSettings(game);
  assert.equal(again.music, false);
  assert.equal(again.aiLearn, false);
  assert.equal(again.mood, false);
  assert.equal(again.guide, false);
  assert.equal(again.motion, false);
  assert.equal(again.practice, true, '练习模式应持久化');
  assert.equal(again.togglePractice(), false);
});

test('settings v6：v2 旧档迁移，新开关默认开启 + 时间档默认标准 + 练习模式默认关闭', () => {
  const game = fakeSaveGame({ 'settings.v2': { sound: false, aiLearn: false, mood: false } });
  const settings = createSettings(game);
  assert.equal(settings.sound, false);
  assert.equal(settings.music, true, 'v1.9 背景音乐默认开启');
  assert.equal(settings.aiLearn, false);
  assert.equal(settings.mood, false);
  assert.equal(settings.guide, true);
  assert.equal(settings.motion, true, 'v1.5-B 对局动效默认开启');
  assert.equal(settings.timeControl, 'standard', 'v1.7-B 时间档默认标准');
  assert.equal(settings.practice, false, 'v1.10 练习模式默认关闭');
  assert.ok(game.save.get('settings.v6') != null, '迁移后应写入 v6');
  assert.equal(settings.setTimeControl('fast'), 'fast');
  assert.equal(createSettings(game).timeControl, 'fast', '时间档应持久化');
  assert.equal(settings.setTimeControl('bogus'), 'standard', '非法档回退标准');
});

test('结算仪式：胜利后 debug.resultInfo 暴露成就/按钮/难度票，反馈可点', async () => {
  const { game, app } = await boot();
  app.progress.reset('all');
  app.match = { levelId: 3 };
  game.setScene('play');
  const scene = game.scene;
  scene.debug.setAutoAi(false);
  scene.debug.loadFen(INITIAL_FEN);
  scene.debug.finish('win');
  for (let i = 0; i < 100; i += 1) game.step(1 / 60);
  const info = scene.debug.resultInfo();
  assert.equal(info.kind, 'win');
  assert.ok(info.buttons.length >= 2);
  assert.equal(info.feedbackChips.length, 3);
  assert.ok(info.achievements.length >= 1, '胜利应解锁成就');
  assert.equal(info.unlockedLevel, null, 'v1.7-C：III 段未满不解锁');
  assert.equal(app.progress.segment(3), 2);
  assert.ok(info.ratingDelta > 0);
  const chip = info.feedbackChips.find((c) => c.id === 'justRight');
  tapAt(game, chip.rect.x + chip.rect.w / 2, chip.rect.y + chip.rect.h / 2);
  assert.equal(scene.debug.resultInfo().feedback, 'justRight');
  assert.equal(app.progress.feedbackStats.justRight, 1);
});

test('棋缘场景：可进入、可渲染、debug.setTab 可切换', async () => {
  const { game, app } = await boot();
  app.go('collection');
  assert.equal(game.sceneName, 'collection');
  game.step(1 / 60);
  game.render();
  for (const tab of ['profile', 'skins', 'grove', 'honor']) {
    game.scene.debug.setTab(tab);
    for (let i = 0; i < 3; i += 1) { game.step(1 / 60); game.render(); }
  }
  assert.ok(game.canvas.width > 0);
});
test('aiProfile：棋阶身份/今日手风/硬评分带/成长字段', async () => {
  const { game, app } = await boot();
  for (const id of [1, 4, 7, 10]) {
    const p = app.aiProfile(id);
    assert.ok(p && p.master, '第 ' + id + ' 阶应有道号');
    assert.ok(p.styleLabel && p.motto);
    assert.ok(p.rating >= p.band[0] && p.rating <= p.band[1], 'rating 应在硬评分带内');
    assert.ok(Number.isFinite(p.params.timeMs) && p.params.timeMs > 0);
    assert.ok(Number.isFinite(p.params.depth) && p.params.depth >= 1);
    assert.ok(['good', 'normal', 'low'].includes(p.mood.key));
    assert.ok(typeof p.mood.label === 'string' && p.mood.label.length > 0);
  }
  const p7 = app.aiProfile(7);
  assert.ok(p7.guard.nextBandMin > p7.band[1], '第 7 阶成长上限必须低于第 8 阶下界');
  const p10 = app.aiProfile(10);
  assert.equal(p10.guard.nextBandMin, null);
});

test('levels 身份与 player-model 对手分保持同步', async () => {
  const ai = await import('../src/ai/index.js');
  ai.LEVELS.forEach((level, i) => {
    assert.ok(level.master && level.styleLabel, '第 ' + level.id + ' 阶缺少棋士身份');
    assert.equal(OPPONENT_RATINGS[i], level.rating, '第 ' + level.id + ' 阶对手分应与 levels.rating 同步');
    if (level.id <= 3) assert.equal(level.learn, null, 'L1-L3 不成长');
    else assert.ok(level.learn && level.learn.cap > 0, 'L4+ 应有成长配置');
  });
  for (let i = 0; i < ai.LEVELS.length - 1; i += 1) {
    assert.ok(ai.LEVELS[i].band[1] < ai.LEVELS[i + 1].band[0], '相邻阶评分带不得重叠');
  }
});

test('结算复盘：真实将死局面触发棋士记忆与复盘卡片', async () => {
  const { game, app } = await boot();
  app.progress.reset('all');
  app.match = { levelId: 5 };
  game.setScene('play');
  const scene = game.scene;
  scene.debug.setAutoAi(false);
  scene.debug.setAnimating(false);
  scene.debug.loadFen('4k4/3RR4/5R3/9/9/9/9/9/9/4K4 b - - 0 1');
  scene.debug.finish('win', true);
  for (let i = 0; i < 100; i += 1) game.step(1 / 60);
  const info = scene.debug.resultInfo();
  assert.ok(info.review, '第 5 阶胜利应产生复盘摘要');
  assert.ok(info.review.reviews >= 1);
  assert.ok(info.review.motif && info.review.motif.label, '应识别杀型');
  const memory = app.progress.aiMemory(5);
  assert.ok(memory && memory.reviews >= 1, '复盘记忆应落盘');
  const profile = app.aiProfile(5);
  assert.equal(profile.growth.reviews, memory.reviews);
  // 关闭 AI 成长后不再学习
  app.settings.setAiLearn(false);
  app.progress.reset('all');
  app.match = { levelId: 5 };
  game.setScene('play');
  const scene2 = game.scene;
  scene2.debug.setAutoAi(false);
  scene2.debug.loadFen('4k4/3RR4/5R3/9/9/9/9/9/9/4K4 b - - 0 1');
  scene2.debug.finish('win', true);
  for (let i = 0; i < 40; i += 1) game.step(1 / 60);
  assert.equal(app.progress.aiMemory(5), null, '关闭成长后不应写入棋士记忆');
  app.settings.setAiLearn(true);
});


// ===========================================================================
// v1.2「让收获被看见」：本局收获弹层 / 一键装备 / 未读 / 悔棋之约
// ===========================================================================

const MATE_FEN = '4k4/3RR4/5R3/9/9/9/9/9/9/4K4 b - - 0 1';

test('v1.2 收获弹层：胜利后自动弹出，可一键装备并清除未读', async () => {
  const { game, app } = await boot();
  app.progress.reset('all');
  // v1.7-C：先用 recordWin 造「已通关 1、2 阶」；本局第 3 阶首胜 + 三连胜 → 解锁 piece.ebony
  app.progress.recordWin(1);
  app.progress.recordWin(2);
  app.progress.markAllSeen(); // 前置两局的未读已看过；本测试只验证「本局收获看过即清空」
  app.match = { levelId: 3 };
  game.setScene('play');
  const scene = game.scene;
  scene.debug.setAutoAi(false);
  scene.debug.setAnimating(false);
  scene.debug.loadFen(MATE_FEN);
  scene.debug.finish('win', true);
  for (let i = 0; i < 160; i += 1) game.step(1 / 60); // 2.66s > 2.2s 自动弹出
  const info = scene.debug.resultInfo();
  assert.ok(info.rewards.length >= 2, '首胜应有外观/画像/成就等收获');
  const ri = scene.debug.rewardInfo();
  assert.equal(ri.open, true, '结算后应自动弹出「本局收获」');
  const cosmetic = ri.items.find((it) => it.type === 'cosmetic');
  assert.ok(cosmetic, '本局三连胜应解锁第一件外观（乌木棋子）');
  assert.equal(cosmetic.id, 'piece.ebony', '单局按稀有度只解锁 1 件');
  const master = ri.items.find((it) => it.type === 'master');
  assert.ok(master, '首次击败该阶应解锁棋士画像');
  assert.ok(ri.items.some((it) => it.type === 'achievement'), '应展示新成就');
  assert.equal(scene.debug.equipReward(cosmetic.id), true, '一键装备应成功');
  assert.equal(app.progress.cosmetics.equipped.pieces, cosmetic.id);
  assert.equal(scene.debug.rewardInfo().preview.id, cosmetic.id, '装备后应显示皮肤预览');
  scene.debug.closeRewards();
  assert.equal(scene.debug.rewardInfo().open, false);
  assert.equal(scene.debug.resultInfo().rewardsOpen, false);
  assert.equal(app.progress.unseen.total, 0, '看过后未读清空');
  // 关闭后还能重新打开（结算横幅）
  assert.equal(scene.debug.openRewards(), true);
  scene.debug.closeRewards();
});

test('v1.9 悔棋修复：1-3 阶点悔棋只回退一手（即使已达成一子定乾坤，也不再变重开）', async () => {
  const { game, app } = await boot();
  app.progress.reset('all');
  // 先造出 clean5 成就（一子定乾坤）——旧版会因此把低阶「悔棋」变成「重开」，是玩家反复反馈的缺陷
  const clean = app.progress.recordMatch({ levelId: 5, kind: 'win', plies: 44, seconds: 120, undo: 0, hint: 0, day: '2026-12-03' });
  assert.ok(clean.achievements.some((a) => a.id === 'clean5'));
  assert.equal(app.progress.hasHonor(), true);
  app.match = { levelId: 3 };
  game.setScene('play');
  const scene = game.scene;
  scene.debug.setAutoAi(false);
  scene.debug.setGuideSeen(true);
  scene.debug.loadFen(INITIAL_FEN);
  const undoLabel = scene.debug.undoInfo().label;
  assert.equal(undoLabel, '悔棋', '1-3 阶按钮必须还是「悔棋」');
  scene.debug.playUserMove(54, 45);
  scene.debug.playUserMove(0, 9); // 第 1 回合
  const fenAfterRound1 = scene.debug.status().fen;
  scene.debug.playUserMove(45, 36);
  scene.debug.playUserMove(1, 18); // 第 2 回合
  assert.equal(scene.debug.status().moveCount, 4);
  const restartsBefore = app.progress.stats.restarts;
  tapAt(game, 57, 566); // 点「悔棋」
  const undo = scene.debug.undoInfo();
  assert.equal(undo.confirmType, null, '不得弹重开确认');
  assert.equal(undo.label, '悔棋');
  const st = scene.debug.status();
  assert.equal(st.moveCount, 2, '悔棋只回退一个回合，不得回到开局');
  assert.equal(st.fen, fenAfterRound1);
  assert.equal(st.turn, 'red', '悔棋后轮到红方');
  assert.equal(app.progress.stats.restarts, restartsBefore, '悔棋不应记录重开');
});

test('v1.9 悔棋：第 4 阶起仍是「落子无悔」（点击只打开说明面板，不改棋局）', async () => {
  const { game, app } = await boot();
  app.progress.reset('all');
  app.match = { levelId: 4 };
  game.setScene('play');
  const scene = game.scene;
  scene.debug.setAutoAi(false);
  scene.debug.setGuideSeen(true);
  scene.debug.loadFen(INITIAL_FEN);
  scene.debug.playUserMove(70, 67);
  assert.equal(scene.debug.undoInfo().label, '落子无悔');
  tapAt(game, 57, 566);
  assert.equal(scene.debug.rulesInfo().noUndo, true);
  assert.equal(scene.debug.status().moveCount, 1, '落子无悔不得悔棋');
});

test('v1.9.2 每步上限：标准档开局每步 30 秒，倒计时用尽 → 每步超时判负', async () => {
  const { game, app } = await boot();
  app.progress.reset('all');
  app.settings.setTimeControl('standard');
  app.match = { levelId: 3 };
  game.setScene('play');
  const scene = game.scene;
  scene.debug.setAutoAi(false);
  scene.debug.loadFen(INITIAL_FEN);
  const clock0 = scene.debug.moveClockInfo();
  assert.equal(clock0.limit, 30, '标准档开局每步 30 秒');
  assert.equal(clock0.left, 30);
  assert.equal(clock0.active, true, '红方行棋时倒计时生效');
  scene.debug.setMoveClock(0.05);
  for (let i = 0; i < 10; i += 1) game.step(1 / 60);
  const info = scene.debug.resultInfo();
  assert.equal(info.kind, 'lose', '每步超时判负');
  assert.equal(info.reason, 'moveTimeout');
  assert.equal(info.reasonTitle, '每步超时');
  assert.equal(info.reasonText, '每步限时用尽 · 本局判负');
});

test('v1.9.2 每步倒计时：AI 落子后重置为完整上限（开局 30 秒），悔棋后也重置', async () => {
  const { game, app } = await boot();
  app.progress.reset('all');
  app.settings.setTimeControl('fast');
  app.match = { levelId: 3 };
  game.setScene('play');
  const scene = game.scene;
  scene.debug.setAutoAi(false);
  scene.debug.setGuideSeen(true);
  scene.debug.loadFen(INITIAL_FEN);
  scene.debug.setMoveClock(3.5);
  assert.ok(scene.debug.moveClockInfo().left <= 3.5, '倒计时可被压低');
  scene.debug.playUserMove(70, 67); // 红走完 → 黑方，倒计时暂停
  assert.equal(scene.debug.moveClockInfo().active, false, '黑方行棋时不扣玩家每步倒计时');
  scene.debug.playUserMove(7, 24); // 黑走完 → 红方新的一步（仍在开局 3 步内），重置为 30 秒
  const afterAi = scene.debug.moveClockInfo();
  assert.equal(afterAi.limit, 30, '快棋开局每步 30 秒');
  assert.equal(afterAi.left, 30, 'AI 落子后重置为完整上限');
  scene.debug.setMoveClock(7);
  tapAt(game, 57, 566); // 悔棋：回退到红方行棋并重置倒计时
  assert.equal(scene.debug.status().moveCount, 0);
  const undoLef = scene.debug.moveClockInfo().left;
  assert.ok(undoLef > 29.9 && undoLef <= 30, '悔棋后每步倒计时重置为 30 秒：' + undoLef);
});

test('v1.2 progress：未读/标记已读/时间线/导出/重开记录', () => {
  const game = fakeSaveGame();
  const progress = createProgress(game);
  progress.reset('all');
  assert.equal(progress.unseen.total, 0, '默认外观不算未读');
  // v1.7-C：先用 recordWin 造两个已通关阶，再记录第 3 阶首胜
  progress.recordWin(1);
  progress.recordWin(2);
  const rec = progress.recordMatch({ levelId: 3, kind: 'win', plies: 18, seconds: 80, undo: 0, hint: 0, day: '2026-12-02' });
  assert.equal(rec.firstClear, true);
  assert.equal(rec.masters.length, 1);
  const u = progress.unseen;
  assert.ok(u.achievements.length >= 1);
  assert.ok(u.cosmetics.length >= 1);
  assert.ok(u.masters.length >= 1, '三个关卡首胜各解锁棋士画像，未读数应 >=1');
  assert.equal(u.total, u.achievements.length + u.cosmetics.length + u.masters.length);
  const before = progress.unseen.cosmetics.length;
  progress.markSeen('cosmetic', u.cosmetics[0].id);
  assert.equal(progress.unseen.cosmetics.length, before - 1);
  assert.equal(progress.markSeen('master', u.masters[0].levelId), progress.unseen.total);
  progress.markAllSeen();
  assert.equal(progress.unseen.total, 0);
  const timeline = progress.timeline(8);
  assert.ok(timeline.length > 0);
  assert.ok(timeline.some((item) => item.kind === 'achievement'));
  // v1.5-B：前置两局会带来更多解锁条目（画像/成就/外观），用更大窗口验证对局时间线仍可见
  assert.ok(progress.timeline(30).some((item) => item.kind === 'match'));
  const recent = progress.recentMatches(5);
  assert.equal(recent[0].l, 3);
  const restartsBefore = progress.stats.restarts;
  progress.recordRestart(3);
  assert.equal(progress.stats.restarts, restartsBefore + 1);
  assert.ok(!progress.recentMatches(5).some((m) => m.reason === 'restart'), '重开不算对局');
  assert.ok(!progress.timeline(10).some((m) => m.kind === 'match' && m.result === 'restart'));
  const exported = progress.exportData();
  assert.ok(exported.matchHistory.length >= 1);
  assert.ok(Array.isArray(exported.achievements));
  assert.ok(exported.aiMemory);
  const second = progress.recordMatch({ levelId: 3, kind: 'win', plies: 20, seconds: 80, undo: 0, hint: 0, day: '2026-12-02' });
  assert.equal(second.firstClear, false, '第二次通关不再解锁画像');
  assert.equal(second.masters.length, 0);
});


// ===========================================================================
// v1.3「棋士成长可视化」：app.growthView / app.growthOverview 集成（契约 §13）
// ===========================================================================

test('v1.3 growthView：app 集成成长视图（新手期/记忆驱动/关闭态）与总览', async () => {
  const { game, app } = await boot();
  app.progress.reset('all');
  // L1-L3 新手期：不施压、无成长
  const l1 = app.growthView(1);
  assert.ok(l1 && !l1.learnable && l1.growth.reviews === 0);
  assert.equal(l1.growth.stage.key, 'rookie');
  // L6 写入复盘记忆 + 记录一胜：应产生成长偏移、杀型与阶段
  app.progress.setAiMemory(6, {
    reviews: 3,
    lines: [{ key: 'line-x', opening: [{ from: 70, to: 67 }], motif: { key: 'mengong', label: '闷宫' }, ply: 40, ts: 1, lastMove: null }],
    badMoves: [],
    motif: { key: 'mengong', label: '闷宫' },
    lastActive: 1,
  });
  app.progress.recordMatch({ levelId: 6, kind: 'win', plies: 42, seconds: 120, undo: 0, hint: 0, day: '2026-12-03' });
  app.progress.recordWin(6); // v1.7-C：造「已通关第 6 阶」（cleared 标记）
  const l6 = app.growthView(6);
  assert.equal(l6.learnable, true);
  assert.equal(l6.growth.reviews, 3);
  assert.ok(l6.growth.ratingOffset > 0);
  assert.equal(l6.growth.motif.label, '闷宫');
  assert.ok(l6.record.wins >= 1 && l6.record.cleared === true);
  assert.ok(l6.rating.current < l6.rating.nextBandMin, '第 6 阶成长上限低于第 7 阶下界');
  // 关闭 AI 成长：进入 off 态、评级回到基准
  app.settings.setAiLearn(false);
  const off = app.growthView(6);
  assert.equal(off.enabled, false);
  assert.equal(off.growth.stage.key, 'off');
  assert.equal(off.rating.current, off.rating.base);
  app.settings.setAiLearn(true);
  // 总览：聚合复盘次数与杀型
  const overview = app.growthOverview();
  assert.ok(overview && overview.totalReviews >= 3);
  assert.equal(overview.masters, 7, 'L4-L10 共 7 位可成长棋士');
  assert.ok(overview.headline.includes('复盘'));
  // 未知阶兜底
  assert.equal(app.growthView(99).levelId, 1);
});


test('v1.3 数据通道：app.uploadFeedback 向 /api/feedback 上传匿名快照（stub fetch）', async () => {
  const { game, app } = await boot();
  app.progress.reset('all');
  app.progress.recordMatch({ levelId: 3, kind: 'win', plies: 20, seconds: 90, undo: 0, hint: 0, day: '2026-12-03' });
  const calls = [];
  const savedFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    calls.push({ url: String(url), options });
    return { ok: true, status: 200, json: async () => ({ ok: true, count: 1 }) };
  };
  try {
    const res = await app.uploadFeedback();
    assert.equal(res.ok, true);
    assert.equal(res.count, 1);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, '/api/feedback');
    assert.equal(calls[0].options.method, 'POST');
    const body = JSON.parse(calls[0].options.body);
    assert.equal(body.app, 'xiangqi-master');
    assert.ok(Number.isFinite(Number(body.schemaVersion)));
    assert.ok(Array.isArray(body.matchHistory) && body.matchHistory.length >= 1);
    assert.ok(typeof body.exportedAt === 'string');
    assert.ok(body.aiMemory && typeof body.aiMemory === 'object');
    // 服务端失败时不抛异常，返回 ok:false
    globalThis.fetch = async () => ({ ok: false, status: 500, json: async () => ({}) });
    const bad = await app.uploadFeedback();
    assert.equal(bad.ok, false);
    assert.equal(bad.status, 500);
  } finally {
    globalThis.fetch = savedFetch;
  }
});


test('v1.3 换低一阶建议：同阶连败 >=2 的输局在结算面板给出建议（只建议不改解锁）', async () => {
  const { game, app } = await boot();
  app.progress.reset('all');
  // 制造第 8 阶连败（并解锁到 8 以便进入对局）
  for (let id = 1; id <= 9; id += 1) app.progress.recordWin(id);
  app.progress.recordMatch({ levelId: 8, kind: 'lose', plies: 50, seconds: 300, undo: 0, hint: 0, day: '2026-12-03' });
  app.progress.recordMatch({ levelId: 8, kind: 'lose', plies: 52, seconds: 310, undo: 0, hint: 0, day: '2026-12-03' });
  const unlockedBefore = app.progress.unlocked;
  app.match = { levelId: 8 };
  game.setScene('play');
  const scene = game.scene;
  scene.debug.setAutoAi(false);
  scene.debug.finish('lose');
  for (let i = 0; i < 30; i += 1) game.step(1 / 60);
  const info = scene.debug.resultInfo();
  assert.equal(info.kind, 'lose');
  assert.equal(info.suggestLevel, 7, '连败应建议上一阶');
  assert.equal(info.suggestName, '棋协大师');
  assert.equal(app.progress.unlocked, unlockedBefore, '建议不得改变解锁');
  // 首败不给建议
  app.progress.reset('all');
  for (let id = 1; id <= 9; id += 1) app.progress.recordWin(id);
  app.match = { levelId: 6 };
  game.setScene('play');
  const scene2 = game.scene;
  scene2.debug.setAutoAi(false);
  scene2.debug.finish('lose');
  for (let i = 0; i < 30; i += 1) game.step(1 / 60);
  assert.equal(scene2.debug.resultInfo().suggestLevel, null, '本阶首败不劝退');
});

// ===========================================================================
// v1.4「军师点拨」+「落子无悔」+ 头像框
// ===========================================================================

test('v1.4 落子无悔：第 4 阶起悔棋按钮只给正向引导，不回退', async () => {
  const { game, app } = await boot();
  app.startMatch(3);
  const scene = game.scene;
  scene.debug.setAutoAi(false);
  scene.debug.setLevel(4);
  scene.debug.loadFen(INITIAL_FEN);
  scene.debug.playUserMove(70, 67);
  assert.equal(scene.debug.rulesInfo().noUndo, true);
  assert.equal(scene.debug.rulesInfo().noUndoFromLevel, 4);
  assert.equal(scene.debug.status().moveCount, 1);
  tapAt(game, 57, 566); // 落子无悔按钮
  const st = scene.debug.status();
  assert.equal(st.moveCount, 1, '第 4 阶起悔棋不可用（不回退）');
  assert.equal(st.levelId, 4);
  // 1-3 阶仍保留悔棋
  scene.debug.setLevel(3);
  scene.debug.loadFen(INITIAL_FEN);
  scene.debug.playUserMove(70, 67);
  assert.equal(scene.debug.rulesInfo().noUndo, false);
  scene.undo();
  assert.equal(scene.debug.status().moveCount, 0, '低阶悔棋仍可用');
});

test('v1.4 军师点拨：提示走 app.ai.coach（第 10 阶）并展示教学 lesson', async () => {
  const { game, app } = await boot();
  app.startMatch(3);
  const scene = game.scene;
  scene.debug.setAutoAi(false);
  scene.debug.loadFen(INITIAL_FEN);
  let called = null;
  app.ai.coach = (pos, options) => {
    called = { hintLevel: scene.debug.rulesInfo().hintLevel, keys: options && options.keys };
    return Promise.resolve({
      move: { from: 88, to: 69 },
      lesson: {
        from: 88, to: 69, notation: '马二进三', verdict: '出子争先，马活车通',
        tags: ['先手', '活子'],
        reasons: [
          { icon: '攻', text: '马落要道，随时策应中炮' },
          { icon: '理', text: '开局先出大子，抢在对方之前' },
        ],
        line: [{ side: 'black', notation: '马8进7' }],
        tip: '开局：马要活、车要通、炮占中',
        phase: 'opening', mate: null, score: 40,
      },
      stats: { score: 40, depth: 9, nodes: 1000, timeMs: 2400, mate: null },
      cancelled: false,
    });
  };
  assert.equal(scene.debug.rulesInfo().coachOpen, false);
  scene.requestHint();
  await new Promise((r) => setTimeout(r, 20));
  const info = scene.debug.rulesInfo();
  assert.equal(called && called.hintLevel, 10, '提示必须用最强第 10 阶');
  assert.ok(Array.isArray(called.keys), '提示应携带重复局面 keys');
  assert.equal(info.hintUses, 2, '每局 3 次提示，用掉 1 次');
  assert.equal(info.hinting, false);
  assert.equal(info.coachOpen, true, '应展示军师点拨面板');
  // 点面板区域应收起（棋盘仍可落子）
  tapAt(game, 180, 560);
  assert.equal(scene.debug.rulesInfo().coachOpen, false);
});

test('v1.4 收藏：头像框解锁与装备（equipped.frame）', () => {
  const game = fakeSaveGame();
  const progress = createProgress(game);
  progress.reset('all');
  assert.equal(progress.cosmetics.equipped.frame, 'frame.simple');
  assert.equal(progress.equipCosmetic('frame.cloud'), false, '未解锁不能装备头像框');
  // v1.5-B 条件曲线：流云纹改为「累计胜 5 局」
  for (let i = 0; i < 4; i += 1) progress.recordMatch({ levelId: 1 + (i % 2), kind: 'win', plies: 30, seconds: 60, day: '2026-12-01' });
  assert.ok(!progress.cosmetics.owned.includes('frame.cloud'), '累计 4 胜还不应解锁流云纹');
  progress.recordMatch({ levelId: 2, kind: 'win', plies: 30, seconds: 60, day: '2026-12-01' });
  assert.ok(progress.cosmetics.owned.includes('frame.cloud'), '累计胜 5 局应解锁流云纹');
  assert.equal(progress.equipCosmetic('frame.cloud'), true);
  assert.equal(progress.cosmetics.equipped.frame, 'frame.cloud');
  const frames = progress.cosmeticList('frame');
  assert.equal(frames.length, FRAMES.length);
  assert.ok(frames.find((f) => f.id === 'frame.cloud').equipped);
});

// ===========================================================================
// v1.5-A 批次 A：P0 修复（无悔引导 / 对局 HUD 头像框 / 和棋原因 / 棋谱导出）
// ===========================================================================

test('v1.5-A 无悔引导：第 4 阶首次进入弹「棋士之约」卡，看过后不再弹；设置可关', async () => {
  const { game, app } = await boot();
  app.progress.reset('all');
  app.match = { levelId: 3 };
  game.setScene('play');
  const scene = game.scene;
  scene.debug.setAutoAi(false);
  scene.debug.loadFen(INITIAL_FEN);
  // 低阶不弹
  scene.debug.setLevel(3);
  assert.equal(scene.debug.guideInfo().open, false);
  // 第 4 阶首次进入弹卡
  scene.debug.setGuideSeen(false);
  scene.debug.setLevel(4);
  const g1 = scene.debug.guideInfo();
  assert.equal(g1.open, true, '第 4 阶首次进入应弹棋士之约卡');
  assert.equal(g1.lock, true, '此时按钮语义应为落子无悔');
  assert.equal(g1.enabled, true);
  // 点「知道了」关闭并持久化
  tapAt(game, g1.button.x + g1.button.w / 2, g1.button.y + g1.button.h / 2);
  assert.equal(scene.debug.guideInfo().open, false);
  assert.equal(scene.debug.guideInfo().seen, true, '关闭后应记入本地存档');
  // 再次进入不再弹
  scene.debug.setLevel(4);
  assert.equal(scene.debug.guideInfo().open, false, '看过一次后不再弹');
  // 设置关闭后，即使没看过也不弹
  app.settings.setGuide(false);
  scene.debug.setGuideSeen(false);
  scene.debug.setLevel(4);
  assert.equal(scene.debug.guideInfo().open, false, '设置关闭对局指引后不弹');
});

test('v1.5-A 落子无悔：按钮打开完整说明面板（非 toast），点任意处关闭且不改棋局', async () => {
  const { game, app } = await boot();
  app.progress.reset('all');
  app.match = { levelId: 3 };
  game.setScene('play');
  const scene = game.scene;
  scene.debug.setAutoAi(false);
  scene.debug.loadFen(INITIAL_FEN);
  scene.debug.setGuideSeen(true);
  scene.debug.setLevel(4);
  scene.debug.playUserMove(70, 67);
  assert.equal(scene.debug.guideInfo().helpOpen, false);
  assert.equal(scene.debug.status().moveCount, 1);
  tapAt(game, 57, 566);
  assert.equal(scene.debug.guideInfo().helpOpen, true, '应打开完整说明面板');
  assert.equal(scene.debug.status().moveCount, 1, '说明面板不改变棋局');
  tapAt(game, 180, 500);
  assert.equal(scene.debug.guideInfo().helpOpen, false);
});

test('v1.5-A 对局 HUD：已装备头像框进对局、手风文案不重复、被将军不遮挡时钟', async () => {
  const { game, app } = await boot();
  app.progress.reset('all');
  for (let id = 1; id <= 6; id += 1) app.progress.recordWin(id); // 通关 6 阶（frame.gold 条件达标）
  // v1.5-B：单局最多解锁 1 件 → 继续多打几局把更高稀有度的鎏金蟠龙补出来
  for (let i = 0; i < 20 && !app.progress.cosmetics.owned.includes('frame.gold'); i += 1) {
    app.progress.recordMatch({ levelId: 1 + (i % 6), kind: 'win', plies: 30, seconds: 60, undo: 0, hint: 0, day: '2026-12-03' });
  }
  assert.ok(app.progress.cosmetics.owned.includes('frame.gold'), '多局后应解锁 frame.gold');
  assert.equal(app.progress.equipCosmetic('frame.gold'), true);
  app.match = { levelId: 3 };
  game.setScene('play');
  const scene = game.scene;
  scene.debug.setAutoAi(false);
  const hud0 = scene.debug.hudInfo();
  assert.equal(hud0.playerFrame, 'frame.gold', '对局 HUD 应使用已装备头像框');
  scene.debug.setProfile({ mood: { key: 'good', label: '手风正顺', qi: 60, quote: '' } });
  scene.debug.loadFen(INITIAL_FEN);
  const hud = scene.debug.hudInfo();
  assert.equal(hud.playerFrame, 'frame.gold');
  assert.ok(hud.subParts.includes('手风正顺'), 'HUD 应显示今日手风');
  assert.ok(!hud.subParts.join('·').includes('手风手风'), '手风文案不得重复拼接');
  assert.equal(hud.checkChip, false, '被将军小胶囊已移除（改由整卡红边 + 页脚提示接管）');
  assert.ok(/^\d{2}:\d{2}$/.test(hud.clockRed) && /^\d{2}:\d{2}$/.test(hud.clockBlack), '双方时钟完整显示');
  // v1.9：每步限时倒计时暴露给 HUD（标准档 30 秒，红方行棋时生效）
  assert.equal(hud.moveLimit, 30, 'HUD 应暴露每步限时 30 秒');
  assert.equal(hud.moveActive, true, '红方行棋时每步倒计时生效');
  assert.ok(hud.moveLeft > 29 && hud.moveLeft <= 30, '每步倒计时初始接近 30 秒：' + hud.moveLeft);
});

test('v1.5-A 棋谱导出：对局历史携带逐手中文记谱，导出数据可复盘', async () => {
  const { game, app } = await boot();
  app.progress.reset('all');
  app.match = { levelId: 3 };
  game.setScene('play');
  const scene = game.scene;
  scene.debug.setAutoAi(false);
  scene.debug.loadFen(INITIAL_FEN);
  scene.debug.playUserMove(64, 67);
  scene.debug.playUserMove(1, 20);
  scene.debug.finish('win', true);
  const history = app.progress.matchHistory;
  const last = history[history.length - 1];
  assert.equal(Array.isArray(last.moves), true, '对局记录应含 moves');
  assert.equal(last.moves.length, 2);
  assert.ok(last.moves[0].includes('炮'), '首手应为中文记谱: ' + last.moves[0]);
  const exported = app.progress.exportData();
  const lastExport = exported.matchHistory[exported.matchHistory.length - 1];
  assert.equal(lastExport.moves.length, 2, '导出数据应含逐手棋谱');
});

test('v1.5-A moves 体积控制：只保留最近 20 局棋谱，旧局不留 moves', () => {
  const game = fakeSaveGame();
  const progress = createProgress(game);
  progress.reset('all');
  for (let i = 0; i < 22; i += 1) {
    progress.recordMatch({ levelId: 1, kind: 'win', plies: 2, seconds: 10, moves: ['炮二平五', '马8进7'] });
  }
  const history = progress.matchHistory;
  const withMoves = history.filter((m) => Array.isArray(m.moves));
  assert.equal(history.length, 22);
  assert.equal(withMoves.length, 20, '只保留最近 20 局棋谱');
  assert.equal(Array.isArray(history[0].moves), false, '最早两局不再存棋谱');
});

test('v1.5-A 和棋：结算给出明确原因 + 「本局棋谱」入口（可翻看逐手）', async () => {
  const { game, app } = await boot();
  app.progress.reset('all');
  app.match = { levelId: 3 };
  game.setScene('play');
  const scene = game.scene;
  scene.debug.setAutoAi(false);
  scene.debug.loadFen(INITIAL_FEN);
  scene.debug.playUserMove(64, 67);
  scene.debug.playUserMove(1, 20);
  scene.debug.finish('draw', true, 'repetition');
  const info = scene.debug.resultInfo();
  assert.equal(info.kind, 'draw');
  assert.equal(info.reasonTitle, '三次重复局面');
  assert.ok(info.reasonText.includes('判和'), '和棋原因应说明规则: ' + info.reasonText);
  assert.ok(info.buttons.some((b) => b.id === 'record'), '和棋结算应有「本局棋谱」按钮');
  assert.ok(info.recordButton, 'resultInfo 应暴露棋谱按钮矩形');
  const recordBtn = info.buttons.find((b) => b.id === 'record').rect;
  tapAt(game, recordBtn.x + recordBtn.w / 2, recordBtn.y + recordBtn.h / 2);
  const ri = scene.debug.recordInfo();
  assert.equal(ri.open, true);
  assert.ok(ri.total >= 2);
  assert.ok(ri.front.length >= 2);
  tapAt(game, ri.close.x + ri.close.w / 2, ri.close.y + ri.close.h / 2);
  assert.equal(scene.debug.recordInfo().open, false);
  // 60 回合自然限着同样给出明确原因
  scene.debug.finish('draw', true, 'move50');
  assert.equal(scene.debug.resultInfo().reasonTitle, '自然限着已满');
});

test('v1.5-A 重复局面：第二次出现给提示，第三次判和', async () => {
  const { game, app } = await boot();
  app.progress.reset('all');
  app.match = { levelId: 3 };
  game.setScene('play');
  const scene = game.scene;
  scene.debug.setAutoAi(false);
  scene.debug.loadFen(INITIAL_FEN);
  const cycle = [[64, 67], [1, 20], [67, 64], [20, 1]];
  for (const [from, to] of cycle) assert.equal(scene.debug.playUserMove(from, to), true);
  assert.equal(scene.debug.resultInfo().kind, null, '第二次出现尚未判和');
  assert.ok(scene.debug.toastInfo().text.includes('再重复一次将判和'), '第二次重复应提示: ' + scene.debug.toastInfo().text);
  for (const [from, to] of cycle) assert.equal(scene.debug.playUserMove(from, to), true);
  const info = scene.debug.resultInfo();
  assert.equal(info.kind, 'draw');
  assert.equal(info.reason, 'repetition');
});

test('v1.5-A 将军接线修复：走子将军触发提示/checkSide，长将判负真正生效', async () => {
  const { game, app } = await boot();
  app.progress.reset('all');
  app.match = { levelId: 3 };
  game.setScene('play');
  const scene = game.scene;
  scene.debug.setAutoAi(false);
  // 红车 a5→e5 将军黑将 e10（红帅在 d1，避免将帅照面）
  scene.debug.loadFen('4k4/9/9/9/9/R8/9/9/9/3K5 w - - 0 1');
  assert.equal(scene.debug.playUserMove(45, 49), true, '车九平五应合法');
  assert.equal(scene.debug.toastInfo().text, '将军！', '走子将军应触发「将军！」提示');
  assert.equal(scene.debug.model().checkSide, 'black', 'checkSide 应指向被将方');
  assert.equal(scene.debug.status().inCheck, true, '黑方应被将军');

  // 长将判负：红车在 e/f 两线连续将军，黑将 e10/f10 来回躲，第 3 次重复局面按规则判红负。
  // 修复前 historyChecks 恒为 false，detectDraw 的长将分支在真实对局中永不触发。
  scene.debug.loadFen('4k4/9/9/9/9/R8/9/9/9/3K5 w - - 0 1');
  const loop = [[45, 49], [4, 5], [49, 50], [5, 4], [50, 49], [4, 5], [49, 50], [5, 4], [50, 49]];
  let info = null;
  for (const [from, to] of loop) {
    assert.equal(scene.debug.playUserMove(from, to), true, '长将循环着法应合法 ' + from + '->' + to);
    info = scene.debug.resultInfo();
    if (info.kind) break;
  }
  assert.equal(info.kind, 'lose', '长将方判负');
  assert.equal(info.reason, 'longcheck');
  assert.equal(info.reasonTitle, '长将判负');
});

test('v1.5-A 被将军感知：第 4 阶起页脚仍显示解将提示（优先于落子无悔/悔棋之约）', async () => {
  const { game, app } = await boot();
  app.progress.reset('all');
  app.match = { levelId: 3 };
  game.setScene('play');
  const scene = game.scene;
  scene.debug.setAutoAi(false);
  scene.debug.setGuideSeen(true);
  // 红方被将、红方行棋（黑车 e5 将红帅 e1）
  scene.debug.setLevel(4);
  scene.debug.loadFen('4k4/9/9/9/9/4r4/9/9/9/4K4 w - - 0 1');
  for (let i = 0; i < 230; i += 1) game.step(1 / 60); // 过开场格言
  assert.equal(scene.debug.status().inCheck, true);
  assert.ok(scene.debug.footerInfo().text.includes('解将'), '被将时页脚必须先显示解将: ' + JSON.stringify(scene.debug.footerInfo()));
  // 低阶不显示「落子无悔」常驻文案（悔棋之约已下线）
  app.progress.recordMatch({ levelId: 5, kind: 'win', plies: 44, seconds: 120, undo: 0, hint: 0, day: '2026-12-03' });
  assert.equal(app.progress.hasHonor(), true);
  scene.debug.setLevel(3);
  scene.debug.loadFen(INITIAL_FEN);
  for (let i = 0; i < 230; i += 1) game.step(1 / 60); // 过开场格言
  assert.equal(scene.debug.footerInfo().text, '点击棋子选中，再点落点落子');
  // 第 4 阶常驻「落子无悔」文案保留
  scene.debug.setLevel(4);
  scene.debug.loadFen(INITIAL_FEN);
  for (let i = 0; i < 230; i += 1) game.step(1 / 60);
  assert.equal(scene.debug.footerInfo().text, '本局落子无悔 · 想清楚再落子');
});

test('v1.5-A 将军提示文案：对方被将说「将军！」，我方被将说「你被将军」', async () => {
  const { game, app } = await boot();
  app.progress.reset('all');
  app.match = { levelId: 3 };
  game.setScene('play');
  const scene = game.scene;
  scene.debug.setAutoAi(false);
  // 我方被将：黑车 a5→e5 将红帅 e1
  scene.debug.loadFen('4k4/9/9/9/9/r8/9/9/9/4K4 b - - 0 1');
  assert.equal(scene.debug.playUserMove(45, 49), true);
  assert.equal(scene.debug.status().inCheck, true);
  assert.ok(scene.debug.toastInfo().text.includes('你被将军'), '我方被将文案: ' + scene.debug.toastInfo().text);
  // 我方将军：红车 a5→e5 将黑将 e10
  scene.debug.loadFen('4k4/9/9/9/9/R8/9/9/9/3K5 w - - 0 1');
  assert.equal(scene.debug.playUserMove(45, 49), true);
  assert.equal(scene.debug.toastInfo().text, '将军！');
});

test('v1.9 低阶开局提示：不再出现已下线的「悔棋之约」文案', async () => {
  const { game, app } = await boot();
  app.progress.reset('all');
  app.progress.recordMatch({ levelId: 5, kind: 'win', plies: 44, seconds: 120, undo: 0, hint: 0, day: '2026-12-03' });
  app.match = { levelId: 3 };
  game.setScene('play');
  const scene = game.scene;
  scene.debug.setAutoAi(false);
  scene.debug.setGuideSeen(true);
  scene.debug.setLevel(3);
  scene.debug.loadFen(INITIAL_FEN);
  for (let i = 0; i < 230; i += 1) game.step(1 / 60); // 过开场格言
  const hintLines = scene.debug.openingHintInfo().lines.join('');
  assert.ok(!hintLines.includes('悔棋之约'), '不得再出现已下线的悔棋之约: ' + hintLines);
  assert.ok(hintLines.includes('1-3 阶可悔棋'), '1-3 阶仍可悔棋: ' + hintLines);
});

test('v1.5-A 和棋看棋谱时不自动弹「本局收获」，收起后恢复', async () => {
  const { game, app } = await boot();
  app.progress.reset('all');
  app.match = { levelId: 3 };
  game.setScene('play');
  const scene = game.scene;
  scene.debug.setAutoAi(false);
  scene.debug.setGuideSeen(true);
  scene.debug.loadFen(INITIAL_FEN);
  scene.debug.playUserMove(64, 67);
  scene.debug.playUserMove(1, 20);
  scene.debug.finish('draw', true, 'repetition'); // 首次和棋会解锁成就 → resultExt.rewards 非空
  assert.ok(scene.debug.resultInfo().movesCount === 2);
  assert.equal(scene.debug.openRecord(), true);
  for (let i = 0; i < 200; i += 1) game.step(1 / 60); // 3.3s，超过 rewardAutoT 2.2s
  assert.equal(scene.debug.rewardInfo().open, false, '看棋谱时不应自动弹出收获浮层');
  scene.debug.closeRecord();
  for (let i = 0; i < 200; i += 1) game.step(1 / 60);
  assert.equal(scene.debug.rewardInfo().open, true, '收起棋谱后应恢复自动弹出收获');
});

// ===========================================================================
// v1.5-B 批次 B：外观稀缺性（单局≤1 / 前 5 局≤3）/ 里程碑统计 / 特效皮肤 / 旧档迁移
// ===========================================================================

test('v1.5-B 外观稀缺性：单局最多解锁 1 件，前 5 局最多 3 件，旧条件拉长', () => {
  const game = fakeSaveGame();
  const progress = createProgress(game);
  progress.reset('all');
  const perGame = [];
  for (let i = 0; i < 10; i += 1) {
    const before = progress.cosmetics.owned.length;
    progress.recordMatch({
      levelId: 1 + (i % 4), kind: 'win', reason: 'checkmate', plies: 30, seconds: 60,
      undo: 0, hint: 0, captures: 2, mateDelivered: true, checked: 0,
      day: '2026-12-0' + (1 + (i % 3)),
    });
    perGame.push(progress.cosmetics.owned.length - before);
  }
  assert.ok(perGame.every((n) => n <= 1), '每局最多解锁 1 件外观，实际: ' + perGame.join(','));
  const firstFive = perGame.slice(0, 5).reduce((a, b) => a + b, 0);
  assert.ok(firstFive <= 3, '前 5 局最多解锁 3 件，实际: ' + firstFive);
  const next = progress.nextCosmetic();
  assert.ok(next && next.id && next.need > 0, '应给出下一件外观与进度');
  assert.ok(next.have <= next.need && next.ratio <= 1);
  assert.ok(progress.cosmeticBacklog() >= 0);
});

test('v1.5-B 战报里程碑统计：吃子/绝杀/被将反杀/干净胜局累计', () => {
  const game = fakeSaveGame();
  const progress = createProgress(game);
  progress.reset('all');
  progress.recordMatch({
    levelId: 1, kind: 'win', reason: 'checkmate', plies: 30, seconds: 60,
    undo: 0, hint: 0, captures: 4, mateDelivered: true, checked: 11, day: '2026-12-01',
  });
  const s1 = progress.stats;
  assert.equal(s1.capturesTotal, 4);
  assert.equal(s1.matesTotal, 1);
  assert.equal(s1.cleanWins, 1);
  assert.equal(s1.checkComebackWins, 1);
  progress.recordMatch({ levelId: 2, kind: 'lose', plies: 30, seconds: 60, captures: 3, checked: 2 });
  const s2 = progress.stats;
  assert.equal(s2.capturesTotal, 7);
  assert.equal(s2.matesTotal, 1, '负局不计绝杀');
  assert.equal(s2.cleanWins, 1);
  // 特效皮肤条件（只展示，不影响棋局）：累计吃子/绝杀/被将反杀
  const owned = ['board.wood', 'piece.ivory', 'frame.simple', 'fx.flash'];
  const byInk = evaluateCosmetics({ capturesTotal: 20, winsTotal: 1, clearedCount: 1, achievements: {} }, owned).map((c) => c.id);
  assert.ok(byInk.includes('fx.ink'), '累计吃子 20 应解锁「墨溅」');
  const bySeal = evaluateCosmetics({ capturesTotal: 0, matesTotal: 3, winsTotal: 1, clearedCount: 1, achievements: {} }, owned);
  assert.equal(bySeal[0].id, 'fx.seal', '累计 3 次绝杀应解锁「金印」');
  const byRipple = evaluateCosmetics({ checkComebackWins: 1, capturesTotal: 0, winsTotal: 1, clearedCount: 1, achievements: {} }, owned);
  assert.equal(byRipple[0].id, 'fx.ripple', '被将 10 次后反杀应解锁「涟漪」');
});

test('v1.5-B 旧档迁移：equipped.effect 默认 fx.flash，新 stats 默认 0，旧外观保留', () => {
  const game = fakeSaveGame({
    'progress.v2': {
      schemaVersion: 2,
      unlocked: 5,
      wins: { 1: 2 },
      plays: 2,
      cosmetics: { owned: ['board.wood', 'piece.ivory', 'frame.simple', 'board.ink'], equipped: { board: 'board.ink' } },
      stats: { winStreak: 2, maxWinStreak: 2 },
    },
  });
  const progress = createProgress(game);
  assert.equal(progress.cosmetics.equipped.effect, 'fx.flash', '旧档应补默认特效「闪击」');
  assert.equal(progress.cosmetics.equipped.board, 'board.ink', '旧档已装备外观不得丢失');
  assert.equal(progress.stats.capturesTotal, 0);
  assert.equal(progress.stats.matesTotal, 0);
  assert.equal(progress.stats.cleanWins, 0);
  assert.equal(progress.stats.checkComebackWins, 0);
  const fx = progress.cosmeticList('effect');
  assert.equal(fx.length, EFFECTS.length);
  assert.ok(fx.find((c) => c.id === 'fx.flash').unlocked, '默认特效应已拥有');
  assert.equal(progress.equipCosmetic('fx.flash'), true);
  progress.recordMatch({ levelId: 2, kind: 'win', captures: 5, mateDelivered: true, checked: 10, day: '2026-12-02' });
  assert.equal(progress.stats.capturesTotal, 5);
  assert.equal(progress.stats.matesTotal, 1);
  assert.equal(progress.stats.checkComebackWins, 1);
  assert.equal(progress.stats.cleanWins, 1);
});

// ---------------------------------------------------------------------------
// v1.5-B 对局集成：战报大字/抖动/动效开关、军师 3 步推演、特效皮肤、单局 1 件外观
// ---------------------------------------------------------------------------

test('v1.5-B 战报：真实走子触发将军/被将/绝杀播报，debug.battleInfo 可断言', async () => {
  const { game, app } = await boot();
  app.progress.reset('all');
  app.match = { levelId: 3 };
  game.setScene('play');
  const scene = game.scene;
  scene.debug.setAutoAi(false);
  scene.debug.setGuideSeen(true);
  // 黑方走子将军红方 → 被将播报「解将！」
  scene.debug.loadFen('4k4/9/9/9/9/9/9/9/r8/4K4 b - - 0 1');
  assert.equal(scene.debug.playUserMove(72, 76), true);
  let bi = scene.debug.battleInfo();
  assert.ok(bi.active && bi.active.kind === 'check-take', 'AI 将军应播报 check-take，实际: ' + JSON.stringify(bi.active));
  assert.equal(bi.reduced, false, '默认开启动效');
  assert.ok(typeof bi.shake.x === 'number' && typeof bi.shake.y === 'number');
  for (let i = 0; i < 6; i += 1) game.step(1 / 60);
  game.render();
  // 我方绝杀 → 「绝杀！」播报
  scene.debug.battleClear();
  scene.debug.loadFen('3k5/9/2R1R4/9/9/9/9/9/9/4K4 w - - 0 1');
  assert.equal(scene.debug.playUserMove(20, 21), true, '双车错一步杀');
  bi = scene.debug.battleInfo();
  assert.ok(bi.active && bi.active.kind === 'mate', '绝杀应播报 mate，实际: ' + JSON.stringify(bi.active));
  assert.equal(bi.active.big, '绝杀！');
  assert.equal(scene.debug.status().result.kind, 'win');
  game.render();
});

test('v1.5-B 战报：关闭动效后 reduced=true 且抖动为 0；装备特效皮肤生效', async () => {
  const { game, app } = await boot();
  app.progress.reset('all');
  // 累计吃子 20 → 解锁「墨溅」并装备（只换播报特效，不影响棋局）
  app.progress.recordMatch({ levelId: 1, kind: 'win', reason: 'checkmate', plies: 30, seconds: 60, captures: 20, mateDelivered: false, checked: 0, day: '2026-12-01' });
  assert.ok(app.progress.cosmetics.owned.includes('fx.ink'));
  assert.equal(app.progress.equipCosmetic('fx.ink'), true);
  app.settings.setMotion(false);
  app.match = { levelId: 3 };
  game.setScene('play');
  const scene = game.scene;
  scene.debug.setAutoAi(false);
  scene.debug.setGuideSeen(true);
  scene.debug.battleFx('check-give', { clear: true });
  const bi = scene.debug.battleInfo();
  assert.equal(bi.reduced, true, '关闭对局动效后 reduced=true');
  assert.deepEqual(bi.shake, { x: 0, y: 0, rot: 0 }, '关闭动效后 0 抖动');
  assert.equal(bi.effect, 'fx.ink', '战报应使用已装备特效皮肤');
  assert.deepEqual(scene.debug.effectInfo(), { equipped: 'fx.ink', applied: 'fx.ink', motion: false });
  game.render();
  app.settings.setMotion(true);
  scene.debug.battleClear();
  scene.debug.battleFx('check-give');
  assert.equal(scene.debug.battleInfo().reduced, false);
});

test('v1.5-B 军师推演：lesson.steps 渲染 3 步、可固定揭示/重播，收起后恢复', async () => {
  const { game, app } = await boot();
  app.progress.reset('all');
  app.match = { levelId: 3 };
  game.setScene('play');
  const scene = game.scene;
  scene.debug.setAutoAi(false);
  scene.debug.setGuideSeen(true);
  scene.debug.loadFen(INITIAL_FEN);
  const lesson = {
    from: 70, to: 67, notation: '炮二平五', verdict: '抢占中路，先手在握',
    phases: 'opening',
    tags: ['制中', '先手'],
    reasons: [
      { icon: '攻', text: '炮镇中路，遥指中军' },
      { icon: '理', text: '引擎推演 9 层，此手最稳' },
    ],
    line: [{ side: 'black', notation: '马8进7' }],
    tip: '车炮占要道，威力才发挥',
    phase: 'opening', mate: null, score: 40,
    steps: [
      { side: 'red', from: 70, to: 67, notation: '炮二平五', captured: null, capturedLabel: null, check: false, mate: false },
      { side: 'black', from: 7, to: 24, notation: '马8进7', captured: null, capturedLabel: null, check: false, mate: false },
      { side: 'red', from: 88, to: 69, notation: '马二进三', captured: null, capturedLabel: null, check: false, mate: false },
    ],
  };
  scene.debug.setCoach(lesson, 2);
  const fi = scene.debug.forecastInfo();
  assert.equal(fi.steps, 3, '应识别 3 步推演');
  assert.ok(fi.replay && fi.replay.w >= 30, '重播热区应存在且可点');
  assert.equal(scene.debug.setForecastReveal(1), 1);
  assert.equal(scene.debug.forecastInfo().reveal, 1, '固定揭示 1 步');
  assert.equal(scene.debug.setForecastReveal(3), 3);
  assert.equal(scene.debug.replayForecast(), true);
  assert.equal(scene.debug.forecastInfo().forced, null, '重播后恢复时间驱动');
  for (let i = 0; i < 30; i += 1) { game.step(1 / 60); game.render(); }
  // 点面板收起
  tapAt(game, 180, 560);
  assert.equal(scene.debug.rulesInfo().coachOpen, false);
  assert.equal(scene.debug.forecastInfo().steps, 0);
});

test('v1.5-B 结算：单局最多 1 件外观 + 下一件外观进度', async () => {
  const { game, app } = await boot();
  app.progress.reset('all');
  // v1.7-C：已通关 1、2 阶；本局三连胜 → 解锁 piece.ebony（唯一 1 件）
  app.progress.recordWin(1);
  app.progress.recordWin(2);
  app.match = { levelId: 3 };
  game.setScene('play');
  const scene = game.scene;
  scene.debug.setAutoAi(false);
  scene.debug.setAnimating(false);
  scene.debug.loadFen(MATE_FEN);
  scene.debug.finish('win', true, 'checkmate');
  const info = scene.debug.resultInfo();
  assert.equal(info.cosmetics.length, 1, '单局最多展示 1 件外观，实际: ' + info.cosmetics.join(','));
  assert.equal(info.cosmetics[0], 'piece.ebony');
  assert.ok(info.nextCosmetic && info.nextCosmetic.id, '结算应给出下一件外观进度');
  assert.equal(info.nextCosmetic.need > 0, true);
  for (let i = 0; i < 160; i += 1) game.step(1 / 60);
  const ri = scene.debug.rewardInfo();
  assert.equal(ri.open, true);
  assert.ok(ri.nextCosmetic && ri.nextCosmetic.id, '收获弹层应展示下一件外观');
});

test('v1.9.2 时间控制：快棋总时间 5 分、开局每步 30 秒、无加秒', async () => {
  const { game, app } = await boot();
  app.progress.reset('all');
  assert.equal(app.startMatch(2, { timeControl: 'fast' }), true);
  const scene = game.scene;
  scene.debug.setAutoAi(false);
  const ti = scene.debug.timeInfo();
  assert.equal(ti.control.id, 'fast');
  assert.equal(ti.control.main, 300);
  assert.equal(ti.control.moveLimit, 60, '快棋常规每步 1 分钟');
  assert.equal(ti.control.openingMoves, 3);
  assert.equal(ti.control.openingMoveLimit, 30, '开局每步 30 秒');
  assert.equal(ti.control.floorLimit, 30, '总时间用尽保底 30 秒');
  assert.equal(ti.red.main, 300);
  assert.equal(ti.black.main, 300);
  assert.equal(ti.move.limit, 30, '第 1 步按开局上限 30 秒');
  const hud = scene.debug.hudInfo();
  assert.equal(hud.clockRed, '05:00');
  assert.equal(hud.timeControl, 'fast');
  assert.equal(hud.timeMain, 300);
  assert.equal(hud.timeMoveLimit, 60);
  assert.equal(hud.timeOpeningLimit, 30);
  assert.equal(hud.timeFloorLimit, 30);
  assert.equal(hud.moveLimit, 30);
  scene.debug.setClock(300, 300);
  assert.equal(scene.debug.playUserMove(64, 67), true);
  const after = scene.debug.timeInfo();
  assert.ok(after.red.main > 299.5 && after.red.main <= 300, '走子不回补时间（无加秒）：' + after.red.main);
  scene.debug.setThinking(true);
  for (let i = 0; i < 60; i += 1) game.step(1 / 60);
  const thinking = scene.debug.timeInfo();
  assert.ok(thinking.black.main < 300, 'AI 思考应扣黑方时间');
  assert.ok(thinking.black.used >= 1, '已用时间应记录');
  scene.debug.setTimeControl('long');
  assert.equal(scene.debug.timeInfo().control.main, 1800);
  assert.equal(scene.debug.moveClockInfo().limit, 30, '切档后仍按开局 30 秒');
});

test('v1.9.2 时间控制：总时间用尽不判负 → 每步保底 30 秒；单步超时才判负', async () => {
  const { game, app } = await boot();
  app.progress.reset('all');
  assert.equal(app.startMatch(2, { timeControl: 'long' }), true);
  const scene = game.scene;
  scene.debug.setAutoAi(false);
  scene.debug.setClock(0.02, 100);
  for (let i = 0; i < 5; i += 1) game.step(1 / 60);
  let info = scene.debug.resultInfo();
  assert.equal(info.kind, null, '总时间用尽不得判负');
  const ti = scene.debug.timeInfo();
  assert.equal(ti.red.main, 0);
  assert.equal(ti.red.floor, true, '红方应进入保底模式');
  assert.equal(ti.move.limit, 30, '保底模式每步 30 秒');
  assert.equal(scene.debug.hudInfo().timeFloor, true, 'HUD 应标记保底模式');
  // 保底 30 秒走完 → 单步超时判负
  scene.debug.setMoveClock(0.05);
  for (let i = 0; i < 10; i += 1) game.step(1 / 60);
  info = scene.debug.resultInfo();
  assert.equal(info.kind, 'lose');
  assert.equal(info.reason, 'moveTimeout');
  assert.equal(info.reasonTitle, '每步超时');
  const hist = app.progress.matchHistory;
  const last = hist[hist.length - 1];
  assert.equal(last.tc, 'long');
  assert.equal(last.k, 'lose');
});

test('v1.9.2 三档时间控制参数唯一来源', async () => {
  const mod = await import('../src/config.js');
  assert.deepEqual(mod.TIME_CONTROLS.map((c) => c.id), ['fast', 'standard', 'long']);
  assert.deepEqual(mod.TIME_CONTROLS.map((c) => [c.main, c.moveLimit]), [[300, 60], [900, 120], [1800, 180]]);
  assert.deepEqual(mod.TIME_CONTROLS.map((c) => [c.openingMoves, c.openingMoveLimit, c.floorLimit]), [[3, 30, 30], [3, 30, 30], [3, 30, 30]]);
  assert.deepEqual(mod.TIME_CONTROLS.map((c) => c.pointMult), [1.3, 1.0, 0.75]);
  assert.equal(mod.DEFAULT_TIME_CONTROL, 'standard');
  assert.equal(mod.timeControlById('bogus').id, 'standard');
});

test('v1.9.2 时间控制：前 3 步每步 30 秒，第 4 步起恢复档位上限（快棋 60 秒）', async () => {
  const { game, app } = await boot();
  app.progress.reset('all');
  assert.equal(app.startMatch(2, { timeControl: 'fast' }), true);
  const scene = game.scene;
  scene.debug.setAutoAi(false);
  scene.debug.loadFen(INITIAL_FEN);
  assert.equal(scene.debug.moveClockInfo().limit, 30, '第 1 步开局上限 30 秒');
  const seq = [[54, 45], [0, 9], [45, 36], [1, 18], [36, 27], [2, 22]];
  for (let i = 0; i < seq.length; i += 1) {
    assert.equal(scene.debug.playUserMove(seq[i][0], seq[i][1]), true, '着法应合法：' + seq[i][0] + '→' + seq[i][1]);
    // 前 5 手（红方前 3 个回合）保持开局上限；第 6 手是黑方回应，下一次红方落子前已恢复档位上限
    assert.equal(scene.debug.moveClockInfo().limit, i === seq.length - 1 ? 60 : 30, '开局上限切换时机错误（i=' + i + '）');
  }
  assert.equal(scene.debug.status().moveCount, 6);
  assert.equal(scene.debug.moveClockInfo().limit, 60, '第 4 步起快棋每步 1 分钟');
  scene.undo();
  assert.equal(scene.debug.moveClockInfo().limit, 30, '悔棋回到前 3 步后恢复开局上限');
});

test('v1.7-A 复盘：战败后打开复盘、步进、跳胜负手、军师指点摆拍、关闭', async () => {
  const { game, app } = await boot();
  app.progress.reset('all');
  app.match = { levelId: 3 };
  game.setScene('play');
  const scene = game.scene;
  scene.debug.setAutoAi(false);
  scene.debug.setAnimating(false);
  assert.equal(scene.debug.playUserMove(85, 76), true);
  assert.equal(scene.debug.playUserMove(19, 82), true);
  const unlockedBefore = app.progress.unlocked;
  scene.debug.finish('lose', true, 'checkmate');
  const info = scene.debug.resultInfo();
  assert.equal(info.kind, 'lose');
  assert.equal(info.reviewAvailable, true, '有棋谱即可复盘');
  assert.ok(info.reviewEntry && info.reviewEntry.w > 0);
  const closed = scene.debug.reviewInfo();
  assert.equal(closed.open, false);
  assert.equal(closed.total, 2);
  assert.ok(closed.keyMoments.some((m) => m.kind === 'blunder'), '第 1 手应识别为败着');
  assert.ok(closed.keyMoments.some((m) => m.kind === 'mate'), '终局应标记被将死');
  assert.equal(scene.debug.openReview(), true);
  let r = scene.debug.reviewInfo();
  assert.equal(r.open, true);
  assert.equal(r.step, 0);
  assert.equal(scene.debug.setReviewStep(1), 1);
  r = scene.debug.reviewInfo();
  assert.equal(r.notation, '帅五进一');
  assert.ok(r.buttons.hint, '第 1 手是红方 → 有军师指点按钮');
  const chip = r.buttons.chips.find((c) => c.kind === 'blunder');
  assert.ok(chip, '应有败着 chip');
  scene.debug.reviewJump(chip.ply);
  assert.equal(scene.debug.reviewInfo().step, chip.ply);
  scene.debug.setReviewHint({ from: 64, to: 67, notation: '炮八平五', text: '中炮抢占中路' });
  const rh = scene.debug.reviewInfo();
  assert.ok(rh.hint);
  assert.equal(rh.hint.notation, '炮八平五');
  assert.equal(scene.debug.openReview(), false, '重复打开应返回 false');
  assert.equal(scene.debug.closeReview(), true);
  assert.equal(scene.debug.reviewInfo().open, false);
  // 复盘只读：不改变解锁/进度/结果
  assert.equal(app.progress.unlocked, unlockedBefore);
  assert.equal(scene.debug.resultInfo().kind, 'lose');
});

test('settings v6：v4 旧档迁移保留音效/成长/手风/指引/动效/时间档，新增背景音乐默认开启、练习模式默认关闭', () => {
  const game = fakeSaveGame({
    'settings.v4': { sound: false, aiLearn: false, mood: false, honor: true, guide: false, motion: false, timeControl: 'fast' },
  });
  const settings = createSettings(game);
  assert.equal(settings.sound, false);
  assert.equal(settings.music, true, 'v5 新增背景音乐默认开启');
  assert.equal(settings.aiLearn, false);
  assert.equal(settings.mood, false);
  assert.equal(settings.guide, false);
  assert.equal(settings.motion, false, 'v4 的对局动效设置必须迁移保留');
  assert.equal(settings.timeControl, 'fast', 'v4 时间档迁移保留');
  assert.equal(settings.practice, false, 'v1.10 练习模式默认关闭');
  assert.ok(game.save.get('settings.v6') != null);
  assert.equal(game.save.get('settings.v4'), null, '旧键迁移后清理');
});

// ===========================================================================
// v1.10 练习模式（契约 §26）：无限悔棋/提示，练习局不计任何积分与奖励
// ===========================================================================

test('v1.10 练习模式：默认关闭；开启后第 4 阶可悔棋、提示不限次数', async () => {
  const { game, app } = await boot();
  app.progress.reset('all');
  assert.equal(app.settings.practice, false, '练习模式默认关闭');
  app.settings.setPractice(true);
  assert.equal(app.settings.practice, true);
  app.match = { levelId: 4 };
  game.setScene('play');
  const scene = game.scene;
  scene.debug.setAutoAi(false);
  scene.debug.setGuideSeen(true);
  scene.debug.loadFen(INITIAL_FEN);
  // 第 4 阶平时「落子无悔」，练习模式下恢复悔棋
  assert.equal(scene.debug.rulesInfo().practice, true);
  assert.equal(scene.debug.rulesInfo().noUndo, false);
  assert.equal(scene.debug.rulesInfo().hintUnlimited, true);
  assert.equal(scene.debug.undoInfo().label, '悔棋');
  scene.debug.playUserMove(54, 45);
  scene.debug.playUserMove(0, 9);
  const fenAfterRound1 = scene.debug.status().fen;
  scene.debug.playUserMove(45, 36);
  scene.debug.playUserMove(1, 18);
  assert.equal(scene.debug.status().moveCount, 4);
  tapAt(game, 57, 566); // 悔棋
  const st = scene.debug.status();
  assert.equal(st.moveCount, 2, '练习模式悔棋只回退一个回合');
  assert.equal(st.fen, fenAfterRound1);
  // 提示不限次数：连用 4 次仍可继续，且不扣次数
  let coachCalls = 0;
  app.ai.coach = () => {
    coachCalls += 1;
    return Promise.resolve({
      move: { from: 88, to: 69 },
      lesson: {
        from: 88, to: 69, notation: '马二进三', verdict: '出子争先', tags: [],
        reasons: [{ icon: '理', text: '开局先出大子' }], line: [], tip: '马要活',
        phase: 'opening', mate: null, score: 20,
      },
      cancelled: false,
    });
  };
  for (let i = 0; i < 4; i += 1) {
    scene.requestHint();
    await new Promise((r) => setTimeout(r, 10));
  }
  assert.equal(coachCalls, 4, '练习模式每次都能请求提示');
  assert.equal(scene.debug.rulesInfo().hintUses, 3, '练习模式不消耗提示次数');
});

test('v1.10 练习局结算：不计积分、不解锁等级、不发奖励、不写棋力档案', async () => {
  const { game, app } = await boot();
  app.progress.reset('all');
  app.settings.setPractice(true);
  app.match = { levelId: 1 };
  game.setScene('play');
  const scene = game.scene;
  scene.debug.setAutoAi(false);
  scene.debug.loadFen(INITIAL_FEN);
  const before = {
    plays: app.progress.plays,
    unlocked: JSON.stringify(app.progress.unlocked),
    player: JSON.stringify(app.progress.player),
    stats: JSON.stringify(app.progress.stats),
    owned: JSON.stringify(app.progress.cosmetics.owned),
    achievements: JSON.stringify(app.progress.achievements),
  };
  scene.debug.finish('win');
  const info = scene.debug.resultInfo();
  assert.equal(info.practice, true, '结算应标记练习局');
  assert.equal(info.kind, 'win');
  assert.equal(info.points, null, '练习局不计段位积分');
  assert.equal(info.unlockedLevel, null, '练习局不解锁下一阶');
  assert.equal(info.achievements.length, 0, '练习局不发成就');
  assert.equal(info.rewards.length, 0, '练习局不发奖励');
  assert.equal(app.progress.plays, before.plays, '练习局不记入对局档案');
  assert.equal(JSON.stringify(app.progress.unlocked), before.unlocked);
  assert.equal(JSON.stringify(app.progress.player), before.player);
  assert.equal(JSON.stringify(app.progress.stats), before.stats);
  assert.equal(JSON.stringify(app.progress.cosmetics.owned), before.owned);
  assert.equal(JSON.stringify(app.progress.achievements), before.achievements);
  // 关闭练习模式后同一结算路径恢复正常计分
  const { game: game2, app: app2 } = await boot();
  app2.progress.reset('all');
  app2.settings.setPractice(false);
  app2.match = { levelId: 1 };
  game2.setScene('play');
  const scene2 = game2.scene;
  scene2.debug.setAutoAi(false);
  scene2.debug.loadFen(INITIAL_FEN);
  scene2.debug.finish('win');
  const normal = scene2.debug.resultInfo();
  assert.equal(normal.practice, false);
  assert.ok(normal.unlockedLevel === 2 || normal.points, '关闭练习模式后照常结算');
});
