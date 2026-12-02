/**
 * 弈境·中国象棋 —— 规则引擎
 * 唯一公开入口：外部只从 src/rules/index.js 导入。
 *
 * 棋盘模型（契约 §1）：
 *   - 90 格，sq = y * 9 + x；x 0..8 从左到右，y 0..9 从上到下；y=0 是黑方底线，y=9 是红方底线。
 *   - pos.board 为 Int8Array(90)，0=空；红方正、黑方负。
 *   - 棋子码：1=帅/将 2=仕/士 3=相/象 4=马 5=车 6=炮 7=兵/卒。
 *   - pos = { board, turn: 'red'|'black', halfmove, fullmove }。
 */

export const RED = 'red';
export const BLACK = 'black';

export const PIECE = Object.freeze({
  KING: 1,
  ADVISOR: 2,
  ELEPHANT: 3,
  HORSE: 4,
  ROOK: 5,
  CANNON: 6,
  PAWN: 7,
});

export const INITIAL_FEN =
  'rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w - - 0 1';

const RANKS = 10;
const FILES = 9;
const SIZE = 90;

const CN_NUM = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九'];
const FILE_LETTERS = 'abcdefghi';
const PIECE_CHARS = ['', 'K', 'A', 'B', 'N', 'R', 'C', 'P'];
const CHAR_TO_TYPE = { k: 1, a: 2, b: 3, n: 4, r: 5, c: 6, p: 7 };
const LABEL_RED = ['', '帅', '仕', '相', '马', '车', '炮', '兵'];
const LABEL_BLACK = ['', '将', '士', '象', '马', '车', '炮', '卒'];

const KING_STEPS = [[0, -1], [0, 1], [-1, 0], [1, 0]];
const ADVISOR_STEPS = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
const ELEPHANT_STEPS = [[-2, -2], [-2, 2], [2, -2], [2, 2]];
const ROOK_DIRS = [[0, -1], [0, 1], [-1, 0], [1, 0]];
const KNIGHT_OFFSETS = [
  [-2, -1], [-2, 1], [-1, -2], [-1, 2],
  [1, -2], [1, 2], [2, -1], [2, 1],
];

/* ------------------------------------------------------------------ */
/* 基础工具                                                            */
/* ------------------------------------------------------------------ */

function inBoard(x, y) {
  return x >= 0 && x < FILES && y >= 0 && y < RANKS;
}

function isRedSide(side) {
  return side === RED;
}

function sideToSign(side) {
  return side === RED ? 1 : -1;
}

export function sideSign(side) {
  return side === RED ? 1 : -1;
}

export function sideOf(piece) {
  if (!piece) return null;
  return piece > 0 ? RED : BLACK;
}

export function opposite(side) {
  return side === RED ? BLACK : RED;
}

function inPalace(side, x, y) {
  if (x < 3 || x > 5) return false;
  if (side === RED) return y >= 7 && y <= 9;
  return y >= 0 && y <= 2;
}

function pushMove(moves, b, from, to, piece) {
  const captured = b[to];
  if (captured !== 0) {
    // 不能吃己方子
    if ((captured > 0) === (piece > 0)) return;
    moves.push({ from, to, piece, captured });
  } else {
    moves.push({ from, to, piece, captured: 0 });
  }
}

/* ------------------------------------------------------------------ */
/* 局面创建 / FEN                                                       */
/* ------------------------------------------------------------------ */

function makePosition(board, turn, halfmove, fullmove) {
  return {
    board,
    turn: turn === RED ? RED : BLACK,
    halfmove: halfmove | 0,
    fullmove: fullmove | 0,
  };
}

export function parseFen(fen) {
  if (typeof fen !== 'string') throw new Error('parseFen: FEN 必须是字符串');
  const fields = fen.trim().split(/\s+/);
  if (fields.length < 2) throw new Error('parseFen: FEN 至少需要布局与行棋方两个字段');

  const rows = fields[0].split('/');
  if (rows.length !== RANKS) throw new Error('parseFen: 布局必须是 10 行');

  const board = new Int8Array(SIZE);
  for (let y = 0; y < RANKS; y++) {
    const row = rows[y];
    let x = 0;
    for (let i = 0; i < row.length; i++) {
      const ch = row[i];
      if (ch >= '1' && ch <= '9') {
        x += ch.charCodeAt(0) - 48;
      } else {
        const lower = ch.toLowerCase();
        const type = CHAR_TO_TYPE[lower];
        if (!type) throw new Error('parseFen: 非法棋子字符 ' + ch);
        if (x >= FILES) throw new Error('parseFen: 第 ' + y + ' 行超过 9 列');
        const code = ch === lower ? -type : type;
        board[y * 9 + x] = code;
        x++;
      }
    }
    if (x !== FILES) throw new Error('parseFen: 第 ' + y + ' 行不是 9 列');
  }

  const side = fields[1].toLowerCase();
  let turn;
  if (side === 'w' || side === 'r' || side === 'red') turn = RED;
  else if (side === 'b' || side === 'black') turn = BLACK;
  else throw new Error('parseFen: 非法行棋方 ' + fields[1]);

  let halfmove = 0;
  let fullmove = 1;
  if (fields.length > 4) {
    const h = parseInt(fields[4], 10);
    if (!Number.isNaN(h) && h >= 0) halfmove = h;
  }
  if (fields.length > 5) {
    const f = parseInt(fields[5], 10);
    if (!Number.isNaN(f) && f >= 1) fullmove = f;
  }

  return makePosition(board, turn, halfmove, fullmove);
}

export function createPosition() {
  return parseFen(INITIAL_FEN);
}

export function toFen(pos) {
  const b = pos.board;
  let out = '';
  for (let y = 0; y < RANKS; y++) {
    let empty = 0;
    for (let x = 0; x < FILES; x++) {
      const p = b[y * 9 + x];
      if (p === 0) {
        empty++;
        continue;
      }
      if (empty > 0) {
        out += empty;
        empty = 0;
      }
      const ch = PIECE_CHARS[p > 0 ? p : -p];
      out += p > 0 ? ch : ch.toLowerCase();
    }
    if (empty > 0) out += empty;
    if (y < RANKS - 1) out += '/';
  }
  out += pos.turn === RED ? ' w' : ' b';
  out += ' - - ' + (pos.halfmove | 0) + ' ' + (pos.fullmove | 0);
  return out;
}

export function clonePosition(pos) {
  return {
    board: new Int8Array(pos.board),
    turn: pos.turn === RED ? RED : BLACK,
    halfmove: pos.halfmove | 0,
    fullmove: pos.fullmove | 0,
  };
}

export function pieceAt(pos, sq) {
  if (!Number.isInteger(sq) || sq < 0 || sq >= SIZE) return 0;
  return pos.board[sq];
}

export function findKing(pos, side) {
  const target = side === RED ? 1 : -1;
  const b = pos.board;
  for (let sq = 0; sq < SIZE; sq++) {
    if (b[sq] === target) return sq;
  }
  return -1;
}

/* ------------------------------------------------------------------ */
/* 着法生成                                                            */
/* ------------------------------------------------------------------ */

export function generatePseudoMoves(pos, side = pos.turn) {
  const b = pos.board;
  const sign = side === RED ? 1 : -1;
  const royalSide = side === RED ? RED : BLACK;
  const moves = [];

  for (let sq = 0; sq < SIZE; sq++) {
    const piece = b[sq];
    if (piece === 0) continue;
    if ((piece > 0 ? RED : BLACK) !== royalSide) continue;

    const type = piece > 0 ? piece : -piece;
    const x = sq % 9;
    const y = (sq / 9) | 0;

    switch (type) {
      case PIECE.KING: {
        for (let i = 0; i < KING_STEPS.length; i++) {
          const nx = x + KING_STEPS[i][0];
          const ny = y + KING_STEPS[i][1];
          if (!inPalace(royalSide, nx, ny)) continue;
          pushMove(moves, b, sq, ny * 9 + nx, piece);
        }
        break;
      }
      case PIECE.ADVISOR: {
        for (let i = 0; i < ADVISOR_STEPS.length; i++) {
          const nx = x + ADVISOR_STEPS[i][0];
          const ny = y + ADVISOR_STEPS[i][1];
          if (!inPalace(royalSide, nx, ny)) continue;
          pushMove(moves, b, sq, ny * 9 + nx, piece);
        }
        break;
      }
      case PIECE.ELEPHANT: {
        for (let i = 0; i < ELEPHANT_STEPS.length; i++) {
          const nx = x + ELEPHANT_STEPS[i][0];
          const ny = y + ELEPHANT_STEPS[i][1];
          if (!inBoard(nx, ny)) continue;
          // 象不过河
          if (royalSide === RED ? ny < 5 : ny > 4) continue;
          // 塞象眼
          if (b[(y + (ny - y) / 2) * 9 + (x + (nx - x) / 2)] !== 0) continue;
          pushMove(moves, b, sq, ny * 9 + nx, piece);
        }
        break;
      }
      case PIECE.HORSE: {
        for (let i = 0; i < KNIGHT_OFFSETS.length; i++) {
          const dx = KNIGHT_OFFSETS[i][0];
          const dy = KNIGHT_OFFSETS[i][1];
          const nx = x + dx;
          const ny = y + dy;
          if (!inBoard(nx, ny)) continue;
          // 蹩马腿：只在"走两格"的方向上有一格马腿
          let legX = x;
          let legY = y;
          if (dx === 2 || dx === -2) legX = x + dx / 2;
          else legY = y + dy / 2;
          if (b[legY * 9 + legX] !== 0) continue;
          pushMove(moves, b, sq, ny * 9 + nx, piece);
        }
        break;
      }
      case PIECE.ROOK: {
        for (let d = 0; d < ROOK_DIRS.length; d++) {
          const dx = ROOK_DIRS[d][0];
          const dy = ROOK_DIRS[d][1];
          let nx = x + dx;
          let ny = y + dy;
          while (inBoard(nx, ny)) {
            const target = b[ny * 9 + nx];
            if (target === 0) {
              moves.push({ from: sq, to: ny * 9 + nx, piece, captured: 0 });
            } else {
              if ((target > 0) !== (piece > 0)) {
                moves.push({ from: sq, to: ny * 9 + nx, piece, captured: target });
              }
              break;
            }
            nx += dx;
            ny += dy;
          }
        }
        break;
      }
      case PIECE.CANNON: {
        for (let d = 0; d < ROOK_DIRS.length; d++) {
          const dx = ROOK_DIRS[d][0];
          const dy = ROOK_DIRS[d][1];
          let nx = x + dx;
          let ny = y + dy;
          // 炮不吃子时走法同车
          while (inBoard(nx, ny) && b[ny * 9 + nx] === 0) {
            moves.push({ from: sq, to: ny * 9 + nx, piece, captured: 0 });
            nx += dx;
            ny += dy;
          }
          // 越过一个炮架后吃子
          if (!inBoard(nx, ny)) continue;
          nx += dx;
          ny += dy;
          while (inBoard(nx, ny)) {
            const target = b[ny * 9 + nx];
            if (target !== 0) {
              if ((target > 0) !== (piece > 0)) {
                moves.push({ from: sq, to: ny * 9 + nx, piece, captured: target });
              }
              break;
            }
            nx += dx;
            ny += dy;
          }
        }
        break;
      }
      case PIECE.PAWN: {
        const forwardY = royalSide === RED ? y - 1 : y + 1;
        if (inBoard(x, forwardY)) pushMove(moves, b, sq, forwardY * 9 + x, piece);
        // 过河后可横走
        const crossed = royalSide === RED ? y <= 4 : y >= 5;
        if (crossed) {
          if (x > 0) pushMove(moves, b, sq, y * 9 + x - 1, piece);
          if (x < FILES - 1) pushMove(moves, b, sq, y * 9 + x + 1, piece);
        }
        break;
      }
      default:
        break;
    }
  }

  return moves;
}

/* ------------------------------------------------------------------ */
/* 攻击判定（快路径）                                                   */
/* ------------------------------------------------------------------ */

export function isSquareAttacked(pos, sq, bySide) {
  if (!Number.isInteger(sq) || sq < 0 || sq >= SIZE) return false;
  const sign = bySide === RED ? 1 : bySide === BLACK ? -1 : 0;
  if (sign === 0) return false;

  const b = pos.board;
  const x = sq % 9;
  const y = (sq / 9) | 0;

  // 兵/卒
  if (sign > 0) {
    // 红兵向上（y 减小）攻击：兵在 (x, y+1)
    if (y < RANKS - 1 && b[sq + 9] === PIECE.PAWN) return true;
    if (y <= 4) {
      if (x > 0 && b[sq - 1] === PIECE.PAWN) return true;
      if (x < FILES - 1 && b[sq + 1] === PIECE.PAWN) return true;
    }
  } else {
    // 黑卒向下（y 增大）攻击：卒在 (x, y-1)
    if (y > 0 && b[sq - 9] === -PIECE.PAWN) return true;
    if (y >= 5) {
      if (x > 0 && b[sq - 1] === -PIECE.PAWN) return true;
      if (x < FILES - 1 && b[sq + 1] === -PIECE.PAWN) return true;
    }
  }

  // 马
  const horse = sign * PIECE.HORSE;
  for (let i = 0; i < KNIGHT_OFFSETS.length; i++) {
    const kx = x + KNIGHT_OFFSETS[i][0];
    const ky = y + KNIGHT_OFFSETS[i][1];
    if (!inBoard(kx, ky)) continue;
    if (b[ky * 9 + kx] !== horse) continue;
    // 蹩马腿：腿在马与目标之间
    const ddx = -KNIGHT_OFFSETS[i][0];
    const ddy = -KNIGHT_OFFSETS[i][1];
    let legX;
    let legY;
    if (ddx === 2 || ddx === -2) {
      legX = kx + ddx / 2;
      legY = ky;
    } else {
      legX = kx;
      legY = ky + ddy / 2;
    }
    if (b[legY * 9 + legX] === 0) return true;
  }

  // 仕/士
  const advisor = sign * PIECE.ADVISOR;
  for (let i = 0; i < ADVISOR_STEPS.length; i++) {
    const ax = x + ADVISOR_STEPS[i][0];
    const ay = y + ADVISOR_STEPS[i][1];
    if (inBoard(ax, ay) && b[ay * 9 + ax] === advisor) return true;
  }

  // 相/象
  const elephant = sign * PIECE.ELEPHANT;
  for (let i = 0; i < ELEPHANT_STEPS.length; i++) {
    const ex = x + ELEPHANT_STEPS[i][0];
    const ey = y + ELEPHANT_STEPS[i][1];
    if (!inBoard(ex, ey)) continue;
    if (b[ey * 9 + ex] !== elephant) continue;
    const eyeX = x + ELEPHANT_STEPS[i][0] / 2;
    const eyeY = y + ELEPHANT_STEPS[i][1] / 2;
    if (b[eyeY * 9 + eyeX] === 0) return true;
  }

  // 帅/将贴身攻击（相邻一格）
  const king = sign * PIECE.KING;
  if (y > 0 && b[sq - 9] === king) return true;
  if (y < RANKS - 1 && b[sq + 9] === king) return true;
  if (x > 0 && b[sq - 1] === king) return true;
  if (x < FILES - 1 && b[sq + 1] === king) return true;

  // 车 / 炮 / 将帅照面（飞将）
  const rook = sign * PIECE.ROOK;
  const cannon = sign * PIECE.CANNON;
  for (let d = 0; d < ROOK_DIRS.length; d++) {
    const dx = ROOK_DIRS[d][0];
    const dy = ROOK_DIRS[d][1];
    let nx = x + dx;
    let ny = y + dy;
    let screenSeen = false;
    while (inBoard(nx, ny)) {
      const p = b[ny * 9 + nx];
      if (p !== 0) {
        if (!screenSeen) {
          if (p === rook) return true;
          // 飞将：同一纵线且中间无子，将帅互相攻击
          if (p === king && dx === 0) return true;
          screenSeen = true;
        } else {
          if (p === cannon) return true;
          break;
        }
      }
      nx += dx;
      ny += dy;
    }
  }

  return false;
}

export function isInCheck(pos, side = pos.turn) {
  const kingSq = findKing(pos, side);
  if (kingSq < 0) return false;
  return isSquareAttacked(pos, kingSq, opposite(side));
}

export function kingsFacing(pos) {
  const redKing = findKing(pos, RED);
  const blackKing = findKing(pos, BLACK);
  if (redKing < 0 || blackKing < 0) return false;
  const rx = redKing % 9;
  const bx = blackKing % 9;
  if (rx !== bx) return false;
  const ry = (redKing / 9) | 0;
  const by = (blackKing / 9) | 0;
  const lo = Math.min(ry, by) + 1;
  const hi = Math.max(ry, by);
  for (let y = lo; y < hi; y++) {
    if (pos.board[y * 9 + rx] !== 0) return false;
  }
  return true;
}

/* ------------------------------------------------------------------ */
/* 走子 / 悔子                                                          */
/* ------------------------------------------------------------------ */

export function makeMove(pos, move) {
  const b = pos.board;
  const from = move.from;
  const to = move.to;
  const piece = b[from];
  const captured = b[to];
  const undo = {
    from,
    to,
    piece,
    captured,
    turn: pos.turn,
    halfmove: pos.halfmove,
    fullmove: pos.fullmove,
  };

  b[from] = 0;
  b[to] = piece;

  const type = piece > 0 ? piece : -piece;
  if (captured !== 0 || type === PIECE.PAWN) pos.halfmove = 0;
  else pos.halfmove++;

  if (pos.turn === RED) pos.turn = BLACK;
  else {
    pos.turn = RED;
    pos.fullmove++;
  }
  return undo;
}

export function unmakeMove(pos, undo) {
  pos.board[undo.from] = undo.piece;
  pos.board[undo.to] = undo.captured;
  pos.turn = undo.turn;
  pos.halfmove = undo.halfmove;
  pos.fullmove = undo.fullmove;
}

export function applyMove(pos, move) {
  const next = clonePosition(pos);
  makeMove(next, move);
  return next;
}

export function generateMoves(pos) {
  const side = pos.turn;
  const enemy = opposite(side);
  const pseudo = generatePseudoMoves(pos, side);
  const kingSq = findKing(pos, side);
  const legal = [];
  for (let i = 0; i < pseudo.length; i++) {
    const move = pseudo[i];
    // 合法着法不含"吃将"（伪合法着法可以有，供攻击检测等内部使用）
    if (move.captured === PIECE.KING || move.captured === -PIECE.KING) continue;
    const undo = makeMove(pos, move);
    const checkedKing = move.piece === PIECE.KING || move.piece === -PIECE.KING ? move.to : kingSq;
    const ok = checkedKing < 0 || !isSquareAttacked(pos, checkedKing, enemy);
    unmakeMove(pos, undo);
    if (ok) legal.push(move);
  }
  return legal;
}

export function isLegalMove(pos, move) {
  if (!move || typeof move !== 'object') return false;
  const from = move.from;
  const to = move.to;
  if (!Number.isInteger(from) || !Number.isInteger(to)) return false;
  if (from < 0 || from >= SIZE || to < 0 || to >= SIZE || from === to) return false;
  const piece = pos.board[from];
  if (piece === 0) return false;
  if ((piece > 0 ? RED : BLACK) !== pos.turn) return false;
  const target = pos.board[to];
  if (target !== 0 && (target > 0 ? RED : BLACK) === pos.turn) return false;
  if (target === PIECE.KING || target === -PIECE.KING) return false; // 不吃将

  const pseudo = generatePseudoMoves(pos, pos.turn);
  let found = false;
  for (let i = 0; i < pseudo.length; i++) {
    if (pseudo[i].from === from && pseudo[i].to === to) {
      found = true;
      break;
    }
  }
  if (!found) return false;

  const side = pos.turn;
  const kingSq = findKing(pos, side);
  const undo = makeMove(pos, { from, to });
  const checkedKing = Math.abs(piece) === PIECE.KING ? to : kingSq;
  const ok = checkedKing < 0 || !isSquareAttacked(pos, checkedKing, opposite(side));
  unmakeMove(pos, undo);
  return ok;
}

/* ------------------------------------------------------------------ */
/* 局面状态                                                            */
/* ------------------------------------------------------------------ */

export function getGameStatus(pos) {
  const side = pos.turn;
  const check = isInCheck(pos, side);
  const moves = generateMoves(pos);
  if (moves.length === 0) {
    return {
      status: check ? 'checkmate' : 'stalemate',
      winner: opposite(side),
      check,
    };
  }
  return { status: 'playing', winner: null, check };
}

export function positionKey(pos) {
  const b = pos.board;
  let out = '';
  for (let sq = 0; sq < SIZE; sq++) {
    const p = b[sq];
    if (p === 0) out += '.';
    else if (p > 0) out += PIECE_CHARS[p];
    else out += PIECE_CHARS[-p].toLowerCase();
  }
  return out + (pos.turn === RED ? ' r' : ' b');
}

/* ------------------------------------------------------------------ */
/* 和棋 / 长将判定                                                      */
/* ------------------------------------------------------------------ */

export function detectDraw(pos, keys, checks) {
  let ks = Array.isArray(keys) ? keys : [];
  let cs = Array.isArray(checks) ? checks : [];
  const cur = positionKey(pos);

  if (ks.length === 0 || ks[ks.length - 1] !== cur) {
    // 容错：调用方没带上当前局面时补齐
    ks = ks.concat([cur]);
    cs = cs.concat([false]);
  }
  const last = ks.length - 1;

  // --- 三次重复 ---
  let occurrences = 0;
  for (let i = 0; i <= last; i++) if (ks[i] === cur) occurrences++;

  if (occurrences >= 3) {
    let prev = -1;
    for (let i = last - 1; i >= 0; i--) {
      if (ks[i] === cur) {
        prev = i;
        break;
      }
    }
    if (prev >= 0) {
      const lastMover = opposite(pos.turn);
      let redMoves = 0;
      let redChecks = 0;
      let blackMoves = 0;
      let blackChecks = 0;
      for (let i = prev + 1; i <= last; i++) {
        const mover = i % 2 === last % 2 ? lastMover : opposite(lastMover);
        const gaveCheck = cs[i] === true;
        if (mover === RED) {
          redMoves++;
          if (gaveCheck) redChecks++;
        } else {
          blackMoves++;
          if (gaveCheck) blackChecks++;
        }
      }
      const redAllCheck = redMoves > 0 && redChecks === redMoves;
      const blackAllCheck = blackMoves > 0 && blackChecks === blackMoves;
      if (redAllCheck && !blackAllCheck) return { reason: 'longcheck', winner: BLACK };
      if (blackAllCheck && !redAllCheck) return { reason: 'longcheck', winner: RED };
    }
    return { reason: 'repetition', winner: null };
  }

  // --- 六十回合自然限着 ---
  if ((pos.halfmove | 0) >= 120) return { reason: 'move50', winner: null };
  return null;
}

/* ------------------------------------------------------------------ */
/* 中文记谱                                                            */
/* ------------------------------------------------------------------ */

function numberFor(side, n) {
  if (n <= 0 || n > 9) return String(n);
  return side === RED ? CN_NUM[n] : String(n);
}

function fileNumber(side, x) {
  return side === RED ? 9 - x : x + 1;
}

function frontPrefix(index, count) {
  if (count <= 1) return '';
  if (index === 0) return '前';
  if (index === count - 1) return '后';
  if (count === 3) return '中';
  return CN_NUM[index + 1];
}

export function moveToChinese(pos, move) {
  if (!move || typeof move !== 'object') return '';
  const b = pos.board;
  const from = move.from;
  const to = move.to;
  if (!Number.isInteger(from) || !Number.isInteger(to)) return '';
  if (from < 0 || from >= SIZE || to < 0 || to >= SIZE) return '';
  let piece = b[from];
  if (piece === 0) piece = move.piece;
  if (!piece) return '';

  const side = piece > 0 ? RED : BLACK;
  const type = piece > 0 ? piece : -piece;
  const label = (piece > 0 ? LABEL_RED : LABEL_BLACK)[type];
  if (!label) return '';

  const fx = from % 9;
  const fy = (from / 9) | 0;
  const tx = to % 9;
  const ty = (to / 9) | 0;

  // 同线同类型棋子：前/后/中 消歧（车、炮、兵、马、相、仕）
  const sameFile = [];
  for (let y = 0; y < RANKS; y++) {
    if (b[y * 9 + fx] === piece) sameFile.push(y);
  }

  let prefix = '';
  let fromPart = '';
  if (sameFile.length > 1) {
    // 红方 y 越小越靠前（对方底线），黑方相反
    if (side === RED) sameFile.sort((a, c) => a - c);
    else sameFile.sort((a, c) => c - a);
    const index = sameFile.indexOf(fy);
    prefix = frontPrefix(index, sameFile.length);
  } else {
    fromPart = numberFor(side, fileNumber(side, fx));
  }

  let action;
  let targetPart;
  if (ty === fy) {
    action = '平';
    targetPart = numberFor(side, fileNumber(side, tx));
  } else {
    const forward = side === RED ? ty < fy : ty > fy;
    action = forward ? '进' : '退';
    if (type === PIECE.HORSE || type === PIECE.ELEPHANT || type === PIECE.ADVISOR) {
      // 斜行棋子记目标纵线
      targetPart = numberFor(side, fileNumber(side, tx));
    } else {
      // 直行棋子记步数
      targetPart = numberFor(side, Math.abs(ty - fy));
    }
  }

  return prefix + label + fromPart + action + targetPart;
}

export function pieceLabel(piece) {
  if (!piece) return '';
  const type = piece > 0 ? piece : -piece;
  const table = piece > 0 ? LABEL_RED : LABEL_BLACK;
  return table[type] || '';
}

/* ------------------------------------------------------------------ */
/* 坐标名                                                              */
/* ------------------------------------------------------------------ */

export function squareName(sq) {
  if (!Number.isInteger(sq) || sq < 0 || sq >= SIZE) return '';
  return FILE_LETTERS[sq % 9] + ((sq / 9) | 0);
}

export function squareFromName(name) {
  if (typeof name !== 'string') return -1;
  const s = name.trim().toLowerCase();
  if (s.length !== 2) return -1;
  const x = FILE_LETTERS.indexOf(s[0]);
  const y = s.charCodeAt(1) - 48;
  if (x < 0 || y < 0 || y >= RANKS) return -1;
  return y * 9 + x;
}
