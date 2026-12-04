// test/review.test.js — v1.7-A 战败复盘纯函数门禁（契约 §17.1）。
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildReview, REVIEW_KEY_MOMENT_MIN_DELTA, REVIEW_MAX_PLIES } from '../src/game/review.js';

// 固定 fixture（从初始局面可逐步重放）：
// A. 红方帅五进一 → 黑方炮2进7 吃马（红方约 −414 厘兵）→ 败着"
const BLUNDER = [
  { side: 'red', from: 85, to: 76, notation: '帅五进一' },
  { side: 'black', from: 19, to: 82, notation: '炮2进7' },
];
// B. 红方炮八进七 → 黑方车1平2（红方约 −139 厘兵）→ 失着
const MISS = [
  { side: 'red', from: 64, to: 1, notation: '炮八进七' },
  { side: 'black', from: 0, to: 1, notation: '车1平2' },
];
// C. 正常开局两手（不应产生胜负手）
const OPENING = [
  { side: 'red', from: 64, to: 67, notation: '炮八平五' },
  { side: 'black', from: 1, to: 20, notation: '马2进3' },
];

test('buildReview: 空对局曲线只含初始局面', () => {
  const r = buildReview({ moves: [] });
  assert.ok(r);
  assert.equal(r.plies.length, 0);
  assert.equal(r.curve.length, 1);
  assert.deepEqual(r.keyMoments, []);
  assert.equal(r.summary.finalEval, r.curve[0]);
});

test('buildReview: 逐步重放合法着法，curve 长度 = plies+1', () => {
  const r = buildReview({ moves: OPENING });
  assert.ok(r);
  assert.equal(r.plies.length, 2);
  assert.equal(r.curve.length, 3);
  assert.equal(r.plies[0].index, 1);
  assert.equal(r.plies[0].side, 'red');
  assert.equal(r.plies[1].side, 'black');
  assert.equal(r.plies[0].notation, '炮八平五');
  assert.equal(typeof r.plies[0].eval, 'number');
  // 红方视角：红起手后不应大幅变差
  assert.ok(r.curve[1] > -200);
});

test('buildReview: 确定性（同一输入两次完全一致）', () => {
  const a = buildReview({ moves: BLUNDER, result: { kind: 'lose', reason: 'checkmate' } });
  const b = buildReview({ moves: BLUNDER, result: { kind: 'lose', reason: 'checkmate' } });
  assert.deepEqual(a, b);
});

test('buildReview: 败着识别（delta ≥ 400 → blunder）', () => {
  const r = buildReview({ moves: BLUNDER });
  assert.ok(r);
  assert.equal(r.keyMoments.length, 1);
  const m = r.keyMoments[0];
  assert.equal(m.ply, 1);
  assert.equal(m.side, 'red');
  assert.equal(m.kind, 'blunder');
  assert.ok(m.delta >= 400, 'delta ' + m.delta);
  assert.match(m.label, /第 1 手/);
  assert.match(m.label, /败着/);
  assert.equal(r.keyMoments[0].delta >= REVIEW_KEY_MOMENT_MIN_DELTA, true);
});

test('buildReview: 失着识别（120 ≤ delta < 400 → miss）', () => {
  const r = buildReview({ moves: MISS });
  assert.ok(r);
  assert.equal(r.keyMoments.length, 1);
  const m = r.keyMoments[0];
  assert.equal(m.kind, 'miss');
  assert.ok(m.delta >= REVIEW_KEY_MOMENT_MIN_DELTA && m.delta < 400, 'delta ' + m.delta);
  assert.match(m.label, /失着/);
});

test('buildReview: 正常开局不产生胜负手', () => {
  const r = buildReview({ moves: OPENING });
  assert.ok(r);
  assert.deepEqual(r.keyMoments, []);
});

test('buildReview: 玩家被将死的终局标记最后一手为 mate', () => {
  const r = buildReview({ moves: BLUNDER, result: { kind: 'lose', reason: 'checkmate' } });
  assert.ok(r);
  const mate = r.keyMoments.filter((m) => m.kind === 'mate');
  assert.equal(mate.length, 1);
  assert.equal(mate[0].ply, BLUNDER.length);
  assert.match(mate[0].label, /终局/);
  assert.ok(r.keyMoments.length <= 3);
});

test('buildReview: 非法输入/非法着法/超长返回 null', () => {
  assert.equal(buildReview(null), null);
  assert.equal(buildReview({}), null);
  assert.equal(buildReview({ moves: 'x' }), null);
  assert.equal(buildReview({ moves: [{ side: 'red', from: 0, to: 0 }] }), null);
  assert.equal(buildReview({ moves: [{ side: 'red', from: -1, to: 5 }] }), null);
  // 非法着法（起始局面 e0→e5 不是车/帅的合法走法）
  assert.equal(buildReview({ moves: [{ side: 'red', from: 85, to: 40 }] }), null);
  // 侧别不符
  assert.equal(buildReview({ moves: [{ side: 'black', from: 85, to: 76 }] }), null);
  const tooMany = [];
  for (let i = 0; i <= REVIEW_MAX_PLIES; i += 1) tooMany.push({ from: 85, to: 76 });
  assert.equal(buildReview({ moves: tooMany }), null);
});
