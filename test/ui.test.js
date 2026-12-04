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
  FRAME_TOKENS, frameTokenById, drawAvatarFrame, drawAvatarFrameMini, DEFAULT_FRAME_ID,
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

test('迷你头像框（对局 HUD 30px 卡）：6 token × 26/30px 不抛、返回 token、非法输入优雅降级', () => {
  const canvas = createCanvas(120, 120);
  const ctx = canvas.getContext('2d');
  for (const token of FRAME_TOKENS) {
    for (const size of [26, 30]) {
      assert.doesNotThrow(() => drawAvatarFrameMini(ctx, 60, 60, size, token),
        token.id + ' ' + size + 'px 迷你头像框渲染失败');
    }
    // play.js HUD 实际调用：28px + alpha；返回实际使用的 token
    const used = drawAvatarFrameMini(ctx, 60, 60, 28, token.id, { alpha: 0.85 });
    assert.equal(used.id, token.id, '迷你头像框应返回实际使用的 token');
    // 可选 glow 只在显式开启时绘制，且不改变返回值
    assert.doesNotThrow(() => drawAvatarFrameMini(ctx, 60, 60, 28, token, { glow: true, alpha: 0.5, angle: -0.045 }));
  }
  // 未知 id / null → 回退默认「素心环」，不抛
  assert.equal(drawAvatarFrameMini(ctx, 60, 60, 28, 'frame.unknown-id').id, DEFAULT_FRAME_ID);
  assert.equal(drawAvatarFrameMini(ctx, 60, 60, 28, null).id, DEFAULT_FRAME_ID);
  // 非法 size / 圆心：只返回 token，不绘制、不抛
  for (const bad of [0, -8, 2, NaN, Infinity, null]) {
    assert.doesNotThrow(() => drawAvatarFrameMini(ctx, 60, 60, bad, 'frame.cloud'), 'size=' + bad);
    assert.equal(drawAvatarFrameMini(ctx, 60, 60, bad, 'frame.cloud').id, 'frame.cloud');
  }
  // ctx 无效：不绘制、不抛错
  for (const badCtx of [null, {}, { save() {} }]) {
    assert.doesNotThrow(() => drawAvatarFrameMini(badCtx, 60, 60, 28, 'frame.gold'));
    assert.equal(drawAvatarFrameMini(badCtx, 60, 60, 28, 'frame.gold').id, 'frame.gold');
  }
  assert.doesNotThrow(() => drawAvatarFrameMini(ctx, NaN, 60, 28, 'frame.gold'));
  // alpha=0 → 不落笔；正常 alpha → 确实画出可见笔画（不是空转）
  const cv = createCanvas(80, 80);
  const c2 = cv.getContext('2d');
  const countAlpha = () => {
    const data = c2.getImageData(0, 0, 80, 80).data;
    let n = 0;
    for (let i = 3; i < data.length; i += 4) if (data[i] > 0) n += 1;
    return n;
  };
  drawAvatarFrameMini(c2, 40, 40, 28, 'frame.gold', { alpha: 0 });
  assert.equal(countAlpha(), 0, 'alpha=0 不应绘制任何像素');
  const drawn = drawAvatarFrameMini(c2, 40, 40, 28, 'frame.gold');
  assert.equal(drawn.id, 'frame.gold');
  assert.ok(countAlpha() > 100, '28px 迷你头像框应有可见笔画像素（实际画出 ' + countAlpha() + ' 像素）');
  // 同一帧连续调用不泄漏：save/restore 成对，变换与 globalAlpha 必须复位
  const cv2 = createCanvas(20, 20);
  const c3 = cv2.getContext('2d');
  c3.fillStyle = '#000000';
  c3.fillRect(0, 0, 20, 20);
  for (let i = 0; i < 50; i += 1) {
    drawAvatarFrameMini(c3, 10, 10, 28, FRAME_TOKENS[i % FRAME_TOKENS.length], { alpha: 0.4 });
  }
  c3.fillStyle = '#ffffff';
  c3.fillRect(0, 0, 1, 1);
  const px = c3.getImageData(0, 0, 1, 1).data;
  assert.deepEqual([px[0], px[1], px[2], px[3]], [255, 255, 255, 255],
    '连续调用后画布状态未复位（save/restore 泄漏或 globalAlpha 未还原）');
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
  // v1.5-A：只对已装备的头像框卡标注「已装备 · 对局可见」（对局 HUD 联动说明）
  assert.equal(cards.find((c) => c.id === 'frame.simple').note, '已装备 · 对局可见');
  assert.equal(cloud.note, '', '未装备的头像框卡不应显示联动标注');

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
  // 装备流云纹后：标注跟到已装备卡，未装备卡不显示
  const finalCards = scene.debug.cardRects();
  assert.equal(finalCards.find((c) => c.id === 'frame.cloud').note, '已装备 · 对局可见');
  assert.equal(finalCards.find((c) => c.id === 'frame.simple').note, '');
});

test('棋缘设置面板：4 开关（复盘成长/今日手风/悔棋之约/对局指引）布局不溢出、点按同步 settings', async () => {
  const { game, app } = await boot();
  app.go('collection');
  game.step(1 / 60);
  game.render();
  const scene = game.scene;
  assert.equal(scene.debug.getTab(), 'profile');

  const info = scene.debug.settingsInfo();
  assert.deepEqual(Object.keys(info.toggles).sort(), ['guide', 'honor', 'learn', 'mood']);
  // 状态与 app.settings 同步（防御式默认开启）
  assert.equal(info.learn, app.settings.aiLearn !== false);
  assert.equal(info.mood, app.settings.mood !== false);
  assert.equal(info.honor, app.settings.honor !== false);
  assert.equal(info.guide, app.settings.guide !== false);

  // 布局：四行开关在 360×640 内、不压到 y=580 的导出/上传按钮、四行互不重叠
  const order = ['learn', 'mood', 'honor', 'guide'];
  let prev = null;
  for (const key of order) {
    const r = info.toggles[key];
    assert.ok(r.w >= 40 && r.h >= 20, key + ' 开关热区过小');
    assert.ok(r.x >= 14 && r.x + r.w <= 346, key + ' 开关横向溢出');
    assert.ok(r.y >= 436 && r.y + r.h <= 580, key + ' 开关纵向越界或压到导出按钮');
    if (prev) assert.ok(r.y >= prev.y + prev.h + 4, key + ' 与上一个开关重叠');
    prev = r;
  }

  const tapToggle = (key) => {
    const r = scene.debug.settingsInfo().toggles[key];
    tapAt(game, r.x + r.w / 2, r.y + r.h / 2);
  };
  // 今日手风（既有开关）：真实点按命中 → 切换 → 再点恢复
  const before = scene.debug.settingsInfo();
  tapToggle('mood');
  assert.equal(scene.debug.settingsInfo().mood, !before.mood, '点按今日手风开关应切换');
  tapToggle('mood');
  assert.equal(scene.debug.settingsInfo().mood, before.mood, '再次点按今日手风应恢复');
  // 悔棋之约 / 对局指引：Lead 的 settings 提供 toggle 时验证联动（旧档无该 API 时跳过）
  if (typeof app.settings.toggleHonor === 'function') {
    const h0 = scene.debug.settingsInfo().honor;
    tapToggle('honor');
    assert.equal(scene.debug.settingsInfo().honor, !h0, '点按悔棋之约应同步 app.settings.honor');
    assert.equal(app.settings.honor, !h0);
    tapToggle('honor');
    assert.equal(scene.debug.settingsInfo().honor, h0);
  }
  if (typeof app.settings.toggleGuide === 'function') {
    const g0 = scene.debug.settingsInfo().guide;
    tapToggle('guide');
    assert.equal(scene.debug.settingsInfo().guide, !g0, '点按对局指引应同步 app.settings.guide');
    tapToggle('guide');
    assert.equal(scene.debug.settingsInfo().guide, g0);
  }
  // 四行开关完整重绘（含 toast）不抛
  assert.doesNotThrow(() => { for (let i = 0; i < 4; i += 1) { game.step(1 / 60); game.render(); } });
});
