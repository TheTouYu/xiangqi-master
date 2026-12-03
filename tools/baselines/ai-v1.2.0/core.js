// src/ai/core.js — AI 私有快速棋盘核心（走法生成/探测/make-unmake/Zobrist）。
// 规则语义与 src/rules 保持一致；由 test/ai.test.js 与 rules.generateMoves 随机局面交叉验证。
// 顶层不访问 window/document/Worker，可在 Node 与 module worker 中安全 import。

const nowFn = (typeof performance !== 'undefined' && typeof performance.now === 'function')
  ? () => performance.now()
  : () => Date.now();

import { RED_T, BLACK_T } from './tables.js';

export const KING = 1, ADVISOR = 2, ELEPHANT = 3, HORSE = 4, ROOK = 5, CANNON = 6, PAWN = 7;

export const MATE = 30000;
export const MATE_BOUND = MATE - 1000;
export const INF = 100000;

export const MIRROR = new Int8Array(90);
for (let y = 0; y < 10; y++) {
  for (let x = 0; x < 9; x++) MIRROR[y * 9 + x] = (9 - y) * 9 + (8 - x);
}

// ---- 确定性 RNG（禁止 Math.random）----
function mulberry32(seed) {
  let s = seed >>> 0;
  return function () {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (t ^ (t >>> 14)) >>> 0;
  };
}
export function makeRng(seed) {
  let s = (seed >>> 0) || 0x9e3779b9;
  return function () {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

// ---- Zobrist ----
const Z_PIECE_LO = new Int32Array(16 * 90);
const Z_PIECE_HI = new Int32Array(16 * 90);
{
  const r = mulberry32(0x1f3a5c7d);
  for (let i = 0; i < Z_PIECE_LO.length; i++) {
    Z_PIECE_LO[i] = r() | 0;
    Z_PIECE_HI[i] = r() | 0;
  }
}
const Z_TURN_LO = (mulberry32(0x51ed270b)() | 0);
const Z_TURN_HI = (mulberry32(0x12c4b3a7)() | 0);

// ---- 着法编码：from | to<<7 | capCode<<14 ; capCode = captured + 8 (8 = 空) ----
export function encodeMove(from, to, captured) {
  return (from | (to << 7) | ((captured + 8) << 14));
}
export function moveFrom(m) { return m & 127; }
export function moveTo(m) { return (m >>> 7) & 127; }
export function moveCaptured(m) { return ((m >>> 14) & 15) - 8; }

// ---- 状态 ----
export function createState() {
  return {
    b: new Int8Array(90),
    turn: 1,
    halfmove: 0,
    fullmove: 1,
    kingSq: [-1, -1], // [red, black]
    nonPawn: [0, 0],  // [red, black] 车马炮士象数量（增量维护，空着裁剪用）
    psq: 0,           // 增量维护：红方视角 子力+相位表 总分
    hLo: 0,
    hHi: 0,
  };
}

function hashXor(st, piece, sq) {
  const idx = (piece + 7) * 90 + sq;
  st.hLo ^= Z_PIECE_LO[idx];
  st.hHi ^= Z_PIECE_HI[idx];
}

export function stateFromPos(pos) {
  const st = createState();
  const b = st.b;
  const src = pos.board;
  for (let sq = 0; sq < 90; sq++) {
    const p = src[sq] | 0;
    b[sq] = p;
    if (p) {
      hashXor(st, p, sq);
      if (p === KING) st.kingSq[0] = sq;
      else if (p === -KING) st.kingSq[1] = sq;
      const t = p > 0 ? p : -p;
      if (t !== PAWN && t !== KING) st.nonPawn[p > 0 ? 0 : 1]++;
      st.psq += p > 0 ? RED_T[t][sq] : -BLACK_T[t][sq];
    }
  }
  st.turn = pos.turn === 'black' ? -1 : 1;
  st.halfmove = pos.halfmove | 0;
  st.fullmove = pos.fullmove | 0 || 1;
  if (st.turn === -1) { st.hLo ^= Z_TURN_LO; st.hHi ^= Z_TURN_HI; }
  return st;
}

export function cloneState(st) {
  const c = createState();
  c.b.set(st.b);
  c.turn = st.turn;
  c.halfmove = st.halfmove;
  c.fullmove = st.fullmove;
  c.kingSq[0] = st.kingSq[0];
  c.kingSq[1] = st.kingSq[1];
  c.nonPawn[0] = st.nonPawn[0];
  c.nonPawn[1] = st.nonPawn[1];
  c.psq = st.psq;
  c.hLo = st.hLo;
  c.hHi = st.hHi;
  return c;
}

export function recomputeHash(st) {
  st.hLo = 0;
  st.hHi = 0;
  for (let sq = 0; sq < 90; sq++) {
    const p = st.b[sq];
    if (p) hashXor(st, p, sq);
  }
  if (st.turn === -1) { st.hLo ^= Z_TURN_LO; st.hHi ^= Z_TURN_HI; }
  return (st.hLo * 65536) + ((st.hHi >>> 16) & 0xffff);
}

export function keyOf(st) {
  return (st.hLo * 65536) + ((st.hHi >>> 16) & 0xffff);
}

// ---- make / unmake ----
// 返回需还原的 halfmove（undo token）。
export function make(st, m) {
  const from = m & 127;
  const to = (m >>> 7) & 127;
  const captured = ((m >>> 14) & 15) - 8;
  const b = st.b;
  const p = b[from];
  const prevHalf = st.halfmove;
  b[to] = p;
  b[from] = 0;
  hashXor(st, p, from);
  hashXor(st, p, to);
  st.psq -= p > 0 ? RED_T[p][from] : -BLACK_T[-p][from];
  st.psq += p > 0 ? RED_T[p][to] : -BLACK_T[-p][to];
  if (captured) {
    hashXor(st, captured, to);
    st.psq -= captured > 0 ? RED_T[captured][to] : -BLACK_T[-captured][to];
  }
  const type = p > 0 ? p : -p;
  if (type === KING) st.kingSq[p > 0 ? 0 : 1] = to;
  if (captured !== 0) {
    const ct = captured > 0 ? captured : -captured;
    if (ct !== PAWN && ct !== KING) st.nonPawn[captured > 0 ? 0 : 1]--;
  }
  st.halfmove = (captured !== 0 || type === PAWN) ? 0 : prevHalf + 1;
  if (p < 0) st.fullmove++;
  st.turn = -st.turn;
  st.hLo ^= Z_TURN_LO;
  st.hHi ^= Z_TURN_HI;
  return prevHalf;
}

export function unmake(st, m, prevHalf) {
  const from = m & 127;
  const to = (m >>> 7) & 127;
  const captured = ((m >>> 14) & 15) - 8;
  const b = st.b;
  const p = b[to];
  b[from] = p;
  b[to] = captured === 0 ? 0 : captured;
  hashXor(st, p, to);
  hashXor(st, p, from);
  st.psq += p > 0 ? RED_T[p][from] : -BLACK_T[-p][from];
  st.psq -= p > 0 ? RED_T[p][to] : -BLACK_T[-p][to];
  if (captured) {
    hashXor(st, captured, to);
    st.psq += captured > 0 ? RED_T[captured][to] : -BLACK_T[-captured][to];
  }
  const type = p > 0 ? p : -p;
  if (type === KING) st.kingSq[p > 0 ? 0 : 1] = from;
  if (captured !== 0) {
    const ct = captured > 0 ? captured : -captured;
    if (ct !== PAWN && ct !== KING) st.nonPawn[captured > 0 ? 0 : 1]++;
  }
  if (p < 0) st.fullmove--;
  st.halfmove = prevHalf;
  st.turn = -st.turn;
  st.hLo ^= Z_TURN_LO;
  st.hHi ^= Z_TURN_HI;
}

export function makeNull(st) {
  st.turn = -st.turn;
  st.hLo ^= Z_TURN_LO;
  st.hHi ^= Z_TURN_HI;
  st.halfmove++;
}
export function unmakeNull(st) {
  st.halfmove--;
  st.turn = -st.turn;
  st.hLo ^= Z_TURN_LO;
  st.hHi ^= Z_TURN_HI;
}

// ---- 攻击探测（针对将/帅或任意格，覆盖兵/马/车/炮；将帅照面单独判断）----
const HORSE_D = [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]];
const ROOK_D = [[1, 0], [-1, 0], [0, 1], [0, -1]];

export function isAttacked(b, sq, bySign) {
  const y = (sq / 9) | 0;
  const x = sq - y * 9;
  // 兵/卒
  if (bySign > 0) {
    if (y + 1 <= 9 && b[(y + 1) * 9 + x] === PAWN) return true;
    if (y <= 4) {
      if (x > 0 && b[y * 9 + x - 1] === PAWN) return true;
      if (x < 8 && b[y * 9 + x + 1] === PAWN) return true;
    }
  } else {
    if (y - 1 >= 0 && b[(y - 1) * 9 + x] === -PAWN) return true;
    if (y >= 5) {
      if (x > 0 && b[y * 9 + x - 1] === -PAWN) return true;
      if (x < 8 && b[y * 9 + x + 1] === -PAWN) return true;
    }
  }
  // 马
  for (let i = 0; i < 8; i++) {
    const dx = HORSE_D[i][0], dy = HORSE_D[i][1];
    const hx = x + dx, hy = y + dy;
    if (hx < 0 || hx > 8 || hy < 0 || hy > 9) continue;
    const p = b[hy * 9 + hx];
    if (p === 0 || (p > 0 ? 1 : -1) !== bySign || (p > 0 ? p : -p) !== HORSE) continue;
    let lx = hx, ly = hy;
    if (dx === 2) lx = hx - 1; else if (dx === -2) lx = hx + 1;
    else if (dy === 2) ly = hy - 1; else ly = hy + 1;
    if (b[ly * 9 + lx] === 0) return true;
  }
  // 车 / 炮（同一射线：第一个子是车→攻击；第二个子是炮→攻击）
  for (let d = 0; d < 4; d++) {
    const dx = ROOK_D[d][0], dy = ROOK_D[d][1];
    let cx = x + dx, cy = y + dy;
    let first = 0;
    while (cx >= 0 && cx <= 8 && cy >= 0 && cy <= 9) {
      const p = b[cy * 9 + cx];
      if (p !== 0) {
        if (first === 0) {
          if ((p > 0 ? 1 : -1) === bySign && (p > 0 ? p : -p) === ROOK) return true;
          first = p;
        } else {
          if ((p > 0 ? 1 : -1) === bySign && (p > 0 ? p : -p) === CANNON) return true;
          break;
        }
      }
      cx += dx; cy += dy;
    }
  }
  // 将/帅紧贴（理论上到不了，但保证语义完整）
  if (y > 0 && b[(y - 1) * 9 + x] === bySign * KING) return true;
  if (y < 9 && b[(y + 1) * 9 + x] === bySign * KING) return true;
  if (x > 0 && b[y * 9 + x - 1] === bySign * KING) return true;
  if (x < 8 && b[y * 9 + x + 1] === bySign * KING) return true;
  return false;
}

export function facingKings(st) {
  const r = st.kingSq[0], k = st.kingSq[1];
  if (r < 0 || k < 0) return false;
  const rx = r % 9, kx = k % 9;
  if (rx !== kx) return false;
  const ry = (r / 9) | 0, ky = (k / 9) | 0;
  const lo = Math.min(ry, ky) + 1, hi = Math.max(ry, ky);
  for (let y = lo; y < hi; y++) if (st.b[y * 9 + rx] !== 0) return false;
  return true;
}

export function inCheck(st, side) {
  const ksq = st.kingSq[side > 0 ? 0 : 1];
  if (ksq < 0) return true;
  return isAttacked(st.b, ksq, -side);
}

export function hasNonPawnMaterial(st, side) {
  return st.nonPawn[side > 0 ? 0 : 1] > 0;
}

// ---- 走法生成 ----
const HORSE_MOVES = HORSE_D.map(([dx, dy]) => {
  let lx = 0, ly = 0;
  if (dx === 2) lx = 1; else if (dx === -2) lx = -1;
  else if (dy === 2) ly = 1; else if (dy === -2) ly = -1;
  return [dx, dy, lx, ly];
});

function add(out, from, to, b) {
  const q = b[to];
  if (q !== 0 && (q > 0) === (b[from] > 0)) return; // 不能吃己方子
  out.push(from | (to << 7) | ((q + 8) << 14));
}

export function genPseudo(b, side, out) {
  for (let sq = 0; sq < 90; sq++) {
    const p = b[sq];
    if (p === 0) continue;
    if ((p > 0 ? 1 : -1) !== side) continue;
    const type = p > 0 ? p : -p;
    const y = (sq / 9) | 0;
    const x = sq - y * 9;
    switch (type) {
      case PAWN: {
        if (side > 0) {
          if (y > 0) add(out, sq, sq - 9, b); // 兵向前：空格或吃子（吃法同走法）
          if (y <= 4) {
            if (x > 0) add(out, sq, sq - 1, b);
            if (x < 8) add(out, sq, sq + 1, b);
          }
        } else {
          if (y < 9) add(out, sq, sq + 9, b);
          if (y >= 5) {
            if (x > 0) add(out, sq, sq - 1, b);
            if (x < 8) add(out, sq, sq + 1, b);
          }
        }
        break;
      }
      case ADVISOR: {
        const yMin = side > 0 ? 7 : 0, yMax = side > 0 ? 9 : 2;
        for (let dx = -1; dx <= 1; dx += 2) {
          for (let dy = -1; dy <= 1; dy += 2) {
            const nx = x + dx, ny = y + dy;
            if (nx < 3 || nx > 5 || ny < yMin || ny > yMax) continue;
            const to = ny * 9 + nx;
            const q = b[to];
            if (q !== 0 && (q > 0 ? 1 : -1) === side) continue;
            add(out, sq, to, b);
          }
        }
        break;
      }
      case ELEPHANT: {
        const yMin = side > 0 ? 5 : 0, yMax = side > 0 ? 9 : 4;
        for (let dx = -2; dx <= 2; dx += 4) {
          for (let dy = -2; dy <= 2; dy += 4) {
            const nx = x + dx, ny = y + dy;
            if (nx < 0 || nx > 8 || ny < yMin || ny > yMax) continue;
            const eye = (y + dy / 2) * 9 + (x + dx / 2);
            if (b[eye] !== 0) continue;
            const to = ny * 9 + nx;
            const q = b[to];
            if (q !== 0 && (q > 0 ? 1 : -1) === side) continue;
            add(out, sq, to, b);
          }
        }
        break;
      }
      case HORSE: {
        for (let i = 0; i < 8; i++) {
          const h = HORSE_MOVES[i];
          const nx = x + h[0], ny = y + h[1];
          if (nx < 0 || nx > 8 || ny < 0 || ny > 9) continue;
          if (b[(y + h[3]) * 9 + (x + h[2])] !== 0) continue;
          const to = ny * 9 + nx;
          const q = b[to];
          if (q !== 0 && (q > 0 ? 1 : -1) === side) continue;
          add(out, sq, to, b);
        }
        break;
      }
      case ROOK: {
        for (let d = 0; d < 4; d++) {
          const dx = ROOK_D[d][0], dy = ROOK_D[d][1];
          let nx = x + dx, ny = y + dy;
          while (nx >= 0 && nx <= 8 && ny >= 0 && ny <= 9) {
            const to = ny * 9 + nx;
            const q = b[to];
            if (q === 0) out.push((sq | (to << 7) | (8 << 14)));
            else {
              if ((q > 0 ? 1 : -1) !== side) add(out, sq, to, b);
              break;
            }
            nx += dx; ny += dy;
          }
        }
        break;
      }
      case CANNON: {
        for (let d = 0; d < 4; d++) {
          const dx = ROOK_D[d][0], dy = ROOK_D[d][1];
          let nx = x + dx, ny = y + dy;
          let screen = false;
          while (nx >= 0 && nx <= 8 && ny >= 0 && ny <= 9) {
            const to = ny * 9 + nx;
            const q = b[to];
            if (!screen) {
              if (q === 0) out.push((sq | (to << 7) | (8 << 14)));
              else screen = true;
            } else if (q !== 0) {
              if ((q > 0 ? 1 : -1) !== side) add(out, sq, to, b);
              break;
            }
            nx += dx; ny += dy;
          }
        }
        break;
      }
      case KING: {
        const yMin = side > 0 ? 7 : 0, yMax = side > 0 ? 9 : 2;
        for (let d = 0; d < 4; d++) {
          const dx = ROOK_D[d][0], dy = ROOK_D[d][1];
          const nx = x + dx, ny = y + dy;
          if (nx < 3 || nx > 5 || ny < yMin || ny > yMax) continue;
          const to = ny * 9 + nx;
          const q = b[to];
          if (q !== 0 && (q > 0 ? 1 : -1) === side) continue;
          add(out, sq, to, b);
        }
        break;
      }
      default: break;
    }
  }
  return out;
}

export function isLegalMoveInPlace(st, m) {
  const ph = make(st, m);
  const ok = !inCheck(st, -st.turn) && !facingKings(st);
  unmake(st, m, ph);
  return ok;
}

// 只生成吃子着法（静止搜索专用；被将时应改用 genPseudo 全量应将）
export function genCapturesPseudo(b, side, out) {
  for (let sq = 0; sq < 90; sq++) {
    const p = b[sq];
    if (p === 0) continue;
    if ((p > 0 ? 1 : -1) !== side) continue;
    const type = p > 0 ? p : -p;
    const y = (sq / 9) | 0;
    const x = sq - y * 9;
    switch (type) {
      case PAWN: {
        if (side > 0) {
          if (y > 0 && b[sq - 9] < 0) out.push(sq | ((sq - 9) << 7) | ((b[sq - 9] + 8) << 14));
          if (y <= 4) {
            if (x > 0 && b[sq - 1] < 0) out.push(sq | ((sq - 1) << 7) | ((b[sq - 1] + 8) << 14));
            if (x < 8 && b[sq + 1] < 0) out.push(sq | ((sq + 1) << 7) | ((b[sq + 1] + 8) << 14));
          }
        } else {
          if (y < 9 && b[sq + 9] > 0) out.push(sq | ((sq + 9) << 7) | ((b[sq + 9] + 8) << 14));
          if (y >= 5) {
            if (x > 0 && b[sq - 1] > 0) out.push(sq | ((sq - 1) << 7) | ((b[sq - 1] + 8) << 14));
            if (x < 8 && b[sq + 1] > 0) out.push(sq | ((sq + 1) << 7) | ((b[sq + 1] + 8) << 14));
          }
        }
        break;
      }
      case ADVISOR: {
        const yMin = side > 0 ? 7 : 0, yMax = side > 0 ? 9 : 2;
        for (let dx = -1; dx <= 1; dx += 2) {
          for (let dy = -1; dy <= 1; dy += 2) {
            const nx = x + dx, ny = y + dy;
            if (nx < 3 || nx > 5 || ny < yMin || ny > yMax) continue;
            const to = ny * 9 + nx;
            const q = b[to];
            if (q !== 0 && (q > 0 ? 1 : -1) !== side) out.push(sq | (to << 7) | ((q + 8) << 14));
          }
        }
        break;
      }
      case ELEPHANT: {
        const yMin = side > 0 ? 5 : 0, yMax = side > 0 ? 9 : 4;
        for (let dx = -2; dx <= 2; dx += 4) {
          for (let dy = -2; dy <= 2; dy += 4) {
            const nx = x + dx, ny = y + dy;
            if (nx < 0 || nx > 8 || ny < yMin || ny > yMax) continue;
            const q = b[ny * 9 + nx];
            if (q === 0 || (q > 0 ? 1 : -1) === side) continue;
            if (b[(y + dy / 2) * 9 + (x + dx / 2)] !== 0) continue;
            out.push(sq | ((ny * 9 + nx) << 7) | ((q + 8) << 14));
          }
        }
        break;
      }
      case HORSE: {
        for (let i = 0; i < 8; i++) {
          const h = HORSE_MOVES[i];
          const nx = x + h[0], ny = y + h[1];
          if (nx < 0 || nx > 8 || ny < 0 || ny > 9) continue;
          const q = b[ny * 9 + nx];
          if (q === 0 || (q > 0 ? 1 : -1) === side) continue;
          if (b[(y + h[3]) * 9 + (x + h[2])] !== 0) continue;
          out.push(sq | ((ny * 9 + nx) << 7) | ((q + 8) << 14));
        }
        break;
      }
      case ROOK: {
        for (let d = 0; d < 4; d++) {
          const dx = ROOK_D[d][0], dy = ROOK_D[d][1];
          let nx = x + dx, ny = y + dy;
          while (nx >= 0 && nx <= 8 && ny >= 0 && ny <= 9) {
            const to = ny * 9 + nx;
            const q = b[to];
            if (q !== 0) {
              if ((q > 0 ? 1 : -1) !== side) out.push(sq | (to << 7) | ((q + 8) << 14));
              break;
            }
            nx += dx; ny += dy;
          }
        }
        break;
      }
      case CANNON: {
        for (let d = 0; d < 4; d++) {
          const dx = ROOK_D[d][0], dy = ROOK_D[d][1];
          let nx = x + dx, ny = y + dy;
          let screen = false;
          while (nx >= 0 && nx <= 8 && ny >= 0 && ny <= 9) {
            const to = ny * 9 + nx;
            const q = b[to];
            if (!screen) {
              if (q !== 0) screen = true;
            } else if (q !== 0) {
              if ((q > 0 ? 1 : -1) !== side) out.push(sq | (to << 7) | ((q + 8) << 14));
              break;
            }
            nx += dx; ny += dy;
          }
        }
        break;
      }
      case KING: {
        const yMin = side > 0 ? 7 : 0, yMax = side > 0 ? 9 : 2;
        for (let d = 0; d < 4; d++) {
          const dx = ROOK_D[d][0], dy = ROOK_D[d][1];
          const nx = x + dx, ny = y + dy;
          if (nx < 3 || nx > 5 || ny < yMin || ny > yMax) continue;
          const to = ny * 9 + nx;
          const q = b[to];
          if (q !== 0 && (q > 0 ? 1 : -1) !== side) out.push(sq | (to << 7) | ((q + 8) << 14));
        }
        break;
      }
      default: break;
    }
  }
  return out;
}

export function genLegal(st, out) {
  const pseudo = [];
  genPseudo(st.b, st.turn, pseudo);
  const res = out || [];
  for (let i = 0; i < pseudo.length; i++) {
    const m = pseudo[i];
    const ph = make(st, m);
    if (!inCheck(st, -st.turn) && !facingKings(st)) res.push(m);
    unmake(st, m, ph);
  }
  return res;
}

export { nowFn };
