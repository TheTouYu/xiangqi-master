// src/game/review.js — v1.7-A 战败复盘纯函数（契约 §17.1）。
// 只读：重放本局着法 → 红方视角评估曲线 → 胜负手；不依赖 DOM/存储/AI 搜索，确定性可复现。
import { createPosition, generateMoves, applyMove, isInCheck, moveToChinese } from '../rules/index.js';
import { evaluate } from '../ai/index.js';

export const REVIEW_KEY_MOMENT_MIN_DELTA = 120; // 厘兵
export const REVIEW_MAX_KEY_MOMENTS = 3;
export const REVIEW_MAX_PLIES = 400;
const EVAL_CLAMP = 2000;

function clampEval(v) {
  const n = Math.round(Number(v) || 0);
  return n > EVAL_CLAMP ? EVAL_CLAMP : (n < -EVAL_CLAMP ? -EVAL_CLAMP : n);
}

function redEval(pos) {
  const v = evaluate(pos);
  return clampEval(pos.turn === 'red' ? v : -v);
}

function cleanNotation(text, pos, move) {
  if (typeof text === 'string' && text.trim()) return text.trim().slice(0, 16);
  try { return moveToChinese(pos, move); } catch (err) { return ''; }
}

function cleanSide(side) {
  return side === 'black' ? 'black' : 'red';
}

function cleanKind(kind) {
  return kind === 'win' || kind === 'lose' || kind === 'draw' ? kind : null;
}

function keyMomentLabel(ply, kind) {
  const prefix = '第 ' + ply + ' 手 · ';
  if (kind === 'blunder') return prefix + '败着';
  if (kind === 'mate') return prefix + '终局被将死';
  return prefix + '失着';
}

/**
 * 构建复盘模型（契约 §17.1）。
 * @param {{moves?:Array, result?:object, levelId?:number, levelName?:string, timeControl?:string, startedAt?:number}} input
 * @returns {object|null} 非法输入/着法不合法/超长返回 null（绝不编造）。
 */
export function buildReview(input) {
  try {
    const src = input && typeof input === 'object' ? input : {};
    const moves = Array.isArray(src.moves) ? src.moves : null;
    if (!moves || moves.length > REVIEW_MAX_PLIES) return null;
    let pos = createPosition();
    const curve = [redEval(pos)];
    const plies = [];
    for (let i = 0; i < moves.length; i += 1) {
      const raw = moves[i] && typeof moves[i] === 'object' ? moves[i] : null;
      if (!raw) return null;
      const from = Number(raw.from);
      const to = Number(raw.to);
      if (!Number.isInteger(from) || !Number.isInteger(to)) return null;
      if (from < 0 || from > 89 || to < 0 || to > 89 || from === to) return null;
      const legal = generateMoves(pos);
      let found = null;
      for (let k = 0; k < legal.length; k += 1) {
        const m = legal[k];
        if (m.from === from && m.to === to) { found = m; break; }
      }
      if (!found) return null;
      const before = pos;
      const side = before.turn === 'black' ? 'black' : 'red';
      if (raw.side === 'red' || raw.side === 'black') {
        if (cleanSide(raw.side) !== side) return null;
      }
      const captured = before.board[to] | 0;
      const notation = cleanNotation(raw.notation, before, found);
      pos = applyMove(before, found);
      let check = false;
      try { check = isInCheck(pos, pos.turn); } catch (err) { check = false; }
      plies.push({
        index: i + 1, side, from, to, notation,
        captured: captured ? captured : 0, check,
        eval: redEval(pos),
      });
      curve.push(plies[plies.length - 1].eval);
    }

    const resultRaw = src.result && typeof src.result === 'object' ? src.result : {};
    const kind = cleanKind(resultRaw.kind);
    const reason = typeof resultRaw.reason === 'string' ? resultRaw.reason.slice(0, 32) : '';

    // 胜负手：玩家（红方）每一步的红方视角损失。
    // 用「走子前 → 走子后」与「走子前 → 对方应手后」两种窗口取较大者：
    // 后者能捕捉「走了会被吃」这类直接送子；前者捕捉自身局面评价下降。
    const candidates = [];
    for (let i = 0; i < plies.length; i += 1) {
      if (plies[i].side !== 'red') continue;
      const before = curve[i];
      const ownDrop = before - curve[i + 1];
      const replyIdx = Math.min(plies.length, i + 2);
      const replyDrop = before - curve[replyIdx];
      const delta = Math.max(0, ownDrop, replyDrop);
      if (delta < REVIEW_KEY_MOMENT_MIN_DELTA) continue;
      candidates.push({
        ply: plies[i].index,
        side: 'red',
        notation: plies[i].notation,
        kind: delta >= 400 ? 'blunder' : 'miss',
        delta,
      });
    }
    candidates.sort((a, b) => b.delta - a.delta || a.ply - b.ply);
    let moments = candidates.slice(0, REVIEW_MAX_KEY_MOMENTS);

    // 被将死/困毙的终局：把最后一手标记为 mate（同 ply 去重，最多 3 项）
    const isMateEnd = kind === 'lose' && (reason === 'checkmate' || reason === 'stalemate') && plies.length > 0;
    if (isMateEnd) {
      const lastPly = plies[plies.length - 1].index;
      moments = moments.filter((m) => m.ply !== lastPly);
      moments.push({
        ply: lastPly,
        side: plies[plies.length - 1].side,
        notation: plies[plies.length - 1].notation,
        kind: 'mate',
        delta: 0,
      });
      if (moments.length > REVIEW_MAX_KEY_MOMENTS) {
        moments.sort((a, b) => a.delta - b.delta);
        while (moments.length > REVIEW_MAX_KEY_MOMENTS) moments.shift();
      }
    }
    for (let i = 0; i < moments.length; i += 1) {
      moments[i].label = keyMomentLabel(moments[i].ply, moments[i].kind);
    }
    moments.sort((a, b) => a.ply - b.ply);

    let worstPly = 0;
    let worstDelta = -Infinity;
    let blunderCount = 0;
    for (let i = 0; i < candidates.length; i += 1) {
      if (candidates[i].delta > worstDelta) { worstDelta = candidates[i].delta; worstPly = candidates[i].ply; }
    }
    for (let i = 0; i < moments.length; i += 1) if (moments[i].kind === 'blunder') blunderCount += 1;

    return {
      plies,
      curve,
      keyMoments: moments,
      summary: {
        finalEval: curve[curve.length - 1],
        worstPly: worstPly || 0,
        blunderCount,
      },
      meta: {
        levelId: Number.isInteger(Number(src.levelId)) ? Number(src.levelId) : 0,
        levelName: typeof src.levelName === 'string' ? src.levelName : '',
        timeControl: typeof src.timeControl === 'string' ? src.timeControl : '',
        startedAt: Number.isFinite(Number(src.startedAt)) ? Number(src.startedAt) : 0,
        result: { kind, reason },
      },
    };
  } catch (err) {
    return null;
  }
}

export default { buildReview, REVIEW_KEY_MOMENT_MIN_DELTA, REVIEW_MAX_KEY_MOMENTS, REVIEW_MAX_PLIES };
