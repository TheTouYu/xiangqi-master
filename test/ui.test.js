// test/ui.test.js — v1.4 外观可读性 / 头像框 + v1.5-B 战报特效 / 军师推演层 / 收藏四分类与设置五行的硬门禁。
// 纯函数门禁（WCAG 对比度）不需要启动游戏；渲染与收藏页用无头 canvas 实跑，保证 Node 无 document 不崩。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createCanvas } from '@napi-rs/canvas';
import { BOARDS, PIECES, FRAMES, EFFECTS, cosmeticDef } from '../src/game/cosmetics.js';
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
import {
  BATTLE_EFFECTS, BATTLE_DEFAULT_EFFECT, BATTLE_DURATION, BATTLE_BIG_MAX,
  battleTemplate, createBattleFx, setBattleReduced, setBattleEffect, pushBattleFx,
  updateBattleFx, battleShakeOffset, drawBattleFx, battleFxInfo,
} from '../src/render/battle-fx.js';
import {
  FORECAST_REVEAL_INTERVAL, FORECAST_TITLE,
  normalizeForecastSteps, revealStepCount, layoutForecast, drawForecastLayer,
} from '../src/render/forecast-layer.js';
import { BOARD } from '../src/config.js';
import { createHeadlessApp, registerFonts } from '../tools/lib/common.mjs';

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

function ctx360() {
  registerFonts({ quiet: true });
  const canvas = createCanvas(360, 640);
  return { canvas, ctx: canvas.getContext('2d') };
}

function brightAt(canvas, x, y) {
  const d = canvas.getContext('2d').getImageData(x, y, 1, 1).data;
  return d[0] + d[1] + d[2];
}

const FORECAST_STEPS = [
  { side: 'red', from: 70, to: 67, notation: '炮二平五', captured: null, capturedLabel: null, check: false, mate: false },
  { side: 'black', from: 7, to: 24, notation: '马8进7', captured: 24, capturedLabel: '兵', check: true, mate: false },
  { side: 'red', from: 88, to: 69, notation: '马二进三', captured: null, capturedLabel: null, check: false, mate: true },
];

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
  assert.equal(cosmeticDef('fx.ink').type, 'effect');
});

test('外观 id 对齐：cosmetics ↔ avatar-frames（6 头像框）', () => {
  assert.equal(FRAME_TOKENS.length, FRAMES.length);
  assert.ok(sameIds(FRAME_TOKENS.map((t) => t.id), FRAMES.map((d) => d.id)),
    '头像框 token id 必须与 cosmetics.FRAMES 一致：' + FRAME_TOKENS.map((t) => t.id));
  const fallback = frameTokenById('frame.unknown-id');
  assert.equal(fallback.id, DEFAULT_FRAME_ID, '未知 id 必须回退默认头像框，不允许抛错');
});

test('v1.5-B 新解锁条件（契约 §16.4）：条件文案与新曲线一致，特效皮肤 4 款', () => {
  assert.equal(EFFECTS.length, 4, '特效皮肤应有 4 款（闪击/墨溅/金印/涟漪）');
  assert.deepEqual(EFFECTS.map((d) => d.id), ['fx.flash', 'fx.ink', 'fx.seal', 'fx.ripple']);
  const cases = [
    ['board.ink', '通关 3 阶'],
    ['board.jade', '累计胜 6 局'],
    ['board.night', '无提示、无悔棋累计胜 3 局'],
    ['board.snow', '连续 3 天每日首胜'],
    ['board.gold', '通关全部 10 阶'],
    ['board.bamboo', '通关 5 阶'],
    ['board.dusk', '累计胜 25 局'],
    ['piece.ebony', '达成三连胜'],
    ['piece.jade', '累计胜 10 局'],
    ['piece.cinnabar', '无提示、无悔棋赢下第 5 阶'],
    ['piece.glass', '通关 7 阶'],
    ['piece.porcelain', '通关 4 阶'],
    ['piece.iron', '累计胜 15 局'],
    ['piece.amber', '通关 8 阶'],
    ['frame.cloud', '累计胜 5 局'],
    ['frame.bamboo', '累计胜 12 局'],
    ['frame.gold', '通关 6 阶'],
    ['frame.star', '达成「五连胜」成就'],
    ['frame.crane', '通关全部 10 阶'],
    ['fx.flash', '默认拥有'],
    ['fx.ink', '累计吃子 20'],
    ['fx.seal', '累计 3 次绝杀'],
    ['fx.ripple', '单局被将军 10 次后反杀'],
  ];
  for (const [id, text] of cases) {
    const found = cosmeticDef(id);
    assert.ok(found, id + ' 未在 cosmetics 中定义');
    assert.equal(found.def.conditionText, text, id + ' 条件文案应为「' + text + '」');
    assert.ok(Number.isInteger(found.def.rarity) && found.def.rarity >= 0, id + ' 需要 rarity');
  }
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
    for (const ringDef of token.rings) {
      assert.ok(ringDef.rf >= 0.72, token.id + ' 环半径 ' + ringDef.rf + ' 会压到印章');
    }
  }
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
    const used = drawAvatarFrameMini(ctx, 60, 60, 28, token.id, { alpha: 0.85 });
    assert.equal(used.id, token.id, '迷你头像框应返回实际使用的 token');
    assert.doesNotThrow(() => drawAvatarFrameMini(ctx, 60, 60, 28, token, { glow: true, alpha: 0.5, angle: -0.045 }));
  }
  assert.equal(drawAvatarFrameMini(ctx, 60, 60, 28, 'frame.unknown-id').id, DEFAULT_FRAME_ID);
  assert.equal(drawAvatarFrameMini(ctx, 60, 60, 28, null).id, DEFAULT_FRAME_ID);
  for (const bad of [0, -8, 2, NaN, Infinity, null]) {
    assert.doesNotThrow(() => drawAvatarFrameMini(ctx, 60, 60, bad, 'frame.cloud'), 'size=' + bad);
    assert.equal(drawAvatarFrameMini(ctx, 60, 60, bad, 'frame.cloud').id, 'frame.cloud');
  }
  for (const badCtx of [null, {}, { save() {} }]) {
    assert.doesNotThrow(() => drawAvatarFrameMini(badCtx, 60, 60, 28, 'frame.gold'));
    assert.equal(drawAvatarFrameMini(badCtx, 60, 60, 28, 'frame.gold').id, 'frame.gold');
  }
  assert.doesNotThrow(() => drawAvatarFrameMini(ctx, NaN, 60, 28, 'frame.gold'));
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
// v1.5-B 战报大字 + 特效（契约 §16.2）
// ---------------------------------------------------------------------------

test('战报模板：7 种 kind 冻结文案 / tone / 大字 ≤4 字，未知 kind 返回 null', () => {
  const cases = [
    ['check-give', '将！', '一将抢先 · 对手须应', 'gold'],
    ['check-take', '解将！', '你被将军 · 先解围再反击', 'red'],
    ['capture', '吃！', '得子', 'gold'],
    ['capture-taken', '失子！', '对手吃了你的子', 'red'],
    ['mate', '绝杀！', '将军无解 · 胜负已定', 'gold'],
    ['draw', '和棋', '势均力敌 · 握手言和', 'dim'],
    ['timeout', '超时', '时间用尽 · 本局判负', 'ice'],
  ];
  for (const [kind, big, small, tone] of cases) {
    const t = battleTemplate(kind);
    assert.ok(t, kind + ' 模板缺失');
    assert.equal(t.kind, kind);
    assert.equal(t.big, big, kind + ' 大字应为 ' + big);
    assert.equal(t.small, small, kind + ' 小字应为 ' + small);
    assert.equal(t.tone, tone, kind + ' tone 应为 ' + tone);
    assert.ok(Array.from(t.big).length <= BATTLE_BIG_MAX, kind + ' 大字超过 4 字');
  }
  // 冻通常量
  assert.deepEqual(BATTLE_EFFECTS, ['flash-cut', 'ink-splash', 'seal-burst', 'ripple']);
  assert.equal(BATTLE_DEFAULT_EFFECT, 'flash-cut');
  assert.equal(BATTLE_DURATION, 1.15);
  assert.equal(BATTLE_BIG_MAX, 4);
  // 动态文案
  assert.equal(battleTemplate('capture', { label: '车' }).small, '得车');
  assert.equal(battleTemplate('capture-taken', { label: '炮' }).small, '对手吃了你的炮');
  assert.equal(battleTemplate('draw', { reasonText: '三次重复局面' }).small, '三次重复局面');
  // 非法输入：不抛、返回 null
  for (const bad of [null, undefined, '', 'nope', 42, {}]) {
    assert.equal(battleTemplate(bad), null, '未知 kind 应返回 null：' + String(bad));
  }
});

test('战报队列：同 kind 0.35s 内重置、不同 kind 排队 ≤2、播完自动补位', () => {
  const st = createBattleFx();
  assert.equal(pushBattleFx(st, { kind: 'check-give' }), true);
  assert.equal(pushBattleFx(st, { kind: 'capture', label: '车' }), true);
  assert.equal(pushBattleFx(st, { kind: 'mate' }), true);
  assert.equal(pushBattleFx(st, { kind: 'draw' }), false, '队列已满（2 条）应拒绝第 4 条');
  let info = battleFxInfo(st);
  assert.equal(info.queue, 2, '队列最多 2 条');
  assert.equal(info.active.kind, 'check-give');
  assert.equal(info.active.big, '将！');
  assert.ok(info.active.ttl > 0 && info.active.ttl <= BATTLE_DURATION);
  // 同 kind 在 0.35s 内再次 push → 重置当前条（不叠加、不新增排队）
  updateBattleFx(st, 0.2);
  assert.equal(pushBattleFx(st, { kind: 'check-give' }), true);
  info = battleFxInfo(st);
  assert.equal(info.queue, 2, '重置当前条不应新增排队');
  assert.ok(Math.abs(info.active.ttl - BATTLE_DURATION) < 0.02, '重置后 ttl 应回到 1.15s，实际 ' + info.active.ttl);
  // 时间推进：当前条播完自动从队列补位
  let active = updateBattleFx(st, BATTLE_DURATION + 0.01);
  assert.ok(active, '队列中还有条目时应自动补位');
  assert.equal(active.kind, 'capture');
  active = updateBattleFx(st, BATTLE_DURATION + 0.01);
  assert.equal(active.kind, 'mate');
  active = updateBattleFx(st, BATTLE_DURATION * 2);
  assert.equal(active, null, '全部播完后返回 null');
  assert.equal(battleFxInfo(st).active, null);
  // 非法输入安全
  assert.equal(pushBattleFx(null, { kind: 'mate' }), false);
  assert.equal(pushBattleFx(st, null), false);
  assert.equal(pushBattleFx(st, {}), false);
  assert.equal(updateBattleFx(null, 1), null);
  assert.doesNotThrow(() => battleFxInfo(null));
  assert.deepEqual(battleFxInfo(null).shake, { x: 0, y: 0, rot: 0 });
  // 文件内禁止 Math.random（抖动必须用 seq+时间推导）
  const src = readFileSync(new URL('../src/render/battle-fx.js', import.meta.url), 'utf8');
  assert.ok(!/Math\.random\s*\(/.test(src), '战报抖动禁止使用 Math.random');
});

test('战报抖动：确定性 / 峰值 ≤6px 与 ≤0.02rad / reduced 恒 0', () => {
  const build = () => {
    const st = createBattleFx();
    pushBattleFx(st, { kind: 'mate' });
    return st;
  };
  const a = build();
  const b = build();
  let sawNonZero = false;
  for (let i = 0; i < 60; i += 1) {
    updateBattleFx(a, 1 / 60);
    updateBattleFx(b, 1 / 60);
    const sa = battleShakeOffset(a);
    const sb = battleShakeOffset(b);
    assert.deepEqual(sa, sb, '同 seq + 同时间必须完全确定性');
    assert.ok(Math.abs(sa.x) <= 6 + 1e-9, '抖动 x 峰值超过 6px：' + sa.x);
    assert.ok(Math.abs(sa.y) <= 6 + 1e-9, '抖动 y 峰值超过 6px：' + sa.y);
    assert.ok(Math.abs(sa.rot) <= 0.02 + 1e-9, '抖动 rot 峰值超过 0.02rad：' + sa.rot);
    if (Math.abs(sa.x) + Math.abs(sa.y) + Math.abs(sa.rot) > 0.5) sawNonZero = true;
  }
  assert.ok(sawNonZero, '动效开启时应有可见抖动');
  // reduced = true → 恒返回 0（关闭动效后 0 抖动）
  const st = build();
  setBattleReduced(st, true);
  for (let i = 0; i < 20; i += 1) {
    updateBattleFx(st, 0.05);
    assert.deepEqual(battleShakeOffset(st), { x: 0, y: 0, rot: 0 });
  }
  assert.equal(battleFxInfo(st).reduced, true);
  // 无播报 / 非法 state 也是 0
  assert.deepEqual(battleShakeOffset(createBattleFx()), { x: 0, y: 0, rot: 0 });
  assert.deepEqual(battleShakeOffset(null), { x: 0, y: 0, rot: 0 });
});

test('战报特效：4 种皮肤 + cosmetics 的 fx.* 别名；绘制不抛且返回大字布局', () => {
  const { ctx } = ctx360();
  // cosmetics 数据层的皮肤 id 可直接设置（setBattleEffect 原样返回并回读到 battleFxInfo）
  for (const def of EFFECTS) {
    const st = createBattleFx();
    assert.equal(setBattleEffect(st, def.id), def.id, def.id + ' 应被接受');
    assert.equal(battleFxInfo(st).effect, def.id);
    assert.equal(pushBattleFx(st, { kind: 'capture', label: '车' }), true);
    updateBattleFx(st, 0.2);
    const rect = drawBattleFx(ctx, st);
    assert.ok(rect && rect.big, def.id + ' 绘制应返回大字布局');
  }
  // 契约视觉 id 同样可用；非法回退默认
  assert.equal(setBattleEffect(createBattleFx(), 'ink-splash'), 'ink-splash');
  assert.equal(setBattleEffect(createBattleFx(), 'nope'), BATTLE_DEFAULT_EFFECT);
  assert.equal(createBattleFx({ effect: 'fx.ripple' }).effect, 'fx.ripple');
  assert.equal(createBattleFx({ effect: 'nope' }).effect, BATTLE_DEFAULT_EFFECT);
  // reduced 模式（粒子减量）也要能画
  const st = createBattleFx({ reduced: true, effect: 'fx.seal' });
  pushBattleFx(st, { kind: 'mate' });
  updateBattleFx(st, 0.2);
  assert.doesNotThrow(() => drawBattleFx(ctx, st));
});

test('战报绘制：满揭示大字实心高对比、中心 (180,232)、不压 HUD；缺 ctx/异常不抛', () => {
  const { canvas, ctx } = ctx360();
  ctx.fillStyle = '#1a120c';
  ctx.fillRect(0, 0, 360, 640);
  const st = createBattleFx();
  pushBattleFx(st, { kind: 'mate' });
  updateBattleFx(st, 0.2); // 12 帧满揭示
  const rect = drawBattleFx(ctx, st);
  assert.ok(rect && rect.big, '满揭示时应返回大字布局');
  const cx = rect.big.x + rect.big.w / 2;
  const cy = rect.big.y + rect.big.h / 2;
  assert.ok(Math.abs(cx - 180) < 1.5, '大字中心 x 应为 180，实际 ' + cx);
  assert.ok(Math.abs(cy - 232) < 1.5, '大字中心 y 应为 232，实际 ' + cy);
  assert.ok(rect.big.y >= 90, '大字不能压 HUD（HUD 底 ≤90），实际 y=' + rect.big.y);
  assert.ok(rect.big.w > 40 && rect.big.h >= 30, '大字应有足够尺寸');
  assert.ok(rect.ttl > 0.8 && rect.ttl <= BATTLE_DURATION, 'ttl 应为剩余可读秒数，实际 ' + rect.ttl);
  // 满揭示时大字本体是亮色实心填充（不是空心/幽灵）
  const data = ctx.getImageData(0, 0, 360, 640).data;
  let bright = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i] > 210 && data[i + 1] > 170 && data[i + 2] > 90) bright += 1;
  }
  assert.ok(bright > 500, '满揭示大字应有足够亮色实心像素，实际 ' + bright);
  // 空状态 / 缺 ctx / 非法 state：返回 null 或安全降级，不抛
  assert.equal(drawBattleFx(ctx, createBattleFx()), null);
  assert.equal(drawBattleFx(null, st), null);
  assert.doesNotThrow(() => drawBattleFx(ctx, null));
  assert.doesNotThrow(() => drawBattleFx(ctx, { active: null }));
  assert.doesNotThrow(() => drawBattleFx({ save() { throw new Error('boom'); } }, st));
});

// ---------------------------------------------------------------------------
// v1.5-B 军师推演层（契约 §16.3）
// ---------------------------------------------------------------------------

test('推演层：步骤归一化（过滤非法/最多 3 步/不改入参）与揭示时序', () => {
  const norm = normalizeForecastSteps(FORECAST_STEPS.concat([
    { side: 'black', from: 0, to: 1, notation: '多余第四步' },
  ]));
  assert.equal(norm.length, 3, '最多保留 3 步');
  assert.equal(FORECAST_STEPS.length, 3, 'normalize 不得修改入参');
  assert.equal(norm[1].captured, 24);
  assert.equal(norm[1].capturedLabel, '兵');
  assert.equal(norm[1].check, true);
  assert.equal(norm[2].mate, true);
  // 非法项过滤
  const bad = normalizeForecastSteps([
    null, 'x', 42,
    { side: 'red', from: -1, to: 3 },
    { side: 'red', from: 3, to: 3 },
    { side: 'bogus', from: 3, to: 4 },
    { side: 'red', from: 3, to: 4, notation: '帅五平六' },
    { side: 'black', from: 4, to: 5, notation: '将5平6' },
  ]);
  assert.equal(bad.length, 2, '只保留 2 条合法步骤，实际 ' + bad.length);
  assert.deepEqual(bad.map((s) => s.notation), ['帅五平六', '将5平6']);
  assert.equal(normalizeForecastSteps(null).length, 0);
  assert.equal(normalizeForecastSteps('x').length, 0);
  // 揭示时序：0 → 第 1 步，0.35 → 第 2 步，0.70 → 第 3 步
  assert.equal(FORECAST_REVEAL_INTERVAL, 0.35);
  assert.equal(FORECAST_TITLE, '军师推演 · 3 步');
  assert.equal(revealStepCount(-1), 0);
  assert.equal(revealStepCount(0), 1);
  assert.equal(revealStepCount(0.34), 1);
  assert.equal(revealStepCount(0.35), 2);
  assert.equal(revealStepCount(0.69), 2);
  assert.equal(revealStepCount(0.7), 3);
  assert.equal(revealStepCount(99), 3);
  assert.equal(revealStepCount(0, { reduced: true }), 3, 'reduced 直接全显');
  assert.equal(revealStepCount(0, { forced: 2 }), 2, 'forced 优先于时间');
  assert.equal(revealStepCount(99, { forced: 1 }), 1);
  assert.equal(revealStepCount(0, { forced: 9 }), 3, 'forced 上限 3');
  assert.equal(revealStepCount(0, { forced: 'x' }), 1, '非法 forced 忽略 → 时间驱动');
});

test('推演层布局：标题在 HUD 与棋盘之间；①②③ 线型可区分；序号/吃子/将杀数据齐全', () => {
  const lay = layoutForecast(FORECAST_STEPS);
  assert.equal(lay.title.text, FORECAST_TITLE);
  assert.equal(lay.title.y, 88, '标题应在 HUD 下沿与棋盘上沿之间（中心 y=88）');
  assert.ok(lay.title.y < BOARD.y, '标题不得进入棋盘格线区');
  assert.equal(lay.arrows.length, 3);
  const [a0, a1, a2] = lay.arrows;
  // ① 金色实线粗箭头（线宽 ≥3.2）
  assert.ok(a0.width >= 3.2, '① 线宽应 ≥3.2，实际 ' + a0.width);
  assert.equal(a0.dash, null, '① 应为实线');
  // ② 银蓝虚线
  assert.ok(Array.isArray(a1.dash) && a1.width >= 2.4, '② 应为 ≥2.4 虚线');
  // ③ 金色细虚线（线宽 ≥2.0）
  assert.ok(Array.isArray(a2.dash) && a2.width >= 2.0, '③ 应为 ≥2.0 细虚线');
  assert.notEqual(a0.color, a1.color, '①金 / ②银蓝 颜色必须可区分');
  assert.notEqual(a0.dash, a2.dash, '②与③虚线节奏应不同');
  // 坐标来自 squarePoint（from/to 合法）
  const sq = (s) => ({ x: BOARD.x + (s % 9) * BOARD.cell, y: BOARD.y + Math.floor(s / 9) * BOARD.cell });
  for (const [i, step] of FORECAST_STEPS.entries()) {
    assert.deepEqual(lay.arrows[i].from, sq(step.from), '第 ' + (i + 1) + ' 步起点坐标');
    assert.deepEqual(lay.arrows[i].to, sq(step.to), '第 ' + (i + 1) + ' 步终点坐标');
    assert.equal(lay.arrows[i].label, ['①', '②', '③'][i]);
  }
  assert.equal(a1.captured, 24);
  assert.equal(a1.capturedLabel, '兵');
  assert.equal(a1.check, true);
  assert.equal(a2.mate, true);
  // 序号在箭头中点；端点半径不超过一个格子（不遮棋子识别）
  for (const a of lay.arrows) {
    assert.ok(Math.abs(a.mid.x - (a.from.x + a.to.x) / 2) < 1e-9);
    assert.ok(Math.abs(a.mid.y - (a.from.y + a.to.y) / 2) < 1e-9);
    assert.ok(a.startRing.r <= BOARD.cell, '起点环半径超过一格');
    assert.ok(a.reticle.r <= BOARD.cell, '准星半径超过一格');
    assert.ok(a.width <= 3.5, '箭头线宽不超过 3.5');
  }
  assert.equal(layoutForecast([]).arrows.length, 0);
  assert.equal(layoutForecast(null).arrows.length, 0);
});

test('推演层绘制：forced/reduced 全显、时间驱动揭示步数同步、无 canvas 安全', () => {
  const { ctx } = ctx360();
  const full = drawForecastLayer(ctx, { steps: FORECAST_STEPS, forced: 3 });
  assert.ok(full, '有合法步骤时应返回 { title, drawn }');
  assert.equal(full.drawn, 3);
  assert.equal(full.title.text, FORECAST_TITLE);
  assert.equal(drawForecastLayer(ctx, { steps: FORECAST_STEPS, revealT: 0 }).drawn, 1);
  assert.equal(drawForecastLayer(ctx, { steps: FORECAST_STEPS, revealT: 0.36 }).drawn, 2);
  assert.equal(drawForecastLayer(ctx, { steps: FORECAST_STEPS, revealT: 0.71 }).drawn, 3);
  assert.equal(drawForecastLayer(ctx, { steps: FORECAST_STEPS, revealT: 99 }).drawn, 3);
  assert.equal(drawForecastLayer(ctx, { steps: FORECAST_STEPS, reduced: true }).drawn, 3, 'reduced 直接全显');
  assert.equal(drawForecastLayer(ctx, { steps: FORECAST_STEPS, revealT: 0, forced: 2 }).drawn, 2);
  // 空/非法输入：返回 null，不抛
  assert.equal(drawForecastLayer(ctx, { steps: [] }), null);
  assert.equal(drawForecastLayer(ctx, {}), null);
  assert.equal(drawForecastLayer(null, { steps: FORECAST_STEPS }), null);
  assert.doesNotThrow(() => drawForecastLayer({ save() {}, restore() {} }, { steps: FORECAST_STEPS, forced: 3 }));
  assert.doesNotThrow(() => drawForecastLayer(ctx, null));
});

// ---------------------------------------------------------------------------
// 收藏页：四分类（棋盘 / 棋子 / 头像框 / 特效）+ 下一件外观进度 + 装备
// ---------------------------------------------------------------------------

test('收藏页：四分类切换 / 特效与头像框装备 / 下一件外观进度条 / 棋力档案外圈渲染', async () => {
  const { game, app } = await boot();
  app.progress.reset('all');
  // v1.5-B 新条件：累计吃子 20 → 解锁 fx.ink（特效第 2 件）；6 连胜 → frame.cloud 等
  app.progress.recordMatch({
    levelId: 1, kind: 'win', reason: 'checkmate', plies: 30, seconds: 60, captures: 20, day: '2026-12-01',
  });
  for (let i = 0; i < 5; i += 1) {
    app.progress.recordMatch({ levelId: 1, kind: 'win', reason: 'checkmate', plies: 30, seconds: 60, day: '2026-12-0' + (i + 2) });
  }
  assert.ok(app.progress.cosmetics.owned.includes('fx.ink'), '累计吃子 20 应解锁「墨溅」');
  assert.ok(app.progress.cosmetics.owned.includes('frame.cloud'), '累计胜 5 局应解锁「流云纹」');

  app.go('collection');
  game.step(1 / 60);
  game.render();
  const scene = game.scene;
  assert.equal(scene.debug.getTab(), 'profile');
  scene.debug.setTab('skins');
  game.step(1 / 60);
  game.render();
  assert.equal(scene.debug.getCategory(), 'board');

  // 四分类等分、360×640 不溢出；真实点击切到「特效」
  const cats = scene.debug.categoryRects();
  assert.equal(cats.length, 4, '收藏页应有 棋盘/棋子/头像框/特效 四个分类');
  assert.deepEqual(cats.map((c) => c.id), ['board', 'pieces', 'frame', 'effect']);
  for (const c of cats) {
    assert.ok(c.w >= 78 && c.w <= 82, c.id + ' 分类等分宽度异常：' + c.w);
    assert.ok(c.x >= 14 && c.x + c.w <= 346, c.id + ' 分类横向溢出');
  }

  // 任意分类顶部「下一件外观」进度：6 连胜后下一件 = 水墨宣纸（通关 3 阶，进度 1/3）
  const next = scene.debug.nextInfo();
  assert.equal(next.available, true);
  assert.equal(next.all, false);
  assert.ok(next.next, '应给出下一件外观');
  assert.equal(next.next.id, 'board.ink');
  assert.equal(next.next.name, '水墨宣纸');
  assert.equal(next.next.need, 3);
  assert.ok(next.next.have >= 1 && next.next.have < next.next.need);
  assert.ok(next.next.ratio > 0 && next.next.ratio < 1);
  // 进度条实际落笔（有填充的左侧比右侧更亮）
  const canvas = game.renderer.canvas;
  assert.ok(brightAt(canvas, 110, 176) > brightAt(canvas, 320, 176) + 20,
    '下一件外观进度条应有可见填充');

  tapAt(game, cats[3].x + cats[3].w / 2, cats[3].y + cats[3].h / 2);
  assert.equal(scene.debug.getCategory(), 'effect');
  assert.equal(scene.debug.status().category, 'effect');
  for (let i = 0; i < 4; i += 1) { game.step(1 / 60); game.render(); }
  const fxCards = scene.debug.cardRects();
  assert.equal(fxCards.length, EFFECTS.length, '特效分类应展示全部 4 款特效');
  assert.ok(fxCards.find((c) => c.id === 'fx.flash').equipped, '默认应装备闪击');
  assert.ok(fxCards.find((c) => c.id === 'fx.ink').unlocked, '累计吃子 20 后墨溅应已解锁');
  assert.equal(fxCards.find((c) => c.id === 'fx.flash').note, '已装备 · 战报生效');
  assert.equal(fxCards.find((c) => c.id === 'fx.ink').note, '');
  // 点按已解锁特效卡片 → 装备 immediately
  const ink = fxCards.find((c) => c.id === 'fx.ink');
  tapAt(game, ink.x + ink.w / 2, ink.y + ink.h / 2);
  assert.equal(app.progress.cosmetics.equipped.effect, 'fx.ink', '点按已解锁特效应立即装备');
  game.step(1 / 60);
  game.render();
  assert.equal(scene.debug.effectInfo().equipped, 'fx.ink');
  assert.equal(scene.debug.cardRects().find((c) => c.id === 'fx.ink').note, '已装备 · 战报生效');

  // 头像框分类：6 张卡、流云纹已解锁、点按装备并在棋力档案外圈渲染
  assert.equal(scene.debug.setCategory('frame'), true);
  for (let i = 0; i < 3; i += 1) { game.step(1 / 60); game.render(); }
  const frameCards = scene.debug.cardRects();
  assert.equal(frameCards.length, FRAMES.length);
  assert.ok(frameCards.find((c) => c.id === 'frame.cloud').unlocked, '累计胜 5 局后流云纹应已解锁');
  const cloud = frameCards.find((c) => c.id === 'frame.cloud');
  tapAt(game, cloud.x + cloud.w / 2, cloud.y + cloud.h / 2);
  assert.equal(app.progress.cosmetics.equipped.frame, 'frame.cloud', '点按已解锁头像框应立即装备');
  assert.equal(scene.debug.cardRects().find((c) => c.id === 'frame.cloud').note, '已装备 · 对局可见');
  scene.debug.setTab('profile');
  assert.doesNotThrow(() => { for (let i = 0; i < 4; i += 1) { game.step(1 / 60); game.render(); } });

  // 棋盘 / 棋子分类各 8 张卡片，渲染不抛
  for (const id of ['board', 'pieces']) {
    assert.equal(scene.debug.setCategory(id), true);
    const list = scene.debug.cardRects();
    assert.equal(list.length, id === 'board' ? BOARDS.length : PIECES.length);
    for (let i = 0; i < 3; i += 1) { game.step(1 / 60); game.render(); }
  }

  // 全收集：nextCosmetic() 返回 null 时显示「外观全收集」态（不崩、debug 可断言）
  scene.debug.setCategory('effect');
  const origNext = app.progress.nextCosmetic;
  app.progress.nextCosmetic = () => null;
  assert.equal(scene.debug.nextInfo().all, true, '全收集时应标记 all=true');
  assert.equal(scene.debug.nextInfo().next, null);
  assert.doesNotThrow(() => { for (let i = 0; i < 3; i += 1) { game.step(1 / 60); game.render(); } });
  app.progress.nextCosmetic = origNext;
  game.step(1 / 60);
  game.render();
  assert.equal(scene.debug.nextInfo().all, false);
});

test('棋缘设置面板：5 开关（复盘成长/今日手风/悔棋之约/对局指引/对局动效）布局不溢出、点按同步 settings', async () => {
  const { game, app } = await boot();
  app.go('collection');
  game.step(1 / 60);
  game.render();
  const scene = game.scene;
  assert.equal(scene.debug.getTab(), 'profile');

  const info = scene.debug.settingsInfo();
  assert.deepEqual(Object.keys(info.toggles).sort(), ['guide', 'honor', 'learn', 'mood', 'motion']);
  assert.equal(info.learn, app.settings.aiLearn !== false);
  assert.equal(info.mood, app.settings.mood !== false);
  assert.equal(info.honor, app.settings.honor !== false);
  assert.equal(info.guide, app.settings.guide !== false);
  assert.equal(info.motion, app.settings.motion !== false, '对局动效默认开启');

  // 布局：五行开关在 360×640 内、不压到 y=580 的导出/上传按钮、互不重叠
  const order = ['learn', 'mood', 'honor', 'guide', 'motion'];
  let prev = null;
  for (const key of order) {
    const r = info.toggles[key];
    assert.ok(r.w >= 40 && r.h >= 20, key + ' 开关热区过小');
    assert.ok(r.x >= 14 && r.x + r.w <= 346, key + ' 开关横向溢出');
    assert.ok(r.y >= 430 && r.y + r.h <= 580, key + ' 开关纵向越界或压到导出按钮');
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
  // v1.5-B 对局动效：真实点按 → settings.motion 切换（减弱动态效果）
  if (typeof app.settings.toggleMotion === 'function') {
    const m0 = scene.debug.settingsInfo().motion;
    tapToggle('motion');
    assert.equal(scene.debug.settingsInfo().motion, !m0, '点按对局动效应切换');
    assert.equal(app.settings.motion, !m0, '应同步 app.settings.motion');
    tapToggle('motion');
    assert.equal(scene.debug.settingsInfo().motion, m0);
    assert.equal(app.settings.motion, m0);
  }
  // 五行开关完整重绘（含 toast）不抛
  assert.doesNotThrow(() => { for (let i = 0; i < 4; i += 1) { game.step(1 / 60); game.render(); } });
});
