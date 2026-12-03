// src/ai/eval.js — 中国象棋静态评估（厘兵，红方为正 / 对外为行棋方视角）。
// 子力+相位表由 core 的 state.psq 增量维护；本模块只算额外项：
// 马炮车机动性、兵型（过河兵/叠兵/联兵）、士象完整度与将帅安全、
// 车炮同线配合、开局马炮活跃度（相位加权）。
import { KING, ADVISOR, ELEPHANT, HORSE, ROOK, CANNON, PAWN } from './core.js';
import { RED_T, BLACK_T, VALUE, INITIAL_NON_KING_MATERIAL } from './tables.js';

const ROOK_D = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const HORSE_D = [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]];

const MOBILITY_W = 2;
const ROOK_CANNON_W = 14;
const CONNECTED_PAWN = 7;
const DOUBLED_PAWN = 10;

const RAYS = new Array(90);
{
  const DX = [1, -1, 0, 0];
  const DY = [0, 0, 1, -1];
  for (let sq = 0; sq < 90; sq++) {
    const x = sq % 9;
    const y = (sq / 9) | 0;
    const list = new Array(4);
    for (let d = 0; d < 4; d++) {
      const ray = [];
      let nx = x + DX[d];
      let ny = y + DY[d];
      while (nx >= 0 && nx <= 8 && ny >= 0 && ny <= 9) {
        ray.push(ny * 9 + nx);
        nx += DX[d];
        ny += DY[d];
      }
      list[d] = ray;
    }
    RAYS[sq] = list;
  }
}
const HORSE_STEPS = new Array(90);
{
  const HD = [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]];
  for (let sq = 0; sq < 90; sq++) {
    const x = sq % 9;
    const y = (sq / 9) | 0;
    const hs = [];
    for (let i = 0; i < 8; i++) {
      const dx = HD[i][0];
      const dy = HD[i][1];
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || nx > 8 || ny < 0 || ny > 9) continue;
      const lx = dx === 2 ? 1 : dx === -2 ? -1 : 0;
      const ly = dy === 2 ? 1 : dy === -2 ? -1 : 0;
      hs.push(ny * 9 + nx, (y + ly) * 9 + (x + lx));
    }
    HORSE_STEPS[sq] = hs;
  }
}

function rookMobility(b, sq) {
  const rays = RAYS[sq];
  let n = 0;
  for (let d = 0; d < 4; d++) {
    const ray = rays[d];
    for (let i = 0; i < ray.length; i++) {
      const q = b[ray[i]];
      n++;
      if (q !== 0) break;
    }
  }
  return n;
}

function cannonMobility(b, sq) {
  const rays = RAYS[sq];
  let n = 0;
  for (let d = 0; d < 4; d++) {
    const ray = rays[d];
    let screen = false;
    for (let i = 0; i < ray.length; i++) {
      const q = b[ray[i]];
      if (!screen) {
        if (q === 0) n++;
        else screen = true;
      } else if (q !== 0) {
        n++;
        break;
      }
    }
  }
  return n;
}

function horseMobility(b, sq, red) {
  const steps = HORSE_STEPS[sq];
  let n = 0;
  for (let i = 0; i < steps.length; i += 2) {
    const to = steps[i];
    if (b[steps[i + 1]] !== 0) continue;
    const q = b[to];
    if (q === 0 || (q > 0) !== red) n++;
  }
  return n;
}

function popcount(x) {
  let n = 0;
  while (x) { x &= x - 1; n++; }
  return n;
}

// v1.2：敌方车/炮/马与己方将帅的接近度（越近越危险）；pieces 为 (sq<<3)|type 编码
function kingPressure(kingSq, pieces) {
  if (kingSq < 0) return 0;
  const kx = kingSq % 9, ky = (kingSq / 9) | 0;
  let pen = 0;
  for (let i = 0; i < pieces.length; i++) {
    const code = pieces[i];
    const sq = code >> 3;
    const type = code & 7;
    const dx = Math.abs((sq % 9) - kx);
    const dy = Math.abs(((sq / 9) | 0) - ky);
    const d = dx > dy ? dx : dy;
    if (d <= 2) pen += type === ROOK ? 14 : type === CANNON ? 9 : 7;
    else if (d === 3) pen += type === ROOK ? 5 : 2;
  }
  return pen;
}

// 额外项（不含子力+相位表）
function extraTerms(b) {
  let score = 0;
  let redNonKing = 0, blackNonKing = 0;
  let redAdvisors = 0, blackAdvisors = 0;
  let redElephants = 0, blackElephants = 0;
  let redKingSq = -1, blackKingSq = -1;
  const redPawnFiles = new Int32Array(9);
  const blackPawnFiles = new Int32Array(9);
  let redRookFile = 0, blackRookFile = 0;
  let redCannonFile = 0, blackCannonFile = 0;
  let redDev = 0, blackDev = 0;
  const redAttackers = [], blackAttackers = [];

  for (let sq = 0; sq < 90; sq++) {
    const p = b[sq];
    if (p === 0) continue;
    const red = p > 0;
    const type = red ? p : -p;
    if (red) {
      redNonKing += VALUE[type];
      switch (type) {
        case KING: redKingSq = sq; break;
        case ADVISOR: redAdvisors++; break;
        case ELEPHANT: redElephants++; break;
        case PAWN: redPawnFiles[sq % 9]++; break;
        case ROOK:
          redRookFile |= 1 << (sq % 9);
          redAttackers.push((sq << 3) | ROOK);
          score += MOBILITY_W * rookMobility(b, sq);
          break;
        case CANNON:
          redCannonFile |= 1 << (sq % 9);
          redAttackers.push((sq << 3) | CANNON);
          score += MOBILITY_W * cannonMobility(b, sq);
          if (((sq / 9) | 0) < 9) redDev++;
          break;
        case HORSE:
          redAttackers.push((sq << 3) | HORSE);
          score += MOBILITY_W * horseMobility(b, sq, true);
          if (((sq / 9) | 0) < 9) redDev++;
          break;
        default: break;
      }
    } else {
      blackNonKing += VALUE[type];
      switch (type) {
        case KING: blackKingSq = sq; break;
        case ADVISOR: blackAdvisors++; break;
        case ELEPHANT: blackElephants++; break;
        case PAWN: blackPawnFiles[sq % 9]++; break;
        case ROOK:
          blackRookFile |= 1 << (sq % 9);
          blackAttackers.push((sq << 3) | ROOK);
          score -= MOBILITY_W * rookMobility(b, sq);
          break;
        case CANNON:
          blackCannonFile |= 1 << (sq % 9);
          blackAttackers.push((sq << 3) | CANNON);
          score -= MOBILITY_W * cannonMobility(b, sq);
          if (((sq / 9) | 0) > 0) blackDev++;
          break;
        case HORSE:
          blackAttackers.push((sq << 3) | HORSE);
          score -= MOBILITY_W * horseMobility(b, sq, false);
          if (((sq / 9) | 0) > 0) blackDev++;
          break;
        default: break;
      }
    }
  }

  for (let x = 0; x < 9; x++) {
    const r = redPawnFiles[x], k = blackPawnFiles[x];
    if (r > 1) score -= (r - 1) * DOUBLED_PAWN;
    if (k > 1) score += (k - 1) * DOUBLED_PAWN;
    if (x > 0) {
      if (r > 0 && redPawnFiles[x - 1] > 0) score += CONNECTED_PAWN;
      if (k > 0 && blackPawnFiles[x - 1] > 0) score -= CONNECTED_PAWN;
    }
  }
  score += ROOK_CANNON_W * popcount(redRookFile & redCannonFile);
  score -= ROOK_CANNON_W * popcount(blackRookFile & blackCannonFile);

  const phase = Math.min(1, (redNonKing + blackNonKing) / INITIAL_NON_KING_MATERIAL);
  if (phase > 0.55) score += Math.round((redDev - blackDev) * 9 * phase);

  // v1.2：开放线/半开放线上的车明显更值钱（配合车炮机动性，改善中局判断）
  for (let x = 0; x < 9; x++) {
    const anyPawn = redPawnFiles[x] + blackPawnFiles[x];
    if (anyPawn === 0) {
      if (redRookFile & (1 << x)) score += Math.round(18 * phase);
      if (blackRookFile & (1 << x)) score -= Math.round(18 * phase);
    } else {
      if (redRookFile & (1 << x) && redPawnFiles[x] === 0) score += Math.round(8 * phase);
      if (blackRookFile & (1 << x) && blackPawnFiles[x] === 0) score -= Math.round(8 * phase);
    }
  }

  // v1.2：将帅受攻压力（车/炮/马离将帅越近威胁越大），替代完整攻击扫描的廉价近似
  if (phase > 0.3) {
    score -= Math.round(kingPressure(redKingSq, blackAttackers) * phase);
    score += Math.round(kingPressure(blackKingSq, redAttackers) * phase);
  }

  const safetyW = Math.round(22 + 20 * phase);
  score -= (2 - redAdvisors) * safetyW;
  score -= (2 - redElephants) * safetyW;
  score += (2 - blackAdvisors) * safetyW;
  score += (2 - blackElephants) * safetyW;
  if (redKingSq >= 0) {
    const ky = (redKingSq / 9) | 0;
    if (ky < 9) score -= (9 - ky) * 18;
    if ((redKingSq % 9) === 4) score += 6;
  }
  if (blackKingSq >= 0) {
    const ky = (blackKingSq / 9) | 0;
    if (ky > 0) score += ky * 18;
    if ((blackKingSq % 9) === 4) score -= 6;
  }
  return score;
}

function baseFromBoard(b) {
  let s = 0;
  for (let sq = 0; sq < 90; sq++) {
    const p = b[sq];
    if (p === 0) continue;
    s += p > 0 ? RED_T[p][sq] : -BLACK_T[-p][sq];
  }
  return s;
}

/** 行棋方视角评估（搜索热路径：子力/相位表增量值 + 额外项） */
export function evalFromState(st) {
  return st.turn * (st.psq + extraTerms(st.b));
}

/** 公开评估：当前行棋方视角厘兵分 */
export function evaluatePosition(pos) {
  const sign = pos.turn === 'black' ? -1 : 1;
  return sign * (baseFromBoard(pos.board) + extraTerms(pos.board));
}
