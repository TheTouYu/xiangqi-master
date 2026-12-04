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
