// src/ai/coach.js — v1.4「军师点拨」：L10 分析 + 纯函数中文教学讲解（契约 §14.1）。
//
// 对外两个入口：
//   analyzeHint(pos, options?) -> {move, lesson, stats, analysis}
//     同步便捷入口（worker 'coach' 分支与 Node/无 Worker 兜底共用）：
//     1) L10（HINT_LEVEL_ID=10）findBestMove 取最佳着法（可选 topMoves 根着法）；
//     2) 用 searchPosition 做 0-2 步确定性浅层推演（forecast，depth>=4 / 每步 <=150ms）；
//     3) buildHintLesson 生成中文教学 lesson。
//     不修改 pos、不访问 DOM/存储；异常时返回 {move:null,lesson:null,stats:null,analysis:null}，不抛。
//   buildHintLesson(pos, analysis, opts?) -> Lesson
//     纯函数：同一 (pos, analysis, opts) 输出确定；reasons 只由真实局面事实推导（不编造）。
//     v1.5-B（契约 §16.1）：增量返回 steps 推演（第 1 步=最佳着法，第 2-3 步=forecast 依序；
//     逐步 applyMove 回放校验，非法/侧别不连续/记谱为空即截断，不编造）。
//
// 事实来源（契约 §14.1 允许的类别）：将军 / 吃子价值 / 将死 / 解围 / 护子 / 占线 / 活子；
// 另外用 L10 搜索本身给出的 depth / topMoves 作为「理」类兜底事实（真实数据，不臆测）。
// 阶段文案（v1.5-A，玩家反馈 §2.6）：与阶段相关的棋理按 lesson.phase 选词；
// phase=midgame/endgame 的 lesson 全文不得出现「开局」字样（opening 保留「开局」词）。
import * as rules from '../rules/index.js';
import { findBestMove } from './index.js';
import { HINT_LEVEL_ID } from './levels.js';
import { searchPosition } from './search.js';
import { VALUE } from './tables.js';

// 军师 lesson 冻结字段的枚举（契约 §14.1；测试与 UI 共用唯一来源）
export const HINT_TAGS = Object.freeze(['先手', '制中', '得子', '解围', '成杀', '稳势', '活子', '护子']);
export const HINT_ICONS = Object.freeze(['攻', '守', '变', '理']);
export const HINT_PHASES = Object.freeze(['opening', 'midgame', 'endgame']);

// tag 展示/裁剪优先级（成杀/得子最具体，稳势最兜底）
const TAG_ORDER = ['成杀', '得子', '解围', '护子', '先手', '制中', '活子', '稳势'];
const FORECAST_STEPS = 2;
// 确定性浅层推演：nodeLimit 固定 => 不随机器快慢漂移；exactRoot 保证根着法排序可信。
const FORECAST_CFG = Object.freeze({
  maxDepth: 4,
  minDepth: 1,
  timeMs: 150,
  nodeLimit: 27000,
  deterministic: true,
  exactRoot: true,
});
// 与 tables.js 初始子力一致（除将帅）：2*(车900+炮450+马400+仕200+相200)+5*兵100
const INITIAL_NON_KING_MATERIAL = 2 * (VALUE[5] + VALUE[6] + VALUE[4] + VALUE[2] + VALUE[3]) + 5 * VALUE[7];

/* ------------------------------------------------------------------ */
/* 小工具（全部防御式：军师点拨宁可降级也不抛）                          */
/* ------------------------------------------------------------------ */

function clip(text, max) {
  const arr = Array.from(String(text === null || text === undefined ? '' : text));
  return arr.length > max ? arr.slice(0, max).join('') : arr.join('');
}

function typeOf(piece) {
  return piece > 0 ? piece : -piece;
}

function valueOf(piece) {
  return VALUE[typeOf(piece)] || 0;
}

function labelOf(piece) {
  try {
    return rules.pieceLabel(piece) || '子';
  } catch (err) {
    return '子';
  }
}

function playerSideOf(pos) {
  return pos && pos.turn === 'black' ? 'black' : 'red';
}

function otherSide(side) {
  return side === 'black' ? 'red' : 'black';
}

function safeInCheck(pos, side) {
  try {
    return !!rules.isInCheck(pos, side);
  } catch (err) {
    return false;
  }
}

function safeStatus(pos) {
  try {
    return rules.getGameStatus(pos);
  } catch (err) {
    return null;
  }
}

function safeApply(pos, move) {
  try {
    return rules.applyMove(pos, move);
  } catch (err) {
    return null;
  }
}

function safeChinese(pos, move) {
  try {
    return rules.moveToChinese(pos, move) || '';
  } catch (err) {
    return '';
  }
}

function isLegalHintMove(pos, from, to) {
  try {
    return !!rules.isLegalMove(pos, { from, to });
  } catch (err) {
    return false;
  }
}

// 安全降级 lesson：字段齐全、类型合法，不抛（永不编造成续着）
function safeLesson() {
  return {
    from: null,
    to: null,
    notation: '',
    verdict: '静观其变，稳中求进',
    tags: ['稳势'],
    reasons: [
      { icon: '理', text: '局面变化复杂，先稳住阵脚' },
      { icon: '理', text: '多算一步，再定行止' },
    ],
    line: [],
    steps: [],
    tip: '局势不明时，先补好自己的棋形',
    phase: 'midgame',
    mate: null,
    score: 0,
  };
}

/* ------------------------------------------------------------------ */
/* 局面事实采集（占线 / 活子 / 护子 / 解围 …）                            */
/* ------------------------------------------------------------------ */

// 某方棋子中「正被对方攻击」的格子列表
function attackedOccupied(pos, bySide) {
  const out = [];
  const b = pos.board;
  const sign = bySide === 'red' ? 1 : -1;
  const enemy = otherSide(bySide);
  for (let sq = 0; sq < 90; sq++) {
    const p = b[sq];
    if (!p || (p > 0 ? 1 : -1) !== sign) continue;
    let hit = false;
    try {
      hit = !!rules.isSquareAttacked(pos, sq, enemy);
    } catch (err) {
      hit = false;
    }
    if (hit) out.push({ sq, piece: p });
  }
  return out;
}

// 该格是否被某方保护（"是否受攻击" 语义只看攻击方，不看占子）
function attackedBy(pos, sq, bySide) {
  try {
    return !!rules.isSquareAttacked(pos, sq, bySide);
  } catch (err) {
    return false;
  }
}

// 某方在 sq 上的棋子可走的合法着法数（用于「活子」判断；失败返回 -1）
function legalFromCount(pos, side, sq) {
  try {
    const copy = rules.clonePosition(pos);
    copy.turn = side;
    const moves = rules.generateMoves(copy);
    let n = 0;
    for (let i = 0; i < moves.length; i++) if (moves[i].from === sq) n++;
    return n;
  } catch (err) {
    return -1;
  }
}

// 阶段：优先 opts.ply；否则用 pos.fullmove/turn 推半回合数；再否则按剩余子力估算。
function phaseFromPly(ply) {
  if (ply < 12) return 'opening';
  if (ply < 40) return 'midgame';
  return 'endgame';
}

function computePhase(pos, opts) {
  const plyRaw = opts && opts.ply !== undefined && opts.ply !== null ? Number(opts.ply) : NaN;
  if (Number.isFinite(plyRaw) && plyRaw >= 0) return phaseFromPly(Math.floor(plyRaw));
  const fullmove = Number(pos.fullmove);
  if (Number.isFinite(fullmove) && fullmove > 1) {
    return phaseFromPly((Math.floor(fullmove) - 1) * 2 + (pos.turn === 'black' ? 1 : 0));
  }
  let material = 0;
  const b = pos.board;
  for (let sq = 0; sq < 90; sq++) {
    const p = b[sq];
    if (!p) continue;
    const t = typeOf(p);
    if (t === 1) continue; // 将帅不计
    material += VALUE[t] || 0;
  }
  const ratio = material / INITIAL_NON_KING_MATERIAL;
  if (ratio > 0.85) return 'opening';
  if (ratio < 0.45) return 'endgame';
  return 'midgame';
}

// 收集真实事实候选项（按「越具体越靠前」排序）；每条都可由局面/分析数据复核。
function collectFacts(ctx) {
  const {
    pos, after, player, opponent, from, to, movedPiece, movedType, captured,
    checkmate, stalemateWin, giveCheck, rootCheck, afterSelfCheck, mate, score, depth, analysis,
  } = ctx;
  const facts = [];
  const label = labelOf(movedPiece);

  // 1) 将死 / 困毙 / 杀棋距离（成杀）
  if (checkmate) facts.push({ icon: '攻', text: '将死对手，胜负已定', tags: ['成杀'] });
  else if (stalemateWin) facts.push({ icon: '攻', text: '困毙对手，胜负已定', tags: ['成杀'] });
  else if (mate !== null && mate > 0) facts.push({ icon: '攻', text: '已算到' + mate + '步杀，成杀在望', tags: ['成杀'] });
  else if (mate !== null && mate < -1) facts.push({ icon: '守', text: '对手有' + Math.abs(mate) + '步杀，先求化解', tags: ['解围'] });

  // 2) 吃子价值：安全吃子记「得子」；可能被吃回（兑子/弃子）时如实说「兑子」，不夸大
  if (captured) {
    const capturedValue = valueOf(captured);
    const movedValue = valueOf(movedPiece);
    const canBeEaten = attackedBy(after, to, opponent) && !attackedBy(after, to, player);
    const likelyTrade = canBeEaten && capturedValue <= movedValue + 120;
    if (likelyTrade) {
      facts.push({ icon: '攻', text: '吃对方' + labelOf(captured) + '，兑子抢先', tags: ['先手'] });
    } else if (capturedValue >= 400) {
      facts.push({ icon: '攻', text: '得对方' + labelOf(captured) + '，子力占优', tags: ['得子'] });
    } else {
      facts.push({ icon: '攻', text: '吃对方' + labelOf(captured) + '，先收实利', tags: ['得子'] });
    }
  }

  // 3) 解围：根局面（落子前）正被将军
  if (rootCheck) {
    facts.push({
      icon: '守',
      text: afterSelfCheck ? '先解将军，再图反击' : '解得将军，化险为夷',
      tags: ['解围'],
    });
  }

  // 4) 护子：落子前被对方攻击的己方子，落子后不再受攻
  const beforeHeld = attackedOccupied(pos, player);
  const afterHeld = attackedOccupied(after, player);
  const afterHeldSet = new Set(afterHeld.map((x) => x.sq));
  let freed = null;
  for (let i = 0; i < beforeHeld.length; i++) {
    const item = beforeHeld[i];
    if (typeOf(item.piece) === 1) continue; // 将帅受攻走进「解围」，不算护子
    const isMoved = item.sq === from;
    const destSq = isMoved ? to : item.sq;
    if (!isMoved && after.board[item.sq] !== item.piece) continue; // 该格子已变（非本手移动则跳过）
    if (afterHeldSet.has(destSq)) continue;
    if (!freed || valueOf(item.piece) > valueOf(freed.piece)) freed = { piece: item.piece, moved: isMoved };
  }
  if (freed) {
    const freedLabel = labelOf(freed.piece);
    facts.push({
      icon: '守',
      text: freed.moved ? freedLabel + '脱身，保存实力' : '护住被捉的' + freedLabel + '，化解威胁',
      tags: ['护子'],
    });
  } else {
    // 4b) 补防：落子后给「仍受攻、原本无保护」的己方子补上保护（同样是护子事实）
    let covered = null;
    for (let i = 0; i < afterHeld.length; i++) {
      const item = afterHeld[i];
      if (item.sq === to || item.sq === from) continue;
      if (typeOf(item.piece) === 1) continue;
      if (attackedBy(pos, item.sq, player)) continue; // 原本就有保护
      if (!attackedBy(after, item.sq, player)) continue; // 落子后仍无保护
      if (!covered || valueOf(item.piece) > valueOf(covered.piece)) covered = item;
    }
    if (covered) {
      facts.push({ icon: '守', text: '为受攻的' + labelOf(covered.piece) + '补上保护', tags: ['护子'] });
    }
  }

  // 5) 将军（非将死）：先手
  if (giveCheck && !checkmate) facts.push({ icon: '攻', text: '一将抢先，对手须应', tags: ['先手'] });

  // 6) 新威胁：落子后对方有子新进入我方攻击范围
  const beforeThreat = attackedOccupied(pos, opponent);
  const afterThreat = attackedOccupied(after, opponent);
  const beforeThreatSet = new Set(beforeThreat.map((x) => x.sq));
  let threat = null;
  for (let i = 0; i < afterThreat.length; i++) {
    const item = afterThreat[i];
    if (typeOf(item.piece) === 1) continue; // 将帅被攻击 = 将军（见上），不算可吃子威胁
    if (beforeThreatSet.has(item.sq)) continue;
    if (!threat || valueOf(item.piece) > valueOf(threat.piece)) threat = item;
  }
  if (threat) {
    const threatLabel = labelOf(threat.piece);
    const defended = attackedBy(after, threat.sq, opponent); // 对方能否保护它
    facts.push({
      icon: '攻',
      text: defended ? '威胁对方' + threatLabel + '，迫其应对' : '捉住对方无根' + threatLabel,
      tags: ['先手'],
    });
  }

  // 7) 占线 / 制中：车炮落点所在纵线与中路
  const toFile = to % 9;
  const toRank = (to / 9) | 0;
  let pawnsOnFile = 0;
  for (let y = 0; y < 10; y++) {
    const p = after.board[y * 9 + toFile];
    if (p && typeOf(p) === 7) pawnsOnFile++;
  }
  const isRook = movedType === 5;
  const isCannon = movedType === 6;
  const isHorse = movedType === 4;
  if (isRook && toFile === 4) {
    facts.push({ icon: '攻', text: '车镇中路，直窥将门', tags: ['制中'] });
  } else if (isCannon && toFile === 4) {
    facts.push({ icon: '攻', text: '炮镇中路，遥指中军', tags: ['制中'] });
  } else if (isRook && pawnsOnFile === 0) {
    facts.push({ icon: '变', text: '车占开放线，直窥将门', tags: ['活子'] });
  } else if (isRook && (toRank === 4 || toRank === 5)) {
    facts.push({ icon: '变', text: '车到河口，攻守两便', tags: ['活子'] });
  }

  // 8) 活子：机动性提升 / 兵过河 / 马跃中路
  const beforeMob = legalFromCount(pos, player, from);
  const afterMob = legalFromCount(after, player, to);
  if (beforeMob >= 0 && afterMob > beforeMob) {
    facts.push({ icon: '变', text: label + '出路更宽，出子争先', tags: ['活子'] });
  }
  if (movedType === 7) {
    const fromRank = (from / 9) | 0;
    const crossedAfter = player === 'red' ? toRank <= 4 : toRank >= 5;
    const crossedBefore = player === 'red' ? fromRank <= 4 : fromRank >= 5;
    if (crossedAfter && !crossedBefore) {
      facts.push({ icon: '变', text: '兵过河，攻势有据', tags: ['活子'] });
    }
  }
  if (isHorse) {
    const tx = to % 9;
    if (tx >= 3 && tx <= 5 && toRank >= 3 && toRank <= 6) {
      facts.push({ icon: '变', text: '马跃河头，四通八达', tags: ['活子'] });
    }
  }

  // 9) 「理」类兜底（真实分析数据；只有具体事实不足 2 条时才补，避免冲淡讲解）
  if (facts.length < 2) {
    if (analysis && Array.isArray(analysis.topMoves) && analysis.topMoves.length >= 2) {
      facts.push({ icon: '理', text: '多路强手中，此手排第一', tags: ['稳势'] });
    }
    if (facts.length < 2 && depth >= 1) {
      facts.push({ icon: '理', text: '引擎推演' + depth + '层，此手最稳', tags: ['稳势'] });
    }
    if (facts.length < 2) {
      facts.push({
        icon: '理',
        text: score >= 0 ? '评估不落下风，此手求稳' : '评估暂处下风，先求稳',
        tags: ['稳势'],
      });
    }
  }
  return facts;
}

/* ------------------------------------------------------------------ */
/* 文案生成                                                            */
/* ------------------------------------------------------------------ */

function makeVerdict(ctx) {
  const { mate, checkmate, stalemateWin, tags, score } = ctx;
  const has = (t) => tags.indexOf(t) >= 0;
  if (checkmate || stalemateWin) return '锁定胜局，胜负已定';
  if (mate !== null && mate > 0) return clip('已算到' + mate + '步杀，成杀在望', 16);
  if (mate !== null && mate < 0) return '对手有杀，先求化解';
  if (has('得子')) return score >= 200 ? '得子占优，稳住胜势' : '得子取利，先稳阵脚';
  if (has('解围')) return '解围成功，稳住阵脚';
  if (has('制中') && has('先手')) return '抢占中路，先手在握';
  if (has('先手')) return '抢得先手，主动在握';
  if (has('护子')) return '护住要子，蓄势待发';
  if (has('活子')) return '出子抢先，步步为营';
  if (score >= 250) return '优势在握，稳中求进';
  if (score >= 80) return '稍占上风，保持主动';
  if (score <= -250) return '局面吃紧，先稳后攻';
  if (score <= -80) return '暂处下风，稳守待机';
  return '局势均势，稳中求变';
}

// 阶段相关棋理：同一事实在不同阶段的侧重点不同（v1.5-A，玩家反馈 §2.6）。
// 只有「活子」的棋理天然带阶段词，按 opening/midgame/endgame 三套选词；
// phase 未知（异常降级/脏数据）时用中性措辞，绝不硬编码阶段词。
const PHASE_TIPS = Object.freeze({
  活子: Object.freeze({
    opening: '开局多出子，路宽棋自活',
    midgame: '中局要道争锋，子力活用',
    endgame: '残局子少，先算将门马步',
  }),
});
const NEUTRAL_TIPS = Object.freeze({
  活子: '出子要活，路宽棋自活',
});

function isHintPhase(phase) {
  return phase === 'opening' || phase === 'midgame' || phase === 'endgame';
}

// 取阶段选词；phase 未知返回空串（由调用方回退中性文案）。
function phaseTip(key, phase) {
  const byPhase = PHASE_TIPS[key];
  if (!byPhase || !isHintPhase(phase)) return '';
  return byPhase[phase] || '';
}

function makeTip(tags, phase) {
  const has = (t) => tags.indexOf(t) >= 0;
  if (has('成杀')) return '杀法要算到对手所有应手';
  if (has('得子')) return '吃子之前，先算对手反捉';
  if (has('解围')) return '被将军时，先解将再谋反击';
  if (has('护子')) return '要子被捉，先救再图进取';
  if (has('先手')) return '落子要带先手，让对手应你';
  if (has('制中')) return '车炮占要道，威力才发挥';
  if (has('活子')) return phaseTip('活子', phase) || NEUTRAL_TIPS['活子'];
  return '每走一步，先算对手最强一手';
}

/* ------------------------------------------------------------------ */
/* 预计变化（line）：从真实 forecast 回放着法，记谱按走子前的局面生成      */
/* ------------------------------------------------------------------ */

function buildLine(pos, best, analysis, player) {
  const line = [];
  const forecast = analysis && Array.isArray(analysis.forecast) ? analysis.forecast : [];
  const steps = [{ from: best.from, to: best.to, side: player }].concat(forecast);
  let cur = pos;
  for (let i = 0; i < steps.length && line.length < 4; i++) {
    const step = steps[i];
    if (!step || !Number.isInteger(step.from) || !Number.isInteger(step.to)) break;
    if (i > 0 && step.side && step.side !== cur.turn) break; // 侧别不连续：丢弃后续，不编造
    let notation = '';
    try {
      notation = rules.moveToChinese(cur, { from: step.from, to: step.to }) || '';
    } catch (err) {
      notation = '';
    }
    if (!notation) break;
    line.push({ side: cur.turn, notation });
    cur = safeApply(cur, { from: step.from, to: step.to });
    if (!cur) break;
  }
  return line;
}

/* ------------------------------------------------------------------ */
/* 双方推演（steps）：v1.5-B 增量字段，契约 §16.1                        */
/* ------------------------------------------------------------------ */

// 被吃子的中文名：没吃子返回 null；吃子用 rules.pieceLabel（与契约一致）。
function capturedLabelOf(piece) {
  if (!piece) return null;
  try {
    return rules.pieceLabel(piece) || null;
  } catch (err) {
    return null;
  }
}

// 第 1 步 = analysis.best；第 2-3 步 = analysis.forecast 依序（最多 2 步）。
// 每步在真实局面上用 applyMove 回放校验：非法 / 侧别不连续 / 记谱为空 => 截断，不编造后续。
function buildSteps(pos, analysis) {
  const steps = [];
  const best = analysis && analysis.best ? analysis.best : null;
  if (!best) return steps;
  const forecast = analysis && Array.isArray(analysis.forecast) ? analysis.forecast : [];
  const candidates = [{ from: best.from, to: best.to }].concat(forecast.slice(0, 2));
  let cur = pos;
  for (let i = 0; i < candidates.length && steps.length < 3; i++) {
    const cand = candidates[i];
    if (!cur || !cand) break;
    const from = cand.from;
    const to = cand.to;
    if (!Number.isInteger(from) || !Number.isInteger(to)) break;
    if (from < 0 || from > 89 || to < 0 || to > 89 || from === to) break;
    if (i > 0 && cand.side && cand.side !== cur.turn) break; // 侧别不连续：不硬接
    if (!cur.board[from]) break;
    if (!isLegalHintMove(cur, from, to)) break;
    const notation = safeChinese(cur, { from, to });
    if (!notation) break;
    const captured = cur.board[to];
    const after = safeApply(cur, { from, to });
    if (!after) break;
    const mover = cur.turn === 'black' ? 'black' : 'red';
    const status = safeStatus(after);
    // check = 走子后新的行棋方（对方）被将军；mate = 对方被将死/困毙且走子方胜。
    const check = status ? !!status.check : safeInCheck(after, after.turn);
    const mate = !!(status && (status.status === 'checkmate' || status.status === 'stalemate')
      && status.winner === mover);
    steps.push({
      side: mover,
      from,
      to,
      notation,
      captured: captured ? captured : null,
      capturedLabel: capturedLabelOf(captured),
      check,
      mate,
    });
    cur = after;
  }
  return steps;
}

/* ------------------------------------------------------------------ */
/* 对外：纯函数 buildHintLesson                                       */
/* ------------------------------------------------------------------ */

/**
 * 生成军师点拨 lesson（契约 §14.1 冻结字段；异常降级 safeLesson，不抛）。
 * @param {object} pos 玩家（红）待走的契约局面（不修改）
 * @param {object} analysis worker 分析输出 {best,topMoves,forecast,depth,nodes,timeMs,inCheck}
 * @param {{ply?:number}} [opts]
 * @returns {{from:number|null,to:number|null,notation:string,verdict:string,tags:string[],
 *   reasons:Array<{icon:string,text:string}>,line:Array<{side:string,notation:string}>,
 *   steps:Array<{side:string,from:number,to:number,notation:string,captured:number|null,
 *   capturedLabel:string|null,check:boolean,mate:boolean}>,
 *   tip:string,phase:string,mate:number|null,score:number}}
 */
export function buildHintLesson(pos, analysis, opts) {
  try {
    if (!pos || !pos.board || !analysis || typeof analysis !== 'object') return safeLesson();
    const bestRaw = analysis.best;
    if (!bestRaw || typeof bestRaw !== 'object') return safeLesson();
    const from = bestRaw.from;
    const to = bestRaw.to;
    if (!Number.isInteger(from) || !Number.isInteger(to)) return safeLesson();
    if (from < 0 || from > 89 || to < 0 || to > 89 || from === to) return safeLesson();
    if (!pos.board[from]) return safeLesson();
    if (!isLegalHintMove(pos, from, to)) return safeLesson();

    const player = playerSideOf(pos);
    const opponent = otherSide(player);
    const movedPiece = pos.board[from];
    const movedType = typeOf(movedPiece);
    const captured = pos.board[to];
    const after = safeApply(pos, { from, to });
    if (!after) return safeLesson();

    const status = safeStatus(after);
    const rootCheck = safeInCheck(pos, player);
    const giveCheck = !!(status && status.check);
    const checkmate = !!(status && status.status === 'checkmate' && status.winner === player);
    const stalemateWin = !!(status && status.status === 'stalemate' && status.winner === player);
    const afterSelfCheck = safeInCheck(after, player);

    let mate = null;
    if (bestRaw.mate !== null && bestRaw.mate !== undefined) {
      const m = Number(bestRaw.mate);
      if (Number.isFinite(m)) mate = m;
    }
    if (mate === null && (checkmate || stalemateWin)) mate = 1;

    let score = 0;
    if (bestRaw.score !== null && bestRaw.score !== undefined) {
      const s = Number(bestRaw.score);
      if (Number.isFinite(s)) score = s;
    }
    const depthRaw = Number(analysis.depth);
    const depth = Number.isFinite(depthRaw) ? Math.max(0, Math.floor(depthRaw)) : 0;
    const phase = computePhase(pos, opts);

    const facts = collectFacts({
      pos, after, player, opponent, from, to, movedPiece, movedType, captured,
      checkmate, stalemateWin, giveCheck, rootCheck, afterSelfCheck, mate, score, depth, analysis,
    });

    // reasons：按事实优先级取前 3 条（每条 <=22 字）；去重；至少 2 条。
    const reasons = [];
    const seen = new Set();
    for (let i = 0; i < facts.length && reasons.length < 3; i++) {
      const fact = facts[i];
      if (!fact) continue;
      const icon = fact.icon;
      if (icon !== '攻' && icon !== '守' && icon !== '变' && icon !== '理') continue;
      const text = clip(fact.text, 22);
      if (!text || seen.has(text)) continue;
      seen.add(text);
      reasons.push({ icon, text });
    }
    if (reasons.length < 2) {
      const fallbacks = [
        { icon: '理', text: '这手经引擎推演，局势最稳' },
        { icon: '理', text: '先稳阵脚，再图进取' },
      ];
      for (let i = 0; i < fallbacks.length && reasons.length < 2; i++) {
        if (!seen.has(fallbacks[i].text)) {
          seen.add(fallbacks[i].text);
          reasons.push(fallbacks[i]);
        }
      }
    }

    // tags：从具体事实里取 1-3 个（稳势只在没有任何具体标签时兜底）
    const tagSet = new Set();
    for (let i = 0; i < facts.length; i++) {
      const tags = facts[i] && facts[i].tags;
      if (!Array.isArray(tags)) continue;
      for (let k = 0; k < tags.length; k++) if (HINT_TAGS.indexOf(tags[k]) >= 0) tagSet.add(tags[k]);
    }
    let tags = TAG_ORDER.filter((t) => tagSet.has(t) && t !== '稳势').slice(0, 3);
    if (tags.length === 0) tags = tagSet.has('稳势') ? ['稳势'] : ['稳势'];

    const notation = safeChinese(pos, { from, to });
    const verdict = clip(makeVerdict({ mate, checkmate, stalemateWin, tags, score }), 16);
    const tip = clip(makeTip(tags, phase), 24);
    const line = buildLine(pos, { from, to }, analysis, player);
    const steps = buildSteps(pos, analysis);

    return {
      from,
      to,
      notation,
      verdict,
      tags,
      reasons,
      line,
      steps,
      tip,
      phase,
      mate,
      score,
    };
  } catch (err) {
    return safeLesson();
  }
}

/* ------------------------------------------------------------------ */
/* 对外：同步便捷入口 analyzeHint（worker 'coach' + ai-controller 兜底）  */
/* ------------------------------------------------------------------ */

/**
 * 用 L10 棋力分析一手并生成教学 lesson（同步；不修改 pos；异常不抛）。
 * @param {object} pos 契约局面（玩家待走）
 * @param {{keys?:string[], ply?:number}} [options]
 * @returns {{move:{from:number,to:number}|null, lesson:object|null,
 *   stats:{score:number,depth:number,nodes:number,timeMs:number,mate:number|null}|null,
 *   analysis:{best:object|null,topMoves:Array,forecast:Array,depth:number,nodes:number,timeMs:number,inCheck:boolean}|null}}
 */
export function analyzeHint(pos, options) {
  try {
    if (!pos || !pos.board) return { move: null, lesson: null, stats: null, analysis: null };
    const opts = options && typeof options === 'object' ? options : {};
    const keys = Array.isArray(opts.keys) ? opts.keys.filter((k) => typeof k === 'string' && k.length > 0) : [];
    const work = rules.clonePosition(pos);
    const player = playerSideOf(work);
    const inCheck = safeInCheck(work, player);

    // 1) L10 最佳着法（不改变对局强度；topMoves 只追加返回字段）
    const result = findBestMove(work, HINT_LEVEL_ID, { keys, topMoves: 3 });
    const stats = {
      score: Number.isFinite(Number(result && result.score)) ? Math.round(Number(result.score)) : 0,
      depth: Number.isFinite(Number(result && result.depth)) ? Math.max(0, Math.floor(Number(result.depth))) : 0,
      nodes: Number.isFinite(Number(result && result.nodes)) ? Math.max(0, Math.floor(Number(result.nodes))) : 0,
      timeMs: Number.isFinite(Number(result && result.timeMs)) ? Number(Number(result.timeMs).toFixed(2)) : 0,
      mate: result && result.mate !== undefined ? result.mate : null,
    };
    if (!result || !result.move) {
      return {
        move: null,
        lesson: null,
        stats,
        analysis: {
          best: null,
          topMoves: [],
          forecast: [],
          depth: stats.depth,
          nodes: stats.nodes,
          timeMs: stats.timeMs,
          inCheck,
        },
      };
    }

    const best = {
      from: result.move.from,
      to: result.move.to,
      score: stats.score,
      mate: stats.mate === null || stats.mate === undefined ? null : Number(stats.mate),
    };
    const topMoves = Array.isArray(result.topMoves)
      ? result.topMoves
        .filter((m) => m && Number.isInteger(m.from) && Number.isInteger(m.to))
        .slice(0, 3)
        .map((m) => ({ from: m.from, to: m.to, score: Number.isFinite(Number(m.score)) ? Math.round(Number(m.score)) : 0 }))
      : [];

    // 2) 0-2 步确定性浅层推演
    const forecast = buildForecast(work, best, player);

    const analysis = {
      best,
      topMoves,
      forecast,
      depth: stats.depth,
      nodes: stats.nodes,
      timeMs: stats.timeMs,
      inCheck,
    };

    // 3) 教学讲解（buildHintLesson 自身不抛，这里再加一层保险）
    let lesson = null;
    try {
      const lessonOpts = opts.ply !== undefined && opts.ply !== null ? { ply: Number(opts.ply) } : undefined;
      lesson = buildHintLesson(work, analysis, lessonOpts);
    } catch (err) {
      lesson = safeLesson();
    }

    return { move: { from: best.from, to: best.to }, lesson, stats, analysis };
  } catch (err) {
    return { move: null, lesson: null, stats: null, analysis: null };
  }
}

// 0-2 步浅层确定性推演：对手最可能应手 + 我方后续（score 统一换算成玩家视角）
function buildForecast(pos, best, player) {
  const forecast = [];
  try {
    let cur = safeApply(pos, best);
    for (let step = 0; step < FORECAST_STEPS; step++) {
      if (!cur) break;
      const status = safeStatus(cur);
      if (!status || status.status !== 'playing') break;
      const res = searchPosition(rules.clonePosition(cur), FORECAST_CFG);
      if (!res || !res.move) break;
      const from = res.move & 127;
      const to = (res.move >>> 7) & 127;
      const side = cur.turn === 'black' ? 'black' : 'red';
      const raw = Number.isFinite(Number(res.score)) ? Number(res.score) : 0;
      forecast.push({
        side,
        from,
        to,
        score: Math.round(side === player ? raw : -raw),
      });
      cur = safeApply(cur, { from, to });
    }
  } catch (err) {
    // 推演失败只返回已完成部分，不抛
  }
  return forecast;
}

export default { buildHintLesson, analyzeHint, HINT_LEVEL_ID };
