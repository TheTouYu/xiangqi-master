// src/ai/search.js — PVS/NegaScout + 迭代加深 + 时间控制 + Zobrist 置换表(age) +
// 静止搜索(只吃子，被将时搜应将) + 杀手着法/历史启发 + MVV-LVA + 空着裁剪 + 将军延伸 + 将死距离。
import {
  MATE, MATE_BOUND, INF, PAWN, KING,
  stateFromPos, make, unmake, makeNull, unmakeNull,
  inCheck, facingKings, genPseudo, genCapturesPseudo, genLegal, hasNonPawnMaterial, keyOf, nowFn,
  moveFrom, moveTo, moveCaptured,
} from './core.js';
import { evalFromState } from './eval.js';
import { VALUE } from './tables.js';

const TIMEOUT = { timeout: true };
const TT_EXACT = 0, TT_LOWER = 1, TT_UPPER = 2;
const TT_MAX = 420000;
const QMAX = 64;

// 跨局面复用置换表（同一进程内），age 用于替换策略；带 seed 时用新表保证可复现。
const sharedTT = new Map();
let generation = 0;

export function clearSharedTT() {
  sharedTT.clear();
}

function ttStoreScore(score, ply) {
  if (score > MATE_BOUND) return score + ply;
  if (score < -MATE_BOUND) return score - ply;
  return score;
}
function ttLoadScore(score, ply) {
  if (score > MATE_BOUND) return score - ply;
  if (score < -MATE_BOUND) return score + ply;
  return score;
}

function killerFor(ctx, ply) {
  let k = ctx.killers[ply];
  if (!k) { k = [0, 0]; ctx.killers[ply] = k; }
  return k;
}

function moveOrderScore(st, m, ttMove, ply, ctx) {
  if (m === ttMove) return 1 << 30;
  const cap = moveCaptured(m);
  if (cap !== 0) {
    const attacker = Math.abs(st.b[moveFrom(m)]);
    const victim = Math.abs(cap);
    return 1000000 + VALUE[victim] * 16 - VALUE[attacker];
  }
  const k = ctx.killers[ply];
  if (k) {
    if (m === k[0]) return 900000;
    if (m === k[1]) return 800000;
  }
  return ctx.history[m];
}

const ORDER_BUF = new Int32Array(256);
function orderMoves(st, moves, ttMove, ply, ctx) {
  const n = moves.length;
  if (n > ORDER_BUF.length) { moves.sort((a, b) => moveOrderScore(st, b, ttMove, ply, ctx) - moveOrderScore(st, a, ttMove, ply, ctx)); return; }
  for (let i = 0; i < n; i++) ORDER_BUF[i] = moveOrderScore(st, moves[i], ttMove, ply, ctx);
  // 插入排序（着法数小，比 Array.sort + 反复计分快）
  for (let i = 1; i < n; i++) {
    const mv = moves[i], sc = ORDER_BUF[i];
    let j = i - 1;
    while (j >= 0 && ORDER_BUF[j] < sc) { moves[j + 1] = moves[j]; ORDER_BUF[j + 1] = ORDER_BUF[j]; j--; }
    moves[j + 1] = mv; ORDER_BUF[j + 1] = sc;
  }
}

function capOrderScore(st, m) {
  const cap = moveCaptured(m);
  const attacker = Math.abs(st.b[moveFrom(m)]);
  return Math.abs(cap) * 16 - attacker;
}

// ---- 静止搜索（只吃子；被将时搜应将；限制吃子链深度避免爆炸）----
function quiesce(st, alpha, beta, ply, qply, ctx) {
  ctx.nodes++;
  ctx.qnodes++;
  if ((ctx.nodes & 1023) === 0) {
    if (nowFn() >= ctx.deadline || ctx.nodes >= ctx.nodeLimit) throw TIMEOUT;
  }
  if (st.halfmove >= 120) return 0;
  if (ply >= QMAX || qply >= 9) return evalFromState(st);

  const checked = inCheck(st, st.turn);

  if (checked) {
    const moves = [];
    genPseudo(st.b, st.turn, moves);
    // 被将：搜索全部应将（保证一步杀能被识别）
    let legal = 0;
    let best = -INF;
    for (let i = 0; i < moves.length; i++) {
      const m = moves[i];
      const ph = make(st, m);
      if (inCheck(st, -st.turn) || facingKings(st)) { unmake(st, m, ph); continue; }
      legal++;
      const sc = -quiesce(st, -beta, -alpha, ply + 1, qply + 1, ctx);
      unmake(st, m, ph);
      if (sc > best) best = sc;
      if (sc > alpha) alpha = sc;
      if (alpha >= beta) return alpha;
    }
    if (legal === 0) return -MATE + ply;
    return best;
  }

  const stand = evalFromState(st);
  if (stand >= beta) return beta;
  if (stand > alpha) alpha = stand;

  // 只吃子（专用生成器，避免全量着法）；MVV-LVA 插入排序
  const caps = [];
  genCapturesPseudo(st.b, st.turn, caps);
  const ncap = caps.length;
  for (let i = 1; i < ncap; i++) {
    const mv = caps[i], sc = capOrderScore(st, mv);
    let j = i - 1;
    while (j >= 0 && capOrderScore(st, caps[j]) < sc) { caps[j + 1] = caps[j]; j--; }
    caps[j + 1] = mv;
  }

  for (let i = 0; i < caps.length; i++) {
    const m = caps[i];
    const victim = Math.abs(moveCaptured(m));
    if (stand + VALUE[victim] + 150 < alpha) continue; // delta 裁剪：低价值吃子救不回 alpha
    const ph = make(st, m);
    if (inCheck(st, -st.turn) || facingKings(st)) { unmake(st, m, ph); continue; }
    const sc = -quiesce(st, -beta, -alpha, ply + 1, qply + 1, ctx);
    unmake(st, m, ph);
    if (sc >= beta) return beta;
    if (sc > alpha) alpha = sc;
  }
  return alpha;
}

// ---- 主搜索（PVS / NegaScout）----
// 外层负责节点计数/时限/重复局面检测，并把当前局面压入路径。
function pvs(st, depth, alpha, beta, ply, canNull, ctx) {
  ctx.nodes++;
  if ((ctx.nodes & 1023) === 0) {
    if (nowFn() >= ctx.deadline || ctx.nodes >= ctx.nodeLimit) throw TIMEOUT;
  }
  if (st.halfmove >= 120) return 0;

  // 重复局面（搜索路径内）：判和，避免高层级在占优时循环送和
  if (ply > 0) {
    const lo = st.hLo, hi = st.hHi;
    const pl = ctx.pathLo, ph = ctx.pathHi;
    for (let i = pl.length - 1; i >= 0; i--) {
      if (pl[i] === lo && ph[i] === hi) return 0;
    }
  }

  const n = ctx.pathLo.length;
  ctx.pathLo.push(st.hLo);
  ctx.pathHi.push(st.hHi);
  const result = pvsBody(st, depth, alpha, beta, ply, canNull, ctx);
  ctx.pathLo.length = n;
  ctx.pathHi.length = n;
  return result;
}

function pvsBody(st, depth, alpha, beta, ply, canNull, ctx) {
  const key = keyOf(st);
  const entry = ctx.tt.get(key);
  let ttMove = 0;
  if (entry !== undefined && entry.hi === st.hHi) {
    ttMove = entry.move;
    if (ply > 0 && entry.depth >= depth) {
      const sc = ttLoadScore(entry.score, ply);
      if (entry.flag === TT_EXACT) return sc;
      if (entry.flag === TT_LOWER && sc >= beta) return sc;
      if (entry.flag === TT_UPPER && sc <= alpha) return sc;
    }
  }

  const checked = inCheck(st, st.turn);
  if (depth <= 0) return quiesce(st, alpha, beta, ply, 0, ctx);
  // 反向无效着法裁剪：静态分已远超 beta 时早退（非将军节点）
  if (!checked && depth <= 3 && beta < MATE_BOUND) {
    const staticEval = evalFromState(st);
    if (staticEval - 160 * depth >= beta) return staticEval;
  }
  if (checked && ply < 80 && depth < 16) depth++; // 将军延伸

  // 空着裁剪
  if (!checked && canNull && ply > 0 && depth >= 3 && hasNonPawnMaterial(st, st.turn)) {
    const R = depth >= 6 ? 3 : 2;
    makeNull(st);
    const sc = -pvs(st, depth - 1 - R, -beta, -beta + 1, ply + 1, false, ctx);
    unmakeNull(st);
    if (sc >= beta) return sc > MATE_BOUND ? beta : sc;
  }

  const origAlpha = alpha;
  const moves = [];
  genPseudo(st.b, st.turn, moves);
  orderMoves(st, moves, ttMove, ply, ctx);

  let best = -INF;
  let bestMove = 0;
  let legal = 0;
  let staticEval = null;
  for (let i = 0; i < moves.length; i++) {
    const m = moves[i];
    // 浅层无用着法裁剪：静态分远低于 alpha 时跳过安静着法（非将军节点）
    if (!checked && depth <= 2) {
      if (staticEval === null) staticEval = evalFromState(st);
      const isCap = moveCaptured(m) !== 0;
      if (!isCap && legal > 1) {
        if (depth === 1 && staticEval + 200 <= alpha) continue;
        if (depth === 2 && legal > 14) continue; // 晚期着法裁剪
      }
    }
    const ph = make(st, m);
    if (inCheck(st, -st.turn) || facingKings(st)) { unmake(st, m, ph); continue; }
    legal++;
    let sc;
    if (legal === 1) {
      sc = -pvs(st, depth - 1, -beta, -alpha, ply + 1, true, ctx);
    } else {
      // LMR：后期安静着法先减深搜索，失败高于 alpha 再全深重搜
      let reduction = 0;
      if (!checked && depth >= 3 && legal > 3 && moveCaptured(m) === 0
        && !inCheck(st, st.turn) && m !== (ctx.killers[ply] && ctx.killers[ply][0])) {
        reduction = 1;
        if (legal > 6) reduction = 2;
        if (depth >= 6 && legal > 10) reduction = 3;
        if (depth >= 9 && legal > 14) reduction = 4;
      }
      if (reduction > 0) {
        sc = -pvs(st, depth - 1 - reduction, -alpha - 1, -alpha, ply + 1, true, ctx);
        if (sc > alpha) sc = -pvs(st, depth - 1, -beta, -alpha, ply + 1, true, ctx);
      } else {
        sc = -pvs(st, depth - 1, -alpha - 1, -alpha, ply + 1, true, ctx);
        if (sc > alpha && sc < beta) sc = -pvs(st, depth - 1, -beta, -alpha, ply + 1, true, ctx);
      }
    }
    unmake(st, m, ph);
    if (sc > best) { best = sc; bestMove = m; }
    if (sc > alpha) {
      alpha = sc;
      if (alpha >= beta) {
        const k = killerFor(ctx, ply);
        if (k[0] !== m) { k[1] = k[0]; k[0] = m; }
        ctx.history[m] += depth * depth;
        break;
      }
    }
  }

  if (legal === 0) return -MATE + ply; // 将死或困毙（无子可动方输）

  const flag = best >= beta ? TT_LOWER : best <= origAlpha ? TT_UPPER : TT_EXACT;
  const stored = ttStoreScore(best, ply);
  if (ctx.tt.size >= TT_MAX) ctx.tt.clear();
  if (entry === undefined || entry.hi !== st.hHi || entry.depth <= depth || entry.age !== ctx.age) {
    ctx.tt.set(key, { hi: st.hHi, depth, score: stored, flag, move: bestMove, age: ctx.age });
  }
  return best;
}

// ---- 根节点 ----
function rootIteration(st, moves, depth, ctx, exactScores, alpha0, beta0) {
  let alpha = alpha0;
  const beta = beta0;
  const results = [];
  for (let i = 0; i < moves.length; i++) {
    const m = moves[i];
    const ph = make(st, m);
    // 注意：TIMEOUT 抛错时故意不 unmake —— 该搜索状态随后整体丢弃（searchPosition 重建），
    // 在脏棋盘上 unmake 会二次破坏状态。任何新的 catch TIMEOUT 分支都必须丢弃当前 st。
    let sc;
    if (exactScores) {
      // 低等级需要每个根着法的真实分（用于失误/噪声选择），逐着法全窗口
      sc = -pvs(st, depth - 1, -INF, INF, 1, true, ctx);
    } else if (i === 0) {
      sc = -pvs(st, depth - 1, -beta, -alpha, 1, true, ctx);
    } else {
      sc = -pvs(st, depth - 1, -alpha - 1, -alpha, 1, true, ctx);
      if (sc > alpha && sc < beta) sc = -pvs(st, depth - 1, -beta, -alpha, 1, true, ctx);
    }
    unmake(st, m, ph);
    results.push({ move: m, score: sc });
    if (sc > alpha) alpha = sc;
    // 找到将死立即收手，避免伪分数污染其余根着法
    if (sc > MATE_BOUND) break;
    if (!exactScores && alpha >= beta) break; // 窄窗口 fail-high
  }
  results.sort((a, b) => b.score - a.score || a.move - b.move);
  return results;
}

function computeMate(score) {
  if (score > MATE_BOUND) return MATE - score;   // 我方 N 步（半回合）杀
  if (score < -MATE_BOUND) return -(MATE + score); // 我方被 N 步杀
  return null;
}

/**
 * 同步搜索。返回内部结果，供 index.js 做等级策略选择。
 * @param {object} pos 契约局面
 * @param {{maxDepth:number,timeMs:number,minDepth?:number,exactRoot?:boolean,deterministic?:boolean,freshTT?:boolean}} cfg
 */
export function searchPosition(pos, cfg) {
  const start = nowFn();
  let st = stateFromPos(pos);
  const roots = genLegal(st);
  if (roots.length === 0) {
    return {
      move: null, score: 0, depth: 0, nodes: 0, timeMs: 0, mate: null,
      rootMoves: [], inCheck: inCheck(st, st.turn),
    };
  }

  const maxDepth = Math.max(1, cfg.maxDepth | 0);
  const timeMs = Math.max(4, cfg.timeMs | 0);
  const deterministic = !!cfg.deterministic;
  const sharedTt = !deterministic && !cfg.freshTT;
  const ctx = {
    nodes: 0,
    deadline: deterministic ? Infinity : start + timeMs,
    nodeLimit: (cfg.nodeLimit !== undefined && cfg.nodeLimit !== null)
      ? Math.max(1000, cfg.nodeLimit | 0)
      : (deterministic ? Math.max(20000, timeMs * 180) : Infinity),
    tt: sharedTt ? sharedTT : new Map(),
    age: ++generation,
    killers: new Array(96),
    history: new Int32Array(1 << 18),
    pathLo: [],
    pathHi: [],
    iterations: [],
    qnodes: 0,
  };
  // 根局面压入重复检测路径
  ctx.pathLo.push(st.hLo);
  ctx.pathHi.push(st.hHi);
  const exactScores = !!cfg.exactRoot || maxDepth <= 2;

  let ordered = roots.map((m) => ({ move: m, score: -INF }));
  // 根着法初始排序：吃子优先，其余按静评
  ordered.sort((a, b) => {
    const ca = moveCaptured(a.move) !== 0 ? 1 : 0;
    const cb = moveCaptured(b.move) !== 0 ? 1 : 0;
    if (ca !== cb) return cb - ca;
    return VALUE[Math.abs(moveCaptured(b.move))] - VALUE[Math.abs(moveCaptured(a.move))];
  });
  let completed = 0;
  let prevScore = -INF;
  for (let d = Math.max(1, cfg.minDepth | 0 || 1); d <= maxDepth; d++) {
    let results;
    const m = ordered.map((x) => x.move);
    const asp = !exactScores && d >= 4 && completed > 0 && Math.abs(prevScore) < MATE_BOUND;
    const margin = asp ? 70 : INF;
    const a0 = asp ? prevScore - margin : -INF;
    const b0 = asp ? prevScore + margin : INF;
    try {
      results = rootIteration(st, m, d, ctx, exactScores, a0, b0);
    } catch (err) {
      if (err === TIMEOUT) { st = stateFromPos(pos); break; }
      throw err;
    }
    // 窄窗口失败：全窗重搜（超时则放弃本深度，保留上一深度完整结果）
    if (asp && results.length > 0 && (results[0].score <= a0 || results[0].score >= b0)) {
      try {
        results = rootIteration(st, m, d, ctx, exactScores, -INF, INF);
      } catch (err) {
        if (err !== TIMEOUT) throw err;
        st = stateFromPos(pos);
        break;
      }
    }
    ordered = results;
    completed = d;
    prevScore = ordered[0] ? ordered[0].score : prevScore;
    ctx.iterations.push({ depth: d, nodes: ctx.nodes, timeMs: Math.round((nowFn() - start) * 100) / 100 });
    // 已找到将死，无需更深
    if (ordered[0].score > MATE_BOUND) break;
    if (!deterministic && nowFn() >= ctx.deadline) break;
  }

  // 兜底：任何情况下至少完成 depth 1（保证 stats.depth >= 1 且着法经过搜索）
  if (completed === 0) {
    st = stateFromPos(pos);
    try {
      ctx.pathLo.length = 0;
      ctx.pathHi.length = 0;
      ctx.pathLo.push(st.hLo);
      ctx.pathHi.push(st.hHi);
      const savedDeadline = ctx.deadline, savedLimit = ctx.nodeLimit;
      ctx.deadline = Infinity;
      ctx.nodeLimit = Infinity;
      const roots2 = genLegal(st);
      if (roots2.length > 0) {
        ordered = rootIteration(st, roots2, 1, ctx, true, -INF, INF);
        completed = 1;
      }
      ctx.deadline = savedDeadline;
      ctx.nodeLimit = savedLimit;
    } catch (err) {
      if (err !== TIMEOUT) throw err;
    }
  }

  const elapsed = nowFn() - start;
  const best = ordered[0];
  const score = completed > 0 ? best.score : 0;
  const mate = completed > 0 ? computeMate(score) : null;
  const rootInCheck = inCheck(stateFromPos(pos), pos.turn === 'black' ? -1 : 1);
  return {
    move: best.move,
    score,
    depth: completed,
    nodes: ctx.nodes,
    qnodes: ctx.qnodes,
    timeMs: Math.round(elapsed * 100) / 100,
    mate,
    rootMoves: ordered,
    inCheck: rootInCheck,
    completed,
  };
}
