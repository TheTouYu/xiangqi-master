// src/ai/index.js — 10 级中国象棋 AI 公开入口（契约 §3）。
// findBestMove 同步、不修改 pos、保证返回合法着法；seed 固定时结果可复现。
// v1.1：options.persona 是可选「棋士人格」覆盖层（由 src/ai/persona.js 生成）：
//   { timeMs, depth, blunder, noise, seed, avoidBook, badMoves, motifKey }
//   - 有 persona 时覆盖该阶基线参数；avoidBook 跳过开局库（换谱）；
//   - badMoves 命中当前局面 positionKey 时排除对应着法（坏着记忆）；
//   - motifKey 且己方被将军时将思考时间小幅提升（≤1.2x，杀法防守警觉）。
//   - 不传 persona 时行为与 v1.0 完全一致。
import { LEVELS, getLevel } from './levels.js';
import { searchPosition } from './search.js';
import { evaluatePosition } from './eval.js';
import { stateFromPos, makeRng, MATE, MATE_BOUND } from './core.js';
import { lookupBook, bookSize } from './book.js';

export { LEVELS, getLevel };
export { evaluatePosition as evaluate };

// rules 用于可选的重复局面过滤（options.keys 由 app 提供）与合法着法兜底。
// 注意：必须用静态 import —— 曾用 top-level await 动态导入，会延迟 worker 的
// onmessage 注册，导致模块 worker 启动期消息被丢弃（浏览器 Worker 卡死）。
import * as rules from '../rules/index.js';

function defaultSeed(pos, levelId) {
  let h = (0x9e3779b9 ^ Math.imul(levelId, 2654435761)) >>> 0;
  const b = pos.board;
  for (let i = 0; i < 90; i++) h = (Math.imul(h ^ (b[i] | 0), 16777619) >>> 0);
  h = (h ^ (pos.turn === 'black' ? 0x85ebca6b : 0xc2b2ae35)) >>> 0;
  return h >>> 0;
}

// 用 rules 计算根着法走完后的 positionKey（仅高级别避重复用；任何异常都退化为不禁用）
function repeatedChildKeys(pos, rootMoves) {
  if (!rules || typeof rules.clonePosition !== 'function' || typeof rules.makeMove !== 'function'
    || typeof rules.positionKey !== 'function') return null;
  try {
    const map = new Map();
    for (let i = 0; i < rootMoves.length; i++) {
      const m = rootMoves[i].move;
      const from = m & 127;
      const to = (m >>> 7) & 127;
      const cp = rules.clonePosition(pos);
      rules.makeMove(cp, { from, to, piece: pos.board[from], captured: pos.board[to] });
      map.set(m, rules.positionKey(cp));
    }
    return map;
  } catch (err) {
    return null;
  }
}

// 人格坏着记忆：返回当前局面应排除的 from*100+to 集合；无命中返回 null。
function bannedRootMoves(pos, persona) {
  if (!persona || !Array.isArray(persona.badMoves) || persona.badMoves.length === 0) return null;
  if (!rules || typeof rules.positionKey !== 'function') return null;
  let key;
  try { key = rules.positionKey(pos); } catch (err) { return null; }
  const set = new Set();
  for (let i = 0; i < persona.badMoves.length; i++) {
    const bm = persona.badMoves[i];
    if (!bm || bm.key !== key) continue;
    const from = Number(bm.from);
    const to = Number(bm.to);
    if (!Number.isInteger(from) || !Number.isInteger(to)) continue;
    if (from < 0 || from >= 90 || to < 0 || to >= 90 || from === to) continue;
    set.add(from * 100 + to);
  }
  return set.size > 0 ? set : null;
}

function pickRoot(res, eff, pos, opts, rng) {
  const candidates = res.rootMoves;
  if (!candidates || candidates.length === 0) return null;

  // 1) 根节点重复局面过滤：领先时避免主动走入已出现局面求和
  const keys = opts.keys;
  if (keys && keys.length > 0 && eff.blunder <= 0.03 && candidates.length > 1) {
    const childKeys = repeatedChildKeys(pos, candidates);
    if (childKeys) {
      const seen = new Set(keys);
      const top = candidates[0];
      if (top.score > 30) {
        const floor = Math.max(0, top.score - 40);
        for (let i = 0; i < candidates.length; i++) {
          const rm = candidates[i];
          if (rm.score < floor) break;
          const ck = childKeys.get(rm.move);
          if (ck === undefined || !seen.has(ck)) return rm;
        }
      }
    }
  }

  // 2) 低级失误：按等级概率从较差候选中随机取一步
  const blunderRate = opts.blunder === false ? 0 : eff.blunder;
  if (candidates.length > 1 && candidates[0].score <= MATE_BOUND && rng() < blunderRate) {
    const start = Math.max(1, Math.floor(candidates.length * 0.5));
    const idx = start + Math.floor(rng() * (candidates.length - start));
    return candidates[Math.min(idx, candidates.length - 1)];
  }

  // 3) 选点噪声：低等级走"看起来差不多"的着法
  if (eff.noise > 0 && candidates.length > 1) {
    let best = candidates[0];
    let bestVal = -Infinity;
    for (let i = 0; i < candidates.length; i++) {
      const val = candidates[i].score + (rng() * 2 - 1) * eff.noise;
      if (val > bestVal) { bestVal = val; best = candidates[i]; }
    }
    return best;
  }
  return candidates[0];
}

function mateOf(score) {
  if (score > MATE_BOUND) return MATE - score;
  if (score < -MATE_BOUND) return -(MATE + score);
  return null;
}

/**
 * 同步计算最佳着法。
 * @param {object} pos 契约 Pos（不修改）
 * @param {number} levelId 1..10
 * @param {{keys?:string[],timeMs?:number,maxDepth?:number,seed?:number,blunder?:boolean,useBook?:boolean,
 *   topMoves?:number,
 *   persona?:{timeMs?:number,depth?:number,blunder?:number,noise?:number,seed?:number,
 *             avoidBook?:boolean,badMoves?:Array<{key:string,from:number,to:number}>,
 *             motifKey?:string|null}}} [options]
 *   topMoves：v1.4 增量可选参数（契约 §14.1）——传正整数时仅在返回对象追加 topMoves 字段
 *   （根着法前 N 条 [{from,to,score}]，N≤5），不改变默认行为/选择/随机数序列。
 * @returns {{move:{from:number,to:number}|null, score:number, depth:number, nodes:number, timeMs:number, mate:number|null,
 *   topMoves?:Array<{from:number,to:number,score:number}>}}
 */
export function findBestMove(pos, levelId, options = {}) {
  const level = getLevel(levelId) || LEVELS[0];
  const opts = options || {};
  const persona = opts.persona && typeof opts.persona === 'object' ? opts.persona : null;

  // seed：persona.seed 优先于 options.seed；无 seed 时用局面哈希（与 v1.0 相同）
  const seedSource = persona && persona.seed !== undefined && persona.seed !== null ? persona.seed : opts.seed;
  const seed = seedSource !== undefined ? (Number(seedSource) >>> 0) : defaultSeed(pos, level.id);
  const rng = makeRng(seed);
  // calibrate 等工具需要「固定 seed（可复现的失误/噪声）+ 真实时间预算」：传 deterministic:false 即可
  const deterministic = seedSource !== undefined && opts.deterministic !== false;

  // 有效参数：persona 覆盖 level 基线；无 persona 时与 v1.0 逐项一致
  const pTime = persona && Number.isFinite(Number(persona.timeMs)) ? Math.max(4, Number(persona.timeMs)) : null;
  const pDepth = persona && Number.isFinite(Number(persona.depth)) ? Math.max(1, Math.floor(Number(persona.depth))) : null;
  const pBlunder = persona && Number.isFinite(Number(persona.blunder)) ? Math.max(0, Math.min(0.5, Number(persona.blunder))) : null;
  const pNoise = persona && Number.isFinite(Number(persona.noise)) ? Math.max(0, Number(persona.noise)) : null;
  const timeMs = pTime !== null ? pTime
    : (opts.timeMs !== undefined && opts.timeMs !== null
      ? Math.max(4, Number(opts.timeMs) || 4)
      : level.timeMs);
  const maxDepth = pDepth !== null ? pDepth
    : (opts.maxDepth !== undefined && opts.maxDepth !== null
      ? Math.max(1, Number(opts.maxDepth) || 1)
      : level.depth);
  const eff = {
    id: level.id,
    blunder: pBlunder !== null ? pBlunder : level.blunder,
    noise: pNoise !== null ? pNoise : level.noise,
  };

  // v1.4 军师点拨：可选 topMoves 只追加返回字段（根着法前 N 条），
  // 在选择逻辑之后采样，不消耗 rng、不改变默认返回与选择。
  const topN = (() => {
    const n = Number(opts.topMoves);
    if (!Number.isFinite(n) || n <= 0) return 0;
    return Math.min(5, Math.max(1, Math.floor(n)));
  })();

  // 换谱：人格要求避开已让玩家赢过的开局时，跳过开局库直接搜索
  const avoidBook = !!(persona && persona.avoidBook);
  if (!avoidBook && opts.useBook !== false && level.id >= 5 && level.id <= 7) {
    const bookMove = lookupBook(pos);
    if (bookMove) {
      const bookFrom = bookMove & 127;
      const bookTo = (bookMove >>> 7) & 127;
      const bookResult = {
        move: { from: bookFrom, to: bookTo },
        score: 0,
        depth: 1,
        nodes: 1,
        timeMs: 0.01,
        mate: null,
      };
      if (topN > 0) bookResult.topMoves = [{ from: bookFrom, to: bookTo, score: 0 }];
      return bookResult;
    }
  }

  // 杀法防守警觉：记住了某杀型且己方正被将军时，思考时间小幅提升（≤1.2x）
  let searchTimeMs = timeMs;
  if (persona && persona.motifKey) {
    try {
      if (rules && typeof rules.isInCheck === 'function' && rules.isInCheck(pos, pos.turn)) {
        searchTimeMs = Math.max(4, Math.round(searchTimeMs * 1.2));
      }
    } catch (err) { /* 规则模块异常时退回原时限 */ }
  }

  const res = searchPosition(pos, {
    maxDepth,
    minDepth: 1,
    timeMs: searchTimeMs,
    // v1.3：短时限（≤400ms，校准/新旧对拍/超快棋）根着法一律全窗口评分。
    // v1.2 只在 ≤120ms 时全窗；但 L9/L10 的 noise=0 会让 121-400ms 区间退化为窄窗根评分，
    // 低深度下根着法只有上界、pickRoot 排序错选（实测同时间对拍 L10 1-11）。全窗后 11-1。
    // 正常对局（L4 起 noise>0 本就全窗；L9/L10 timeMs 2500+ > 400）行为不变。
    exactRoot: eff.noise > 0 || maxDepth <= 2 || timeMs <= 400,
    deterministic,
    // 校准工具用：固定节点预算（不传则按时间/确定性规则）
    nodeLimit: opts.nodeLimit,
  });

  if (!res.move) {
    const noMove = { move: null, score: res.score | 0, depth: res.depth, nodes: res.nodes, timeMs: res.timeMs, mate: null };
    if (topN > 0) noMove.topMoves = [];
    return noMove;
  }

  // 坏着记忆：命中当前局面 key 时排除会重蹈覆辙的根着法（全部被排除则保留兜底）
  let candidates = res.rootMoves;
  const banned = bannedRootMoves(pos, persona);
  if (banned && candidates && candidates.length > 1) {
    const filtered = [];
    for (let i = 0; i < candidates.length; i++) {
      const m = candidates[i].move;
      if (!banned.has((m & 127) * 100 + ((m >>> 7) & 127))) filtered.push(candidates[i]);
    }
    if (filtered.length > 0) candidates = filtered;
  }
  const chosen = pickRoot({ rootMoves: candidates }, eff, pos, opts, rng) || res.rootMoves[0];
  const result = {
    move: { from: chosen.move & 127, to: (chosen.move >>> 7) & 127 },
    score: chosen.score | 0,
    depth: res.depth,
    nodes: res.nodes,
    timeMs: res.timeMs,
    mate: mateOf(chosen.score),
  };
  if (topN > 0) {
    result.topMoves = candidates.slice(0, topN).map((rm) => ({
      from: rm.move & 127,
      to: (rm.move >>> 7) & 127,
      score: rm.score | 0,
    }));
  }
  return result;
}

export { bookSize };
export default { LEVELS, getLevel, findBestMove, evaluate: evaluatePosition };
