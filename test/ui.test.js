// test/ui.test.js — v1.4 外观可读性 / 收藏分类 / 头像框硬门禁。
// 纯函数门禁（WCAG 对比度）不需要启动游戏；渲染与收藏页用无头 canvas 实跑，保证 Node 无 document 不崩。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCanvas } from '@napi-rs/canvas';
import { BOARDS, PIECES, FRAMES, cosmeticDef } from '../src/game/cosmetics.js';
import {
  BOARD_TOKENS, PIECE_TOKENS,
  parseColor, compositeColor, relativeLuminance, contrastRatio,
  pieceFaceColor, pieceRimColor, boardCenterColor, pieceLabelContrast, pieceRimContrast,
} from '../src/render/skins.js';
import {
  FRAME_TOKENS, frameTokenById, drawAvatarFrame, DEFAULT_FRAME_ID,
} from '../src/render/avatar-frames.js';
import { createBoardPainter } from '../src/render/board.js';
import { createPiecePainter } from '../src/render/pieces.js';
import { createHeadlessApp } from '../tools/lib/common.mjs';

const SIDES = ['red', 'black'];

function sameIds(a, b) {
  if (a.length !== b.length) return false;
  const sb = b.slice().sort();
  return a.slice().sort().every((id, i) => id === sb[i]);
}

function fakeGame(canvas, equipped) {
  return { renderer: { dpr: 1, canvas }, app: { progress: { cosmetics: { equipped } } } };
}

async function boot() {
  const env = await createHeadlessApp({ dpr: 1 });
  return { game: env.game, app: env.game.app };
}

function tapAt(game, x, y) {
  game.input.setPointer(x, y, true);
  game.step(1 / 60);
  game.input.setPointer(x, y, false);
  game.step(1 / 60);
}

// ---------------------------------------------------------------------------
// id 对齐（cosmetics 是唯一数据源，渲染 token 必须一一对应）
// ---------------------------------------------------------------------------

test('外观 id 对齐：cosmetics ↔ skins tokens（8 棋盘 / 8 棋子）', () => {
  assert.equal(BOARD_TOKENS.length, BOARDS.length);
  assert.ok(sameIds(BOARD_TOKENS.map((t) => t.id), BOARDS.map((d) => d.id)),
    '棋盘 token id 必须与 cosmetics.BOARDS 一致：' + BOARD_TOKENS.map((t) => t.id));
  assert.equal(PIECE_TOKENS.length, PIECES.length);
  assert.ok(sameIds(PIECE_TOKENS.map((t) => t.id), PIECES.map((d) => d.id)),
    '棋子 token id 必须与 cosmetics.PIECES 一致：' + PIECE_TOKENS.map((t) => t.id));
  for (const tk of PIECE_TOKENS) {
    for (const side of SIDES) {
      assert.ok(Array.isArray(tk.faces[side]) && tk.faces[side].length >= 5, tk.id + '.' + side + ' 需要 5 档子面渐变');
      assert.ok(tk.label && tk.label[side], tk.id + '.' + side + ' 需要字色');
      assert.ok(tk.outerRing, tk.id + ' 需要外缘环色');
    }
  }
  for (const tk of BOARD_TOKENS) {
    assert.equal(tk.surface.grad.length, 4, tk.id + ' 纸面渐变需要 4 档');
    assert.ok(tk.grid.line && tk.preview && tk.preview.surface, tk.id + ' 缺格线/预览色');
  }
  assert.equal(cosmeticDef('board.wood').type, 'board');
  assert.equal(cosmeticDef('piece.amber').type, 'pieces');
  assert.equal(cosmeticDef('frame.crane').type, 'frame');
});

test('外观 id 对齐：cosmetics ↔ avatar-frames（6 头像框）', () => {
  assert.equal(FRAME_TOKENS.length, FRAMES.length);
  assert.ok(sameIds(FRAME_TOKENS.map((t) => t.id), FRAMES.map((d) => d.id)),
    '头像框 token id 必须与 cosmetics.FRAMES 一致：' + FRAME_TOKENS.map((t) => t.id));
  const fallback = frameTokenById('frame.unknown-id');
  assert.equal(fallback.id, DEFAULT_FRAME_ID, '未知 id 必须回退默认头像框，不允许抛错');
});

// ---------------------------------------------------------------------------
// WCAG 纯函数（门禁的度量基础）
// ---------------------------------------------------------------------------

test('WCAG 工具：颜色解析 / 叠色 / 已知黑白对比度 21', () => {
  assert.equal(contrastRatio('#000000', '#ffffff'), 21);
  assert.equal(contrastRatio('#ffffff', '#000000'), 21);
  assert.equal(parseColor('#fff').r, 255);
  assert.equal(parseColor('rgba(12, 34, 56, 0.5)').a, 0.5);
  assert.equal(parseColor('not-a-color'), null);
  const half = compositeColor('rgba(255,255,255,0.5)', '#000000');
  assert.ok(Math.abs(half.r - 127.5) < 0.01 && Math.abs(half.g - 127.5) < 0.01 && Math.abs(half.b - 127.5) < 0.01);
  assert.ok(relativeLuminance('#ffffff') > relativeLuminance('#808080'));
  // 子面/外缘/棋盘中心取色都是可计算的纯色
  for (const tk of PIECE_TOKENS) {
    for (const side of SIDES) {
      assert.ok(pieceFaceColor(tk, side), tk.id + '.' + side + ' 子面中位色');
      assert.ok(pieceRimColor(tk, side), tk.id + '.' + side + ' 外缘色');
    }
  }
  for (const tk of BOARD_TOKENS) assert.ok(boardCenterColor(tk), tk.id + ' 中心区底色');
});

// ---------------------------------------------------------------------------
// 可读性硬门禁（docs/CONTRACT.md §14.4）
// ---------------------------------------------------------------------------

test('可读性门禁：每个棋子字色 vs 子面中位色 ≥ 4.0（8 棋子 × 红黑）', () => {
  const failures = [];
  for (const tk of PIECE_TOKENS) {
    for (const side of SIDES) {
      const c = pieceLabelContrast(tk, side);
      if (!(c >= 4.0)) failures.push(tk.id + '.' + side + ' = ' + c.toFixed(2));
    }
  }
  assert.deepEqual(failures, [], '字色对比度不足（需 ≥ 4.0）：' + failures.join('，'));
});

test('可读性门禁：棋子外缘 vs 每个棋盘中心区底色 ≥ 1.6（8 × 8 × 红黑）', () => {
  const failures = [];
  let worst = { text: '', c: Infinity };
  for (const piece of PIECE_TOKENS) {
    for (const side of SIDES) {
      for (const board of BOARD_TOKENS) {
        const c = pieceRimContrast(piece, side, board);
        if (c < worst.c) worst = { text: piece.id + '.' + side + ' × ' + board.id, c };
        if (!(c >= 1.6)) failures.push(piece.id + '.' + side + ' × ' + board.id + ' = ' + c.toFixed(2));
      }
    }
  }
  assert.deepEqual(failures, [], '棋子外缘在浅色/深色棋盘上看不清（需 ≥ 1.6）：' + failures.join('，'));
  assert.ok(worst.c >= 1.6, '最差组合 ' + worst.text + ' 仅 ' + worst.c.toFixed(2));
});

test('默认外观回归：piece.ivory / board.wood 保持 v1.0 观感（不加字底衬等新机制）', () => {
  const ivory = PIECE_TOKENS.find((t) => t.id === 'piece.ivory');
  assert.deepEqual(ivory.faces.red, ['#fcf1d4', '#f6e5bd', '#ecd2a0', '#d9b87e', '#bd9456']);
  assert.equal(ivory.outerRing, 'rgba(84,50,19,0.68)');
  assert.equal(ivory.label.red, '#a3281a');
  assert.equal(ivory.label.black, '#272118');
  assert.equal(ivory.labelPad, undefined, '默认棋子不应带字底衬（保持原观感）');
  assert.equal(ivory.labelHalo, undefined, '默认棋子不应带字晕（保持原观感）');
  assert.equal(ivory.outerRingWidth, undefined, '默认棋子外圈线宽不变');
  const wood = BOARD_TOKENS.find((t) => t.id === 'board.wood');
  assert.deepEqual(wood.surface.grad, ['#f4e5c0', '#ecd6a9', '#e4cb98', '#d3b27c']);
  assert.deepEqual(wood.frame.grad, ['#8a5f36', '#6d4728', '#55361d', '#3d2613', '#2a190b']);
});

// ---------------------------------------------------------------------------
// 渲染不抛：棋盘 / 棋子 / 头像框（Node 无 document）
// ---------------------------------------------------------------------------

test('渲染不抛：8 棋盘 + 8 棋子（Node 无 document，矢量直绘兜底）', () => {
  const canvas = createCanvas(360, 640);
  const ctx = canvas.getContext('2d');
  for (const board of BOARD_TOKENS) {
    const painter = createBoardPainter(fakeGame(canvas, { board: board.id, pieces: 'piece.ivory', frame: 'frame.simple' }));
    assert.doesNotThrow(() => painter.draw(ctx), '棋盘渲染失败：' + board.id);
    assert.equal(painter.skinId(), board.id);
  }
  for (const piece of PIECE_TOKENS) {
    const painter = createPiecePainter(fakeGame(canvas, { board: 'board.wood', pieces: piece.id, frame: 'frame.simple' }));
    assert.doesNotThrow(() => {
      painter.draw(ctx, 4, 60, 60);
      painter.draw(ctx, -7, 120, 120);
    }, '棋子渲染失败：' + piece.id);
    assert.equal(painter.skinId(), piece.id);
  }
});

test('头像框：6 个 token 在 50px / 70px 绘制不抛、返回 token、只在印章外圈', () => {
  const canvas = createCanvas(260, 260);
  const ctx = canvas.getContext('2d');
  for (const token of FRAME_TOKENS) {
    assert.doesNotThrow(() => drawAvatarFrame(ctx, 130, 130, 70, token), token.id + ' 70px');
    assert.doesNotThrow(() => drawAvatarFrame(ctx, 70, 70, 50, token.id, { angle: -0.045 }), token.id + ' 50px');
    assert.doesNotThrow(() => drawAvatarFrame(ctx, 130, 130, 21, token, { glow: false }), token.id + ' 缩略图');
    const used = drawAvatarFrame(ctx, 130, 130, 70, token);
    assert.equal(used.id, token.id, '应返回实际绘制 token');
    // 环半径一律在印章外接圆（0.707×边长）之外，保证不压印章文字
    for (const ringDef of token.rings) {
      assert.ok(ringDef.rf >= 0.72, token.id + ' 环半径 ' + ringDef.rf + ' 会压到印章');
    }
  }
  // 非法/边界输入：不抛、返回回退 token
  assert.equal(drawAvatarFrame(ctx, 50, 50, 0, 'frame.cloud').id, 'frame.cloud');
  assert.equal(drawAvatarFrame(ctx, 50, 50, NaN, 'frame.cloud').id, 'frame.cloud');
  assert.doesNotThrow(() => drawAvatarFrame(ctx, 50, 50, 50, 'frame.unknown', { alpha: 0 }));
  assert.equal(frameTokenById(null).id, DEFAULT_FRAME_ID);
});

// ---------------------------------------------------------------------------
// 收藏页：三分类 + 装备 + 棋力档案外圈
// ---------------------------------------------------------------------------

test('收藏页：三分类切换 / 点按装备头像框 / 棋力档案印章外圈渲染', async () => {
  const { game, app } = await boot();
  app.progress.reset('all');
  // 通关 2 阶 → 解锁 board.ink / frame.cloud
  app.progress.recordMatch({ levelId: 1, kind: 'win', reason: 'checkmate', plies: 30, seconds: 60, day: '2026-12-01' });
  app.progress.recordMatch({ levelId: 2, kind: 'win', reason: 'checkmate', plies: 30, seconds: 60, day: '2026-12-01' });
  app.go('collection');
  game.step(1 / 60);
  game.render();
  const scene = game.scene;
  assert.equal(scene.debug.getTab(), 'profile');
  scene.debug.setTab('skins');
  game.step(1 / 60);
  game.render();
  assert.equal(scene.debug.getCategory(), 'board');

  // 分类切换条（真实点击命中）：切到「头像框」
  const cats = scene.debug.categoryRects();
  assert.equal(cats.length, 3, '收藏页应有 棋盘/棋子/头像框 三个分类');
  tapAt(game, cats[2].x + cats[2].w / 2, cats[2].y + cats[2].h / 2);
  assert.equal(scene.debug.getCategory(), 'frame');
  assert.equal(scene.debug.status().category, 'frame');
  for (let i = 0; i < 4; i += 1) { game.step(1 / 60); game.render(); }

  // 6 张头像框卡片全部展示；默认素心环已装备；流云纹已解锁
  const cards = scene.debug.cardRects();
  assert.equal(cards.length, FRAMES.length, '头像框分类应展示全部 6 个头像框');
  assert.ok(cards.find((c) => c.id === 'frame.simple').equipped, '默认应装备素心环');
  const cloud = cards.find((c) => c.id === 'frame.cloud');
  assert.ok(cloud && cloud.unlocked, '通关 2 阶后流云纹应已解锁');

  // 点按已解锁头像框卡片 → 装备
  tapAt(game, cloud.x + cloud.w / 2, cloud.y + cloud.h / 2);
  assert.equal(app.progress.cosmetics.equipped.frame, 'frame.cloud', '点按已解锁头像框应立即装备');
  game.step(1 / 60);
  game.render();

  // 棋力档案：称号卡印章外圈按已装备头像框绘制，渲染不抛
  scene.debug.setTab('profile');
  assert.doesNotThrow(() => { for (let i = 0; i < 4; i += 1) { game.step(1 / 60); game.render(); } });

  // 棋盘 / 棋子分类各 8 张卡片，渲染不抛
  for (const id of ['board', 'pieces']) {
    assert.equal(scene.debug.setCategory(id), true);
    assert.equal(scene.debug.categoryRects().length, 3);
    const list = scene.debug.cardRects();
    assert.equal(list.length, id === 'board' ? BOARDS.length : PIECES.length);
    for (let i = 0; i < 3; i += 1) { game.step(1 / 60); game.render(); }
  }
  // 最后回到头像框分类，确保页面状态自洽
  scene.debug.setCategory('frame');
  game.step(1 / 60);
  game.render();
  assert.equal(scene.debug.getCategory(), 'frame');
  assert.equal(scene.debug.cardRects().length, FRAMES.length);
});
