/**
 * 规则引擎测试（零依赖，node --test）
 * 覆盖契约 §2 硬指标：perft、棋子走法限制、中文记谱、FEN 往返、make/unmake 还原、detectDraw。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../src/rules/index.js';

/* ---------------- 工具 ---------------- */

const sq = (name) => R.squareFromName(name);

function perft(pos, depth) {
  const moves = R.generateMoves(pos);
  if (depth === 1) return moves.length;
  let nodes = 0;
  for (let i = 0; i < moves.length; i++) {
    const undo = R.makeMove(pos, moves[i]);
    nodes += perft(pos, depth - 1);
    R.unmakeMove(pos, undo);
  }
  return nodes;
}

function legalFrom(pos, fromName) {
  const from = sq(fromName);
  return R.generateMoves(pos).filter((m) => m.from === from);
}

function pseudoFrom(pos, fromName) {
  const from = sq(fromName);
  return R.generatePseudoMoves(pos).filter((m) => m.from === from);
}

function hasMove(list, from, to) {
  const f = typeof from === 'string' ? sq(from) : from;
  const t = typeof to === 'string' ? sq(to) : to;
  return list.some((m) => m.from === f && m.to === t);
}

function chinese(fen, from, to) {
  return R.moveToChinese(R.parseFen(fen), { from: sq(from), to: sq(to) });
}

/** 依次走子并记录 positionKey / 是否将军历史（checks[0]=false） */
function playRecorded(position, list) {
  const keys = [R.positionKey(position)];
  const checks = [false];
  for (const item of list) {
    const [fromName, toName] = item;
    const from = sq(fromName);
    const to = sq(toName);
    let move = R.generateMoves(position).find((m) => m.from === from && m.to === to);
    if (!move) move = R.generatePseudoMoves(position).find((m) => m.from === from && m.to === to);
    assert.ok(move, '测试走法不存在: ' + fromName + '->' + toName);
    R.makeMove(position, move);
    keys.push(R.positionKey(position));
    checks.push(R.isInCheck(position, position.turn));
  }
  return { keys, checks };
}

const TWO_ROOKS_FEN = '4k4/9/9/9/9/9/4R4/9/4R4/4K4 w - - 0 1';
const THREE_PAWNS_FEN = '4k4/9/9/9/9/9/4P4/4P4/4P4/4K4 w - - 0 1';
const TWO_BLACK_ROOKS_FEN = 'k8/4r4/9/9/9/9/4r4/9/9/4K4 b - - 0 1';
const TWO_HORSES_FEN = '4k4/9/9/9/9/9/4N4/9/4N4/4K4 w - - 0 1';

/* ---------------- 1. perft ---------------- */

test('perft(1)=44, perft(2)=1920, perft(3)=79666', () => {
  const pos = R.createPosition();
  assert.equal(perft(pos, 1), 44);
  assert.equal(perft(pos, 2), 1920);
  assert.equal(perft(pos, 3), 79666);
});

test('性能：起始局面 generateMoves 1000 次 < 1.5s', () => {
  const pos = R.createPosition();
  const start = performance.now();
  for (let i = 0; i < 1000; i++) R.generateMoves(pos);
  const cost = performance.now() - start;
  assert.ok(cost < 1500, '1000 次 generateMoves 用时 ' + cost.toFixed(1) + 'ms');
});

test('generateMoves / generatePseudoMoves 不修改传入局面', () => {
  const pos = R.createPosition();
  const fen = R.toFen(pos);
  const key = R.positionKey(pos);
  R.generateMoves(pos);
  R.generatePseudoMoves(pos, R.BLACK);
  R.generatePseudoMoves(pos, R.RED);
  assert.equal(R.toFen(pos), fen);
  assert.equal(R.positionKey(pos), key);
});

/* ---------------- 2. 棋子走法与限制 ---------------- */

test('起始局面各类棋子走法数', () => {
  const pos = R.createPosition();
  const moves = R.generateMoves(pos);
  assert.equal(moves.length, 44);
  assert.equal(legalFrom(pos, 'e9').length, 1); // 帅
  assert.equal(legalFrom(pos, 'd9').length + legalFrom(pos, 'f9').length, 2); // 仕
  assert.equal(legalFrom(pos, 'c9').length + legalFrom(pos, 'g9').length, 4); // 相
  assert.equal(legalFrom(pos, 'b9').length + legalFrom(pos, 'h9').length, 4); // 马
  assert.equal(legalFrom(pos, 'a9').length + legalFrom(pos, 'i9').length, 4); // 车
  assert.equal(legalFrom(pos, 'b7').length, 12); // 炮
  assert.equal(legalFrom(pos, 'h7').length, 12);
  let pawns = 0;
  for (const name of ['a6', 'c6', 'e6', 'g6', 'i6']) pawns += legalFrom(pos, name).length;
  assert.equal(pawns, 5);
});

test('马蹩腿', () => {
  const pos = R.parseFen('4k4/9/9/9/4P4/4N4/9/9/9/4K4 w - - 0 1');
  const horse = pseudoFrom(pos, 'e5');
  // 马腿上方的两个点被封
  assert.equal(hasMove(horse, 'e5', 'd3'), false);
  assert.equal(hasMove(horse, 'e5', 'f3'), false);
  // 向下的路线马腿为空，可以走
  assert.equal(hasMove(horse, 'e5', 'd7'), true);
  assert.equal(hasMove(horse, 'e5', 'f7'), true);
  // 左右两侧
  assert.equal(hasMove(horse, 'e5', 'c4'), true);
  assert.equal(hasMove(horse, 'e5', 'g6'), true);
});

test('塞象眼与象不过河', () => {
  const blocked = R.parseFen('4k4/9/9/9/9/9/9/4B4/3A5/4K4 w - - 0 1');
  const elephant = pseudoFrom(blocked, 'e7');
  assert.equal(hasMove(elephant, 'e7', 'c9'), false); // 象眼 (d8) 被仕占据
  assert.equal(hasMove(elephant, 'e7', 'g9'), true);
  assert.equal(hasMove(elephant, 'e7', 'c5'), true);
  assert.equal(hasMove(elephant, 'e7', 'g5'), true);

  const river = R.parseFen('4k4/9/9/9/9/2B6/9/9/9/3K5 w - - 0 1');
  const e2 = pseudoFrom(river, 'c5');
  assert.equal(hasMove(e2, 'c5', 'a3'), false); // 过河
  assert.equal(hasMove(e2, 'c5', 'e3'), false);
  assert.equal(hasMove(e2, 'c5', 'a7'), true);
  assert.equal(hasMove(e2, 'c5', 'e7'), true);
});

test('炮不吃子同车、隔一子翻山吃子', () => {
  const pos = R.parseFen('4k4/p8/9/r8/9/C8/9/9/9/3K5 w - - 0 1');
  const cannon = pseudoFrom(pos, 'a5');
  assert.equal(hasMove(cannon, 'a5', 'a4'), true); // 空位直走
  assert.equal(hasMove(cannon, 'a5', 'a1'), true); // 越过 a3 黑车吃 a1 黑卒
  assert.equal(hasMove(cannon, 'a5', 'a2'), false); // 不能越过炮架落在空位
  assert.equal(hasMove(cannon, 'a5', 'a3'), false); // 炮架本身不能吃（无第二子）
  assert.equal(hasMove(cannon, 'a5', 'a8'), true); // 向下空位

  // 起始局面：炮八可隔黑炮吃黑马（b0），但不能落在 b1
  const init = R.createPosition();
  const initCannon = pseudoFrom(init, 'b7');
  assert.equal(hasMove(initCannon, 'b7', 'b0'), true);
  assert.equal(hasMove(initCannon, 'b7', 'b1'), false);
});

test('九宫限制：帅/仕不能出宫', () => {
  const pos = R.parseFen('k8/9/9/9/9/9/9/9/9/3K5 w - - 0 1');
  const king = legalFrom(pos, 'd9');
  assert.deepEqual(king.map((m) => m.to).sort((a, b) => a - b), [sq('d8'), sq('e9')]);
  assert.equal(hasMove(king, 'd9', 'c9'), false); // 出宫

  const advisor = R.parseFen('k8/9/9/9/9/9/9/9/9/3AK4 w - - 0 1');
  const adv = pseudoFrom(advisor, 'd9');
  assert.deepEqual(adv.map((m) => m.to), [sq('e8')]);
});

test('兵/卒吃法＝走法：正前方可吃子，横向仅过河后可吃', () => {
  // 权威依据：中国象棋兵/卒"吃子方法与走法相同"，因此正前方有敌子可以吃；
  // 契约 perft(3)=79666 与 ChessProgramming Wiki Chinese Chess Perft Results 一致，
  // 若禁止向前吃子 perft(3) 会变成 79661（实测），故不能按"前方只能走空位"改规则。
  const beforeRiverCapture = R.parseFen('4k4/9/9/9/2p6/2P6/9/9/9/3K5 w - - 0 1');
  assert.equal(hasMove(R.generateMoves(beforeRiverCapture), 'c5', 'c4'), true);
  assert.equal(R.isLegalMove(beforeRiverCapture, { from: sq('c5'), to: sq('c4') }), true);

  const afterRiverCapture = R.parseFen('4k4/9/9/2p6/2P6/9/9/9/9/3K5 w - - 0 1');
  assert.equal(hasMove(R.generateMoves(afterRiverCapture), 'c4', 'c3'), true);

  // 过河后可横向吃子
  const sideCapture = R.parseFen('4k4/9/9/9/1rP6/9/9/9/9/3K5 w - - 0 1');
  assert.equal(hasMove(R.generateMoves(sideCapture), 'c4', 'b4'), true);
  assert.equal(hasMove(R.generateMoves(sideCapture), 'c4', 'd4'), true);

  // 未过河不能横走（吃子也不行）
  const beforeRiverSide = R.parseFen('4k4/9/9/9/9/1rP6/9/9/9/3K5 w - - 0 1');
  assert.equal(hasMove(R.generateMoves(beforeRiverSide), 'c5', 'b5'), false);
  assert.equal(hasMove(R.generateMoves(beforeRiverSide), 'c5', 'd5'), false);

  // 黑卒对称：未过河/过河向前吃红兵，过河横向吃红车
  const blackBefore = R.parseFen('4k4/9/9/9/2p6/2P6/9/9/9/3K5 b - - 0 1');
  assert.equal(hasMove(R.generateMoves(blackBefore), 'c4', 'c5'), true);

  const blackAfter = R.parseFen('4k4/9/9/9/9/2p6/2P6/9/9/3K5 b - - 0 1');
  assert.equal(hasMove(R.generateMoves(blackAfter), 'c5', 'c6'), true);

  const blackSide = R.parseFen('4k4/9/9/9/9/1Rp6/9/9/9/3K5 b - - 0 1');
  assert.equal(hasMove(R.generateMoves(blackSide), 'c5', 'b5'), true);

  // 兵在将/帅正前方一格即为将军（向前攻击的必然推论）
  const pawnCheck = R.parseFen('4k4/4P4/9/9/9/9/9/9/9/4K4 w - - 0 1');
  assert.equal(R.isSquareAttacked(pawnCheck, sq('e0'), R.RED), true);
  assert.equal(R.isInCheck(pawnCheck, R.BLACK), true);
});

test('兵/卒过河后才能横走', () => {
  const beforeRiver = R.parseFen('4k4/9/9/9/9/4P4/9/9/9/4K4 w - - 0 1');
  const p1 = pseudoFrom(beforeRiver, 'e5');
  assert.deepEqual(p1.map((m) => m.to), [sq('e4')]); // 只能向前

  const afterRiver = R.parseFen('3k5/9/9/9/4P4/9/9/9/9/4K4 w - - 0 1');
  const p2 = pseudoFrom(afterRiver, 'e4');
  assert.deepEqual(p2.map((m) => m.to).sort((a, b) => a - b), [sq('d4'), sq('e3'), sq('f4')].sort((a, b) => a - b));

  const blackPawn = R.parseFen('4k4/9/9/9/9/4p4/9/9/9/4K4 b - - 0 1');
  const bp = pseudoFrom(blackPawn, 'e5');
  assert.deepEqual(bp.map((m) => m.to).sort((a, b) => a - b), [sq('d5'), sq('e6'), sq('f5')].sort((a, b) => a - b));
});

test('将帅照面判定与飞将攻击', () => {
  const facing = R.parseFen('4k4/9/9/9/9/9/9/9/9/4K4 w - - 0 1');
  assert.equal(R.kingsFacing(facing), true);
  assert.equal(R.isSquareAttacked(facing, sq('e9'), R.BLACK), true);
  assert.equal(R.isSquareAttacked(facing, sq('e0'), R.RED), true);
  assert.equal(R.isInCheck(facing, R.RED), true);
  assert.equal(R.isInCheck(facing, R.BLACK), true);

  const blocked = R.parseFen('4k4/9/9/9/4R4/9/9/9/9/4K4 w - - 0 1');
  assert.equal(R.kingsFacing(blocked), false);
  assert.equal(R.isInCheck(blocked, R.RED), false);
});

test('不能走出将帅照面（含非帅子牵制）', () => {
  // 红车 e5 是双帅之间唯一的挡子
  const pos = R.parseFen('4k4/9/9/9/9/4R4/9/9/9/4K4 w - - 0 1');
  assert.equal(R.kingsFacing(pos), false);
  assert.equal(R.isLegalMove(pos, { from: sq('e5'), to: sq('d5') }), false);
  assert.equal(R.isLegalMove(pos, { from: sq('e5'), to: sq('e6') }), true);
  const legal = legalFrom(pos, 'e5');
  assert.equal(hasMove(legal, 'e5', 'd5'), false);
  assert.equal(hasMove(legal, 'e5', 'e6'), true);
});

test('送将非法；被将军时只能应将', () => {
  // 红车被黑车牵制在 e5，横向移动会让红帅被将
  const pinned = R.parseFen('4r3k/9/9/9/9/4R4/9/9/9/4K4 w - - 0 1');
  assert.equal(R.isLegalMove(pinned, { from: sq('e5'), to: sq('d5') }), false);
  assert.equal(R.isLegalMove(pinned, { from: sq('e5'), to: sq('e6') }), true);
  assert.equal(R.isLegalMove(pinned, { from: sq('e5'), to: sq('e0') }), true); // 吃将军子

  // 黑方被红车 a0 横线将军：所有合法着法都必须解将
  const checked = R.parseFen('R3k4/9/3r5/9/9/9/9/9/9/3K5 b - - 0 1');
  assert.equal(R.isInCheck(checked, R.BLACK), true);
  const replies = R.generateMoves(checked);
  assert.ok(replies.length > 0);
  for (const move of replies) {
    const undo = R.makeMove(checked, move);
    assert.equal(R.isInCheck(checked, R.BLACK), false, '着法 ' + JSON.stringify(move) + ' 没有解将');
    R.unmakeMove(checked, undo);
  }
  assert.equal(R.isLegalMove(checked, { from: sq('d2'), to: sq('d1') }), false); // 不解将
  assert.equal(R.isLegalMove(checked, { from: sq('d2'), to: sq('d0') }), true); // 挡将
});

test('合法着法不含"吃将"（伪合法可以有）', () => {
  const pos = R.parseFen('4k4/9/9/9/9/9/9/9/4R4/3K5 w - - 0 1');
  assert.equal(hasMove(R.generatePseudoMoves(pos), 'e8', 'e0'), true);
  assert.equal(hasMove(R.generateMoves(pos), 'e8', 'e0'), false);
  assert.equal(R.isLegalMove(pos, { from: sq('e8'), to: sq('e0') }), false);

  // 飞将（照面）局面：红车 a0 可吃 e0 黑将，但不得出现在合法着法里
  const facing = R.parseFen('R3k4/9/9/9/9/9/9/9/9/4K4 w - - 0 1');
  assert.equal(R.kingsFacing(facing), true);
  assert.equal(hasMove(R.generatePseudoMoves(facing), 'a0', 'e0'), true);
  assert.equal(hasMove(R.generateMoves(facing), 'a0', 'e0'), false);
  assert.equal(R.isLegalMove(facing, { from: sq('a0'), to: sq('e0') }), false);

  // 任意局面下合法着法都不会吃掉对方将/帅
  for (const fen of [R.INITIAL_FEN, '4k4/9/9/9/9/9/9/9/4R4/3K5 w - - 0 1', '4k4/9/9/9/9/9/9/9/9/4K4 w - - 0 1']) {
    const p = R.parseFen(fen);
    for (const m of R.generateMoves(p)) assert.notEqual(Math.abs(m.captured), R.PIECE.KING);
  }
});

test('将死与困毙（winner 为对方）', () => {
  const mate = R.parseFen('4k4/3P1P3/4R4/9/9/9/9/9/9/4K4 b - - 0 1');
  assert.deepEqual(R.getGameStatus(mate), { status: 'checkmate', winner: R.RED, check: true });

  const stalemate = R.parseFen('4k4/3P1P3/9/9/9/9/9/9/9/3K5 b - - 0 1');
  assert.deepEqual(R.getGameStatus(stalemate), { status: 'stalemate', winner: R.RED, check: false });

  const playing = R.createPosition();
  const st = R.getGameStatus(playing);
  assert.equal(st.status, 'playing');
  assert.equal(st.winner, null);
  assert.equal(st.check, false);
});

/* ---------------- 3. 中文记谱 ---------------- */

test('标准中文记谱：红方 12 例', () => {
  const fen = R.INITIAL_FEN;
  const cases = [
    ['h7', 'e7', '炮二平五'],
    ['b7', 'e7', '炮八平五'],
    ['h9', 'g7', '马二进三'],
    ['b9', 'c7', '马八进七'],
    ['i9', 'h9', '车一平二'],
    ['a9', 'b9', '车九平八'],
    ['c6', 'c5', '兵七进一'],
    ['g6', 'g5', '兵三进一'],
    ['e6', 'e5', '兵五进一'],
    ['g9', 'e7', '相三进五'],
    ['f9', 'e8', '仕四进五'],
    ['h7', 'h4', '炮二进三'],
  ];
  for (const [from, to, expect] of cases) {
    assert.equal(chinese(fen, from, to), expect, from + '->' + to);
  }
});

test('标准中文记谱：黑方 8 例', () => {
  const fen = R.INITIAL_FEN;
  const cases = [
    ['h2', 'e2', '炮8平5'],
    ['b2', 'e2', '炮2平5'],
    ['h0', 'g2', '马8进7'],
    ['b0', 'c2', '马2进3'],
    ['g3', 'g4', '卒7进1'],
    ['c3', 'c4', '卒3进1'],
    ['i0', 'h0', '车9平8'],
    ['a0', 'b0', '车1平2'],
  ];
  for (const [from, to, expect] of cases) {
    assert.equal(chinese(fen, from, to), expect, from + '->' + to);
  }
});

test('前后消歧：双车同线', () => {
  assert.equal(chinese(TWO_ROOKS_FEN, 'e6', 'e5'), '前车进一');
  assert.equal(chinese(TWO_ROOKS_FEN, 'e8', 'e9'), '后车退一');
  assert.equal(chinese(TWO_ROOKS_FEN, 'e6', 'd6'), '前车平六');
  assert.equal(chinese(TWO_ROOKS_FEN, 'e8', 'd8'), '后车平六');
});

test('前后消歧：三兵/双马/双士', () => {
  assert.equal(chinese(THREE_PAWNS_FEN, 'e6', 'e5'), '前兵进一');
  assert.equal(chinese(THREE_PAWNS_FEN, 'e7', 'e6'), '中兵进一');
  assert.equal(chinese(THREE_PAWNS_FEN, 'e8', 'e7'), '后兵进一');
  assert.equal(chinese(TWO_HORSES_FEN, 'e6', 'd4'), '前马进六');
  assert.equal(chinese(TWO_HORSES_FEN, 'e8', 'd6'), '后马进六');
  // 黑方：靠红方一侧为「前」，数字用阿拉伯数字
  assert.equal(chinese(TWO_BLACK_ROOKS_FEN, 'e6', 'e7'), '前车进1');
  assert.equal(chinese(TWO_BLACK_ROOKS_FEN, 'e1', 'e0'), '后车退1');
  const advisors = '4k4/9/9/9/9/9/9/3A5/9/3A1K3 w - - 0 1';
  assert.equal(chinese(advisors, 'd7', 'e8'), '前仕退五');
  assert.equal(chinese(advisors, 'd9', 'e8'), '后仕进五');
});

test('记谱辅助：pieceLabel / squareName', () => {
  assert.equal(R.pieceLabel(R.PIECE.KING), '帅');
  assert.equal(R.pieceLabel(-R.PIECE.KING), '将');
  assert.equal(R.pieceLabel(-R.PIECE.PAWN), '卒');
  assert.equal(R.pieceLabel(R.PIECE.HORSE), '马');
  assert.equal(R.pieceLabel(0), '');
  assert.equal(R.squareName(0), 'a0');
  assert.equal(R.squareName(89), 'i9');
  assert.equal(R.squareName(49), 'e5');
  assert.equal(R.squareFromName('e5'), 49);
  assert.equal(R.squareFromName('A0'), 0);
  assert.equal(R.squareFromName('z9'), -1);
  assert.equal(R.squareFromName(''), -1);
  assert.equal(R.squareName(90), '');
});

/* ---------------- 4. FEN / clone / make-unmake ---------------- */

test('FEN 往返一致', () => {
  const fens = [
    R.INITIAL_FEN,
    '4k4/3P1P3/4R4/9/9/9/9/9/9/4K4 b - - 0 1',
    'r1bakab1r/9/1cn4c1/p1p1p1p1p/9/9/P1P1P1P1P/1CN4C1/9/R1BAKAB1R w - - 12 8',
    '3k5/9/9/9/9/9/9/9/9/3K5 b - - 120 60',
  ];
  for (const fen of fens) {
    const pos = R.parseFen(fen);
    assert.equal(R.toFen(pos), fen);
    assert.equal(R.toFen(R.clonePosition(pos)), fen);
  }
  assert.equal(R.toFen(R.createPosition()), R.INITIAL_FEN);
});

test('非法 FEN 抛错', () => {
  const bad = [
    '',
    'rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR',
    'rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9 w - - 0 1',
    'rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABN w - - 0 1',
    'rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR x - - 0 1',
    'rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNRR w - - 0 1',
    'rnbakabnz/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w - - 0 1',
  ];
  for (const fen of bad) {
    assert.throws(() => R.parseFen(fen), Error, JSON.stringify(fen));
  }
});

test('clonePosition 深拷贝 / applyMove 不改原局面', () => {
  const pos = R.createPosition();
  const copy = R.clonePosition(pos);
  assert.equal(pos.board[0], -R.PIECE.ROOK); // y=0 是黑方底线
  assert.equal(R.toFen(copy), R.toFen(pos));
  copy.board[0] = 0;
  assert.equal(pos.board[0], -R.PIECE.ROOK);
  assert.notEqual(copy.board, pos.board);

  // 炮二进七：隔黑炮吃黑马
  const move = R.generateMoves(pos).find((m) => m.from === sq('h7') && m.to === sq('h0'));
  assert.ok(move);
  assert.equal(R.moveToChinese(pos, move), '炮二进七');
  const fenBefore = R.toFen(pos);
  const next = R.applyMove(pos, move);
  assert.equal(R.toFen(pos), fenBefore);
  assert.notEqual(R.toFen(next), fenBefore);
  assert.equal(R.pieceAt(next, sq('h0')), R.PIECE.CANNON);
  assert.equal(R.pieceAt(next, sq('h7')), 0);
  assert.equal(move.captured, -R.PIECE.HORSE);
});

test('makeMove / unmakeMove 精确还原（半回合与回合数）', () => {
  const pos = R.createPosition();
  const bomb = R.generateMoves(pos).find((m) => m.from === sq('h7') && m.to === sq('e7'));
  const undo = R.makeMove(pos, bomb);
  assert.equal(pos.halfmove, 1);
  assert.equal(pos.fullmove, 1);
  assert.equal(pos.turn, R.BLACK);
  R.unmakeMove(pos, undo);
  assert.equal(pos.halfmove, 0);
  assert.equal(pos.fullmove, 1);
  assert.equal(pos.turn, R.RED);
  assert.equal(R.toFen(pos), R.INITIAL_FEN);

  // 兵走 / 吃子 halfmove 归零
  const pawn = R.generateMoves(pos).find((m) => m.from === sq('c6') && m.to === sq('c5'));
  R.makeMove(pos, pawn);
  assert.equal(pos.halfmove, 0);
  assert.equal(pos.fullmove, 1);
  const reply = R.generateMoves(pos).find((m) => m.from === sq('g3') && m.to === sq('g4'));
  R.makeMove(pos, reply);
  assert.equal(pos.halfmove, 0);
  assert.equal(pos.fullmove, 2);
  assert.equal(pos.turn, R.RED);
});

test('随机 100 步 make/unmake 后 positionKey 与 FEN 完全还原', () => {
  const pos = R.createPosition();
  const fen0 = R.toFen(pos);
  const key0 = R.positionKey(pos);
  const board0 = Array.from(pos.board);

  let seed = 20241203;
  const rand = () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x7fffffff;
  };

  const stack = [];
  for (let i = 0; i < 100; i++) {
    const moves = R.generateMoves(pos);
    if (moves.length === 0) break;
    const move = moves[Math.floor(rand() * moves.length)];
    stack.push([move, R.makeMove(pos, move)]);
  }
  assert.equal(stack.length, 100);

  while (stack.length > 0) {
    const [move, undo] = stack.pop();
    R.unmakeMove(pos, undo);
    assert.equal(pos.turn, R.sideOf(move.piece) === R.RED ? R.RED : R.BLACK);
  }
  assert.equal(R.toFen(pos), fen0);
  assert.equal(R.positionKey(pos), key0);
  assert.deepEqual(Array.from(pos.board), board0);
});

test('positionKey 含行棋方', () => {
  const pos = R.createPosition();
  const keyRed = R.positionKey(pos);
  pos.turn = R.BLACK;
  assert.notEqual(R.positionKey(pos), keyRed);
});

/* ---------------- 5. detectDraw ---------------- */

test('detectDraw：三次重复判和', () => {
  const pos = R.parseFen('4k4/9/9/9/9/9/9/9/9/3K5 w - - 0 1');
  const cycle = [
    ['d9', 'd8'], ['e0', 'e1'], ['d8', 'd9'], ['e1', 'e0'],
    ['d9', 'd8'], ['e0', 'e1'], ['d8', 'd9'], ['e1', 'e0'],
  ];
  const { keys, checks } = playRecorded(pos, cycle);
  const result = R.detectDraw(pos, keys, checks);
  assert.deepEqual(result, { reason: 'repetition', winner: null });

  // 只重复两次还不判和
  const pos2 = R.parseFen('4k4/9/9/9/9/9/9/9/9/3K5 w - - 0 1');
  const half = playRecorded(pos2, cycle.slice(0, 4));
  assert.equal(R.detectDraw(pos2, half.keys, half.checks), null);
});

test('detectDraw：长将判负', () => {
  const pos = R.parseFen('4k4/9/3R5/9/9/9/9/9/9/5K3 w - - 0 1');
  const cycle = [
    ['d2', 'e2'], ['e0', 'd0'], ['e2', 'd2'], ['d0', 'e0'],
    ['d2', 'e2'], ['e0', 'd0'], ['e2', 'd2'], ['d0', 'e0'],
    ['d2', 'e2'], ['e0', 'd0'], ['e2', 'd2'], ['d0', 'e0'],
  ];
  const { keys, checks } = playRecorded(pos, cycle);
  const result = R.detectDraw(pos, keys, checks);
  assert.deepEqual(result, { reason: 'longcheck', winner: R.BLACK });
});

test('detectDraw：60 回合自然限着（move50）', () => {
  const pos = R.parseFen('4k4/9/9/9/9/9/9/9/9/3K5 w - - 120 60');
  assert.deepEqual(R.detectDraw(pos, [], []), { reason: 'move50', winner: null });
  const pos119 = R.parseFen('4k4/9/9/9/9/9/9/9/9/3K5 w - - 119 60');
  assert.equal(R.detectDraw(pos119, [], []), null);
});

/* ---------------- 6. 导出契约 ---------------- */

test('契约 §2 导出齐全', () => {
  const names = [
    'createPosition', 'parseFen', 'toFen', 'clonePosition', 'pieceAt', 'sideOf', 'sideSign',
    'opposite', 'generatePseudoMoves', 'generateMoves', 'isLegalMove', 'makeMove', 'unmakeMove',
    'applyMove', 'isInCheck', 'isSquareAttacked', 'findKing', 'kingsFacing', 'getGameStatus',
    'positionKey', 'detectDraw', 'moveToChinese', 'pieceLabel', 'squareName', 'squareFromName',
  ];
  for (const name of names) assert.equal(typeof R[name], 'function', name);
  assert.equal(R.RED, 'red');
  assert.equal(R.BLACK, 'black');
  assert.deepEqual(R.PIECE, { KING: 1, ADVISOR: 2, ELEPHANT: 3, HORSE: 4, ROOK: 5, CANNON: 6, PAWN: 7 });
  assert.equal(R.sideOf(1), R.RED);
  assert.equal(R.sideOf(-5), R.BLACK);
  assert.equal(R.sideOf(0), null);
  assert.equal(R.sideSign(R.RED), 1);
  assert.equal(R.sideSign(R.BLACK), -1);
  assert.equal(R.opposite(R.RED), R.BLACK);
  assert.equal(R.opposite(R.BLACK), R.RED);
  assert.equal(R.findKing(R.createPosition(), R.RED), sq('e9'));
  assert.equal(R.findKing(R.parseFen('9/9/9/9/9/9/9/9/9/9 w - - 0 1'), R.RED), -1);
});
