// src/ai/worker.js — module worker：浏览器非阻塞搜索（契约 §3 消息协议）。
// 消息：{id,type:'search',fen,levelId,keys?,persona?} / {id,type:'cancel'}
//       {id,type:'coach',fen,keys?,ply?}（v1.4 军师点拨，契约 §14.1：固定 L10 棋力 + 教学 lesson；
//       v1.5-A：ply=已走半回合数，透传给 analyzeHint 判开局/中局/残局文案）
//   persona 为 v1.1 可选人格覆盖层 {timeMs,depth,blunder,noise,seed,avoidBook,badMoves,motifKey}，
//   缺省时行为与 v1.0 完全一致（向后兼容）。
// 回复：{id,type:'result',fen,move,stats} / {id,type:'error',message}
//       {id,type:'result',coach:true,move,lesson,stats}
// Node 下 import 不抛错（顶层不访问 window/self 之外的东西，且 self 有守卫）。
// 禁用 top-level await：否则 worker 的 onmessage 会被延迟注册，启动期消息丢失。
import { findBestMove } from './index.js';
import { analyzeHint } from './coach.js';
import * as rules from '../rules/index.js';

const cancelled = new Set();

function errorMessage(err) {
  if (!err) return 'unknown error';
  if (typeof err === 'string') return err;
  return String(err.message || err);
}

// coach 可选 ply（半回合数）：仅接受有限非负数；非法值忽略（不改变阶段兜底语义）。
function normalizePly(value) {
  if (value === undefined || value === null) return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.floor(n);
}

/**
 * 处理一条 worker 消息，返回要回发的消息（不依赖 self，便于 Node 测试）。
 * @param {any} data
 * @returns {{type:string, [key:string]:any}|null}
 */
export function handleWorkerMessage(data) {
  if (!data || typeof data !== 'object') return null;
  const id = data.id;
  if (data.type === 'cancel') {
    cancelled.add(id);
    return null;
  }
  if (data.type !== 'search' && data.type !== 'coach') return null;
  if (cancelled.has(id)) { cancelled.delete(id); return null; }
  try {
    if (!rules || typeof rules.parseFen !== 'function') {
      throw new Error('rules module unavailable in worker');
    }
    const pos = rules.parseFen(data.fen);
    if (data.type === 'coach') {
      // v1.4 军师点拨：固定 HINT_LEVEL_ID（第 10 阶）棋力分析 + 中文教学 lesson。
      // v1.5-A：把 data.ply 透传给 analyzeHint（阶段文案改用真实手数判断）。
      const hintOptions = { keys: Array.isArray(data.keys) ? data.keys : [] };
      const ply = normalizePly(data.ply);
      if (ply !== null) hintOptions.ply = ply;
      const hint = analyzeHint(pos, hintOptions);
      return {
        id,
        type: 'result',
        coach: true,
        move: hint && hint.move ? { from: hint.move.from, to: hint.move.to } : null,
        lesson: hint && hint.lesson ? hint.lesson : null,
        stats: hint && hint.stats ? hint.stats : null,
      };
    }
    const options = { keys: Array.isArray(data.keys) ? data.keys : [] };
    if (data.persona && typeof data.persona === 'object') options.persona = data.persona;
    const result = findBestMove(pos, data.levelId, options);
    return {
      id,
      type: 'result',
      fen: data.fen,
      move: result.move ? { from: result.move.from, to: result.move.to } : null,
      stats: {
        score: result.score,
        depth: result.depth,
        nodes: result.nodes,
        timeMs: result.timeMs,
        mate: result.mate,
      },
    };
  } catch (err) {
    return { id, type: 'error', message: errorMessage(err) };
  }
}

// 浏览器 module worker 环境才注册；Node import 时 this 段不执行。
const scope = (typeof self !== 'undefined') ? self : null;
if (scope && typeof scope.postMessage === 'function') {
  scope.onmessage = (event) => {
    const reply = handleWorkerMessage(event && event.data);
    if (reply) {
      try { scope.postMessage(reply); } catch (err) {}
    }
  };
}

export default { handleWorkerMessage };
