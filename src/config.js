// 全局布局与视图常量 —— 见 docs/CONTRACT.md §5（冻结）。
// 逻辑画布 360×640；棋盘 9×10 交叉点，格距 36。
export const VIEW = { width: 360, height: 640 };

export const BOARD = {
  x: 36, y: 104, cell: 36, cols: 9, rows: 10,
  width: 288, height: 324, pieceRadius: 15.5,
};

export const LAYOUT = {
  hud: { x: 12, y: 6, w: 336, h: 84 },
  board: { x: 22, y: 92, w: 316, h: 348 },
  info: { x: 12, y: 444, w: 336, h: 96 },
  actions: { x0: 19, y: 548, h: 36, w: 76, gap: 6 },
  footer: { y: 602, h: 26 },
};

export const LEVEL_UNLOCK_DEFAULT = 3;

/** v1.4 落子无悔：该阶及以上（4-10）不再提供悔棋；1-3 阶保留悔棋与「悔棋之约」。 */
export const NO_UNDO_FROM_LEVEL = 4;

export function squarePoint(sq) {
  return {
    x: BOARD.x + (sq % 9) * BOARD.cell,
    y: BOARD.y + Math.floor(sq / 9) * BOARD.cell,
  };
}

export function pointSquare(px, py) {
  const col = Math.round((px - BOARD.x) / BOARD.cell);
  const row = Math.round((py - BOARD.y) / BOARD.cell);
  if (col < 0 || col > 8 || row < 0 || row > 9) return null;
  const p = squarePoint(row * 9 + col);
  const tol = BOARD.cell * 0.46;
  if (Math.abs(px - p.x) > tol || Math.abs(py - p.y) > tol) return null;
  return row * 9 + col;
}

export function actionRect(index) {
  const a = LAYOUT.actions;
  return { x: a.x0 + index * (a.w + a.gap), y: a.y, w: a.w, h: a.h };
}

export function actionLabel(id) {
  return { undo: '悔棋', hint: '提示', resign: '认输', exit: '退出' }[id] || '';
}

export const ACTION_IDS = ['undo', 'hint', 'resign', 'exit'];

// v1.9.2（契约 §25，覆盖 §18.1/§24.2）：时间控制重做——总时间包干 + 每步上限 + 开局/保底。
//   main              每方总时间（秒）：5 / 15 / 30 分钟，照常扣除，用尽不判负。
//   moveLimit         常规每步上限（秒）：1 / 2 / 3 分钟，只防单步超长思考。
//   openingMoves      开局阶段步数（玩家自己的第 1..N 步）；
//   openingMoveLimit  开局每步上限（秒）：三档统一 30 秒；
//   floorLimit        总时间用尽后每步保底（秒）：30 秒，单步再超时才判负。
// 旧版 inc（每步 +3/+5/+10 加秒）与「总时间超时判负」已下线（玩家试玩反馈 F-20261206-01）。
// pointMult：v1.7-C 段位积分的胜利倍率（快棋升得快、长考打得细）。
export const TIME_CONTROLS = Object.freeze([
  { id: 'fast', name: '快棋', short: '快', main: 300, moveLimit: 60, openingMoves: 3, openingMoveLimit: 30, floorLimit: 30, pointMult: 1.3 },
  { id: 'standard', name: '标准', short: '标', main: 900, moveLimit: 120, openingMoves: 3, openingMoveLimit: 30, floorLimit: 30, pointMult: 1.0 },
  { id: 'long', name: '长考', short: '长', main: 1800, moveLimit: 180, openingMoves: 3, openingMoveLimit: 30, floorLimit: 30, pointMult: 0.75 },
]);
export const DEFAULT_TIME_CONTROL = 'standard';

export function timeControlById(id) {
  for (let i = 0; i < TIME_CONTROLS.length; i += 1) if (TIME_CONTROLS[i].id === id) return TIME_CONTROLS[i];
  for (let i = 0; i < TIME_CONTROLS.length; i += 1) if (TIME_CONTROLS[i].id === DEFAULT_TIME_CONTROL) return TIME_CONTROLS[i];
  return TIME_CONTROLS[0];
}

