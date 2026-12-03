// src/ai/growth.js — 「受限成长」纯函数层：杀型识别 / 输局复盘 / 坏着记忆 / 换谱 / 衰减。
//
// 纯函数，不读 DOM、不用 Math.random；memory 为 JSON 可序列化对象（可直接存 localStorage）：
// {
//   reviews: number,                     // 累计复盘次数（玩家获胜且该阶允许学习时 +1）
//   lines: [{                            // 每条学习记录 = 一次让玩家赢的开局 + 被将死的杀型
//     key: string,                       //   稳定 lineKey（同开局 + 同杀型可去重）
//     opening: [{ from, to }],           //   开局前 10-12 手
//     motif: { key, label },             //   被将死时识别的杀型
//     ply: number,                       //   终局总着数
//     ts: number,                        //   复盘时间戳（未传 now 时为 0）
//     lastMove: { from, to, key } | null //   AI 被将死前的最后一手 + 该手之前的局面 positionKey
//   }],
//   badMoves: [{ key, from, to }],       // 坏着记忆：在 key 局面不再走 from→to（供 findBestMove 排除）
//   motif: { key, label } | null,        // 最近一次识破的杀型（UI「记住的杀型」）
//   lastActive: number,                  // 最近一次复盘/活跃时间戳
//   lastReviewAt: number,
// }
// 容量上限与衰减节奏由 levels[levelId].learn（{rate,cap,decayGames,maxLines}）决定；
// L1-L3 的 learn 为 null：不产生任何成长（新手期不施压）。
// 本文件只依赖静态 import 的规则引擎，禁止 top-level await（worker 侧将来离线复盘也可安全引入）。
import * as rules from '../../../src/rules/index.js';

const OTHER_MOTIF = Object.freeze({ key: 'other', label: '其他' });

/* ------------------------------------------------------------------ */
/* 小工具                                                              */
/* ------------------------------------------------------------------ */

function pieceType(piece) {
  const t = piece < 0 ? -piece : piece;
  return t >= 1 && t <= 7 ? t : 0;
}
function pieceSign(piece) {
  return piece > 0 ? 1 : (piece < 0 ? -1 : 0);
}
function isSq(n) {
  const v = Number(n);
  return Number.isInteger(v) && v >= 0 && v < 90;
}
function clampNum(v, lo, hi) {
  if (!Number.isFinite(v)) return lo;
  return v < lo ? lo : (v > hi ? hi : v);
}
function hash32(str) {
  let h = 0x811c9dc5 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}
function copySqMove(m) {
  return { from: Number(m.from), to: Number(m.to) };
}
function motifOf(value) {
  if (!value || typeof value !== 'object' || typeof value.key !== 'string' || !value.key) return null;
  return { key: value.key, label: typeof value.label === 'string' && value.label ? value.label : value.key };
}

/* ------------------------------------------------------------------ */
/* 攻击判定（用于杀型启发式；与规则引擎的合法性判定无冲突）              */
/* ------------------------------------------------------------------ */

function inBoard(x, y) {
  return x >= 0 && x < 9 && y >= 0 && y < 10;
}
function inPalace(side, x, y) {
  if (x < 3 || x > 5) return false;
  return side === 'red' ? (y >= 7 && y <= 9) : (y >= 0 && y <= 2);
}
function rayGap(b, from, to) {
  // 同线时返回两点之间的格子数；不同线返回 -1
  const fx = from % 9, fy = (from / 9) | 0;
  const tx = to % 9, ty = (to / 9) | 0;
  if (fx === tx) {
    const lo = Math.min(fy, ty) + 1, hi = Math.max(fy, ty);
    return hi - lo;
  }
  if (fy === ty) {
    const lo = Math.min(fx, tx) + 1, hi = Math.max(fx, tx);
    return hi - lo;
  }
  return -1;
}
function countScreens(b, from, to) {
  const fx = from % 9, fy = (from / 9) | 0;
  const tx = to % 9, ty = (to / 9) | 0;
  const dx = Math.sign(tx - fx), dy = Math.sign(ty - fy);
  let x = fx + dx, y = fy + dy, count = 0, screens = [];
  while (x !== tx || y !== ty) {
    const sq = y * 9 + x;
    if (b[sq]) { count++; screens.push(sq); }
    x += dx; y += dy;
  }
  return { count, screens };
}
/** from 的子是否攻击 to（to 可以为空点；忽略走的可行性，只做几何/阻挡判定） */
function attacksSquare(pos, from, to) {
  if (from === to) return false;
  const b = pos.board;
  const p = b[from];
  if (!p) return false;
  const type = pieceType(p);
  const sign = pieceSign(p);
  const fx = from % 9, fy = (from / 9) | 0;
  const tx = to % 9, ty = (to / 9) | 0;
  const dx = tx - fx, dy = ty - fy;
  switch (type) {
    case 1: { // 帅/将：九宫内一步 + 白脸将（同纵线无子）
      if (fx === tx) {
        if (rayGap(b, from, to) < 0) return false;
        return countScreens(b, from, to).count === 0 && b[to] !== 0 && pieceSign(b[to]) !== sign;
      }
      return Math.abs(dx) + Math.abs(dy) === 1;
    }
    case 2: // 仕/士
      return Math.abs(dx) === 1 && Math.abs(dy) === 1;
    case 3: // 相/象
      if (Math.abs(dx) !== 2 || Math.abs(dy) !== 2) return false;
      return b[((fy + ty) / 2) * 9 + ((fx + tx) / 2)] === 0;
    case 4: { // 马（蹩马腿）
      if (!((Math.abs(dx) === 1 && Math.abs(dy) === 2) || (Math.abs(dx) === 2 && Math.abs(dy) === 1))) return false;
      const lx = Math.abs(dx) === 2 ? fx + dx / 2 : fx;
      const ly = Math.abs(dy) === 2 ? fy + dy / 2 : fy;
      return b[ly * 9 + lx] === 0;
    }
    case 5: // 车
      if (rayGap(b, from, to) < 0) return false;
      return countScreens(b, from, to).count === 0;
    case 6: // 炮（恰好一个炮架）
      if (rayGap(b, from, to) < 0) return false;
      return countScreens(b, from, to).count === 1;
    case 7: { // 兵/卒
      const forward = sign > 0 ? -1 : 1;
      if (dx === 0 && dy === forward) return true;
      const crossed = sign > 0 ? fy <= 4 : fy >= 5;
      return crossed && dy === 0 && Math.abs(dx) === 1;
    }
    default:
      return false;
  }
}
/** 炮 from→to 之间唯一的炮架 {sq,piece}；不满足返回 null */
function cannonScreen(pos, from, to) {
  if (rayGap(pos.board, from, to) < 0) return null;
  const { count, screens } = countScreens(pos.board, from, to);
  if (count !== 1) return null;
  return { sq: screens[0], piece: pos.board[screens[0]] };
}
function kingAdjacentSquares(lostSide, kingSq) {
  const x = kingSq % 9, y = (kingSq / 9) | 0;
  const out = [];
  const steps = [[0, -1], [0, 1], [-1, 0], [1, 0]];
  for (let i = 0; i < steps.length; i++) {
    const nx = x + steps[i][0], ny = y + steps[i][1];
    if (inPalace(lostSide, nx, ny)) out.push(ny * 9 + nx);
  }
  return out;
}
/** 卧槽位：对方（lostSide）视角第 3 横线、3/7 路，即 (2,2)/(6,2) 与镜像 (2,7)/(6,7) */
function isWocaomaSquare(sq, lostSide) {
  const x = sq % 9, y = (sq / 9) | 0;
  if (lostSide === 'black') return y === 2 && (x === 2 || x === 6);
  return y === 7 && (x === 2 || x === 6);
}
/** 另一车是否控制将的九宫逃点（双车错判据） */
function controlsKingAdjacent(pos, from, kingSq, lostSide) {
  const targets = kingAdjacentSquares(lostSide, kingSq);
  for (let i = 0; i < targets.length; i++) {
    if (attacksSquare(pos, from, targets[i])) return true;
  }
  return false;
}
/** 闷宫：将的九宫邻格全被己方子堵死 */
function isSmothered(pos, lostSide, kingSq) {
  const sign = lostSide === 'red' ? 1 : -1;
  const targets = kingAdjacentSquares(lostSide, kingSq);
  if (targets.length === 0) return false;
  for (let i = 0; i < targets.length; i++) {
    if (pieceSign(pos.board[targets[i]]) !== sign) return false;
  }
  return true;
}

/* ------------------------------------------------------------------ */
/* 杀型识别                                                            */
/* ------------------------------------------------------------------ */

/**
 * 识别终局杀型。finalPos 应为「被将死方行棋」的终局局面。
 * @param {{board:Int8Array|number[], turn:'red'|'black'}} finalPos
 * @returns {{key:string, label:string}} 马后炮/双车错/铁门栓/重炮/卧槽马/白脸将/闷宫/其他
 */
export function detectMotif(finalPos) {
  try {
    if (!finalPos || !finalPos.board || !finalPos.board.length) return { ...OTHER_MOTIF };
    const lostSide = finalPos.turn === 'red' ? 'red' : 'black';
    const kingSq = rules.findKing(finalPos, lostSide);
    if (kingSq < 0) return { ...OTHER_MOTIF };
    if (rules.kingsFacing(finalPos)) return { key: 'bailianjiang', label: '白脸将' };
    if (!rules.isInCheck(finalPos, lostSide)) return { ...OTHER_MOTIF };

    const atkSign = lostSide === 'red' ? -1 : 1;
    const checks = [];
    for (let sq = 0; sq < 90; sq++) {
      const p = finalPos.board[sq];
      if (!p || pieceSign(p) !== atkSign) continue;
      if (attacksSquare(finalPos, sq, kingSq)) checks.push({ sq, type: pieceType(p) });
    }
    if (checks.length === 0) return { ...OTHER_MOTIF };

    const cannonChecks = checks.filter((c) => c.type === 6);
    const horseChecks = checks.filter((c) => c.type === 4);
    const rookChecks = checks.filter((c) => c.type === 5);

    // 重炮：炮将军的炮架是己方另一门炮
    for (let i = 0; i < cannonChecks.length; i++) {
      const screen = cannonScreen(finalPos, cannonChecks[i].sq, kingSq);
      if (screen && pieceSign(screen.piece) === atkSign && pieceType(screen.piece) === 6) {
        return { key: 'chongpao', label: '重炮' };
      }
    }
    // 马后炮：炮将军且炮架是己方马
    for (let i = 0; i < cannonChecks.length; i++) {
      const screen = cannonScreen(finalPos, cannonChecks[i].sq, kingSq);
      if (screen && pieceSign(screen.piece) === atkSign && pieceType(screen.piece) === 4) {
        return { key: 'mahoupao', label: '马后炮' };
      }
    }
    // 卧槽马
    for (let i = 0; i < horseChecks.length; i++) {
      if (isWocaomaSquare(horseChecks[i].sq, lostSide)) return { key: 'wocaoma', label: '卧槽马' };
    }
    // 双车错：两车，一车将军、另一车控将门
    if (rookChecks.length > 0) {
      const rooks = [];
      for (let sq = 0; sq < 90; sq++) {
        const p = finalPos.board[sq];
        if (p && pieceSign(p) === atkSign && pieceType(p) === 5) rooks.push(sq);
      }
      if (rooks.length >= 2) {
        const first = rookChecks[0].sq;
        for (let i = 0; i < rooks.length; i++) {
          if (rooks[i] === first) continue;
          if (attacksSquare(finalPos, rooks[i], kingSq) || controlsKingAdjacent(finalPos, rooks[i], kingSq, lostSide)) {
            return { key: 'shuangchecuo', label: '双车错' };
          }
        }
      }
    }
    // 铁门栓：炮镇中路（4 路）将军
    for (let i = 0; i < cannonChecks.length; i++) {
      if (cannonChecks[i].sq % 9 === 4) return { key: 'tiemenshuan', label: '铁门栓' };
    }
    // 闷宫：九宫邻格被己方子堵死
    if (isSmothered(finalPos, lostSide, kingSq)) return { key: 'mengong', label: '闷宫' };
    return { ...OTHER_MOTIF };
  } catch (err) {
    return { ...OTHER_MOTIF };
  }
}

/* ------------------------------------------------------------------ */
/* memory 规整                                                         */
/* ------------------------------------------------------------------ */

function normalizeLine(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const key = typeof raw.key === 'string' ? raw.key : '';
  if (!key) return null;
  const opening = [];
  if (Array.isArray(raw.opening)) {
    for (let i = 0; i < raw.opening.length && i < 24; i++) {
      const m = raw.opening[i];
      if (!m || typeof m !== 'object') continue;
      if (isSq(m.from) && isSq(m.to) && Number(m.from) !== Number(m.to)) {
        opening.push({ from: Number(m.from), to: Number(m.to) });
      }
    }
  }
  const lastMove = raw.lastMove && typeof raw.lastMove === 'object'
    && typeof raw.lastMove.key === 'string' && raw.lastMove.key
    && isSq(raw.lastMove.from) && isSq(raw.lastMove.to) && Number(raw.lastMove.from) !== Number(raw.lastMove.to)
    ? { key: raw.lastMove.key, from: Number(raw.lastMove.from), to: Number(raw.lastMove.to) }
    : null;
  return {
    key,
    opening,
    motif: motifOf(raw.motif) || { ...OTHER_MOTIF },
    ply: Math.max(0, Math.floor(Number(raw.ply) || 0)),
    ts: Math.max(0, Math.floor(Number(raw.ts) || 0)),
    lastMove,
  };
}

/** 把任意（可能是旧版/残缺）memory 规整成合法 JSON 对象（不修改入参） */
export function normalizeMemory(memory) {
  const m = memory && typeof memory === 'object' ? memory : {};
  const lines = [];
  const seenLine = new Set();
  if (Array.isArray(m.lines)) {
    for (let i = 0; i < m.lines.length; i++) {
      const line = normalizeLine(m.lines[i]);
      if (!line || seenLine.has(line.key)) continue;
      seenLine.add(line.key);
      lines.push(line);
    }
  }
  const badMoves = [];
  const seenBad = new Set();
  if (Array.isArray(m.badMoves)) {
    for (let i = 0; i < m.badMoves.length; i++) {
      const bm = m.badMoves[i];
      if (!bm || typeof bm !== 'object') continue;
      if (typeof bm.key !== 'string' || !bm.key || !isSq(bm.from) || !isSq(bm.to) || Number(bm.from) === Number(bm.to)) continue;
      const id = bm.key + ':' + bm.from + '>' + bm.to;
      if (seenBad.has(id)) continue;
      seenBad.add(id);
      badMoves.push({ key: bm.key, from: Number(bm.from), to: Number(bm.to) });
    }
  }
  return {
    reviews: Math.max(0, Math.floor(Number(m.reviews) || 0)),
    lines,
    badMoves,
    motif: motifOf(m.motif),
    lastActive: Math.max(0, Math.floor(Number(m.lastActive) || 0)),
    lastReviewAt: Math.max(0, Math.floor(Number(m.lastReviewAt) || 0)),
  };
}

/** 空白 memory（新档 / 重置进度时用） */
export function emptyMemory() {
  return { reviews: 0, lines: [], badMoves: [], motif: null, lastActive: 0, lastReviewAt: 0 };
}

/* ------------------------------------------------------------------ */
/* 坏着记忆                                                            */
/* ------------------------------------------------------------------ */

function deriveBadMoves(lines, fallbackBadMoves, level) {
  const cap = level && level.learn ? Math.max(1, Math.floor(Number(level.learn.maxLines) || 1)) : 0;
  if (!cap) return [];
  const out = [];
  const seen = new Set();
  const push = (bm) => {
    if (!bm || typeof bm !== 'object') return;
    if (typeof bm.key !== 'string' || !bm.key || !isSq(bm.from) || !isSq(bm.to)) return;
    const from = Number(bm.from), to = Number(bm.to);
    if (from === to || out.length >= cap) return;
    const id = bm.key + ':' + from + '>' + to;
    if (seen.has(id)) return;
    seen.add(id);
    out.push({ key: bm.key, from, to });
  };
  if (Array.isArray(lines)) for (let i = 0; i < lines.length; i++) if (lines[i] && lines[i].lastMove) push(lines[i].lastMove);
  if (Array.isArray(fallbackBadMoves)) for (let i = 0; i < fallbackBadMoves.length; i++) push(fallbackBadMoves[i]);
  return out;
}

/**
 * 由 insight（lineKey + 被将死前 AI 的最后一手）生成坏着记忆。
 * 返回 [{key,from,to}]，key 为 rules.positionKey；findBestMove 命中该 key 时排除对应着法。
 */
export function buildBadMoves(memory, level) {
  if (!level || !level.learn) return [];
  const base = normalizeMemory(memory);
  return deriveBadMoves(base.lines, base.badMoves, level);
}

/* ------------------------------------------------------------------ */
/* 复盘学习                                                            */
/* ------------------------------------------------------------------ */

function sideOfMove(move, index) {
  if (move && (move.side === 'red' || move.side === 'black')) return move.side;
  return index % 2 === 0 ? 'red' : 'black';
}
function positionKeyOfState(state) {
  return rules.positionKey({
    board: state.board,
    turn: state.turn,
    halfmove: 0,
    fullmove: 1,
  });
}

/**
 * 玩家获胜后复盘：产出至多 1 条 insight；L1-L3（learn=null）或玩家没赢返回 null。
 * @param {{level:any, moves:Array<{side?:string,from:number,to:number,captured?:number}>, finalPos:any, playerWon:boolean, now?:number}} input
 * @returns {{lineKey:string, opening:{from:number,to:number}[], motif:{key:string,label:string}, ply:number, at:number, lastMove:{key:string,from:number,to:number}|null}|null}
 */
export function learnFromLoss(input) {
  const opts = input || {};
  const level = opts.level || null;
  const finalPos = opts.finalPos || null;
  if (!opts.playerWon || !level || !level.learn || !finalPos || !finalPos.board) return null;
  try {
    const moves = Array.isArray(opts.moves) ? opts.moves.filter((m) => m && isSq(m.from) && isSq(m.to)) : [];
    const lostSide = finalPos.turn === 'red' ? 'red' : 'black';
    // 从终局倒推每手之前的局面 key（只依赖 board+turn，不要求从初始局面回放）：
    // 先反走着法 i 得到「走 i 之前」的局面，再取 positionKey（行棋方 = 走 i 的一方）。
    const state = { board: Int8Array.from(finalPos.board), turn: finalPos.turn === 'red' ? 'red' : 'black' };
    const keys = new Array(moves.length);
    for (let i = moves.length - 1; i >= 0; i--) {
      const from = Number(moves[i].from), to = Number(moves[i].to);
      if (!isSq(from) || !isSq(to) || from === to) break;
      const piece = state.board[to];
      const expected = sideOfMove(moves[i], i);
      const expectSign = expected === 'red' ? 1 : -1;
      if (!piece || pieceSign(piece) !== expectSign) break;
      const captured = Number.isInteger(moves[i].captured) ? moves[i].captured : 0;
      state.board[from] = piece;
      state.board[to] = captured;
      state.turn = expected;
      keys[i] = positionKeyOfState(state);
    }
    let lastIndex = -1;
    for (let i = moves.length - 1; i >= 0; i--) {
      if (sideOfMove(moves[i], i) === lostSide) { lastIndex = i; break; }
    }
    const lastMove = lastIndex >= 0 && typeof keys[lastIndex] === 'string'
      ? { key: keys[lastIndex], from: Number(moves[lastIndex].from), to: Number(moves[lastIndex].to) }
      : null;
    const opening = [];
    const openCount = Math.min(12, moves.length);
    for (let i = 0; i < openCount; i++) opening.push(copySqMove(moves[i]));
    const motif = detectMotif(finalPos);
    let sig = '';
    for (let i = 0; i < opening.length; i++) sig += opening[i].from + '>' + opening[i].to + ',';
    sig += '|' + motif.key;
    const now = Number(opts.now);
    const at = Number.isFinite(now) ? Math.max(0, Math.floor(now)) : 0;
    return {
      lineKey: 'line-' + hash32(sig).toString(16),
      opening,
      motif,
      ply: moves.length,
      at,
      lastMove,
    };
  } catch (err) {
    return null;
  }
}

/**
 * 合并一条 insight：reviews+1，按 maxLines 淘汰最旧；派生 badMoves 并更新最近杀型。
 * 不修改入参，返回新 memory。
 */
export function mergeInsight(memory, insight, level) {
  const base = normalizeMemory(memory);
  if (!level || !level.learn || !insight || typeof insight !== 'object') return base;
  const cap = Math.max(1, Math.floor(Number(level.learn.maxLines) || 1));
  const motif = motifOf(insight.motif) || { ...OTHER_MOTIF };
  const opening = [];
  if (Array.isArray(insight.opening)) {
    for (let i = 0; i < insight.opening.length && i < 24; i++) {
      const m = insight.opening[i];
      if (m && isSq(m.from) && isSq(m.to) && Number(m.from) !== Number(m.to)) opening.push(copySqMove(m));
    }
  }
  const lastMove = insight.lastMove && typeof insight.lastMove === 'object'
    && typeof insight.lastMove.key === 'string' && insight.lastMove.key
    && isSq(insight.lastMove.from) && isSq(insight.lastMove.to) && Number(insight.lastMove.from) !== Number(insight.lastMove.to)
    ? { key: insight.lastMove.key, from: Number(insight.lastMove.from), to: Number(insight.lastMove.to) }
    : null;
  const at = Math.max(0, Math.floor(Number(insight.at) || 0));
  const lineKey = typeof insight.lineKey === 'string' && insight.lineKey
    ? insight.lineKey
    : 'line-' + hash32(JSON.stringify(opening) + '|' + motif.key).toString(16);
  const entry = {
    key: lineKey,
    opening,
    motif,
    ply: Math.max(0, Math.floor(Number(insight.ply) || 0)),
    ts: at,
    lastMove,
  };
  const lines = [entry, ...base.lines.filter((line) => line.key !== entry.key)].slice(0, cap);
  return {
    reviews: base.reviews + 1,
    lines,
    badMoves: deriveBadMoves(lines, base.badMoves, level),
    motif: entry.motif,
    lastActive: Math.max(base.lastActive, at),
    lastReviewAt: at,
  };
}

/**
 * 衰减：decayGames 局未触发则成长减半（reviews/2、line 数减半），返回新 memory。
 * gamesSince = 距离上次复盘后已下的局数。
 */
export function decayMemory(memory, level, gamesSince) {
  const base = normalizeMemory(memory);
  if (!level || !level.learn) return base;
  const decayGames = Math.max(1, Math.floor(Number(level.learn.decayGames) || 1));
  const games = Math.max(0, Math.floor(Number(gamesSince) || 0));
  if (games < decayGames) return base;
  const reviews = Math.floor(base.reviews / 2);
  const lines = base.lines.slice(0, Math.floor(base.lines.length / 2));
  return {
    reviews,
    lines,
    badMoves: deriveBadMoves(lines, [], level),
    motif: lines.length > 0 ? lines[0].motif : null,
    lastActive: base.lastActive,
    lastReviewAt: 0,
  };
}

/** UI 摘要：{reviews, lines, motif, label} */
export function summary(memory) {
  const base = normalizeMemory(memory);
  const motif = base.motif ? { key: base.motif.key, label: base.motif.label } : null;
  let label;
  if (base.reviews <= 0) label = '尚未复盘';
  else label = '已复盘 ' + base.reviews + ' 次';
  if (motif && base.reviews > 0) label += ' · 防' + motif.label;
  return { reviews: base.reviews, lines: base.lines.length, motif, label };
}

export default {
  detectMotif,
  learnFromLoss,
  mergeInsight,
  buildBadMoves,
  decayMemory,
  summary,
  normalizeMemory,
  emptyMemory,
};
