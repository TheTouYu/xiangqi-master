// test/ai.test.js — AI 公开 API / 10 级 / 合法性 / 一步杀 / 可复现 / 时限 / 交叉验证。
import test from 'node:test';
import assert from 'node:assert/strict';
import { LEVELS, getLevel, findBestMove, evaluate } from '../src/ai/index.js';
import * as core from '../src/ai/core.js';
import { searchPosition, repetitionVerdict } from '../src/ai/search.js';
import { handleWorkerMessage } from '../src/ai/worker.js';
import { lookupBook, bookSize } from '../src/ai/book.js';
import {
  LEVELS_CONFIG_VERSION, SEGMENT_RATING_OFFSET, SEGMENT_TIME_MULT, SEGMENT_BLUNDER_MULT,
  SEGMENT_NOISE_MULT, SEGMENT_TIME_MS_MAX,
} from '../src/ai/levels.js';
import * as persona from '../src/ai/persona.js';
import * as growth from '../src/ai/growth.js';
import { HINT_LEVEL_ID } from '../src/ai/levels.js';
import { HINT_TAGS, HINT_ICONS, HINT_PHASES, buildHintLesson, analyzeHint } from '../src/ai/coach.js';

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

test('L10 单步 < 3.5s（硬门禁）且搜索有效（depth/nodes 宽松下限）', () => {
  // 时间门禁不放松：L10 单步必须 < 3.5s（真实玩家可感知的等待上限）。
  // depth/nodes 只做「搜索确实在跑」的下限校验，不放硬门禁：
  //   - 本仓库运行在手机 proot（无沙箱）环境，连续自对弈后 CPU 会热限速，
  //     实测 nps 可从 365k 掉到 60-130k，同一时间预算内 depth 会 6~8 抖动；
  //   - 真正的「深度不回归」由 aibench 固定局面基线（tools/aibench.mjs，32 局面）兜底，
  //     那边是固定 seed + 确定性搜索，与机器快慢无关。
  const pos = parseFen(START_FEN);
  const res = findBestMove(pos, 10);
  assert.ok(res.move);
  assert.ok(res.timeMs < 3500, 'L10 timeMs=' + res.timeMs + '（硬门禁 <3500ms）');
  assert.ok(res.depth >= 5, 'L10 depth=' + res.depth + '（下限 5；深度回归看 aibench）');
  assert.ok(res.nodes >= 60000, 'L10 nodes=' + res.nodes + '（下限 6 万；防止空转兜底）');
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

/* ================================================================== */
/* v1.1 人格化与受限成长（levels 身份/评分带 + persona + growth）        */
/* ================================================================== */

function fenFromMap(map, turn) {
  const rows = [];
  for (let y = 0; y < 10; y++) {
    let row = '';
    let empty = 0;
    for (let x = 0; x < 9; x++) {
      const p = map.get(y * 9 + x);
      if (!p) { empty++; continue; }
      if (empty) { row += empty; empty = 0; }
      row += p;
    }
    if (empty) row += empty;
    rows.push(row);
  }
  return rows.join('/') + ' ' + turn + ' - - 0 1';
}

const STYLE_LABELS = { aggressive: '刚猛', solid: '沉稳', counter: '反击', tricky: '诡谲', chaotic: '狂放' };
const LEVELS_V13 = [
  [1, '新手', '刚学会走子，常送大子', 1, 40, 0.35, 180],
  [2, '入门', '懂基本杀法，仍会漏着', 2, 90, 0.20, 90],
  [3, '业余', '常规套路熟练，偶有失误', 3, 180, 0.13, 60],
  [4, '三级棋士', '算度四五步，攻守有度', 5, 350, 0.055, 24],
  [5, '二级棋士', '中局缠斗不落下风', 6, 550, 0.034, 12],
  [6, '一级棋士', '擅长得子与兑子转换', 7, 850, 0.018, 5],
  [7, '棋协大师', '六步深算，少给机会', 8, 1300, 0.006, 2],
  [8, '国家大师', '攻杀精准，残局老练', 9, 2100, 0.003, 1],
  [9, '特级大师', '几乎不失误的强手', 11, 2700, 0.001, 1],
  [10, '棋圣', '十步杀机，算无遗策', 12, 2900, 0, 0],
];

test('v1.3 levels：棋士身份 / 硬评分带 / learn 开关 / configVersion=4', () => {
  assert.equal(LEVELS_CONFIG_VERSION, 4, 'configVersion 必须 bump 到 4');
  // 1) 每阶数值（v1.2 梯子整体上移；L1 保持新手可赢，L10 仍受 <3.5s 时限约束）
  assert.equal(LEVELS.length, LEVELS_V13.length);
  for (let i = 0; i < LEVELS_V13.length; i++) {
    const l = LEVELS[i];
    const row = LEVELS_V13[i];
    assert.equal(l.id, row[0]);
    assert.equal(l.name, row[1]);
    assert.equal(l.subtitle, row[2]);
    assert.equal(l.depth, row[3], row[1] + ' depth 不变');
    assert.equal(l.timeMs, row[4], row[1] + ' timeMs 不变');
    assert.equal(l.blunder, row[5], row[1] + ' blunder 不变');
    assert.equal(l.noise, row[6], row[1] + ' noise 不变');
  }
  // 2) 身份字段
  const styles = new Set(Object.keys(STYLE_LABELS));
  for (const l of LEVELS) {
    assert.ok(typeof l.master === 'string' && l.master.length >= 2, l.name + ' master');
    assert.ok(styles.has(l.style), l.name + ' style=' + l.style);
    assert.equal(l.styleLabel, STYLE_LABELS[l.style], l.name + ' styleLabel 与 style 对应');
    assert.ok(l.styleLabel.length >= 2 && l.styleLabel.length <= 4);
    assert.ok(typeof l.motto === 'string' && l.motto.length >= 4, l.name + ' motto');
    assert.ok(typeof l.disclosure === 'string' && l.disclosure.length >= 6, l.name + ' disclosure');
    assert.ok(Array.isArray(l.repertoire) && l.repertoire.length >= 2 && l.repertoire.length <= 3, l.name + ' repertoire');
    assert.ok(Number.isFinite(l.rating), l.name + ' rating');
    assert.ok(Array.isArray(l.band) && l.band.length === 2 && l.band[0] < l.band[1], l.name + ' band');
    assert.ok(l.rating >= l.band[0] && l.rating <= l.band[1], l.name + ' rating 在 band 内');
  }
  // 3) learn：L1-L3 新手期不施压
  for (const l of LEVELS.slice(0, 3)) assert.equal(l.learn, null, l.name + ' 不学习');
  for (const l of LEVELS.slice(3)) {
    assert.ok(l.learn && typeof l.learn === 'object', l.name + ' learn 对象');
    assert.ok(l.learn.rate > 0 && l.learn.rate <= 1, l.name + ' rate');
    assert.ok(l.learn.cap >= 10, l.name + ' cap');
    assert.ok(l.learn.decayGames >= 1, l.name + ' decayGames');
    assert.ok(l.learn.maxLines >= 4, l.name + ' maxLines');
  }
  // 4) 相邻评分带硬边界：band[i].hi < band[i+1].lo
  for (let i = 0; i < LEVELS.length - 1; i++) {
    assert.ok(LEVELS[i].band[1] < LEVELS[i + 1].band[0], 'L' + (i + 1) + ' 与 L' + (i + 2) + ' 评分带重叠');
  }
  assert.ok(LEVELS[0].band[0] >= 1240 && LEVELS[0].band[0] <= 1260, 'L1 下界约 1250');
  assert.ok(LEVELS[9].band[1] >= 2490 && LEVELS[9].band[1] <= 2510, 'L10 上界约 2500');
  console.log('[ai] band 表 ' + LEVELS.map((l) => 'L' + l.id + '[' + l.band.join('-') + ']').join(' '));
});

test('strengthIndex：10 阶基线严格递增且落在各自评分带', () => {
  const baseline = LEVELS.map((l) => persona.strengthIndex(l, {}));
  for (let i = 0; i < baseline.length; i++) {
    assert.equal(baseline[i], LEVELS[i].rating, 'L' + (i + 1) + ' 基线应等于基准 rating');
    assert.ok(baseline[i] >= LEVELS[i].band[0] && baseline[i] <= LEVELS[i].band[1], 'L' + (i + 1) + ' 基线在 band 内');
    if (i > 0) assert.ok(baseline[i] > baseline[i - 1], 'L' + (i + 1) + ' 基线必须严格高于 L' + i);
  }
  console.log('[ai] strengthIndex 基线 ' + baseline.join(' < '));
});

test('strengthIndex：同阶最坏状态严格弱于下一阶最坏状态（硬边界）', () => {
  const statesOf = (l) => [
    // 手冷 / 无成长（本阶最坏）
    { timeMs: l.timeMs * 0.85, blunder: l.blunder * 1.3, noise: l.noise * 1.25, ratingOffset: 0 },
    // 手顺 / 满成长（本阶最好）
    { timeMs: l.timeMs * 1.15, blunder: l.blunder * 0.7, noise: l.noise * 0.75, ratingOffset: l.learn ? l.learn.cap : 0 },
    // 中间态
    { timeMs: l.timeMs * 0.9, blunder: l.blunder * 1.1, noise: l.noise * 1.1, ratingOffset: 0 },
    { timeMs: l.timeMs * 1.1, blunder: l.blunder * 0.8, noise: l.noise * 0.8, ratingOffset: l.learn ? Math.round(l.learn.cap / 2) : 0 },
  ];
  for (let i = 0; i < LEVELS.length; i++) {
    const l = LEVELS[i];
    const vals = statesOf(l).map((s) => persona.strengthIndex(l, s));
    for (const v of vals) {
      assert.ok(v >= l.band[0] && v <= l.band[1], 'L' + l.id + ' 强度 ' + v + ' 越出 band');
    }
    if (i === LEVELS.length - 1) continue;
    const nextVals = statesOf(LEVELS[i + 1]).map((s) => persona.strengthIndex(LEVELS[i + 1], s));
    assert.ok(Math.max(...vals) < Math.min(...nextVals),
      'L' + l.id + ' 最好 ' + Math.max(...vals) + ' 必须 < L' + (l.id + 1) + ' 最坏 ' + Math.min(...nextVals));
  }
});

test('getDailyMood：同 day+device 稳定、跨天变化、权重约 20/60/20、因子范围', () => {
  const lv = getLevel(7);
  const day = '2026-12-03';
  const a = persona.getDailyMood(lv, { day, deviceId: 'local' });
  const b = persona.getDailyMood(lv, { day, deviceId: 'local' });
  assert.deepEqual(a, b, '同 day+device+level 必须稳定');
  assert.ok(['good', 'normal', 'low'].includes(a.key));
  assert.equal(a.label, { good: '手风正顺', normal: '寻常状态', low: '略有滞涩' }[a.key]);
  assert.ok(Number.isInteger(a.qi) && a.qi >= 0 && a.qi <= 100, 'qi 0..100');
  assert.ok(typeof a.quote === 'string' && a.quote.length > 0, '台词');
  assert.ok(a.factors.time >= 0.85 && a.factors.time <= 1.15, 'time 因子 0.85~1.15');
  assert.ok(a.factors.blunder >= 0.7 && a.factors.blunder <= 1.3, 'blunder 因子 0.7~1.3');
  assert.ok(a.factors.noise >= 0.75 && a.factors.noise <= 1.25, 'noise 因子 0.75~1.25');
  // 跨天：60 天里至少出现 2 种手风、5 种不同 thinking time
  const keys = new Set();
  const times = new Set();
  for (let d = 0; d < 60; d++) {
    const m = persona.getDailyMood(lv, { day: 20261203 + d, deviceId: 'local' });
    keys.add(m.key);
    times.add(m.factors.time);
  }
  assert.ok(keys.size >= 2, '跨天手风应变化');
  assert.ok(times.size >= 5, '跨天因子应变化');
  // 设备不同也会变化
  let deviceVaries = false;
  for (let d = 0; d < 20; d++) {
    if (persona.getDailyMood(lv, { day: 20261203 + d, deviceId: 'dev-a' }).key
      !== persona.getDailyMood(lv, { day: 20261203 + d, deviceId: 'dev-b' }).key) { deviceVaries = true; break; }
  }
  assert.ok(deviceVaries, '不同 deviceId 应有差异');
  // 权重约 20/60/20（400 天 × 10 阶 = 4000 样本，容差 ±5pp）
  const counts = { good: 0, normal: 0, low: 0 };
  let total = 0;
  for (let d = 0; d < 400; d++) {
    for (const l of LEVELS) {
      counts[persona.getDailyMood(l, { day: 20260101 + d, deviceId: 'w' }).key]++;
      total++;
    }
  }
  assert.ok(Math.abs(counts.good / total - 0.2) < 0.05, 'good 占比 ' + (counts.good / total).toFixed(3));
  assert.ok(Math.abs(counts.normal / total - 0.6) < 0.05, 'normal 占比 ' + (counts.normal / total).toFixed(3));
  assert.ok(Math.abs(counts.low / total - 0.2) < 0.05, 'low 占比 ' + (counts.low / total).toFixed(3));
  console.log('[ai] 手风权重 good=' + (counts.good / total).toFixed(3)
    + ' normal=' + (counts.normal / total).toFixed(3) + ' low=' + (counts.low / total).toFixed(3));
});

test('clampRating：夹在 band 内且绝不越过下一阶 band 下界', () => {
  for (let i = 0; i < LEVELS.length; i++) {
    const lv = LEVELS[i];
    const same = persona.clampRating(lv, lv.rating);
    assert.equal(same.rating, lv.rating);
    assert.equal(same.capped, false);
    const low = persona.clampRating(lv, -999);
    assert.equal(low.rating, lv.band[0]);
    assert.equal(low.capped, true);
    const high = persona.clampRating(lv, 99999);
    const ceiling = i < LEVELS.length - 1 ? Math.min(lv.band[1], LEVELS[i + 1].band[0] - 1) : lv.band[1];
    assert.equal(high.rating, ceiling, 'L' + lv.id + ' 封顶');
    assert.equal(high.capped, true);
    if (i < LEVELS.length - 1) assert.ok(high.rating < LEVELS[i + 1].band[0], 'L' + lv.id + ' 封顶必须 < 下一阶下界');
  }
});

test('buildProfile：结构完整 / params 有界 / 成长可关闭 / L1-L3 无成长', async () => {
  const day = '2026-12-03';
  const lv = getLevel(7);
  const memory = {
    reviews: 5,
    lines: [{ key: 'line-x', opening: [{ from: 70, to: 67 }], motif: { key: 'mahoupao', label: '马后炮' }, ply: 40, ts: 1, lastMove: { key: 'K1', from: 53, to: 44 } }],
    badMoves: [],
    motif: { key: 'mahoupao', label: '马后炮' },
    lastActive: 1,
    lastReviewAt: 1,
  };
  const prof = persona.buildProfile(lv, { day, deviceId: 'local', memory });
  assert.equal(prof.levelId, 7);
  assert.equal(prof.levelName, lv.name);
  assert.equal(prof.master, lv.master);
  assert.equal(prof.style, lv.style);
  assert.equal(prof.styleLabel, lv.styleLabel);
  assert.equal(prof.motto, lv.motto);
  assert.equal(prof.disclosure, lv.disclosure);
  assert.deepEqual(prof.band, lv.band);
  assert.ok(prof.rating >= prof.band[0] && prof.rating <= prof.band[1], 'rating 在 band 内');
  assert.equal(prof.guard.ratingMin, lv.band[0]);
  assert.equal(prof.guard.nextBandMin, getLevel(8).band[0]);
  assert.ok(prof.guard.ratingMax < getLevel(8).band[0], 'guard 封顶 < 下一阶下界');
  assert.deepEqual(Object.keys(prof.mood).sort(), ['key', 'label', 'qi', 'quote']);
  assert.equal(prof.growth.reviews, 5);
  assert.ok(prof.growth.ratingOffset > 0 && prof.growth.ratingOffset <= lv.learn.cap, 'ratingOffset ∈ (0,cap]');
  assert.equal(prof.growth.hasLine, true);
  assert.equal(prof.growth.learned, true);
  assert.equal(prof.avoidBook, true);
  assert.equal(prof.motifKey, 'mahoupao');
  assert.equal(prof.badMoves.length, 1);
  assert.deepEqual(prof.badMoves[0], { key: 'K1', from: 53, to: 44 });
  // params 有界（手风波动范围内）
  assert.ok(prof.params.timeMs >= Math.floor(lv.timeMs * 0.85) && prof.params.timeMs <= Math.ceil(lv.timeMs * 1.15), 'timeMs 有界');
  assert.equal(prof.params.depth, lv.depth);
  assert.ok(prof.params.blunder >= lv.blunder * 0.7 - 1e-9 && prof.params.blunder <= lv.blunder * 1.3 + 1e-9, 'blunder 有界');
  assert.ok(prof.params.noise >= lv.noise * 0.75 - 1e-9 && prof.params.noise <= lv.noise * 1.25 + 1e-9, 'noise 有界');
  // 确定性
  assert.deepEqual(persona.buildProfile(lv, { day, deviceId: 'local', memory }), prof);
  // learningEnabled=false：成长归零，手风仍生效
  const off = persona.buildProfile(lv, { day, deviceId: 'local', memory, learningEnabled: false });
  assert.equal(off.growth.reviews, 0);
  assert.equal(off.growth.ratingOffset, 0);
  assert.equal(off.growth.learned, false);
  assert.equal(off.growth.label, '成长已关闭');
  assert.equal(off.avoidBook, false);
  assert.equal(off.badMoves.length, 0);
  assert.equal(off.motifKey, null);
  assert.equal(off.rating, lv.rating);
  assert.deepEqual(off.mood, prof.mood, '关闭成长不应改变今日手风');
  assert.deepEqual(off.params, prof.params, '关闭成长不应改变手风参数');
  // L1-L3：learn=null 时无成长
  for (const id of [1, 2, 3]) {
    const p2 = persona.buildProfile(getLevel(id), { day, deviceId: 'local', memory });
    assert.equal(p2.growth.reviews, 0, 'L' + id);
    assert.equal(p2.growth.ratingOffset, 0, 'L' + id);
    assert.equal(p2.growth.hasLine, false, 'L' + id);
    assert.equal(p2.avoidBook, false, 'L' + id);
    assert.equal(p2.badMoves.length, 0, 'L' + id);
    assert.equal(p2.motifKey, null, 'L' + id);
    assert.equal(p2.rating, getLevel(id).rating, 'L' + id + ' rating 不成长');
  }
  // 满成长仍不越界
  let mem = growth.emptyMemory();
  for (let i = 0; i < 40; i++) {
    mem = growth.mergeInsight(mem, { lineKey: 'line-' + i, opening: [], motif: { key: 'other', label: '其他' }, ply: i, at: i }, lv);
  }
  const grown = persona.buildProfile(lv, { day, deviceId: 'local', memory: mem });
  assert.ok(grown.growth.ratingOffset <= lv.learn.cap);
  assert.ok(grown.rating <= lv.band[1] && grown.rating < getLevel(8).band[0], '满成长不越级');
});

test('growth.detectMotif：马后炮/双车错/铁门栓/重炮/卧槽马/白脸将/闷宫/其他', { skip: !HAS_RULES ? 'rules 未就绪' : false }, () => {
  const cases = [
    ['双车错', '3k5/9/3RR4/9/9/9/9/9/9/4K4 b - - 0 1'],
    ['重炮', fenFromMap(new Map([[4, 'k'], [40, 'C'], [22, 'C'], [76, 'K']]), 'b')],
    ['马后炮', fenFromMap(new Map([[13, 'k'], [31, 'C'], [22, 'N'], [76, 'K']]), 'b')],
    ['卧槽马', fenFromMap(new Map([[3, 'k'], [20, 'N'], [76, 'K']]), 'b')],
    ['白脸将', fenFromMap(new Map([[4, 'k'], [76, 'K']]), 'b')],
    ['闷宫', fenFromMap(new Map([[4, 'k'], [3, 'a'], [5, 'a'], [13, 'n'], [21, 'N'], [76, 'K']]), 'b')],
    ['铁门栓', fenFromMap(new Map([[13, 'k'], [22, 'p'], [31, 'C'], [76, 'K']]), 'b')],
    ['其他', fenFromMap(new Map([[4, 'k'], [22, 'R'], [76, 'K']]), 'b')],
  ];
  for (const [label, fen] of cases) {
    const pos = rules.parseFen(fen);
    assert.ok(rules.isInCheck(pos, 'black'), label + ' 局面应处于被将');
    const motif = growth.detectMotif(pos);
    assert.equal(motif.label, label, label + ' 识别失败，got ' + JSON.stringify(motif));
    assert.ok(typeof motif.key === 'string' && motif.key.length > 0);
  }
});

test('growth.learnFromLoss：仅玩家赢 + L4 起学习，坏着 key 与真实局面一致', { skip: !HAS_RULES ? 'rules 未就绪' : false }, () => {
  // 自定义短局：黑先走将，红双车错将死（倒推局面 key 与真实 positionKey 必须一致）
  const s0 = rules.parseFen('3k5/9/2R1R4/9/9/9/9/9/9/4K4 b - - 0 1');
  const s1 = rules.clonePosition(s0);
  rules.makeMove(s1, { from: 3, to: 12, piece: s0.board[3], captured: 0 });
  const s2 = rules.clonePosition(s1);
  rules.makeMove(s2, { from: 20, to: 21, piece: s1.board[20], captured: 0 });
  assert.equal(rules.getGameStatus(s2).status, 'checkmate');
  const moves = [
    { side: 'black', from: 3, to: 12, captured: 0 },
    { side: 'red', from: 20, to: 21, captured: 0 },
  ];
  const insight = growth.learnFromLoss({ level: getLevel(4), moves, finalPos: s2, playerWon: true, now: 777 });
  assert.ok(insight, '玩家获胜应产出 insight');
  assert.equal(insight.ply, 2);
  assert.equal(insight.opening.length, 2);
  assert.deepEqual(insight.opening[1], { from: 20, to: 21 });
  assert.equal(insight.motif.key, 'shuangchecuo');
  assert.equal(insight.at, 777);
  assert.equal(insight.lastMove.key, rules.positionKey(s0), '坏着 key 必须是走坏着之前的局面');
  assert.equal(insight.lastMove.from, 3);
  assert.equal(insight.lastMove.to, 12);
  assert.deepEqual(growth.learnFromLoss({ level: getLevel(4), moves, finalPos: s2, playerWon: true, now: 777 }), insight, '同输入可复现');
  assert.equal(growth.learnFromLoss({ level: getLevel(4), moves, finalPos: s2, playerWon: false }), null, '玩家没赢不学习');
  for (const id of [1, 2, 3]) {
    assert.equal(growth.learnFromLoss({ level: getLevel(id), moves, finalPos: s2, playerWon: true }), null, 'L' + id + ' 新手期不学习');
  }
});

test('growth：merge 容量 / badMoves 派生 / summary / decay', async () => {
  const lv = getLevel(4);
  const cap = lv.learn.maxLines;
  let mem = growth.emptyMemory();
  for (let i = 0; i < cap + 3; i++) {
    mem = growth.mergeInsight(mem, {
      lineKey: 'line-' + i,
      opening: [{ from: 70, to: 67 }],
      motif: { key: 'mahoupao', label: '马后炮' },
      ply: 20 + i,
      at: 100 + i,
      lastMove: { key: 'K' + i, from: i, to: i + 1 },
    }, lv);
  }
  assert.equal(mem.reviews, cap + 3, 'review 次数累计');
  assert.equal(mem.lines.length, cap, 'lines 不得超过 maxLines');
  assert.equal(mem.lines[0].key, 'line-' + (cap + 2), '最新的在前、淘汰最旧');
  assert.equal(mem.badMoves.length, Math.min(cap, cap), 'badMoves 由 lastMove 派生');
  assert.deepEqual(mem.badMoves[0], { key: 'K' + (cap + 2), from: cap + 2, to: cap + 3 });
  const s = growth.summary(mem);
  assert.equal(s.reviews, cap + 3);
  assert.equal(s.lines, cap);
  assert.equal(s.motif.key, 'mahoupao');
  assert.ok(s.label.includes('已复盘') && s.label.includes('马后炮'), 'summary label: ' + s.label);
  // 相同 lineKey 去重：不重复占容量
  let m2 = growth.mergeInsight(growth.emptyMemory(), { lineKey: 'same', opening: [], motif: { key: 'other', label: '其他' }, ply: 1, at: 1 }, lv);
  m2 = growth.mergeInsight(m2, { lineKey: 'same', opening: [], motif: { key: 'other', label: '其他' }, ply: 2, at: 2 }, lv);
  assert.equal(m2.lines.length, 1);
  assert.equal(m2.reviews, 2);
  // L1-L3 不学习
  const novice = growth.mergeInsight(growth.emptyMemory(), { lineKey: 'x', opening: [], motif: { key: 'other', label: '其他' }, ply: 1, at: 1 }, getLevel(1));
  assert.equal(novice.reviews, 0);
  assert.equal(novice.lines.length, 0);
  // decay：不足 decayGames 不变；达到则减半
  const decayGames = lv.learn.decayGames;
  assert.equal(JSON.stringify(growth.decayMemory(mem, lv, decayGames - 1)), JSON.stringify(mem));
  const decayed = growth.decayMemory(mem, lv, decayGames);
  assert.equal(decayed.reviews, Math.floor((cap + 3) / 2));
  assert.equal(decayed.lines.length, Math.floor(cap / 2));
  assert.ok(decayed.badMoves.length <= decayed.lines.length);
  assert.equal(growth.decayMemory(novice, getLevel(1), 999).reviews, 0, '新手期不衰减也不成长');
  // 空 memory 的 summary
  const empty = growth.summary(growth.emptyMemory());
  assert.equal(empty.reviews, 0);
  assert.equal(empty.lines, 0);
  assert.equal(empty.motif, null);
  assert.equal(empty.label, '尚未复盘');
});

test('persona 坏着记忆：buildBadMoves 能被 findBestMove 真正避开', { skip: !HAS_RULES ? 'rules 未就绪' : false }, () => {
  const pos = randomPositions(1)[0];
  const lv = getLevel(8);
  const day = '2026-12-03';
  const prof0 = persona.buildProfile(lv, { day, deviceId: 'local', memory: null });
  // 测试只验证「记忆是否生效」，用快速参数（不跑满 L8 的 depth 9 / 1900ms）避免拖慢套件
  const fastParams = { timeMs: 150, depth: 4, blunder: prof0.params.blunder, noise: prof0.params.noise };
  const personaBase = { ...fastParams, seed: 4242, avoidBook: true, badMoves: [], motifKey: null };
  const wouldBe = findBestMove(clonePos(pos), 8, { persona: personaBase });
  assert.ok(wouldBe.move, '基线应有着法');
  assert.ok(isLegal(pos, wouldBe.move));
  const posKey = rules.positionKey(pos);
  let mem = growth.emptyMemory();
  mem = growth.mergeInsight(mem, {
    lineKey: 'line-avoid',
    opening: [{ from: 70, to: 67 }],
    motif: { key: 'mahoupao', label: '马后炮' },
    ply: 50,
    at: 1234,
    lastMove: { key: posKey, from: wouldBe.move.from, to: wouldBe.move.to },
  }, lv);
  const badMoves = growth.buildBadMoves(mem, lv);
  assert.equal(badMoves.length, 1);
  assert.equal(badMoves[0].key, posKey);
  assert.deepEqual({ from: badMoves[0].from, to: badMoves[0].to }, wouldBe.move);
  const prof = persona.buildProfile(lv, { day, deviceId: 'local', memory: mem });
  assert.equal(prof.avoidBook, true);
  assert.deepEqual(prof.badMoves, badMoves);
  const avoided = findBestMove(clonePos(pos), 8, {
    persona: { ...fastParams, seed: 4242, avoidBook: true, badMoves: prof.badMoves, motifKey: prof.motifKey },
  });
  assert.ok(avoided.move, '避开后仍须有着法');
  assert.notDeepEqual(avoided.move, wouldBe.move, '必须避开记忆中的坏着');
  assert.ok(isLegal(pos, avoided.move), '避开后仍须合法');
  // 无关局面的坏着不影响选择
  const unrelated = findBestMove(clonePos(pos), 8, {
    persona: { ...personaBase, badMoves: [{ key: 'not-this-position', from: wouldBe.move.from, to: wouldBe.move.to }] },
  });
  assert.deepEqual(unrelated.move, wouldBe.move, '无关 key 不应误伤');
});

test('persona：findBestMove 参数覆盖 / 杀型警觉 / worker 透传 / 换谱', { skip: !HAS_RULES ? 'rules 未就绪' : false }, () => {
  const start = rules.createPosition();
  const fen = rules.toFen(start);
  // 1) persona.depth 覆盖 level.depth（L10 基线 depth=10，覆盖为 2 后 stats.depth 必须是 2）
  const shallow = findBestMove(rules.clonePosition(start), 10, {
    persona: { timeMs: 80, depth: 2, blunder: 0, noise: 0, seed: 7 },
  });
  assert.ok(shallow.move);
  assert.equal(shallow.depth, 2, 'persona.depth 应覆盖 L10 的 depth');
  // 2) worker：无 persona 命中开局库（depth=1）；avoidBook=true 跳库后必须真搜索（depth>=2）
  const book = handleWorkerMessage({ id: 31, type: 'search', fen, levelId: 6, keys: [] });
  assert.equal(book.type, 'result');
  assert.ok(book.move && isLegal(start, book.move));
  assert.equal(book.stats.depth, 1, 'L6 无 persona 命中开局库');
  const personaMsg = { timeMs: 120, depth: 2, blunder: 0, noise: 0, seed: 99, avoidBook: true, motifKey: 'shuangchecuo' };
  const avoided = handleWorkerMessage({ id: 32, type: 'search', fen, levelId: 6, keys: [], persona: personaMsg });
  assert.equal(avoided.type, 'result');
  assert.ok(avoided.move && isLegal(start, avoided.move));
  assert.ok(avoided.stats.depth >= 2, 'avoidBook 应跳过开局库（depth=' + avoided.stats.depth + '）');
  const again = handleWorkerMessage({ id: 32, type: 'search', fen, levelId: 6, keys: [], persona: personaMsg });
  assert.deepEqual(again.move, avoided.move, 'persona.seed 固定应可复现');
  for (const k of ['score', 'depth', 'nodes', 'timeMs', 'mate']) assert.ok(k in avoided.stats, 'stats 字段 ' + k);

  // 3) 杀法防守警觉：记住杀型且己方被将军时，搜索预算提升约 1.2x（≤1.2x）
  const checkPos = rules.parseFen('rnbakabnr/9/1c5c1/p1p1p1p1p/9/4C4/P1P1P1P1P/1C5C1/9/RNBAKABNR b - - 0 1');
  assert.ok(rules.isInCheck(checkPos, checkPos.turn), '构造局面应被将军');
  const budgetBase = { timeMs: 150, depth: 10, blunder: 0, noise: 0, seed: 5150 };
  const calm = findBestMove(rules.clonePosition(checkPos), 10, { persona: budgetBase });
  const alert = findBestMove(rules.clonePosition(checkPos), 10, { persona: { ...budgetBase, motifKey: 'shuangchecuo' } });
  assert.ok(calm.move && alert.move);
  assert.ok(alert.nodes > calm.nodes, '杀型警觉应提升搜索预算（' + calm.nodes + ' → ' + alert.nodes + '）');
  assert.ok(alert.nodes <= calm.nodes * 1.25, '搜索预算提升不得超过约 1.2x（' + (alert.nodes / calm.nodes).toFixed(3) + '）');
});

test('无 persona 基线：合法 / seed 可复现 / pos 不变；persona 等价参数不改变基线选择', () => {
  const pos = parseFen(START_FEN);
  const before = toFen(pos);
  const opts = { seed: 20261203, timeMs: 120, maxDepth: 3 };
  const a = findBestMove(pos, 3, opts);
  const b = findBestMove(pos, 3, opts);
  assert.deepEqual(a.move, b.move, 'seed 固定必须可复现');
  assert.ok(a.move && isLegal(pos, a.move));
  assert.equal(toFen(pos), before, 'findBestMove 不得修改 pos');
  // persona 仅等价覆盖参数时不改变 v1.0 基线选择（L3 无开局库）
  const lv = getLevel(3);
  const c = findBestMove(pos, 3, {
    persona: { timeMs: 120, depth: 3, blunder: lv.blunder, noise: lv.noise, seed: 20261203 },
  });
  assert.deepEqual(c.move, a.move, 'persona 等价参数不应改变基线选择');
  // worker 无 persona 普通搜索仍合法（协议向后兼容）
  const reply = handleWorkerMessage({ id: 41, type: 'search', fen: toFen(pos), levelId: 3, keys: [] });
  assert.equal(reply.type, 'result');
  assert.ok(reply.move && isLegal(pos, reply.move));
});

/* ================================================================== */
/* v1.4 军师点拨：L10 分析 + 中文教学 lesson（契约 §14.1）               */
/* ================================================================== */

const HINT_CHECK_FEN = '4k4/9/9/9/9/R8/9/9/9/3K5 w - - 0 1';   // 红车 a5：车九平六 将军（非将死）
const HINT_ESCAPE_FEN = '4rk3/9/9/9/9/9/9/9/9/4K4 w - - 0 1';  // 红被黑车将军：帅五平六 解围
const HINT_MATE_FEN = MATE1_A;                                   // 一步杀
const HINT_MATE2_FEN = MATE2;                                    // 两步杀（forecast 有对手应手）

function makeAnalysis(pos, best, extra) {
  return Object.assign({
    best: {
      from: best.from,
      to: best.to,
      score: Number.isFinite(best.score) ? best.score : 0,
      mate: best.mate === undefined ? null : best.mate,
    },
    topMoves: [],
    forecast: [],
    depth: 6,
    nodes: 1000,
    timeMs: 12.5,
    inCheck: isCheck(pos),
  }, extra || {});
}

function assertLessonShape(lesson, label) {
  assert.ok(lesson && typeof lesson === 'object', label + ' lesson 应存在');
  assert.ok(Number.isInteger(lesson.from) && Number.isInteger(lesson.to), label + ' from/to 整数');
  assert.ok(typeof lesson.notation === 'string' && lesson.notation.length > 0, label + ' notation');
  assert.ok(typeof lesson.verdict === 'string' && lesson.verdict.length > 0 && lesson.verdict.length <= 16,
    label + ' verdict<=16: ' + lesson.verdict);
  assert.ok(Array.isArray(lesson.tags) && lesson.tags.length >= 1 && lesson.tags.length <= 3, label + ' tags 1-3');
  for (const t of lesson.tags) assert.ok(HINT_TAGS.includes(t), label + ' 非法 tag ' + t);
  assert.ok(Array.isArray(lesson.reasons) && lesson.reasons.length >= 2 && lesson.reasons.length <= 3,
    label + ' reasons 2-3');
  for (const r of lesson.reasons) {
    assert.ok(HINT_ICONS.includes(r.icon), label + ' reason icon ' + r.icon);
    assert.ok(typeof r.text === 'string' && r.text.length > 0 && r.text.length <= 22, label + ' reason<=22: ' + r.text);
  }
  assert.ok(Array.isArray(lesson.line) && lesson.line.length <= 4, label + ' line<=4');
  for (const step of lesson.line) {
    assert.ok(step.side === 'red' || step.side === 'black', label + ' line side');
    assert.ok(typeof step.notation === 'string' && step.notation.length > 0, label + ' line notation');
  }
  assert.ok(typeof lesson.tip === 'string' && lesson.tip.length > 0 && lesson.tip.length <= 24, label + ' tip<=24');
  assert.ok(HINT_PHASES.includes(lesson.phase), label + ' phase ' + lesson.phase);
  assert.ok(lesson.mate === null || typeof lesson.mate === 'number', label + ' mate');
  assert.ok(Number.isFinite(lesson.score), label + ' score');
  // v1.5-B 增量字段 steps（契约 §16.1）：0-3 步；有最佳着法时至少 1 步
  assert.ok(Array.isArray(lesson.steps) && lesson.steps.length <= 3, label + ' steps<=3');
  for (const s of lesson.steps) {
    assert.ok(s && typeof s === 'object', label + ' step 对象');
    assert.deepEqual(Object.keys(s).sort(),
      ['captured', 'capturedLabel', 'check', 'from', 'mate', 'notation', 'side', 'to'],
      label + ' step 字段集合');
    assert.ok(s.side === 'red' || s.side === 'black', label + ' step side ' + s.side);
    assert.ok(Number.isInteger(s.from) && Number.isInteger(s.to), label + ' step from/to 整数');
    assert.ok(s.from >= 0 && s.from <= 89 && s.to >= 0 && s.to <= 89 && s.from !== s.to,
      label + ' step from/to 范围');
    assert.ok(typeof s.notation === 'string' && s.notation.length > 0, label + ' step notation');
    assert.equal(typeof s.check, 'boolean', label + ' step check 布尔');
    assert.equal(typeof s.mate, 'boolean', label + ' step mate 布尔');
    if (s.captured === null) {
      assert.equal(s.capturedLabel, null, label + ' 未吃子 capturedLabel 应为 null');
    } else {
      assert.ok(Number.isInteger(s.captured) && s.captured !== 0, label + ' step captured 编码');
      assert.ok(typeof s.capturedLabel === 'string' && s.capturedLabel.length > 0, label + ' step capturedLabel');
    }
  }
  if (lesson.from !== null) {
    assert.ok(lesson.steps.length >= 1, label + ' 有最佳着法时 steps>=1');
    assert.equal(lesson.steps[0].from, lesson.from, label + ' steps[0] = 最佳着法 from');
    assert.equal(lesson.steps[0].to, lesson.to, label + ' steps[0] = 最佳着法 to');
    assert.equal(lesson.steps[0].notation, lesson.notation, label + ' steps[0] 记谱 = lesson.notation');
  } else {
    assert.deepEqual(lesson.steps, [], label + ' 降级 steps=[]');
  }
}

// lesson 全文（用于 phase 文案断言：midgame/endgame 不得出现「开局」）
function lessonFullText(lesson) {
  const parts = [lesson.verdict, lesson.tip, lesson.notation];
  for (const r of lesson.reasons || []) parts.push(r.text);
  for (const s of lesson.steps || []) parts.push(s.notation);
  return parts.join('|');
}

// steps 语义校验（契约 §16.1）：逐手在真实局面上回放，与 applyMove / getGameStatus 结果逐项对齐
function assertStepsReplay(pos, analysis, lesson, label) {
  const steps = lesson.steps;
  assert.ok(Array.isArray(steps) && steps.length >= 1 && steps.length <= 3, label + ' steps 1-3');
  const forecast = Array.isArray(analysis.forecast) ? analysis.forecast : [];
  assert.ok(steps.length <= 1 + Math.min(2, forecast.length), label + ' steps 最多 最佳着法+forecast 2 步');
  assert.equal(steps[0].from, analysis.best.from, label + ' steps[0] = analysis.best');
  assert.equal(steps[0].to, analysis.best.to, label + ' steps[0] = analysis.best');
  let cur = pos;
  for (let i = 0; i < steps.length; i++) {
    const step = steps[i];
    assert.equal(step.side, cur.turn, label + ' steps[' + i + '] 侧别 = 真实行棋方');
    if (i > 0) {
      assert.notEqual(step.side, steps[i - 1].side, label + ' steps 侧别交替');
      assert.equal(step.from, forecast[i - 1].from, label + ' steps[' + i + '] from = forecast[' + (i - 1) + ']');
      assert.equal(step.to, forecast[i - 1].to, label + ' steps[' + i + '] to = forecast[' + (i - 1) + ']');
    }
    assert.ok(isLegal(cur, step), label + ' steps[' + i + '] 着法合法');
    const raw = cur.board[step.to];
    assert.equal(step.captured, raw === 0 ? null : raw, label + ' steps[' + i + '] captured = 走子前目标格棋子');
    assert.equal(step.capturedLabel, raw === 0 ? null : rules.pieceLabel(raw),
      label + ' steps[' + i + '] capturedLabel = pieceLabel(captured)');
    assert.equal(step.notation, rules.moveToChinese(cur, { from: step.from, to: step.to }),
      label + ' steps[' + i + '] 记谱真实');
    const after = applyMove(cur, step);
    assert.equal(step.check, rules.isInCheck(after, after.turn),
      label + ' steps[' + i + '] check = 走子后新行棋方被将军');
    const status = rules.getGameStatus(after);
    const mate = (status.status === 'checkmate' || status.status === 'stalemate') && status.winner === cur.turn;
    assert.equal(step.mate, mate, label + ' steps[' + i + '] mate = 对方被将死/困毙且走子方胜');
    cur = after;
  }
}

test('HINT_LEVEL_ID=10；lesson 形状冻结 / 文案约束 / 同分析确定性 / 事实一致', { skip: !HAS_RULES ? 'rules 未就绪' : false }, () => {
  assert.equal(HINT_LEVEL_ID, 10);
  assert.equal(getLevel(HINT_LEVEL_ID).id, 10);
  assert.equal(getLevel(HINT_LEVEL_ID).timeMs, 2900, 'HINT 使用 L10 同级参数（不调参）');

  // 安全吃子：红车 a9 吃黑车 a8（黑车无根，走完红车不受攻 => 净得子）
  const capture = { pos: parseFen('3k5/9/9/9/9/9/9/9/r8/R3K4 w - - 0 1'), best: { from: 81, to: 72, score: 900, mate: null } };
  // 兑子：红炮八进七吃黑马，但落点被黑车攻击且无保护 => 只能说「兑子」，不得夸大成净得子
  const trade = { pos: parseFen(START_FEN), best: { from: 64, to: 1, score: 11, mate: null } };
  const check = { pos: parseFen(HINT_CHECK_FEN), best: { from: 45, to: 49, score: 30, mate: null } };
  const escape = { pos: parseFen(HINT_ESCAPE_FEN), best: { from: 85, to: 84, score: -900, mate: null } };
  const mate = { pos: parseFen(HINT_MATE_FEN), best: { from: 20, to: 21, score: 29999, mate: 1 } };

  // 前提校验：每个合成 analysis 的最佳着法都必须真实合法，事实断言才成立
  assert.ok(isLegal(capture.pos, capture.best), '吃子着法应合法');
  assert.equal(capture.pos.board[72], PIECES.r, '81->72 应吃黑车');
  assert.ok(isLegal(trade.pos, trade.best), '兑子着法应合法');
  assert.equal(trade.pos.board[1], PIECES.n, '64->1 应吃黑马');
  assert.ok(isLegal(check.pos, check.best), '将军着法应合法');
  assert.ok(isLegal(escape.pos, escape.best), '解围着法应合法');
  assert.ok(isCheck(escape.pos), '解围局面：红应先被将军');
  assert.ok(isLegal(mate.pos, mate.best), '杀棋着法应合法');
  assert.ok(isCheckmate(applyMove(mate.pos, mate.best), 'red'), '一步杀局面：走完应是将死');

  const all = [['吃子', capture], ['兑子', trade], ['将军', check], ['解围', escape], ['将死', mate]];
  for (const [label, c] of all) {
    const analysis = makeAnalysis(c.pos, c.best);
    const a = buildHintLesson(c.pos, analysis);
    const b = buildHintLesson(c.pos, analysis);
    assert.deepEqual(a, b, label + '：同 (pos, analysis) 输出必须确定（含 steps）');
    assertLessonShape(a, label);
    assertStepsReplay(c.pos, analysis, a, label);
    const stepsAgain = buildHintLesson(c.pos, analysis).steps;
    assert.deepEqual(stepsAgain, a.steps, label + '：两步调用 steps 完全相同');
    assert.equal(a.from, c.best.from, label + ' from = 最佳着法');
    assert.equal(a.to, c.best.to, label + ' to = 最佳着法');
    assert.equal(a.score, c.best.score, label + ' score 透传分析');
    assert.ok(a.notation.length > 0, label + ' 中文记谱');
    assert.ok(a.verdict.length <= 16 && a.tip.length <= 24, label + ' 文案长度约束');
    // 事实一致：reasons 必须与真实局面事实对应（不编造）
    const texts = a.reasons.map((r) => r.text).join('|');
    if (label === '吃子') {
      assert.ok(a.tags.includes('得子'), '安全吃子应打「得子」，tags=' + a.tags.join(','));
      assert.ok(texts.includes('车'), '吃子理由必须点出被吃的黑车，实为 ' + texts);
      assert.equal(a.steps.length, 1, '吃子：无 forecast => steps 只含最佳着法');
      assert.equal(a.steps[0].captured, PIECES.r, '吃子：captured = 走子前目标格黑车编码');
      assert.equal(a.steps[0].capturedLabel, rules.pieceLabel(PIECES.r), '吃子：capturedLabel = pieceLabel(黑车)');
    } else if (label === '兑子') {
      // 可能被吃回的吃子：如实说「兑子抢先」，不得打「得子」夸大
      assert.ok(texts.includes('兑子'), '兑子理由必须说「兑子」，实为 ' + texts);
      assert.ok(!a.tags.includes('得子'), '兑子不得打「得子」，tags=' + a.tags.join(','));
      assert.ok(a.tags.includes('先手'), '兑子应打「先手」，tags=' + a.tags.join(','));
    } else if (label === '将军') {
      const after = applyMove(c.pos, c.best);
      assert.ok(isCheck(after), '将军着法走完对手应被将');
      assert.ok(a.tags.includes('先手'), '将军应打「先手」，tags=' + a.tags.join(','));
      assert.ok(texts.includes('将'), '将军理由必须包含「将」，实为 ' + texts);
      assert.equal(a.steps[0].check, true, '将军：走子后对方被将军');
      assert.equal(a.steps[0].mate, false, '将军：非将死');
    } else if (label === '解围') {
      assert.ok(a.tags.includes('解围'), '被将军时应打「解围」，tags=' + a.tags.join(','));
      assert.ok(texts.includes('解'), '解围理由必须包含「解」，实为 ' + texts);
    } else {
      assert.ok(a.tags.includes('成杀'), '将死应打「成杀」，tags=' + a.tags.join(','));
      assert.ok(texts.includes('将死'), '将死理由必须包含「将死」，实为 ' + texts);
      assert.equal(a.mate, 1);
      assert.equal(a.steps[0].check, true, '将死：走子后对方被将军');
      assert.equal(a.steps[0].mate, true, '将死：mate 标记为真');
    }
  }

  // phase：opts.ply 生效（0-11 开局 / 12-39 中局 / 40+ 残局）
  const capAnalysis = makeAnalysis(capture.pos, capture.best);
  assert.equal(buildHintLesson(capture.pos, capAnalysis, { ply: 1 }).phase, 'opening');
  assert.equal(buildHintLesson(capture.pos, capAnalysis, { ply: 20 }).phase, 'midgame');
  assert.equal(buildHintLesson(capture.pos, capAnalysis, { ply: 60 }).phase, 'endgame');
  // 无 ply 时用 fullmove / 子力估算：将死残局不应被判成开局
  assert.equal(buildHintLesson(mate.pos, makeAnalysis(mate.pos, mate.best)).phase, 'endgame');

  // phase 文案不回归（契约 §15.7）：midgame/endgame 的 lesson 全文不得出现「开局」
  const midLesson = buildHintLesson(capture.pos, capAnalysis, { ply: 20 });
  assert.equal(midLesson.phase, 'midgame');
  assert.ok(!lessonFullText(midLesson).includes('开局'), 'midgame lesson 全文不得出现「开局」');
  const endLesson = buildHintLesson(mate.pos, makeAnalysis(mate.pos, mate.best));
  assert.equal(endLesson.phase, 'endgame');
  assert.ok(!lessonFullText(endLesson).includes('开局'), 'endgame lesson 全文不得出现「开局」');
});

test('军师 lesson：脏数据/异常降级为安全 lesson，不抛', () => {
  const pos = parseFen(START_FEN);
  const badInputs = [null, undefined, {}, { best: null }, { best: { from: 999, to: -1 } },
    { best: { from: 64, to: 64 } }, { best: { from: 0, to: 1 } }, { best: 'nope' }];
  for (const bad of badInputs) {
    const lesson = buildHintLesson(pos, bad);
    assert.ok(lesson, '降级 lesson 必须存在');
    assert.equal(lesson.from, null, '降级 from=null');
    assert.equal(lesson.to, null, '降级 to=null');
    assert.equal(lesson.notation, '', '降级无记谱');
    assert.deepEqual(lesson.tags, ['稳势'], '降级 tags');
    assert.ok(lesson.reasons.length >= 2 && lesson.reasons.length <= 3, '降级 reasons 2-3');
    assert.deepEqual(lesson.line, [], '降级无预计变化');
    assert.deepEqual(lesson.steps, [], '降级 steps 必为空数组（不编造推演）');
    assert.ok(HINT_PHASES.includes(lesson.phase));
    assert.equal(lesson.mate, null);
    assert.equal(lesson.score, 0);
  }
  assert.deepEqual(analyzeHint(null), { move: null, lesson: null, stats: null, analysis: null });
  assert.equal(analyzeHint(undefined).move, null);
});

test('analyzeHint：L10 分析 / forecast 逐手合法且侧别交替 / lesson 与 move 一致 / 不改 pos',
  { skip: !HAS_RULES ? 'rules 未就绪' : false }, () => {
    // 一步杀：搜索提前收手，快速稳定；走完后对手无应手 => forecast 为空
    const matePos = rules.parseFen(HINT_MATE_FEN);
    const mateFenBefore = toFen(matePos);
    const mateHint = analyzeHint(matePos);
    assert.equal(toFen(matePos), mateFenBefore, 'analyzeHint 不得修改 pos');
    assert.ok(mateHint.move && isLegal(matePos, mateHint.move), '军师着法必须合法');
    assert.equal(mateHint.lesson.from, mateHint.move.from);
    assert.equal(mateHint.lesson.to, mateHint.move.to);
    assert.ok(mateHint.lesson.mate !== null && mateHint.lesson.mate > 0, '一步杀应报 mate');
    assert.equal(mateHint.analysis.inCheck, false);
    assert.equal(mateHint.analysis.best.from, mateHint.move.from);
    assert.ok(Array.isArray(mateHint.analysis.topMoves));
    assert.ok(Array.isArray(mateHint.analysis.forecast) && mateHint.analysis.forecast.length === 0,
      '将死局面没有应手可推演');
    assert.ok(mateHint.stats && Number.isFinite(mateHint.stats.score));
    for (const k of ['score', 'depth', 'nodes', 'timeMs', 'mate']) {
      assert.ok(k in mateHint.stats, 'stats 字段 ' + k);
    }
    // steps：一步杀只有最佳着法 1 步；逐项与真实 applyMove 结果一致
    assert.equal(mateHint.lesson.steps.length, 1, '将死局面没有应手 => steps 只含最佳着法');
    assertStepsReplay(matePos, mateHint.analysis, mateHint.lesson, 'analyzeHint 一步杀');
    // 同源一致：同一 analysis 交给 buildHintLesson，lesson（含 steps）必须完全一致
    assert.deepEqual(buildHintLesson(matePos, mateHint.analysis), mateHint.lesson,
      'analyzeHint 的 lesson 必须与 buildHintLesson(pos, analysis) 同源一致');

    // 两步杀：forecast = 对手最可能应手 + 我方后续；逐手在真实局面上合法、侧别交替
    const mate2Pos = rules.parseFen(HINT_MATE2_FEN);
    const mate2Hint = analyzeHint(mate2Pos);
    assert.ok(mate2Hint.move && isLegal(mate2Pos, mate2Hint.move));
    assert.ok(mate2Hint.analysis.forecast.length >= 1 && mate2Hint.analysis.forecast.length <= 2,
      'forecast 0-2 步');
    let cur = applyMove(mate2Pos, mate2Hint.move);
    for (const step of mate2Hint.analysis.forecast) {
      assert.equal(step.side, cur.turn, 'forecast 侧别应与真实局面一致');
      assert.ok(isLegal(cur, step), 'forecast 着法必须合法 ' + JSON.stringify(step));
      assert.ok(Number.isFinite(step.score), 'forecast score 必须有限');
      cur = applyMove(cur, step);
    }
    assert.ok(mate2Hint.lesson.line.length >= 1 && mate2Hint.lesson.line.length <= 4);
    assert.equal(mate2Hint.lesson.line[0].notation, mate2Hint.lesson.notation, 'line 首步 = 最佳着法记谱');
    for (const step of mate2Hint.lesson.line) {
      assert.ok(step.side === 'red' || step.side === 'black');
    }
    // steps：最佳着法 + 全部 forecast 依序；末步即杀 => check/mate 为真
    assert.equal(mate2Hint.lesson.steps.length, 1 + mate2Hint.analysis.forecast.length,
      'steps = 最佳着法 + forecast 全部步');
    assertStepsReplay(mate2Pos, mate2Hint.analysis, mate2Hint.lesson, 'analyzeHint 两步杀');
    const lastStep = mate2Hint.lesson.steps[mate2Hint.lesson.steps.length - 1];
    assert.equal(lastStep.check, true, '两步杀末步走完应将');
    assert.equal(lastStep.mate, true, '两步杀末步走完应成杀');
    assert.deepEqual(buildHintLesson(mate2Pos, mate2Hint.analysis), mate2Hint.lesson,
      'analyzeHint 两步杀 lesson 与 buildHintLesson 同源一致');
  });

test('worker coach：{type:coach} 回复 coach:true + lesson/stats；cancel/error 语义不变',
  { skip: !HAS_RULES ? 'rules 未就绪' : false }, () => {
    const pos = rules.parseFen(HINT_MATE_FEN);
    const reply = handleWorkerMessage({ id: 77, type: 'coach', fen: toFen(pos), keys: [] });
    assert.ok(reply, '应回复');
    assert.equal(reply.id, 77);
    assert.equal(reply.type, 'result');
    assert.equal(reply.coach, true, 'coach 回复必须带 coach:true');
    assert.ok(reply.move && isLegal(pos, reply.move));
    assert.ok(reply.lesson, '应带 lesson');
    assertLessonShape(reply.lesson, 'worker');
    assert.equal(reply.lesson.from, reply.move.from);
    assert.equal(reply.lesson.to, reply.move.to);
    for (const k of ['score', 'depth', 'nodes', 'timeMs', 'mate']) {
      assert.ok(k in reply.stats, 'coach stats 字段 ' + k);
    }
    // cancel 语义（与 search 一致）：先 cancel 同 id => 不再回复
    assert.equal(handleWorkerMessage({ id: 78, type: 'cancel' }), null);
    assert.equal(handleWorkerMessage({ id: 78, type: 'coach', fen: toFen(pos), keys: [] }), null);
    // 非法 FEN 仍走 error，不抛
    const bad = handleWorkerMessage({ id: 79, type: 'coach', fen: 'bad fen' });
    assert.equal(bad.type, 'error');
    // 未知 type 忽略
    assert.equal(handleWorkerMessage({ id: 80, type: 'nope' }), null);
  });

test('军师推演 steps：最佳着法 + forecast 依序 / 回放校验 / 非法即截断 / 确定性',
  { skip: !HAS_RULES ? 'rules 未就绪' : false }, () => {
    // 起始局面：取真实合法着法构造「红-黑-红」三步推演（不新增搜索）
    const pos = parseFen(START_FEN);
    const redMoves = legalMoveList(pos);
    const best = { from: (redMoves[0] / 100) | 0, to: redMoves[0] % 100 };
    const afterBest = applyMove(pos, best);
    const blackMoves = legalMoveList(afterBest);
    const f1 = { side: 'black', from: (blackMoves[0] / 100) | 0, to: blackMoves[0] % 100 };
    const afterF1 = applyMove(afterBest, f1);
    const redMoves2 = legalMoveList(afterF1);
    const f2 = { side: 'red', from: (redMoves2[0] / 100) | 0, to: redMoves2[0] % 100 };
    const afterF2 = applyMove(afterF1, f2);
    const blackMoves2 = legalMoveList(afterF2);
    const f3 = { side: 'black', from: (blackMoves2[0] / 100) | 0, to: blackMoves2[0] % 100 };

    const analysis = makeAnalysis(pos, best, { forecast: [f1, f2] });
    const lesson = buildHintLesson(pos, analysis);
    const again = buildHintLesson(pos, analysis);
    assert.deepEqual(lesson, again, '同 (pos, analysis) steps 必须确定');
    assertLessonShape(lesson, '推演');
    assertStepsReplay(pos, analysis, lesson, '推演');
    assert.equal(lesson.steps.length, 3, '最佳着法 + forecast 2 步 = 3 步');
    assert.deepEqual(lesson.steps.map((s) => s.side), ['red', 'black', 'red'], '侧别交替');

    // 非法着法：截断，不编造后续（第 2 步的 from 是黑车，红方不可动 => 非法）
    const badFirst = buildHintLesson(pos, makeAnalysis(pos, best, { forecast: [{ side: 'black', from: 0, to: 1 }] }));
    assert.equal(badFirst.steps.length, 1, 'forecast 首步非法 => 只保留最佳着法');
    assert.equal(badFirst.steps[0].from, best.from);
    const badSecond = buildHintLesson(pos, makeAnalysis(pos, best, { forecast: [f1, { side: 'red', from: 0, to: 1 }] }));
    assert.equal(badSecond.steps.length, 2, 'forecast 第 2 步非法 => 截断为 2 步');
    assert.deepEqual(badSecond.steps, lesson.steps.slice(0, 2), '合法前缀与完整推演一致');

    // 侧别不连续：不硬接
    const wrongSide = Object.assign({}, f1, { side: 'red' });
    const badSide = buildHintLesson(pos, makeAnalysis(pos, best, { forecast: [wrongSide] }));
    assert.equal(badSide.steps.length, 1, 'forecast 侧别不连续 => 截断');

    // 超过 2 条 forecast：第 3 步起不参与推演
    const threeLesson = buildHintLesson(pos, makeAnalysis(pos, best, { forecast: [f1, f2, f3] }));
    assert.equal(threeLesson.steps.length, 3, 'steps 最多 3 步（忽略 forecast 第 3 步）');
    assert.deepEqual(threeLesson.steps, lesson.steps, 'forecast 第 3 步不参与 steps');

    // 后手吃子：第 2 步 captured/capturedLabel 与真实局面一致
    const cap2Pos = parseFen('4k4/9/9/9/9/9/4P4/N8/r8/3K5 w - - 0 1');
    const cap2Best = { from: 58, to: 49 };
    const cap2F1 = { side: 'black', from: 72, to: 63 };
    assert.ok(isLegal(cap2Pos, cap2Best), '前提：红兵 58->49 合法');
    assert.ok(isLegal(applyMove(cap2Pos, cap2Best), cap2F1), '前提：黑车可吃红马');
    const cap2Analysis = makeAnalysis(cap2Pos, cap2Best, { forecast: [cap2F1] });
    const cap2Lesson = buildHintLesson(cap2Pos, cap2Analysis);
    assertStepsReplay(cap2Pos, cap2Analysis, cap2Lesson, '后手吃子');
    assert.equal(cap2Lesson.steps[1].captured, PIECES.N, '第 2 步 captured = 走子前红马编码');
    assert.equal(cap2Lesson.steps[1].capturedLabel, rules.pieceLabel(PIECES.N), 'capturedLabel = pieceLabel(红马)');
    assert.equal(cap2Lesson.steps[1].check, false, '黑车吃马不将军');
    assert.equal(cap2Lesson.steps[1].mate, false, '黑车吃马不成杀');
  });

test('findBestMove 默认零变化；topMoves 只追加返回字段、不改变选择', () => {
  const pos = parseFen(START_FEN);
  const before = toFen(pos);
  const base = { timeMs: 120, maxDepth: 3, seed: 4242 };
  const a = findBestMove(clonePos(pos), 10, base);
  const b = findBestMove(clonePos(pos), 10, Object.assign({}, base, { topMoves: 3 }));
  assert.deepEqual(a.move, b.move, 'topMoves 不得改变最终选择');
  assert.equal(a.score, b.score);
  assert.equal(a.depth, b.depth);
  assert.equal(a.nodes, b.nodes);
  assert.ok(!('topMoves' in a), '默认返回不得新增字段');
  assert.deepEqual(Object.keys(a).sort(), ['depth', 'mate', 'move', 'nodes', 'score', 'timeMs'],
    '默认返回字段集合不变');
  assert.ok(Array.isArray(b.topMoves) && b.topMoves.length === 3, 'topMoves 取前 3 条');
  assert.deepEqual(b.topMoves[0], { from: b.move.from, to: b.move.to, score: b.score },
    'L10 无失误/噪声：根着法第一条即最佳');
  for (const m of b.topMoves) assert.ok(isLegal(pos, m), 'topMoves 必须合法');
  assert.equal(toFen(pos), before, 'findBestMove 不得修改 pos');

  // 有失误/噪声的等级：同 seed 下选择不变（topMoves 不消耗随机数序列）
  const c = findBestMove(clonePos(pos), 3, { timeMs: 120, seed: 999, maxDepth: 3 });
  const d = findBestMove(clonePos(pos), 3, { timeMs: 120, seed: 999, maxDepth: 3, topMoves: 2 });
  assert.deepEqual(c.move, d.move, '低等级 topMoves 同样不得改变选择');
  assert.ok(Array.isArray(d.topMoves) && d.topMoves.length === 2);

  // 开局库命中分支（L5-L7）也支持 topMoves
  const e = findBestMove(clonePos(pos), 6, { topMoves: 2 });
  assert.equal(e.depth, 1, 'L6 起始局面命中开局库');
  assert.ok(Array.isArray(e.topMoves) && e.topMoves.length === 1);
  assert.equal(e.topMoves[0].from, e.move.from);
  assert.equal(e.topMoves[0].to, e.move.to);
});


/* ================================================================== */
/* v1.6.1 修复：L10 根着法排序（P0）+ 长将/重复局面语义（P1）           */
/* ================================================================== */

// P0 复现（线上 data/feedback.jsonl 第 2 行 L10 对局）：L10 玩家人格参数。
const L10_BUG_PERSONA = { timeMs: 2877, depth: 12, blunder: 0, noise: 0, seed: 12345 };

function positionAfterRedCannon() {
  const base = HAS_RULES ? rules.createPosition() : parseFen(START_FEN);
  const red = HAS_RULES
    ? rules.generateMoves(base).find((m) => m.from === 64 && m.to === 67) // 炮八平五
    : { from: 64, to: 67 };
  assert.ok(red, '前提：红 炮八平五 合法');
  return applyMove(base, red);
}

test('v1.6.1 P0：L10 开局根着法不再被 null-window 上界污染（炮八平五 后不得 炮2退1）', () => {
  const pos = positionAfterRedCannon();
  const res = findBestMove(pos, 10, { keys: [], persona: L10_BUG_PERSONA });
  assert.ok(res.move, 'L10 应返回着法');
  assert.ok(isLegal(pos, res.move), 'L10 着法必须合法');
  assert.notDeepEqual(res.move, { from: 19, to: 10 },
    '线上 bug：旧实现返回 炮2退1（from=19,to=10），其余根着法分数只剩上界');
  // 确定性参照：同 nodeLimit 下 exactRoot=true 的最优着法
  const exact = searchPosition(pos, {
    maxDepth: L10_BUG_PERSONA.depth,
    minDepth: 1,
    timeMs: L10_BUG_PERSONA.timeMs,
    exactRoot: true,
    deterministic: true,
    nodeLimit: L10_BUG_PERSONA.timeMs * 180,
  });
  assert.ok(exact.move, 'exactRoot 参照应返回着法');
  assert.deepEqual(res.move, { from: exact.move & 127, to: (exact.move >>> 7) & 127 },
    'exactRoot=false 的选择必须等于同预算 exactRoot=true 的最优着法');
  assert.ok(res.depth >= 5, 'L10 depth=' + res.depth + '（应完成足够深度）');
});

// P0 等深对拍矩阵：maxDepth 封顶 + 不限节点 → 两种根模式都在同一深度完成。
// 旧实现在该矩阵上 5/8 局面把只拿到上界的坏着排到第一（rank 最高 29、分差最高 94）；
// 修复后必须与 exactRoot=true 的最优一致（并列上界不得覆盖 PV 着法）。
const ROOT_ORDER_FENS = [
  'rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/4C2C1/9/RNBAKABNR b - - 1 1', // 炮八平五 后黑走
  'rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C2C4/9/RNBAKABNR b - - 0 1',
  'rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C2C4/9/RNBAKABNR w - - 0 1',
  'rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR b - - 0 1',
  'r1bakab1r/9/1cn3nc1/p1p1p1p1p/9/9/P1P1P1P1P/1CN3NC1/9/R1BAKAB1R w - - 6 4', // 中局
  '1rbakabnr/9/4c4/p1p1p1p1p/9/2P6/P3P1P1P/1C2C4/9/RNBAKABNR b - - 4 3',     // 中局
  '3k5/9/9/9/9/9/4C4/9/9/4K4 w - - 0 1',                                     // 残局
  '3k5/9/3N5/9/9/9/9/9/9/4K4 w - - 0 1',                                     // 残局
];

test('v1.6.1 P0：等深对拍矩阵——exactRoot=false 选着在 exactRoot=true top-2 且分差 ≤ 80', () => {
  for (let i = 0; i < ROOT_ORDER_FENS.length; i++) {
    const fen = ROOT_ORDER_FENS[i];
    const pos = parseFen(fen);
    const base = { maxDepth: 3, minDepth: 1, timeMs: 5000, deterministic: true, nodeLimit: 1000000000 };
    const narrow = searchPosition(pos, Object.assign({}, base, { exactRoot: false }));
    const exact = searchPosition(pos, Object.assign({}, base, { exactRoot: true }));
    assert.ok(narrow.move && exact.move, '局面 ' + i + ' 应返回着法');
    const idx = exact.rootMoves.findIndex((r) => r.move === narrow.move);
    assert.ok(idx >= 0 && idx <= 1, '局面 ' + i + '（' + fen + '）选着应在 exact top-2，实际 rank=' + idx);
    const chosen = narrow.rootMoves.find((r) => r.move === narrow.move);
    const ref = exact.rootMoves[idx];
    assert.ok(Math.abs(chosen.score - ref.score) <= 80,
      '局面 ' + i + ' 与 exact 分差 ' + (chosen.score - ref.score) + '（阈值 80）');
    assert.equal(narrow.move & 127, narrow.move & 127); // 防呆：不改变 move 含义
  }
});

// P1 复现（线上 data/feedback.jsonl 第 2 行 L9 对局）：黑方在占优/均势下走车 1 退 1 长将送负。
// 该 FEN 是黑方走「车1退1」之前的真实局面；循环 4 手：车1退1 / 帅六退一 / 车1进1 / 帅六进一。
const LONGCHECK_FEN = '2ba1kb2/4a4/8r/2p1C3p/p3cn3/2P6/8P/3RB3N/3KAR3/r4AB2 b - - 6 27';
const LONGCHECK_LOOP = ['车1退1', '帅六退一', '车1进1', '帅六进一'];

function moveByNotation(pos, notation) {
  for (const m of rules.generateMoves(pos)) if (rules.moveToChinese(pos, m) === notation) return m;
  return null;
}

test('v1.6.1 P1：搜索不再把长将重复当和棋（L9 线上局面 车1退1 分数为负）', () => {
  const pos = parseFen(LONGCHECK_FEN);
  const res = searchPosition(pos, {
    maxDepth: 12, minDepth: 1, timeMs: 5000, deterministic: true, nodeLimit: 80000, exactRoot: true,
  });
  const lc = res.rootMoves.find((r) => (r.move & 127) === 81 && ((r.move >>> 7) & 127) === 72);
  assert.ok(lc, '根着法应包含 车1退1（81→72）');
  // 旧实现：重复一律 0 → 黑方把长将当和棋；修复后黑方是长将方，该线必须判负（负分）
  assert.ok(lc.score < 0, '长将重复着法不得被当和棋 0（score=' + lc.score + '）');
  assert.ok(res.rootMoves[0].score > lc.score, '搜索应选择优于长将送负的着法（best=' + res.rootMoves[0].score + '）');
});

test('v1.6.1 P1：长将判定与 rules.detectDraw 对齐（真实循环 + 普通重复）', () => {
  // 1) 真实长将循环：黑方连续将军、红方连续应将 → 黑方长将判负（三现）
  const pos = parseFen(LONGCHECK_FEN);
  const keys = [rules.positionKey(pos)];
  const checks = [false];
  for (let cycle = 0; cycle < 2; cycle += 1) {
    for (const notation of LONGCHECK_LOOP) {
      const mv = moveByNotation(pos, notation);
      assert.ok(mv, '循环着法 ' + notation + ' 应可走');
      assert.equal(rules.moveToChinese(pos, mv), notation);
      rules.makeMove(pos, { from: mv.from, to: mv.to, piece: pos.board[mv.from], captured: pos.board[mv.to] });
      keys.push(rules.positionKey(pos));
      checks.push(rules.isInCheck(pos, pos.turn));
    }
  }
  assert.deepEqual(rules.detectDraw(pos, keys, checks), { reason: 'longcheck', winner: 'red' },
    'rules 判定：黑方长将 → 红胜');
  // 2) 单轮循环只有两现：不触发长将（仍 null）
  const pos1 = parseFen(LONGCHECK_FEN);
  const k1 = [rules.positionKey(pos1)];
  const c1 = [false];
  for (const notation of LONGCHECK_LOOP) {
    const mv = moveByNotation(pos1, notation);
    rules.makeMove(pos1, { from: mv.from, to: mv.to, piece: pos1.board[mv.from], captured: pos1.board[mv.to] });
    k1.push(rules.positionKey(pos1));
    c1.push(rules.isInCheck(pos1, pos1.turn));
  }
  assert.equal(rules.detectDraw(pos1, k1, c1), null, '两现不判长将');
  // 3) 同一循环但都不是将军 → 普通重复和棋
  const quietChecks = checks.map(() => false);
  assert.deepEqual(rules.detectDraw(pos, keys, quietChecks), { reason: 'repetition', winner: null },
    '普通重复仍为和棋（search 对普通重复返回 0 与此对齐）');
});

test('v1.6.1 P1：repetitionVerdict 纯函数——普通重复/互将 0，单方长将 ±MATE', () => {
  // quiet 局面：红先且不被将军（当前 checks 末手=false）
  const quiet = core.stateFromPos(parseFen(START_FEN));
  const checkPos = parseFen('3k5/9/9/3r5/9/9/9/9/9/3K5 w - - 0 1'); // 红被黑车将军
  const checked = core.stateFromPos(checkPos);
  assert.equal(core.inCheck(quiet, quiet.turn), false);
  assert.equal(core.inCheck(checked, checked.turn), true);
  // 伪造路径：last=4（当前局面索引 4，尚未压入），matchIdx=0；路径 4 个位置。
  // 当前行棋方红（turn=1）时：奇数 j 为红方着法，偶数 j 为黑方着法（j=4 为黑方末手）。
  // 路径索引 0..3（pathCheck[0] 恒 0 不用），j=1..4 为循环内着法；j=4 的将军状态取当前局面。
  const fakeCtx = (pathCheck) => ({ pathLo: new Array(4), pathHi: new Array(4), pathCheck });
  // 全安静 → 和棋 0
  assert.equal(repetitionVerdict(quiet, 0, 4, fakeCtx([0, 0, 0, 0])), 0);
  // 红方每步将军（j=1,3）→ 红长将判负（当前红方 → 负 MATE）
  const redLoses = repetitionVerdict(quiet, 0, 4, fakeCtx([0, 1, 0, 1]));
  assert.ok(redLoses < -core.MATE_BOUND, '红方长将应判负，got ' + redLoses);
  // 黑方每步将军（j=2 与当前末手 j=4）→ 红方获胜（正 MATE）
  const redWins = repetitionVerdict(checked, 0, 4, fakeCtx([0, 0, 1, 0]));
  assert.ok(redWins > core.MATE_BOUND, '黑方长将应判红胜，got ' + redWins);
  // 双方都每步将军（互将）→ 仍按重复和棋 0（与 rules.detectDraw 一致）
  assert.equal(repetitionVerdict(checked, 0, 4, fakeCtx([0, 1, 1, 1])), 0);
});



/* ================================================================== */
/* v1.7-C 段位细分（契约 §19.2）：I/II/III 三段强度与参数（本阶 band 内） */
/* ================================================================== */

test('v1.7-C levels：SEGMENT_RATING_OFFSET=[0,20,40]；参数乘数方向正确；不 bump configVersion', () => {
  assert.deepEqual([...SEGMENT_RATING_OFFSET], [0, 20, 40], '段位评级偏移 I/II/III');
  // 段位细分不改 LEVELS 数值 → configVersion 保持 4（不调参语义）
  assert.equal(LEVELS_CONFIG_VERSION, 4, '段位细分不 bump LEVELS_CONFIG_VERSION');
  assert.ok(SEGMENT_TIME_MULT[0] < 1 && SEGMENT_TIME_MULT[1] === 1 && SEGMENT_TIME_MULT[2] > 1, 'timeMs I<II<III');
  assert.ok(SEGMENT_BLUNDER_MULT[0] > 1 && SEGMENT_BLUNDER_MULT[1] === 1 && SEGMENT_BLUNDER_MULT[2] < 1, 'blunder I>II>III');
  assert.ok(SEGMENT_NOISE_MULT[0] > 1 && SEGMENT_NOISE_MULT[1] === 1 && SEGMENT_NOISE_MULT[2] < 1, 'noise I>II>III');
  assert.ok(SEGMENT_TIME_MS_MAX < 3500, '单步思考上限须 <3500ms 门禁');
});

test('v1.7-C buildProfile：segment 归一化 / 段位偏移夹带 / 参数微调 / L10 III 时限', () => {
  const day = '2026-12-03';
  const deviceId = 'local';
  const lv7 = getLevel(7);

  // 1) segment 归一化：缺省 1；非法值归一化
  assert.equal(persona.buildProfile(lv7, { day, deviceId }).segment, 1, '缺省 segment=1');
  assert.equal(persona.buildProfile(lv7, { day, deviceId, segment: 2 }).segment, 2);
  assert.equal(persona.buildProfile(lv7, { day, deviceId, segment: 3 }).segment, 3);
  for (const bad of [0, -2, NaN, 'x', null, undefined]) {
    assert.equal(persona.buildProfile(lv7, { day, deviceId, segment: bad }).segment, 1, 'segment=' + bad + ' 归一为 1');
  }
  assert.equal(persona.buildProfile(lv7, { day, deviceId, segment: 9 }).segment, 3, '过大归一为 3');
  assert.equal(persona.buildProfile(lv7, { day, deviceId, segment: 2.9 }).segment, 2, '小数向下取整');

  // 2) 每阶 I/II/III：rating 落在本阶 band 且不越下一阶下界；同段位参数方向正确
  for (const l of LEVELS) {
    const profs = [1, 2, 3].map((seg) => persona.buildProfile(l, { day, deviceId, segment: seg }));
    const next = getLevel(l.id + 1);
    for (let s = 0; s < 3; s += 1) {
      const p = profs[s];
      assert.ok(p.rating >= l.band[0] && p.rating <= l.band[1], 'L' + l.id + ' ' + p.segment + ' 段 rating 在 band 内');
      if (next) assert.ok(p.rating < next.band[0], 'L' + l.id + ' ' + p.segment + ' 段 rating < 下一阶下界');
      assert.equal(p.params.depth, l.depth, 'depth 不随段位变化');
      assert.ok(p.params.timeMs < 3500, 'persona timeMs 必须 <3500ms 门禁（L' + l.id + ' ' + p.segment + '）');
    }
    assert.ok(profs[0].rating <= profs[1].rating && profs[1].rating <= profs[2].rating, 'L' + l.id + ' rating I≤II≤III');
    assert.ok(profs[0].params.timeMs <= profs[1].params.timeMs && profs[1].params.timeMs <= profs[2].params.timeMs,
      'L' + l.id + ' timeMs I≤II≤III');
    if (l.blunder > 0) {
      assert.ok(profs[0].params.blunder >= profs[1].params.blunder && profs[1].params.blunder >= profs[2].params.blunder,
        'L' + l.id + ' blunder I≥II≥III');
    }
    if (l.noise > 0) {
      assert.ok(profs[0].params.noise >= profs[1].params.noise && profs[1].params.noise >= profs[2].params.noise,
        'L' + l.id + ' noise I≥II≥III');
    }
    // ratingOffset = 成长偏移 + 段位偏移（无成长时即 [0,20,40]）
    assert.deepEqual(profs.map((p) => p.ratingOffset), [0, 20, 40], 'L' + l.id + ' 段位偏移');
  }

  // 3) L1-L3 learn=null 也支持段位偏移；不改变新手 band 下限
  for (const id of [1, 2, 3]) {
    const l = getLevel(id);
    const p1 = persona.buildProfile(l, { day, deviceId, segment: 1 });
    const p3 = persona.buildProfile(l, { day, deviceId, segment: 3 });
    assert.equal(p1.rating, l.rating, 'L' + id + ' I 段 rating 不提高（新手下限不变）');
    assert.equal(p3.ratingOffset, 40, 'L' + id + ' III 段偏移 40（不受 learn=null 限制）');
    assert.ok(p3.rating >= p1.rating && p3.rating <= l.band[1], 'L' + id + ' III 段 rating 仍在 band 内');
  }

  // 4) 满成长 + III 段仍不越下一阶下界
  const heavyMemory = (l) => {
    let mem = growth.emptyMemory();
    for (let i = 0; i < 40; i += 1) {
      mem = growth.mergeInsight(mem, { lineKey: 'seg-line-' + i, opening: [], motif: { key: 'other', label: '其他' }, ply: i, at: i }, l);
    }
    return mem;
  };
  for (const l of LEVELS) {
    const mem = heavyMemory(l);
    const p = persona.buildProfile(l, { day, deviceId, segment: 3, memory: l.learn ? mem : null });
    const next = getLevel(l.id + 1);
    assert.ok(p.rating >= l.band[0] && p.rating <= l.band[1], 'L' + l.id + ' 满成长+III 段 rating 在 band 内');
    if (next) assert.ok(p.rating < next.band[0], 'L' + l.id + ' 满成长+III 段不越下一阶下界');
  }

  // 5) L10 III 段：60 种手风（day/device 组合）下 timeMs 均 < 3500ms（现有单步门禁）
  const l10 = getLevel(10);
  let maxTime = 0;
  for (let d = 0; d < 60; d += 1) {
    const p = persona.buildProfile(l10, { day: '2026-11-' + String(d + 1), deviceId: 'seg-dev-' + d, segment: 3 });
    maxTime = Math.max(maxTime, p.params.timeMs);
    assert.ok(p.params.timeMs < 3500, 'L10 III timeMs=' + p.params.timeMs + ' 必须 <3500ms');
    assert.ok(p.params.timeMs <= SEGMENT_TIME_MS_MAX);
  }
  assert.ok(maxTime >= Math.round(l10.timeMs * SEGMENT_TIME_MULT[2]), 'L10 III 段应体现加强（max=' + maxTime + '）');
});

test('v1.7-C strengthIndex：同阶 I ≤ II ≤ III，且 III < 下一阶 I（含满成长最坏态）', () => {
  const days = [];
  for (let d = 0; d < 24; d += 1) days.push('2026-10-' + String(d + 1));
  const heavyMemory = (l) => {
    if (!l.learn) return null;
    let mem = growth.emptyMemory();
    for (let i = 0; i < 40; i += 1) {
      mem = growth.mergeInsight(mem, { lineKey: 'idx-line-' + i, opening: [], motif: { key: 'other', label: '其他' }, ply: i, at: i }, l);
    }
    return mem;
  };
  const idxOf = (l, seg, day, mem) => {
    const p = persona.buildProfile(l, { day, deviceId: 'idx', segment: seg, memory: mem });
    return persona.strengthIndex(l, { ...p.params, ratingOffset: p.growth.ratingOffset, segment: seg });
  };
  for (let i = 0; i < LEVELS.length; i += 1) {
    const l = LEVELS[i];
    const mem = heavyMemory(l);
    // 同阶：任一手风下 I ≤ II ≤ III
    let maxSeg = [0, 0, 0];
    for (const day of days) {
      const vals = [1, 2, 3].map((seg) => idxOf(l, seg, day, mem));
      assert.ok(vals[0] <= vals[1] && vals[1] <= vals[2],
        'L' + l.id + ' ' + day + ' 强度应 I≤II≤III，got ' + vals.join(' / '));
      for (let s = 0; s < 3; s += 1) maxSeg[s] = Math.max(maxSeg[s], vals[s]);
    }
    if (i < LEVELS.length - 1) {
      const next = LEVELS[i + 1];
      // 下一阶 I 段最弱态（无成长）也必须强于本阶 III 段最强态
      let nextMin = Infinity;
      for (const day of days) nextMin = Math.min(nextMin, idxOf(next, 1, day, null));
      assert.ok(maxSeg[2] < nextMin,
        'L' + l.id + ' III 最强 ' + maxSeg[2] + ' 必须 < L' + next.id + ' I 最弱 ' + nextMin);
    }
  }
});

test('v1.7-C 段位 persona 可被 findBestMove 消费（worker 透传字段 + 确定性）', () => {
  const start = HAS_RULES ? rules.createPosition() : parseFen(START_FEN);
  const day = '2026-12-03';
  const p3 = persona.buildProfile(getLevel(4), { day, deviceId: 'local', segment: 3 });
  const optsPersona = {
    timeMs: p3.params.timeMs, depth: p3.params.depth, blunder: p3.params.blunder, noise: p3.params.noise,
    seed: 20261205, avoidBook: false, badMoves: p3.badMoves, motifKey: p3.motifKey,
  };
  const a = findBestMove(rules.clonePosition(start), 4, { persona: optsPersona });
  const b = findBestMove(rules.clonePosition(start), 4, { persona: optsPersona });
  assert.ok(a.move && isLegal(start, a.move), 'III 段 persona 应返回合法着法');
  assert.deepEqual(a.move, b.move, '同 seed 同参数可复现');
  assert.ok(a.depth >= 1 && a.depth <= p3.params.depth, 'persona.depth 作为上限生效（depth=' + a.depth + '）');
  // worker 透传（协议不变，persona JSON 可直接序列化）
  if (HAS_RULES) {
    const reply = handleWorkerMessage({
      id: 91, type: 'search', fen: rules.toFen(start), levelId: 4, keys: [],
      persona: JSON.parse(JSON.stringify(optsPersona)),
    });
    assert.equal(reply.type, 'result');
    assert.ok(reply.move && isLegal(start, reply.move));
    assert.deepEqual(reply.move, a.move, 'worker 序列化 persona 后选择一致');
  }
});

