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

test('结算：胜利记录胜场并解锁下一阶', async () => {
  const { game, app } = await boot();
  app.progress.reset();
  app.match = { levelId: 3 };
  game.setScene('play');
  const scene = game.scene;
  scene.debug.setAutoAi(false);
  scene.debug.finish('win');
  assert.equal(app.progress.unlocked, 4);
  assert.equal(app.progress.winCount(3), 1);
  assert.equal(app.progress.isUnlocked(4), true);
  assert.equal(app.progress.isUnlocked(5), false);
});

test('悔棋：回退到红方行棋', async () => {
  const { game, app } = await boot();
  app.startMatch(2);
  const scene = game.scene;
  scene.debug.setAutoAi(false);
  scene.debug.loadFen(INITIAL_FEN);
  scene.debug.playUserMove(64, 67);
  scene.debug.playUserMove(1, 20);
  assert.equal(scene.debug.status().moveCount, 2);
  scene.undo();
  const st = scene.debug.status();
  assert.equal(st.turn, 'red');
  assert.equal(st.moveCount, 0);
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

test('触摸：悔棋按钮回退，认输按钮二次确认', async () => {
  const { game, app } = await boot();
  app.progress.reset();
  app.startMatch(1);
  const scene = game.scene;
  scene.debug.setAutoAi(false);
  scene.debug.loadFen(INITIAL_FEN);
  scene.debug.playUserMove(70, 67);
  assert.equal(scene.debug.status().moveCount, 1);
  tapAt(game, 57, 566); // 悔棋按钮中心
  assert.equal(scene.debug.status().moveCount, 0);
  assert.equal(scene.debug.status().turn, 'red');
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
  assert.equal(app.progress.unlocked, 4);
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
  BOARDS, PIECES, FRAMES, TITLES, ACHIEVEMENTS, titleFor, evaluateAchievements, evaluateCosmetics,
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

test('progress v2：v1 旧档迁移，保留解锁/胜负/最佳手数并写回 v2', () => {
  const game = fakeSaveGame({
    'progress.v1': { unlocked: 5, wins: { 1: 2, 2: 1 }, losses: { 3: 1 }, bestMoves: { 1: 20 }, plays: 4 },
  });
  const progress = createProgress(game);
  assert.equal(progress.unlocked, 5);
  assert.equal(progress.winCount(1), 2);
  assert.equal(progress.lossCount(3), 1);
  assert.equal(progress.bestMoves(1), 20);
  assert.equal(progress.clearedCount(), 2);
  assert.equal(progress.title.name, '汉界棋士');
  assert.ok(game.save.get('progress.v2'), '迁移后应写回 progress.v2');
  assert.equal(game.save.get('progress.v1'), null, '旧档应被删除');
});

test('progress v2：recordMatch 驱动称号晋升/成就/棋力/外观/每日首胜', () => {
  const game = fakeSaveGame();
  const progress = createProgress(game);
  progress.reset('all');
  const first = progress.recordMatch({ levelId: 3, kind: 'win', reason: 'checkmate', plies: 18, seconds: 80, undo: 0, hint: 0, day: '2026-12-01' });
  assert.equal(first.unlockNew, true);
  assert.equal(first.unlockedLevel, 4);
  assert.equal(first.titleUp.from.name, '初入弈境');
  assert.equal(first.titleUp.to.name, '楚河新客');
  assert.equal(first.dailyFirstWin, true);
  assert.ok(first.achievements.some((a) => a.id === 'first_win'));
  assert.ok(first.achievements.some((a) => a.id === 'quick_mate'));
  assert.ok(first.ratingDelta > 0, '赢棋棋力应上涨');
  assert.equal(progress.player.games, 1);
  // 同一天再赢：不算每日首胜
  const second = progress.recordMatch({ levelId: 4, kind: 'win', plies: 40, seconds: 90, day: '2026-12-01' });
  assert.equal(second.dailyFirstWin, false);
  assert.equal(progress.unlocked, 5);
  assert.equal(progress.stats.winStreak, 2);
  // 次日首胜：连续天数 +1
  const third = progress.recordMatch({ levelId: 4, kind: 'win', plies: 42, seconds: 95, day: '2026-12-02' });
  assert.equal(third.dailyFirstWin, true);
  assert.equal(progress.stats.daily.streak, 2);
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
  // 通关 2 阶解锁水墨宣纸
  progress.recordMatch({ levelId: 1, kind: 'win', plies: 30, seconds: 60, day: '2026-12-01' });
  progress.recordMatch({ levelId: 2, kind: 'win', plies: 30, seconds: 60, day: '2026-12-01' });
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
  const snap = {
    winsTotal: 1, plays: 1, clearedCount: 1, maxWinStreak: 1, noHintWins: 1,
    noUndoWins: 0, quickMateWins: 0, clean5: false, aiReviews: 0,
    achievements: {}, winsByLevel: { 1: 1 }, dailyStreak: 1, dailyFirstWin: true,
  };
  const unlocked = evaluateAchievements(snap).map((a) => a.id);
  assert.deepEqual(unlocked.sort(), ['daily1', 'first_win', 'no_hint'].sort());
  const owned = ['board.wood', 'piece.ivory'];
  const cosmetics = evaluateCosmetics(Object.assign({}, snap, { clearedCount: 2 }), owned).map((c) => c.id);
  assert.ok(cosmetics.includes('board.ink'));
  const already = evaluateCosmetics(Object.assign({}, snap, { clearedCount: 2 }), owned.concat('board.ink')).map((c) => c.id);
  assert.ok(!already.includes('board.ink'), '已拥有的外观不应重复解锁');
});

test('settings v2：AI 复盘成长/今日手风开关持久化', () => {
  const game = fakeSaveGame();
  const settings = createSettings(game);
  assert.equal(settings.sound, true);
  assert.equal(settings.aiLearn, true);
  assert.equal(settings.mood, true);
  assert.equal(settings.toggleAiLearn(), false);
  assert.equal(settings.toggleMood(), false);
  const again = createSettings(game);
  assert.equal(again.aiLearn, false);
  assert.equal(again.mood, false);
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
  assert.equal(info.unlockedLevel, 4);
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
  assert.ok(cosmetic, '首胜应解锁新外观（夜弈星河）');
  const master = ri.items.find((it) => it.type === 'master');
  assert.ok(master, '首次通关应解锁棋士画像');
  assert.ok(ri.items.some((it) => it.type === 'achievement'), '应展示新成就');
  assert.equal(scene.debug.equipReward(cosmetic.id), true, '一键装备应成功');
  assert.equal(app.progress.cosmetics.equipped.board, cosmetic.id);
  assert.equal(scene.debug.rewardInfo().preview.id, cosmetic.id, '装备后应显示皮肤预览');
  scene.debug.closeRewards();
  assert.equal(scene.debug.rewardInfo().open, false);
  assert.equal(scene.debug.resultInfo().rewardsOpen, false);
  assert.equal(app.progress.unseen.total, 0, '看过后未读清空');
  // 关闭后还能重新打开（结算横幅）
  assert.equal(scene.debug.openRewards(), true);
  scene.debug.closeRewards();
});

test('v1.2 悔棋之约：达成一子定乾坤后，低阶悔棋=直接重开本局', async () => {
  const { game, app } = await boot();
  app.progress.reset('all');
  // 先造出 clean5 成就（无提示、无悔棋赢下第 5 阶）
  const clean = app.progress.recordMatch({ levelId: 5, kind: 'win', plies: 44, seconds: 120, undo: 0, hint: 0, day: '2026-12-03' });
  assert.ok(clean.achievements.some((a) => a.id === 'clean5'));
  assert.equal(app.progress.hasHonor(), true);
  // v1.4：第 4 阶起落子无悔（悔棋本就不可用），悔棋之约只影响 1-3 阶
  app.match = { levelId: 3 };
  game.setScene('play');
  const scene = game.scene;
  scene.debug.setAutoAi(false);
  scene.debug.loadFen(INITIAL_FEN);
  scene.debug.playUserMove(70, 67);
  assert.equal(scene.debug.status().moveCount, 1);
  const restartsBefore = app.progress.stats.restarts;
  tapAt(game, 57, 566); // 此时按钮语义为「重开」
  const st = scene.debug.status();
  assert.equal(st.moveCount, 0, '重开后手数归零');
  assert.equal(st.levelId, 3, '重开仍停在本阶');
  assert.equal(app.progress.stats.restarts, restartsBefore + 1, '重开次数应记录');
});

test('v1.2 progress：未读/标记已读/时间线/导出/重开记录', () => {
  const game = fakeSaveGame();
  const progress = createProgress(game);
  progress.reset('all');
  assert.equal(progress.unseen.total, 0, '默认外观不算未读');
  const rec = progress.recordMatch({ levelId: 3, kind: 'win', plies: 18, seconds: 80, undo: 0, hint: 0, day: '2026-12-02' });
  assert.equal(rec.firstClear, true);
  assert.equal(rec.masters.length, 1);
  const u = progress.unseen;
  assert.ok(u.achievements.length >= 1);
  assert.ok(u.cosmetics.length >= 1);
  assert.equal(u.masters.length, 1);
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
  assert.ok(timeline.some((item) => item.kind === 'match'));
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
  progress.recordMatch({ levelId: 1, kind: 'win', plies: 30, seconds: 60, day: '2026-12-01' });
  progress.recordMatch({ levelId: 2, kind: 'win', plies: 30, seconds: 60, day: '2026-12-01' });
  assert.ok(progress.cosmetics.owned.includes('frame.cloud'), '通关 2 阶应解锁流云纹');
  assert.equal(progress.equipCosmetic('frame.cloud'), true);
  assert.equal(progress.cosmetics.equipped.frame, 'frame.cloud');
  const frames = progress.cosmeticList('frame');
  assert.equal(frames.length, FRAMES.length);
  assert.ok(frames.find((f) => f.id === 'frame.cloud').equipped);
});
