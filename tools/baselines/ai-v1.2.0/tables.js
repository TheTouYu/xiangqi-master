// src/ai/tables.js — 子力价值 + 相位表（红方视角，含子力值）。
// 分值为厘兵（centipawn）。黑方通过 MIRROR 镜像取表。
// 本模块只含纯数据（不依赖 core，避免循环 import）。
export const KING = 1, ADVISOR = 2, ELEPHANT = 3, HORSE = 4, ROOK = 5, CANNON = 6, PAWN = 7;

export const MIRROR = new Int8Array(90);
for (let y = 0; y < 10; y++) {
  for (let x = 0; x < 9; x++) MIRROR[y * 9 + x] = (9 - y) * 9 + (8 - x);
}

export const VALUE = new Int32Array(8);
VALUE[KING] = 10000;
VALUE[ADVISOR] = 200;
VALUE[ELEPHANT] = 200;
VALUE[HORSE] = 400;
VALUE[ROOK] = 900;
VALUE[CANNON] = 450;
VALUE[PAWN] = 100;

export const CROSSED_PAWN_BONUS = 45;

// 无坐标转换的生成工具：redSq(y,x) = y*9+x
function table(fn) {
  const t = new Int32Array(90);
  for (let y = 0; y < 10; y++) for (let x = 0; x < 9; x++) t[y * 9 + x] = fn(x, y);
  return t;
}
const centerDist = (x) => Math.abs(x - 4);

// 兵/卒：过河大幅增值，中路过河兵最强。
const PAWN_T = table((x, y) => {
  let v = 0;
  if (y === 5) v += 12;
  if (y === 4) v += CROSSED_PAWN_BONUS + 8;
  if (y === 3) v += CROSSED_PAWN_BONUS + 35;
  if (y === 2) v += CROSSED_PAWN_BONUS + 55;
  if (y === 1) v += CROSSED_PAWN_BONUS + 72;
  if (y === 0) v += CROSSED_PAWN_BONUS + 82;
  if (y <= 4) v += (4 - centerDist(x)) * 4;
  return v;
});

// 马：中心/河口活跃，边线贬值，底线略亏。
const HORSE_T = table((x, y) => {
  let v = 0;
  if (y === 9) v -= 8;
  if (y === 8) v += 6;
  if (y === 7) v += 18;
  if (y === 6) v += 26;
  if (y === 5) v += 24;
  if (y === 4) v += 16;
  if (y === 3) v += 8;
  if (y <= 2) v -= 4;
  v += (4 - centerDist(x)) * 6;
  if (x === 0 || x === 8) v -= 12;
  return v;
});

// 炮：中炮/巡河炮强，沉底与边炮略差。
const CANNON_T = table((x, y) => {
  let v = 0;
  if (y === 9) v += 0;
  if (y === 8) v += 10;
  if (y === 7) v += 14;
  if (y === 6) v += 12;
  if (y === 5) v += 8;
  if (y <= 4) v -= 6; // 炮深入敌境易被捉
  v += (4 - centerDist(x)) * 9;
  if (x === 0 || x === 8) v -= 10;
  return v;
});

// 车：高机动、中线与巡河活跃，底线略亏。
const ROOK_T = table((x, y) => {
  let v = 0;
  if (y === 9) v -= 6;
  if (y === 8) v += 2;
  if (y === 7) v += 8;
  if (y === 6) v += 14;
  if (y <= 5) v += 10;
  v += (4 - centerDist(x)) * 5;
  return v;
});

// 帅/将：待在底线九宫最安全，离开底线/中路减分。
const KING_T = table((x, y) => {
  let v = 0;
  if (y === 9) v += 0;
  if (y === 8) v -= 28;
  if (y === 7) v -= 55;
  if (x === 4) v += 10;
  else v += 4;
  return v;
});

const ADVISOR_T = table((x, y) => {
  if (y === 9 && x === 4) return 2;
  return 0;
});
const ELEPHANT_T = table((x, y) => {
  if (y === 9 && (x === 2 || x === 6)) return 2;
  if (y === 7 && (x === 0 || x === 4 || x === 8)) return 4;
  return 0;
});

// 红方综合表（子力 + 位置）
export const RED_T = new Array(8);
export const BLACK_T = new Array(8);
{
  const posTables = [];
  posTables[KING] = KING_T;
  posTables[ADVISOR] = ADVISOR_T;
  posTables[ELEPHANT] = ELEPHANT_T;
  posTables[HORSE] = HORSE_T;
  posTables[ROOK] = ROOK_T;
  posTables[CANNON] = CANNON_T;
  posTables[PAWN] = PAWN_T;
  for (let type = 1; type <= 7; type++) {
    const red = new Int32Array(90);
    const black = new Int32Array(90);
    for (let sq = 0; sq < 90; sq++) {
      red[sq] = VALUE[type] + posTables[type][sq];
      black[sq] = VALUE[type] + posTables[type][MIRROR[sq]];
    }
    RED_T[type] = red;
    BLACK_T[type] = black;
  }
}

// 相位总子力（除将帅），用于开局/中局/残局权重
export const INITIAL_NON_KING_MATERIAL = 2 * VALUE[ROOK] + 2 * VALUE[CANNON] + 2 * VALUE[HORSE]
  + 2 * VALUE[ADVISOR] + 2 * VALUE[ELEPHANT] + 5 * VALUE[PAWN];

export const PHASE_TABLE = [KING, ADVISOR, ELEPHANT, HORSE, ROOK, CANNON, PAWN];
