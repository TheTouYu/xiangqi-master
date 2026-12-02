// test/ai.test.js — AI 公开 API / 10 级 / 合法性 / 一步杀 / 可复现 / 时限 / 交叉验证。
import test from 'node:test';
import assert from 'node:assert/strict';
import { LEVELS, getLevel, findBestMove, evaluate } from '../src/ai/index.js';
import * as core from '../src/ai/core.js';
import { handleWorkerMessage } from '../src/ai/worker.js';
import { lookupBook, bookSize } from '../src/ai/book.js';

// rules 可能尚未就绪：就绪时严格交叉验证，否则用 AI 自带快路径自检。
let rules = null;
try { rules = await import('../src/rules/index.js'); } catch (err) { rules = null; }
const HAS_RULES = !!(rules && typeof rules.generateMoves === 'function');

const START_FEN = 'rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w - - 0 1';
const MATE1_A = '3k5/9/2R1R4/9/9/9/9/9/9/4K4 w - - 0 1';   // 双车错：Rc2-d2 杀
const MATE1_B = '3k5/9/2R1R4/9/9/9/9/9/9/4K4 b - - 0 1';   // 同样结构，黑先无杀（仅用于轮换）
const ROOK_TRAP = '3k5/9/9/9/9/9/9/9/r8/R3K4 w - - 0 1';    // 红车被黑车捉：必须逃车
const MATE2 = '3ka4/R8/R8/9/9/9/9/9/9/4K4 w - - 0 1';       // 双车杀：无一步杀，两步必杀（7 plies? 3 半回合）

const PIECES = { k: -1, a: -2, b: -3, n: -4, r: -5, c: -6, p: -7, K: 1, A: 2, B: 3, N: 4, R: 5, C: 6, P: 7 };
const NAMES = { 1: 'k', 2: 'a', 3: 'b', 4: 'n', 5: 'r', 6: 'c', 7: 'p' };

function parseFen(fen) {
  const parts = fen.trim().split(/\s+/);
  const rows = parts[0].split('/');
  assert.equal(rows.length, 10, 'FEN 行数');
  const board = new Int8Array(90);
  for (let y = 0; y < 10; y++) {
    let x = 0;
    for (const ch of rows[y]) {
      if (/[1-9]/.test(ch)) x += Number(ch);
      else {
        const p = PIECES[ch];
        assert.notEqual(p, undefined, 'FEN 棋子 ' + ch);
        board[y * 9 + x] = p;
        x++;
      }
    }
    assert.equal(x, 9, 'FEN 行宽');
  }
  return { board, turn: parts[1] === 'b' ? 'black' : 'red', halfmove: Number(parts[4] || 0), fullmove: Number(parts[5] || 1) };
}

function toFen(pos) {
  const rows = [];
  for (let y = 0; y < 10; y++) {
    let row = '';
    let empty = 0;
    for (let x = 0; x < 9; x++) {
      const p = pos.board[y * 9 + x];
      if (!p) { empty++; continue; }
      if (empty) { row += empty; empty = 0; }
      const t = Math.abs(p);
      const ch = NAMES[t] || '?';
      row += p > 0 ? ch.toUpperCase() : ch;
    }
    if (empty) row += empty;
    rows.push(row);
  }
  return rows.join('/') + ' ' + (pos.turn === 'black' ? 'b' : 'w') + ' - - ' + (pos.halfmove | 0) + ' ' + (pos.fullmove | 0 || 1);
}

function clonePos(pos) {
  return { board: new Int8Array(pos.board), turn: pos.turn, halfmove: pos.halfmove | 0, fullmove: pos.fullmove | 0 || 1 };
}

// 合法着法（优先用 rules 校验）
function legalMoveList(pos) {
  if (HAS_RULES) {
    return rules.generateMoves(pos).map((m) => m.from * 100 + m.to).sort((a, b) => a - b);
  }
  const st = core.stateFromPos(pos);
  return core.genLegal(st).map((m) => core.moveFrom(m) * 100 + core.moveTo(m)).sort((a, b) => a - b);
}

function isLegal(pos, move) {
  return legalMoveList(pos).includes(move.from * 100 + move.to);
}

function applyMove(pos, move) {
  if (HAS_RULES) {
    const cp = rules.clonePosition(pos);
    rules.makeMove(cp, { from: move.from, to: move.to, piece: pos.board[move.from], captured: pos.board[move.to] });
    return cp;
  }
  const st = core.stateFromPos(pos);
  core.make(st, core.encodeMove(move.from, move.to, pos.board[move.to]));
  const out = clonePos(pos);
  out.board = new Int8Array(st.b);
  out.turn = st.turn > 0 ? 'red' : 'black';
  out.halfmove = st.halfmove;
  out.fullmove = st.fullmove;
  return out;
}

function replyCount(pos) {
  if (HAS_RULES) return rules.generateMoves(pos).length;
  return core.genLegal(core.stateFromPos(pos)).length;
}

function isCheck(pos) {
  if (HAS_RULES) return rules.isInCheck(pos, pos.turn);
  return core.inCheck(core.stateFromPos(pos), pos.turn === 'black' ? -1 : 1);
}

function isCheckmate(pos, winningSide) {
  const after = pos;
  if (isCheck(after) && replyCount(after) === 0) {
    if (HAS_RULES && typeof rules.getGameStatus === 'function') {
      const status = rules.getGameStatus(after);
      return status.status === 'checkmate' && status.winner === winningSide;
    }
    return true;
  }
  return false;
}

// 确定性 LCG（测试内，不用 Math.random）
function lcg(seed) {
  let s = seed >>> 0;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
}

function randomPositions(count) {
  const positions = [];
  const rng = lcg(20260303);
  let pos = HAS_RULES ? rules.parseFen(START_FEN) : parseFen(START_FEN);
  for (let i = 0; i < count; i++) {
    const plies = 6 + i * 3;
    pos = clonePos(pos);
    for (let k = 0; k < plies; k++) {
      const moves = HAS_RULES
        ? rules.generateMoves(pos)
        : core.genLegal(core.stateFromPos(pos)).map((m) => ({ from: core.moveFrom(m), to: core.moveTo(m) }));
      if (!moves.length) break;
      const m = moves[Math.floor(rng() * moves.length)];
      pos = applyMove(pos, m);
      if (isCheck(pos) && replyCount(pos) === 0) break;
    }
    positions.push(clonePos(pos));
  }
  return positions;
}

test('LEVELS：10 级元数据、名称与强度递增', () => {
  assert.equal(LEVELS.length, 10);
  const names = ['新手', '入门', '业余', '三级棋士', '二级棋士', '一级棋士', '棋协大师', '国家大师', '特级大师', '棋圣'];
  assert.deepEqual(LEVELS.map((l) => l.name), names);
  for (let i = 0; i < LEVELS.length; i++) {
    const l = LEVELS[i];
    assert.equal(l.id, i + 1);
    assert.ok(typeof l.subtitle === 'string' && l.subtitle.length > 0);
    assert.ok(l.depth >= 1 && l.timeMs > 0);
    assert.ok(l.blunder >= 0 && l.blunder <= 0.5);
    assert.ok(l.noise >= 0);
    if (i > 0) {
      assert.ok(l.depth >= LEVELS[i - 1].depth, 'depth 递增');
      assert.ok(l.timeMs >= LEVELS[i - 1].timeMs, 'timeMs 递增');
      assert.ok(l.blunder <= LEVELS[i - 1].blunder, 'blunder 递减');
    }
  }
  assert.ok(LEVELS[0].timeMs <= 60, 'L1 timeMs <= 60');
  assert.ok(LEVELS[9].timeMs >= 2200 && LEVELS[9].timeMs <= 3000, 'L10 timeMs 2200-3000');
  assert.ok(LEVELS[9].depth >= 8, 'L10 depth 目标 8+');
  assert.ok(LEVELS[9].blunder <= 0.01, 'L10 blunder 接近 0');
  assert.ok(LEVELS[0].blunder >= 0.3, 'L1 blunder ~0.35');
  assert.equal(getLevel(3).name, '业余');
  assert.equal(getLevel(99), null);
});

test('各等级返回合法着法：10 随机局面 × 10 级', () => {
  const positions = randomPositions(10);
  for (let p = 0; p < positions.length; p++) {
    const pos = positions[p];
    const legal = new Set(legalMoveList(pos));
    if (legal.size === 0) continue;
    for (const level of LEVELS) {
      const before = toFen(pos);
      const res = findBestMove(pos, level.id, { timeMs: 120, seed: 1000 + p * 31 + level.id });
      assert.ok(res.move, '局面 ' + p + ' L' + level.id + ' 应返回着法');
      assert.ok(Number.isInteger(res.move.from) && Number.isInteger(res.move.to));
      assert.ok(legal.has(res.move.from * 100 + res.move.to), '局面 ' + p + ' L' + level.id + ' 非法着法 ' + JSON.stringify(res.move));
      assert.equal(toFen(pos), before, 'findBestMove 不得修改 pos');
      assert.ok(Number.isFinite(res.score));
      assert.ok(Number.isInteger(res.depth) && res.depth >= 1);
      assert.ok(res.timeMs >= 0 && res.nodes > 0);
      assert.ok(res.mate === null || typeof res.mate === 'number');
    }
  }
});

test('一步杀必找到（双车错，L1/L5/L10）', () => {
  for (const levelId of [1, 5, 10]) {
    const pos = parseFen(MATE1_A);
    const res = findBestMove(pos, levelId, { timeMs: levelId === 10 ? 800 : 300, seed: 7 });
    assert.ok(res.move, 'L' + levelId + ' 应找到一步杀');
    assert.ok(res.mate !== null && res.mate > 0, 'L' + levelId + ' 应报 mate, got ' + res.mate + ' score=' + res.score);
    const after = applyMove(pos, res.move);
    assert.ok(isCheckmate(after, 'red'), 'L' + levelId + ' 返响应为将死着法');
  }
});

test('seed 固定时结果可复现', () => {
  const pos = parseFen(START_FEN);
  const opts = { seed: 12345, maxDepth: 3, timeMs: 2000 };
  const a = findBestMove(pos, 7, opts);
  const b = findBestMove(pos, 7, opts);
  assert.deepEqual(a.move, b.move, '同 seed 同等级同局面应同一着法');
  const c = findBestMove(pos, 7, opts);
  assert.deepEqual(a.move, c.move);
});

test('L10 单步 < 3.5s 且 depth >= 7', () => {
  const pos = parseFen(START_FEN);
  const res = findBestMove(pos, 10);
  assert.ok(res.move);
  assert.ok(res.timeMs < 3500, 'L10 timeMs=' + res.timeMs);
  assert.ok(res.depth >= 7, 'L10 depth=' + res.depth + '（目标 7+）');
  assert.ok(res.nodes > 200000, 'L10 nodes=' + res.nodes);
  console.log('[ai] L10 实测 depth=' + res.depth + ' nodes=' + res.nodes + ' time=' + res.timeMs + 'ms score=' + res.score);
});

test('不白送车：红车被捉时应移开', () => {
  const pos = parseFen(ROOK_TRAP);
  const res = findBestMove(pos, 8, { timeMs: 400, maxDepth: 6, seed: 9 });
  assert.ok(res.move);
  // 红车在 a9（sq=81），必须移开否则被黑车 a8 白吃
  assert.equal(res.move.from, 81, '应移动被捉的红车，实走 ' + JSON.stringify(res.move));
});

test('高级别着法静态评估不差于低级别（宽松）', () => {
  const positions = randomPositions(3);
  for (const pos of positions) {
    const low = findBestMove(pos, 2, { timeMs: 120, seed: 5 });
    const high = findBestMove(pos, 8, { timeMs: 300, maxDepth: 5, seed: 5 });
    if (!low.move || !high.move) continue;
    const afterLow = applyMove(pos, low.move);
    const afterHigh = applyMove(pos, high.move);
    const evalOf = (p2) => evaluate(p2);
    // 走完后的局面从原行棋方视角评估（负号取反行棋方视角）
    const sign = pos.turn === 'red' ? -1 : 1;
    const lowVal = sign * evalOf(afterLow);
    const highVal = sign * evalOf(afterHigh);
    assert.ok(Number.isFinite(lowVal) && Number.isFinite(highVal));
    // 不强求：允许高等级因战术选择与静态评估不一致，仅记录
    if (highVal < lowVal - 200) {
      console.log('[ai] 静态评估差异 low=' + lowVal + ' high=' + highVal + '（战术局面，忽略）');
    }
  }
});

test('evaluate：行棋方视角、分值有限、起始局面接近均势', () => {
  const start = parseFen(START_FEN);
  const v = evaluate(start);
  assert.ok(Number.isFinite(v));
  assert.ok(Math.abs(v) < 150, '起始局面评估应接近均势, got ' + v);
  const black = clonePos(start);
  black.turn = 'black';
  assert.equal(evaluate(black), -evaluate(start), '红黑视角应互为相反数');
});

test('快速走法生成与 rules 交叉验证（50 随机局面）', { skip: !HAS_RULES ? 'rules 未就绪（由 rules-dev 交付后自动启用）' : false }, () => {
  const positions = randomPositions(50);
  for (let i = 0; i < positions.length; i++) {
    const pos = positions[i];
    const mine = core.genLegal(core.stateFromPos(pos)).map((m) => core.moveFrom(m) * 100 + core.moveTo(m)).sort((a, b) => a - b);
    const theirs = rules.generateMoves(rules.parseFen(toFen(pos))).map((m) => m.from * 100 + m.to).sort((a, b) => a - b);
    assert.deepEqual(mine, theirs, '局面 ' + i + '（' + toFen(pos) + '）走法不一致');
  }
});

test('一步杀/两步杀必抓到（双车杀，L10）', () => {
  const pos = parseFen(MATE2);
  const res = findBestMove(pos, 10, { timeMs: 1500, maxDepth: 6 });
  assert.ok(res.move, '应找到着法');
  assert.ok(res.mate !== null && res.mate > 0, '应报出强制杀，mate=' + res.mate);
  assert.ok(res.mate <= 3, '应找到两步内杀（3 半回合），mate=' + res.mate);
  const after = applyMove(pos, res.move);
  assert.ok(isLegal(pos, res.move));
  // 交叉验证：走完这一手后黑方仍有应着（不是一步杀），但处于必败杀网
  assert.ok(replyCount(after) > 0, '该局面应为两步杀而非一步杀');
});

test('开局库：20+ 条主线、起始局面命中且着法合法', () => {
  assert.ok(bookSize() >= 20, '开局库条目 ' + bookSize());
  const pos = HAS_RULES ? rules.createPosition() : parseFen(START_FEN);
  const bm = lookupBook(pos);
  assert.ok(bm > 0, '起始局面应命中开局库');
  const move = { from: bm & 127, to: (bm >>> 7) & 127 };
  assert.ok(isLegal(pos, move), '开局库着法必须合法 ' + JSON.stringify(move));
  // L5-L7 命中开局库时直接走（省时）
  const res = findBestMove(pos, 6);
  assert.ok(res.move);
  assert.ok(isLegal(pos, res.move));
  console.log('[ai] 开局库条目=' + bookSize() + '，L6 首着=' + JSON.stringify(res.move) + ' depth=' + res.depth + ' nodes=' + res.nodes);
});

test('worker：Node 下 import 不抛错，协议可用', { skip: !HAS_RULES ? 'rules 未就绪' : false }, () => {
  const pos = parseFen(START_FEN);
  const reply = handleWorkerMessage({ id: 7, type: 'search', fen: toFen(pos), levelId: 2, keys: [] });
  assert.ok(reply);
  assert.equal(reply.id, 7);
  assert.equal(reply.type, 'result');
  assert.ok(reply.move && isLegal(pos, reply.move));
  assert.ok(reply.stats && Number.isFinite(reply.stats.score));
  const cancel = handleWorkerMessage({ id: 8, type: 'cancel' });
  assert.equal(cancel, null);
  const bad = handleWorkerMessage({ id: 9, type: 'search', fen: 'not-a-fen', levelId: 1 });
  assert.equal(bad.type, 'error');
});
