// src/ai/index.js — 10 级中国象棋 AI 公开入口（契约 §3）。
// findBestMove 同步、不修改 pos、保证返回合法着法；seed 固定时结果可复现。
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

function pickRoot(res, level, pos, opts, rng) {
  const candidates = res.rootMoves;
  if (!candidates || candidates.length === 0) return null;

  // 1) 根节点重复局面过滤：领先时避免主动走入已出现局面求和
  const keys = opts.keys;
  if (keys && keys.length > 0 && level.blunder <= 0.03 && candidates.length > 1) {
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
  const blunderRate = opts.blunder === false ? 0 : level.blunder;
  if (candidates.length > 1 && candidates[0].score <= MATE_BOUND && rng() < blunderRate) {
    const start = Math.max(1, Math.floor(candidates.length * 0.5));
    const idx = start + Math.floor(rng() * (candidates.length - start));
    return candidates[Math.min(idx, candidates.length - 1)];
  }

  // 3) 选点噪声：低等级走"看起来差不多"的着法
  if (level.noise > 0 && candidates.length > 1) {
    let best = candidates[0];
    let bestVal = -Infinity;
    for (let i = 0; i < candidates.length; i++) {
      const val = candidates[i].score + (rng() * 2 - 1) * level.noise;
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
 * @param {{keys?:string[],timeMs?:number,maxDepth?:number,seed?:number,blunder?:boolean}} [options]
 * @returns {{move:{from:number,to:number}|null, score:number, depth:number, nodes:number, timeMs:number, mate:number|null}}
 */
export function findBestMove(pos, levelId, options = {}) {
  const level = getLevel(levelId) || LEVELS[0];
  const opts = options || {};
  const seed = opts.seed !== undefined ? (Number(opts.seed) >>> 0) : defaultSeed(pos, level.id);
  const rng = makeRng(seed);
  const deterministic = opts.seed !== undefined;
  const timeMs = opts.timeMs !== undefined && opts.timeMs !== null
    ? Math.max(4, Number(opts.timeMs) || 4)
    : level.timeMs;
  const maxDepth = opts.maxDepth !== undefined && opts.maxDepth !== null
    ? Math.max(1, Number(opts.maxDepth) || 1)
    : level.depth;

  // 开局库：仅中段等级（L5-L7）命中直接走；L8+ 保留纯搜索深度，L1-L4 保留随机/失误定位
  if (opts.useBook !== false && level.id >= 5 && level.id <= 7) {
    const bookMove = lookupBook(pos);
    if (bookMove) {
      return {
        move: { from: bookMove & 127, to: (bookMove >>> 7) & 127 },
        score: 0,
        depth: 1,
        nodes: 1,
        timeMs: 0.01,
        mate: null,
      };
    }
  }

  const res = searchPosition(pos, {
    maxDepth,
    minDepth: 1,
    timeMs,
    exactRoot: level.noise > 0 || maxDepth <= 2,
    deterministic,
  });

  if (!res.move) {
    return { move: null, score: res.score | 0, depth: res.depth, nodes: res.nodes, timeMs: res.timeMs, mate: null };
  }
  const chosen = pickRoot(res, level, pos, opts, rng) || res.rootMoves[0];
  return {
    move: { from: chosen.move & 127, to: (chosen.move >>> 7) & 127 },
    score: chosen.score | 0,
    depth: res.depth,
    nodes: res.nodes,
    timeMs: res.timeMs,
    mate: mateOf(chosen.score),
  };
}

export { bookSize };
export default { LEVELS, getLevel, findBestMove, evaluate: evaluatePosition };
