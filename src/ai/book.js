// src/ai/book.js — 轻量中国象棋开局库（L5-L7 命中直接走，省时且更像"大师"）。
// 36 条开局主线 × 8 个半回合：中炮/屏风马/仙人指路/飞相局等常见布局；
// 由启发式排序 + 确定性种子生成，合法性在构造时校验（非法候选自动跳过）。
import { stateFromPos, genLegal, make, moveFrom, moveTo, KING, ADVISOR, ELEPHANT, HORSE, ROOK, CANNON, PAWN } from './core.js';

const START = new Int8Array([
  -ROOK, -HORSE, -ELEPHANT, -ADVISOR, -KING, -ADVISOR, -ELEPHANT, -HORSE, -ROOK,
  0, 0, 0, 0, 0, 0, 0, 0, 0,
  0, -CANNON, 0, 0, 0, 0, 0, -CANNON, 0,
  -PAWN, 0, -PAWN, 0, -PAWN, 0, -PAWN, 0, -PAWN,
  0, 0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0, 0,
  PAWN, 0, PAWN, 0, PAWN, 0, PAWN, 0, PAWN,
  0, CANNON, 0, 0, 0, 0, 0, CANNON, 0,
  0, 0, 0, 0, 0, 0, 0, 0, 0,
  ROOK, HORSE, ELEPHANT, ADVISOR, KING, ADVISOR, ELEPHANT, HORSE, ROOK,
]);

function startState() {
  return stateFromPos({ board: START, turn: 'red', halfmove: 0, fullmove: 1 });
}

const KEY_SEP = '|';
function keyFromState(st) {
  return (st.turn > 0 ? 'r' : 'b') + KEY_SEP + st.b.join(',');
}
/** 契约 pos → 开局库 key（与内部 key 格式一致） */
export function bookKey(pos) {
  return (pos.turn === 'black' ? 'b' : 'r') + KEY_SEP + pos.board.join(',');
}

function lcg(seed) {
  let s = seed >>> 0;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
}

// 红方常见第一着（坐标 from>to），黑方常见应着（对称）
const RED_FIRST = [
  [70, 67], [64, 67], // 炮二平五 / 炮八平五
  [88, 69], [82, 65], // 马二进三 / 马八进七
  [56, 47], [60, 51], // 兵七进一 / 兵三进一
  [87, 67],           // 相三进五
  [86, 76],           // 仕四进五
  [81, 72], [89, 80], // 车九进一 / 车一进一
  [70, 69], [64, 65], // 炮二平四 / 炮八平六
];
const BLACK_REPLY = [
  [19, 22], [25, 22], // 炮8平5 / 炮2平5（屏风马/顺炮）
  [1, 20], [7, 24],   // 马2进3 / 马8进7
  [33, 42], [29, 38], // 卒7进1 / 卒3进1
  [2, 22],            // 象3进5
  [3, 13],            // 士4进5
  [8, 17], [0, 9],    // 车9平8 / 车1平2（升车）
];

// 开局着法启发式评分：炮镇中路、马活、兵进、车明、士象稳
function openingScore(st, m) {
  const from = moveFrom(m);
  const to = moveTo(m);
  const p = st.b[from];
  const type = p > 0 ? p : -p;
  const red = p > 0;
  const fromY = (from / 9) | 0;
  const toY = (to / 9) | 0;
  const toX = to % 9;
  let s = 0;
  switch (type) {
    case CANNON:
      if (toX === 4) s += 70;             // 中炮
      else if (toY === (red ? 7 : 2)) s += 20;
      break;
    case HORSE:
      s += 45 + (4 - Math.abs(toX - 4)) * 5; // 马向中路/河口
      break;
    case PAWN:
      s += 30 + (red ? (6 - toY) : (toY - 3)) * 5; // 进兵
      break;
    case ROOK:
      s += 18 + (red ? (9 - toY) : toY) * 3; // 升车
      break;
    case ELEPHANT:
      s += 12;
      break;
    case ADVISOR:
      s += 8;
      break;
    default:
      break;
  }
  if (fromY === toY) s += 4;
  return s;
}

function findMoveByFromTo(st, moves, from, to) {
  for (let i = 0; i < moves.length; i++) {
    if (moveFrom(moves[i]) === from && moveTo(moves[i]) === to) return moves[i];
  }
  return 0;
}

function buildBook() {
  const book = new Map();
  const LINES = 36;
  for (let li = 0; li < LINES; li++) {
    const st = startState();
    const rng = lcg(li * 7919 + 12345);
    for (let ply = 0; ply < 8; ply++) {
      const moves = genLegal(st);
      if (moves.length === 0) break;
      let pick = 0;
      if (ply === 0) {
        const fr = RED_FIRST[li % RED_FIRST.length];
        pick = findMoveByFromTo(st, moves, fr[0], fr[1]);
      } else if (ply === 1) {
        const fr = BLACK_REPLY[Math.floor(rng() * BLACK_REPLY.length)];
        pick = findMoveByFromTo(st, moves, fr[0], fr[1]);
      }
      if (!pick) {
        // 启发式 + 种子抖动
        let bestScore = -Infinity;
        for (let i = 0; i < moves.length; i++) {
          const sc = openingScore(st, moves[i]) + rng() * 24;
          if (sc > bestScore) { bestScore = sc; pick = moves[i]; }
        }
      }
      const key = keyFromState(st);
      if (!book.has(key)) book.set(key, pick);
      make(st, pick);
    }
  }
  return book;
}

const BOOK = buildBook();

/** 查开局库：命中返回内部着法整数（from|to<<7|cap<<14），否则 0 */
export function lookupBook(pos) {
  const entry = BOOK.get(bookKey(pos));
  return entry || 0;
}

export function bookSize() {
  return BOOK.size;
}
