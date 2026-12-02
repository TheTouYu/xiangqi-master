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
  app.progress.reset();
  app.match = { levelId: 3 };
  game.setScene('play');
  const scene = game.scene;
  scene.debug.setAutoAi(false);
  scene.debug.loadFen(INITIAL_FEN);
  scene.debug.finish('win');
  for (let i = 0; i < 30; i += 1) game.step(1 / 60);
  tapAt(game, 242, 539); // 返回选关（无解锁布局）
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
