// src/render/review-panel.js — v1.7-A 战败复盘面板（契约 §17.2，冻结导出）。
// 深色木质面板 + 金边：标题/副标题、22px 格复盘小棋盘（复用 render/board.js + render/pieces.js 现有绘制，
// 不改 frame.js）、最后一步金框 + 起点环、军师金色箭头 + 准星、红方视角评估曲线（红优金 / 红劣青）、
// 当前步附近棋谱高亮、胜负手 chips、底部「上一步 / 下一步 / 军师指点 / 关闭」。
// 纯渲染模块：不读 DOM/存储、不联网；Node 无 document 环境安全；确定性绘制（禁 Math.random）。
// 布局只覆盖竖屏 360×640（契约 §17.2）；横屏对局适配由后续 §20 任务负责。
import { VIEW, BOARD as BOARD_CFG } from '../config.js';
import {
  FONT, clamp, text, fillRR, strokeRR, fillCircle, ring, rr,
  goldRule, diamond, softGlow, softShadow, drawSeal, drawButton, mulberry32,
} from './theme.js';
import { createBoardPainter } from './board.js';
import { createPiecePainter } from './pieces.js';

/** 面板外框（契约 §17.2 冻结值：x16 y44 w328 h552，360×640 内不溢出）。 */
export const REVIEW_PANEL = Object.freeze({ x: 16, y: 44, w: 328, h: 552 });

// ---------------------------------------------------------------------------
// 布局常量（纵向预算 44..596；每块之间留 6-22px 呼吸，全部落在面板内）
// ---------------------------------------------------------------------------
const PAD = 14;
const INNER_LEFT = REVIEW_PANEL.x + PAD;                     // 30
const INNER_RIGHT = REVIEW_PANEL.x + REVIEW_PANEL.w - PAD;   // 330
const INNER_W = INNER_RIGHT - INNER_LEFT;                    // 300
const TITLE_Y = REVIEW_PANEL.y + 20;                         // 64
const RULE_Y = REVIEW_PANEL.y + 36;                          // 80

const CELL = 22;                                             // 契约：22px 格（9 路 × 10 行）
const GRID_W = 8 * CELL;                                     // 176
const GRID_H = 9 * CELL;                                     // 198
const BOARD_X = VIEW.width / 2 - GRID_W / 2;                 // 92
const BOARD_Y = 98;

const INFO_Y = 312;                                          // 军师提示 / 评估值一行
const CURVE_Y = 320;
const CURVE_H = 34;                                          // 契约：曲线高 34px
const MOVE_HEADER_Y = 364;
const MOVE_BG = { x: INNER_LEFT, y: 368, w: INNER_W, h: 130 };
const MOVE_ROWS_Y = 371;
const MOVE_ROW_H = 18;
const MOVE_ROWS = 7;                                         // 当前步 ±3 手
const CHIPS_Y = 502;
const CHIP_H = 24;
const BTN_Y = 548;
const BTN_H = 32;
const BTN_GAP = 6;
const BTN_W = (INNER_W - BTN_GAP * 3) / 4;                   // 70.5

const MAX_MOMENTS = 3;                                       // 契约 §17.1：胜负手最多 3 个
const PIECE_SCALE = 0.74;                                    // 22px 格下棋子视觉半径 ≈9px
const EVAL_CLAMP = 2000;

const GOLD = '#f0c46e';
const GOLD_HI = '#f8d98c';
const GOLD_DIM = 'rgba(217,164,65,0.35)';
const TEAL = '#74ccc2';
const TEXT_MAIN = '#f2dfb0';
const MUTED = 'rgba(185,166,132,0.86)';
const DIM = 'rgba(150,138,116,0.78)';
const OUTLINE = 'rgba(24,12,5,0.72)';
const TITLE_SIZE = 13;

// ---------------------------------------------------------------------------
// 小工具：矩形 / 文本测量 / 截断（无 canvas 时有保守回退）
// ---------------------------------------------------------------------------

function rectCopy(r) {
  return { x: r.x, y: r.y, w: r.w, h: r.h };
}

function fallbackMeasure(str, size) {
  let w = 0;
  const chars = Array.from(String(str == null ? '' : str));
  for (const ch of chars) w += /[\u2E80-\u9FFF\uF900-\uFAFF\uFF00-\uFFEF]/.test(ch) ? size : size * 0.56;
  return w;
}

function measure(ctx, str, size, weight) {
  const s = String(str == null ? '' : str);
  if (!s) return 0;
  try {
    if (ctx && typeof ctx.measureText === 'function' && typeof ctx.save === 'function') {
      ctx.save();
      ctx.font = (weight == null ? 600 : weight) + ' ' + size + 'px ' + FONT;
      const w = ctx.measureText(s).width;
      ctx.restore();
      if (Number.isFinite(w) && w >= 0) return w;
    }
  } catch (err) { /* 回退估算 */ }
  return fallbackMeasure(s, size);
}

function truncate(ctx, str, size, weight, maxW) {
  const s = String(str == null ? '' : str);
  if (!s) return '';
  const max = Number(maxW);
  if (!(max > 0)) return '';
  if (measure(ctx, s, size, weight) <= max) return s;
  const ell = '…';
  if (measure(ctx, ell, size, weight) > max) return '';
  const chars = Array.from(s);
  let lo = 0;
  let hi = chars.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (measure(ctx, chars.slice(0, mid).join('') + ell, size, weight) <= max) lo = mid;
    else hi = mid - 1;
  }
  return chars.slice(0, Math.max(0, lo)).join('') + ell;
}

function safeString(v, max) {
  if (typeof v !== 'string') return '';
  const s = v.trim();
  return s.length > max ? s.slice(0, max) : s;
}

function validSquare(v) {
  const n = Number(v);
  return Number.isInteger(n) && n >= 0 && n <= 89 ? n : null;
}

function squareCenter(boardRect, sq) {
  return {
    x: boardRect.x + (sq % 9) * boardRect.cell,
    y: boardRect.y + Math.floor(sq / 9) * boardRect.cell,
  };
}

function evalText(ev) {
  const v = Number(ev);
  if (!Number.isFinite(v) || Math.abs(v) < 10) return '均势 0.0';
  return (v > 0 ? '红优 +' : '红劣 -') + (Math.abs(v) / 100).toFixed(1);
}

function evalShort(ev) {
  const v = Number(ev);
  if (!Number.isFinite(v) || Math.abs(v) < 10) return '0.0';
  return (v > 0 ? '+' : '-') + (Math.abs(v) / 100).toFixed(1);
}

function evalTone(ev) {
  const v = Number(ev);
  if (!Number.isFinite(v) || Math.abs(v) < 10) return DIM;
  return v > 0 ? GOLD : TEAL;
}

// ---------------------------------------------------------------------------
// 冻结布局：panel / board / curve / buttons / moveList / chipsY
// ---------------------------------------------------------------------------

function baseButtonRects() {
  const keys = ['prev', 'next', 'hint', 'close'];
  const out = {};
  for (let i = 0; i < keys.length; i += 1) {
    out[keys[i]] = {
      x: INNER_LEFT + i * (BTN_W + BTN_GAP),
      y: BTN_Y,
      w: BTN_W,
      h: BTN_H,
    };
  }
  return out;
}

function moveRowSlots() {
  const slots = [];
  for (let i = 0; i < MOVE_ROWS; i += 1) {
    slots.push({ x: INNER_LEFT, y: MOVE_ROWS_Y + i * MOVE_ROW_H, w: INNER_W, h: MOVE_ROW_H });
  }
  return slots;
}

function chipSlotRects() {
  const gap = 6;
  const w = (INNER_W - gap * 2) / 3;                         // 96
  const out = [];
  for (let i = 0; i < 3; i += 1) out.push({ x: INNER_LEFT + i * (w + gap), y: CHIPS_Y, w, h: CHIP_H });
  return out;
}

/**
 * 复盘面板静态布局（纯函数、无入参，契约 §17.2 冻结形状）。
 * - panel：面板外框；board：小棋盘 9 路 × 10 行的格点原点与 22px 格距；
 * - curve：评估曲线区（高 34px）；buttons：底部四按钮物理槽位（军师指点是否可用由 reviewButtonRects(model) 判定）；
 * - moveList.rows：7 个棋谱行槽位（当前步 ±3 手）；chipsY：胜负手 chips 行顶部 y。
 * 增量字段：moveList.headerY / moveList.bg / chipSlots / infoY（给 play.js 调试与命中留的余量，不破坏既有键）。
 */
export function reviewLayout() {
  const buttons = baseButtonRects();
  const rows = moveRowSlots();
  return {
    panel: rectCopy(REVIEW_PANEL),
    board: { x: BOARD_X, y: BOARD_Y, cell: CELL, w: GRID_W, h: GRID_H },
    curve: { x: INNER_LEFT, y: CURVE_Y, w: INNER_W, h: CURVE_H },
    buttons: {
      prev: rectCopy(buttons.prev),
      next: rectCopy(buttons.next),
      close: rectCopy(buttons.close),
      hint: rectCopy(buttons.hint),
    },
    moveList: {
      x: INNER_LEFT,
      y: MOVE_ROWS_Y,
      w: INNER_W,
      rows: rows.map(rectCopy),
      rowH: MOVE_ROW_H,
      headerY: MOVE_HEADER_Y,
      bg: rectCopy(MOVE_BG),
    },
    chipsY: CHIPS_Y,
    chipSlots: chipSlotRects(),
    infoY: INFO_Y,
  };
}

// ---------------------------------------------------------------------------
// model 归一化：任何字段缺失/越界/脏数据都降级，不抛错
// ---------------------------------------------------------------------------

const MOMENT_KINDS = { blunder: true, miss: true, mate: true };

const RESULT_KIND_TEXT = { win: '胜', lose: '负', draw: '和' };
const RESULT_REASON_TEXT = {
  checkmate: '将死',
  stalemate: '困毙',
  repetition: '三次重复',
  longcheck: '长将判负',
  move50: '自然限着',
  timeout: '超时',
  moveTimeout: '每步超时',
  resign: '认输',
};

function deriveHeader(m, review, total) {
  const meta = review && review.meta && typeof review.meta === 'object' ? review.meta : {};
  const titleRaw = safeString(m.title, 48);
  let title = titleRaw;
  if (!title) {
    const levelId = Number.isInteger(Number(meta.levelId)) && Number(meta.levelId) > 0 ? Number(meta.levelId) : 0;
    const levelName = safeString(meta.levelName, 16);
    title = '复盘';
    if (levelId) title += ' · 第 ' + levelId + ' 阶';
    if (levelName) title += ' · ' + levelName;
  }
  const subRaw = safeString(m.subtitle, 48);
  let subtitle = subRaw;
  if (!subtitle) {
    const result = meta.result && typeof meta.result === 'object' ? meta.result : {};
    const parts = [];
    if (RESULT_KIND_TEXT[result.kind]) parts.push(RESULT_KIND_TEXT[result.kind]);
    if (RESULT_REASON_TEXT[result.reason]) parts.push(RESULT_REASON_TEXT[result.reason]);
    if (total > 0) parts.push(total + ' 手');
    subtitle = parts.join(' · ');
    if (!subtitle) subtitle = review ? '无棋谱数据' : '暂无可复盘数据';
  }
  const kind = meta.result && RESULT_KIND_TEXT[meta.result.kind] ? meta.result.kind : '';
  return { title, subtitle, resultKind: kind };
}

function normalizeHint(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const from = validSquare(raw.from);
  const to = validSquare(raw.to);
  if (from == null || to == null || from === to) return null;
  return {
    from,
    to,
    notation: safeString(raw.notation, 20),
    text: safeString(raw.text, 40),
  };
}

function normalizeMoments(review, total, step) {
  const out = [];
  const raw = review && Array.isArray(review.keyMoments) ? review.keyMoments : [];
  const seen = new Set();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const ply = Number(item.ply);
    if (!Number.isInteger(ply) || ply < 1 || ply > total || seen.has(ply)) continue;
    const kind = MOMENT_KINDS[item.kind] ? item.kind : 'miss';
    const label = safeString(item.label, 24) || ('第 ' + ply + ' 手');
    out.push({
      ply,
      kind,
      label,
      delta: Number.isFinite(Number(item.delta)) ? Number(item.delta) : 0,
      selected: ply === step,
    });
    seen.add(ply);
    if (out.length >= MAX_MOMENTS) break;
  }
  out.sort((a, b) => a.ply - b.ply);
  return out;
}

/** chip 实际矩形：1-2 个居中加宽，3 个等分 300px；行高 24。 */
function chipLayout(moments) {
  const n = Math.min(moments.length, MAX_MOMENTS);
  if (!n) return [];
  const gap = n >= 3 ? 6 : 8;
  const maxW = n === 1 ? 168 : n === 2 ? 146 : 96;
  const w = Math.min(maxW, (INNER_W - gap * (n - 1)) / n);
  const totalW = n * w + gap * (n - 1);
  const x0 = INNER_LEFT + (INNER_W - totalW) / 2;
  const out = [];
  for (let i = 0; i < n; i += 1) {
    const mm = moments[i];
    const rect = { x: x0 + i * (w + gap), y: CHIPS_Y, w, h: CHIP_H };
    out.push({
      ply: mm.ply,
      kind: mm.kind,
      label: mm.label,
      delta: mm.delta,
      selected: mm.selected,
      rect,
      x: rect.x,
      y: rect.y,
      w: rect.w,
      h: rect.h,
    });
  }
  return out;
}

function normalizeModel(model) {
  const m = model && typeof model === 'object' ? model : {};
  const review = m.review && typeof m.review === 'object' ? m.review : null;
  const plies = review && Array.isArray(review.plies) ? review.plies : [];
  const total = plies.length;
  const rawStep = Number(m.step);
  const step = Number.isFinite(rawStep) ? clamp(Math.floor(rawStep), 0, total) : 0;

  // 曲线：契约保证长度 = plies + 1；脏数据时用上一值/0 补齐，夹在 ±2000。
  const curveRaw = review && Array.isArray(review.curve) ? review.curve : [];
  const curve = [];
  let lastEval = 0;
  for (let i = 0; i <= total; i += 1) {
    const n = Number(curveRaw[i]);
    if (Number.isFinite(n)) lastEval = clamp(Math.round(n), -EVAL_CLAMP, EVAL_CLAMP);
    curve.push(lastEval);
  }

  let pos = null;
  if (m.pos && typeof m.pos === 'object') {
    const board = m.pos.board;
    if (board && typeof board.length === 'number' && board.length === 90) pos = m.pos;
  }

  let lastMove = null;
  const rawLast = m.lastMove;
  if (rawLast && typeof rawLast === 'object') {
    const from = validSquare(rawLast.from);
    const to = validSquare(rawLast.to);
    if (from != null && to != null && from !== to) lastMove = { from, to };
  }
  if (!lastMove && step >= 1 && step <= total) {
    const ply = plies[step - 1];
    if (ply && typeof ply === 'object') {
      const from = validSquare(ply.from);
      const to = validSquare(ply.to);
      if (from != null && to != null && from !== to) lastMove = { from, to };
    }
  }

  const hintApplicable = step >= 1 && step <= total && !!plies[step - 1]
    && typeof plies[step - 1] === 'object' && plies[step - 1].side === 'red';
  const hint = hintApplicable ? normalizeHint(m.hint) : null;
  const moments = normalizeMoments(review, total, step);

  return {
    game: m.game && typeof m.game === 'object' ? m.game : null,
    review,
    plies,
    total,
    step,
    curve,
    moments,
    pos,
    lastMove,
    hint,
    hintApplicable,
    hintLoading: !!m.hintLoading,
    reduced: !!m.reduced,
    header: deriveHeader(m, review, total),
  };
}

function moveEntries(m) {
  const total = m.total;
  if (!total) return [];
  let start = m.step - 3;
  const maxStart = Math.max(1, total - (MOVE_ROWS - 1));
  if (start < 1) start = 1;
  if (start > maxStart) start = maxStart;
  const out = [];
  for (let slot = 0; slot < MOVE_ROWS; slot += 1) {
    const ply = start + slot;
    if (ply < 1 || ply > total) continue;
    const data = m.plies[ply - 1];
    if (!data || typeof data !== 'object') continue;
    out.push({ slot, ply, data });
  }
  return out;
}

/**
 * 可点击热区（契约 §17.2 冻结形状）：底部四按钮；军师指点仅当「当前步是玩家（红方）手」时给出矩形，
 * 否则 hint=null。增量 chips：胜负手 chip 的实际矩形（含 ply/label，选关/命中用）。
 */
export function reviewButtonRects(model) {
  const base = baseButtonRects();
  let m = null;
  try { m = normalizeModel(model); } catch (err) { m = null; }
  return {
    prev: rectCopy(base.prev),
    next: rectCopy(base.next),
    close: rectCopy(base.close),
    hint: m && m.hintApplicable ? rectCopy(base.hint) : null,
    chips: m ? chipLayout(m.moments) : [],
  };
}

// ---------------------------------------------------------------------------
// 绘制：面板底
// ---------------------------------------------------------------------------

function drawPanelBody(ctx, reduced) {
  const p = REVIEW_PANEL;
  softShadow(ctx, VIEW.width / 2, p.y + p.h / 2 + 5, p.w * 0.5, p.h * 0.5, 0.46, '0,0,0');
  fillRR(ctx, p.x, p.y + 3, p.w, p.h, 15, 'rgba(0,0,0,0.45)');

  const g = ctx.createLinearGradient(0, p.y, 0, p.y + p.h);
  g.addColorStop(0, '#3b2a1b');
  g.addColorStop(0.34, '#2a1d12');
  g.addColorStop(0.72, '#1d140d');
  g.addColorStop(1, '#150e08');
  fillRR(ctx, p.x, p.y, p.w, p.h, 15, g);

  ctx.save();
  rr(ctx, p.x + 2, p.y + 2, p.w - 4, p.h - 4, 13);
  ctx.clip();
  // 确定性木纹（mulberry32 固定种子，重绘逐像素一致）
  const rng = mulberry32(0x17a2c3d4);
  for (let i = 0; i < 22; i += 1) {
    const y = p.y + 6 + (i / 21) * (p.h - 12);
    ctx.beginPath();
    ctx.moveTo(p.x - 6, y);
    ctx.bezierCurveTo(p.x + p.w * 0.3, y + 1.6, p.x + p.w * 0.66, y - 1.4, p.x + p.w + 6, y + 1.1);
    ctx.strokeStyle = i % 4 === 0 ? 'rgba(0,0,0,0.20)' : 'rgba(214,168,104,0.035)';
    ctx.lineWidth = i % 4 === 0 ? 1.1 : 0.8;
    ctx.stroke();
  }
  // 角落结疤
  for (let i = 0; i < 3; i += 1) {
    const kx = p.x + 20 + rng() * (p.w - 40);
    const ky = p.y + 18 + rng() * (p.h - 36);
    const kr = 4 + rng() * 7;
    ctx.beginPath();
    if (typeof ctx.ellipse === 'function') ctx.ellipse(kx, ky, kr, kr * 0.32, rng() * 3, 0, Math.PI * 2);
    else ctx.arc(kx, ky, kr * 0.5, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(0,0,0,0.14)';
    ctx.lineWidth = 0.9;
    ctx.stroke();
  }
  // 暗角
  const vg = ctx.createRadialGradient(VIEW.width / 2, p.y + p.h / 2, p.w * 0.26, VIEW.width / 2, p.y + p.h / 2, p.w * 0.72);
  vg.addColorStop(0, 'rgba(0,0,0,0)');
  vg.addColorStop(1, 'rgba(0,0,0,0.36)');
  ctx.fillStyle = vg;
  ctx.fillRect(p.x, p.y, p.w, p.h);
  if (!reduced) softGlow(ctx, VIEW.width / 2, p.y + 5, p.w * 0.42, 'rgba(232,186,105,ALPHA)', 0.11);
  ctx.restore();

  // 金边双线 + 四角细饰
  strokeRR(ctx, p.x + 0.5, p.y + 0.5, p.w - 1, p.h - 1, 14.5, 'rgba(217,164,65,0.55)', 1.3);
  strokeRR(ctx, p.x + 4.5, p.y + 4.5, p.w - 9, p.h - 9, 10.5, 'rgba(217,164,65,0.14)', 1);
  ctx.save();
  ctx.strokeStyle = 'rgba(240,199,120,0.30)';
  ctx.lineWidth = 1;
  const d = 9;
  for (const sgn of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
    const cxc = sgn[0] === 1 ? p.x + 10 : p.x + p.w - 10;
    const cyc = sgn[1] === 1 ? p.y + 10 : p.y + p.h - 10;
    ctx.beginPath();
    ctx.moveTo(cxc - sgn[0] * d, cyc);
    ctx.lineTo(cxc, cyc);
    ctx.lineTo(cxc, cyc - sgn[1] * d);
    ctx.stroke();
  }
  ctx.restore();
}

function subtitleColor(kind) {
  if (kind === 'win') return '#e8c98a';
  if (kind === 'lose') return '#d79a80';
  return '#b9a684';
}

function drawHeader(ctx, m, reduced) {
  softGlow(ctx, INNER_LEFT + 9, TITLE_Y, 17, 'rgba(190,64,38,ALPHA)', reduced ? 0.10 : 0.18);
  drawSeal(ctx, INNER_LEFT + 9, TITLE_Y, 18, '复', {
    angle: -0.05, glow: false, shadow: false, charSize: 10.5,
  });
  const subtitle = m.header.subtitle;
  const subW = subtitle ? measure(ctx, subtitle, 9.5, 600) : 0;
  const titleMax = INNER_W - 26 - (subW > 0 ? subW + 12 : 0);
  const title = truncate(ctx, m.header.title, TITLE_SIZE, 700, titleMax);
  text(ctx, title, INNER_LEFT + 24, TITLE_Y, {
    size: TITLE_SIZE, weight: 700, color: TEXT_MAIN, align: 'left', spacing: 1.2,
    shadow: { color: 'rgba(0,0,0,0.45)', blur: 2, y: 1 },
  });
  if (subtitle) {
    text(ctx, truncate(ctx, subtitle, 9.5, 600, INNER_W * 0.5), INNER_RIGHT, TITLE_Y, {
      size: 9.5, weight: 600, color: subtitleColor(m.header.resultKind), align: 'right', spacing: 0.5,
    });
  }
  goldRule(ctx, INNER_LEFT, RULE_Y, INNER_RIGHT, RULE_Y, 0.20, 1);
  diamond(ctx, VIEW.width / 2, RULE_Y, 2.2, 'rgba(232,190,110,0.5)');
}

// ---------------------------------------------------------------------------
// 绘制：22px 格复盘棋盘（复用 board.js / pieces.js；缩放变换不改 frame.js）
// ---------------------------------------------------------------------------

const PAINTER_CACHE = new WeakMap();

function paintersFor(ctx, m) {
  try {
    const canvas = ctx && ctx.canvas && typeof ctx.canvas === 'object' ? ctx.canvas : null;
    const game = m && m.game ? m.game : null;
    if (!canvas) {
      return { board: createBoardPainter(game), pieces: createPiecePainter(game) };
    }
    const cached = PAINTER_CACHE.get(canvas);
    if (cached && cached.game === game) return cached.painters;
    let dpr = 1;
    try {
      const fromGame = game && game.renderer ? Number(game.renderer.dpr) : NaN;
      if (Number.isFinite(fromGame) && fromGame > 0) dpr = fromGame;
      else if (Number(canvas.width) > 0) dpr = Math.max(1, Number(canvas.width) / VIEW.width);
    } catch (err) { dpr = 1; }
    const synthetic = {
      renderer: { dpr, canvas },
      app: game && game.app ? game.app : null,
    };
    const painters = {
      board: createBoardPainter(synthetic),
      pieces: createPiecePainter(synthetic),
    };
    PAINTER_CACHE.set(canvas, { game, painters });
    return painters;
  } catch (err) {
    return null;
  }
}

function drawBoardFallback(ctx, b) {
  fillRR(ctx, b.x - 6, b.y - 6, b.w + 12, b.h + 12, 4, '#3a2614');
  fillRR(ctx, b.x, b.y, b.w, b.h, 2, '#e8d2a4');
  ctx.save();
  ctx.strokeStyle = 'rgba(91,58,27,0.8)';
  ctx.lineWidth = 1;
  for (let i = 0; i < 10; i += 1) {
    const y = b.y + i * b.cell;
    ctx.beginPath();
    ctx.moveTo(b.x, y);
    ctx.lineTo(b.x + b.w, y);
    ctx.stroke();
  }
  for (let i = 0; i < 9; i += 1) {
    const x = b.x + i * b.cell;
    ctx.beginPath();
    ctx.moveTo(x, b.y);
    ctx.lineTo(x, b.y + (i === 0 || i === 8 ? b.h : 4 * b.cell));
    if (i !== 0 && i !== 8) {
      ctx.moveTo(x, b.y + 5 * b.cell);
      ctx.lineTo(x, b.y + b.h);
    }
    ctx.stroke();
  }
  ctx.restore();
}

function drawBoardLayer(ctx, m, boardRect) {
  const painters = paintersFor(ctx, m);
  const scale = boardRect.cell / BOARD_CFG.cell;
  const tx = boardRect.x - BOARD_CFG.x * scale;
  const ty = boardRect.y - BOARD_CFG.y * scale;

  ctx.save();
  try {
    if (!painters) throw new Error('painters');
    ctx.translate(tx, ty);
    ctx.scale(scale, scale);
    painters.board.draw(ctx);
  } catch (err) {
    ctx.restore();
    ctx.save();
    drawBoardFallback(ctx, boardRect);
  } finally {
    ctx.restore();
  }

  if (!m.pos || !m.pos.board) return;
  const board = m.pos.board;
  for (let sq = 0; sq < 90; sq += 1) {
    let piece = 0;
    try { piece = board[sq] | 0; } catch (err) { piece = 0; }
    if (!piece) continue;
    const x = boardRect.x + (sq % 9) * boardRect.cell;
    const y = boardRect.y + Math.floor(sq / 9) * boardRect.cell;
    ctx.save();
    try {
      if (painters) painters.pieces.draw(ctx, piece, x, y, { scale: PIECE_SCALE });
      else {
        fillCircle(ctx, x, y, 8.2, piece > 0 ? '#f3e0ba' : '#d9c39a');
        ring(ctx, x, y, 8.2, piece > 0 ? 'rgba(163,40,26,0.9)' : 'rgba(39,33,24,0.9)', 1.2);
      }
    } catch (err) { /* 单子失败不影响整盘 */ }
    ctx.restore();
  }
}

// ---------------------------------------------------------------------------
// 绘制：最后一步金框 + 起点环 / 军师金色箭头 + 准星
// ---------------------------------------------------------------------------

function drawLastMove(ctx, m, boardRect, reduced) {
  const mv = m.lastMove;
  if (!mv) return;
  const from = squareCenter(boardRect, mv.from);
  const to = squareCenter(boardRect, mv.to);
  const cell = boardRect.cell;
  const half = cell * 0.46;

  ctx.save();
  if (!reduced) softGlow(ctx, to.x, to.y, cell * 0.95, 'rgba(240,190,90,ALPHA)', 0.22);
  fillRR(ctx, to.x - half, to.y - half, half * 2, half * 2, 3.4, 'rgba(217,164,65,0.10)');
  strokeRR(ctx, to.x - half, to.y - half, half * 2, half * 2, 3.4, 'rgba(255,214,128,0.92)', 1.6);
  ctx.strokeStyle = 'rgba(255,230,170,0.95)';
  ctx.lineWidth = 1.5;
  ctx.lineCap = 'round';
  const d = cell * 0.38;
  const arm = 3.2;
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(to.x + sx * d, to.y + sy * (d - arm));
      ctx.lineTo(to.x + sx * d, to.y + sy * d);
      ctx.lineTo(to.x + sx * (d - arm), to.y + sy * d);
      ctx.stroke();
    }
  }
  // 起点环：深色衬底 + 亮金本体
  ring(ctx, from.x, from.y, cell * 0.28, OUTLINE, 3.2);
  ring(ctx, from.x, from.y, cell * 0.28, 'rgba(248,206,120,0.95)', 1.4);
  fillCircle(ctx, from.x, from.y, 1.8, 'rgba(248,206,120,0.95)');
  ctx.restore();
}

function hintArrowLayout(hint, boardRect) {
  if (!hint) return null;
  const from = squareCenter(boardRect, hint.from);
  const to = squareCenter(boardRect, hint.to);
  const angle = Math.atan2(to.y - from.y, to.x - from.x);
  return {
    from,
    to,
    angle,
    mid: { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 },
    startRing: { x: from.x, y: from.y, r: 6.4 },
    reticle: { x: to.x, y: to.y, r: 6 },
    notation: hint.notation,
    text: hint.text,
  };
}

function drawHintArrow(ctx, arrow, reduced) {
  if (!arrow) return;
  const { from, to, angle } = arrow;
  const r0 = arrow.startRing.r + 1.8;
  const r1 = arrow.reticle.r + 3.4;
  const sx = from.x + Math.cos(angle) * r0;
  const sy = from.y + Math.sin(angle) * r0;
  const ex = to.x - Math.cos(angle) * r1;
  const ey = to.y - Math.sin(angle) * r1;
  const gold = '#ffd77e';

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  // 深色衬底 + 金线（浅色纸面上也清楚）
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 4.6;
  ctx.beginPath();
  ctx.moveTo(sx, sy);
  ctx.lineTo(ex, ey);
  ctx.stroke();
  ctx.strokeStyle = gold;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(sx, sy);
  ctx.lineTo(ex, ey);
  ctx.stroke();

  // 箭头
  const ah = 6.6;
  ctx.beginPath();
  ctx.fillStyle = OUTLINE;
  ctx.moveTo(ex + Math.cos(angle) * 1.6, ey + Math.sin(angle) * 1.6);
  ctx.lineTo(ex - Math.cos(angle - 0.52) * (ah + 2), ey - Math.sin(angle - 0.52) * (ah + 2));
  ctx.lineTo(ex - Math.cos(angle + 0.52) * (ah + 2), ey - Math.sin(angle + 0.52) * (ah + 2));
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.fillStyle = gold;
  ctx.moveTo(ex + Math.cos(angle) * 1.2, ey + Math.sin(angle) * 1.2);
  ctx.lineTo(ex - Math.cos(angle - 0.5) * ah, ey - Math.sin(angle - 0.5) * ah);
  ctx.lineTo(ex - Math.cos(angle + 0.5) * ah, ey - Math.sin(angle + 0.5) * ah);
  ctx.closePath();
  ctx.fill();

  // 起点环
  ring(ctx, arrow.startRing.x, arrow.startRing.y, arrow.startRing.r, OUTLINE, 3.4);
  ring(ctx, arrow.startRing.x, arrow.startRing.y, arrow.startRing.r, gold, 1.8);
  fillCircle(ctx, arrow.startRing.x, arrow.startRing.y, 1.6, gold);

  // 终点准星
  const ret = arrow.reticle;
  ring(ctx, ret.x, ret.y, ret.r, OUTLINE, 3.2);
  ring(ctx, ret.x, ret.y, ret.r, gold, 1.6);
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 3;
  ctx.beginPath();
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    ctx.moveTo(ret.x + dx * (ret.r + 1.6), ret.y + dy * (ret.r + 1.6));
    ctx.lineTo(ret.x + dx * (ret.r + 5.2), ret.y + dy * (ret.r + 5.2));
  }
  ctx.stroke();
  ctx.strokeStyle = gold;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    ctx.moveTo(ret.x + dx * (ret.r + 1.6), ret.y + dy * (ret.r + 1.6));
    ctx.lineTo(ret.x + dx * (ret.r + 5.2), ret.y + dy * (ret.r + 5.2));
  }
  ctx.stroke();
  ctx.restore();

  if (!reduced) {
    ctx.save();
    softGlow(ctx, arrow.mid.x, arrow.mid.y, 12, 'rgba(255,210,110,ALPHA)', 0.10);
    ctx.restore();
  }
}

// ---------------------------------------------------------------------------
// 绘制：信息行 + 评估曲线
// ---------------------------------------------------------------------------

function infoLine(m) {
  if (m.hintLoading && m.hintApplicable) {
    return { left: '军师推演中…', leftColor: GOLD_HI };
  }
  if (m.hint && m.hintApplicable) {
    let left = '军师 · ' + (m.hint.notation || '这一手');
    if (m.hint.text) left += ' · ' + m.hint.text;
    return { left, leftColor: '#f4dca6' };
  }
  return { left: '评估曲线 · 红方视角', leftColor: MUTED };
}

function drawInfoLine(ctx, m) {
  const info = infoLine(m);
  const ev = m.curve[m.step] || 0;
  const right = evalText(ev);
  const rightW = measure(ctx, right, 9, 700);
  const leftMax = INNER_W - rightW - 14;
  text(ctx, truncate(ctx, info.left, 9, 600, leftMax), INNER_LEFT, INFO_Y, {
    size: 9, weight: 600, color: info.leftColor, align: 'left', spacing: 0.4,
  });
  text(ctx, right, INNER_RIGHT, INFO_Y, {
    size: 9, weight: 700, color: evalTone(ev), align: 'right', spacing: 0.4,
  });
}

function drawCurve(ctx, m) {
  const c = { x: INNER_LEFT, y: CURVE_Y, w: INNER_W, h: CURVE_H };
  fillRR(ctx, c.x, c.y, c.w, c.h, 6, 'rgba(8,5,3,0.58)');
  strokeRR(ctx, c.x + 0.5, c.y + 0.5, c.w - 1, c.h - 1, 5.5, GOLD_DIM, 1);

  const total = m.total;
  const padX = 6;
  const usable = c.w - padX * 2;
  const midY = c.y + c.h / 2;
  const xFor = (i) => c.x + padX + (total === 0 ? usable / 2 : (i / total) * usable);

  let maxAbs = 300;
  for (let i = 0; i <= total; i += 1) {
    const v = Math.abs(m.curve[i] || 0);
    if (v > maxAbs) maxAbs = v;
  }
  maxAbs = Math.ceil(maxAbs / 100) * 100;
  const halfH = c.h / 2 - 4;
  const yFor = (v) => midY - clamp((Number(v) || 0) / maxAbs, -1, 1) * halfH;

  ctx.save();
  // 竖网格：每 5 手一条（长局也有刻度感）
  ctx.strokeStyle = 'rgba(217,164,65,0.08)';
  ctx.lineWidth = 0.8;
  for (let i = 0; i <= total; i += 5) {
    const x = xFor(i);
    ctx.beginPath();
    ctx.moveTo(x, c.y + 3);
    ctx.lineTo(x, c.y + c.h - 3);
    ctx.stroke();
  }
  // 中轴（和棋线）
  ctx.strokeStyle = 'rgba(217,164,65,0.42)';
  ctx.lineWidth = 1;
  if (typeof ctx.setLineDash === 'function') ctx.setLineDash([3, 3]);
  ctx.beginPath();
  ctx.moveTo(c.x + 2, midY);
  ctx.lineTo(c.x + c.w - 2, midY);
  ctx.stroke();
  if (typeof ctx.setLineDash === 'function') ctx.setLineDash([]);

  // 曲线下的淡色面积（红优金 / 红劣青）
  for (let i = 0; i < total; i += 1) {
    const v0 = m.curve[i] || 0;
    const v1 = m.curve[i + 1] || 0;
    const mid = (v0 + v1) / 2;
    const color = mid >= 0 ? 'rgba(232,190,110,0.10)' : 'rgba(110,210,198,0.10)';
    ctx.beginPath();
    ctx.moveTo(xFor(i), midY);
    ctx.lineTo(xFor(i), yFor(v0));
    ctx.lineTo(xFor(i + 1), yFor(v1));
    ctx.lineTo(xFor(i + 1), midY);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
  }

  // 曲线本体：逐段按红方优/劣上色（深色衬底 + 亮色本体）
  if (total >= 1) {
    for (let i = 0; i < total; i += 1) {
      const v0 = m.curve[i] || 0;
      const v1 = m.curve[i + 1] || 0;
      const color = (v0 + v1) / 2 >= 0 ? GOLD : TEAL;
      ctx.beginPath();
      ctx.moveTo(xFor(i), yFor(v0));
      ctx.lineTo(xFor(i + 1), yFor(v1));
      ctx.strokeStyle = 'rgba(12,8,4,0.55)';
      ctx.lineWidth = 3.4;
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(xFor(i), yFor(v0));
      ctx.lineTo(xFor(i + 1), yFor(v1));
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.8;
      ctx.stroke();
    }
  }

  // 当前步竖线 + 标记点
  const cx = xFor(m.step);
  const cy = yFor(m.curve[m.step] || 0);
  ctx.strokeStyle = 'rgba(248,222,160,0.85)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(cx, c.y + 2.5);
  ctx.lineTo(cx, c.y + c.h - 2.5);
  ctx.stroke();
  fillCircle(ctx, cx, cy, 3.2, 'rgba(20,12,6,0.85)');
  fillCircle(ctx, cx, cy, 2.2, '#ffe6b0');

  // 胜负手红点（选中的 chip 更大 + 白圈）
  for (const mm of m.moments) {
    const mx = xFor(mm.ply);
    const my = yFor(m.curve[mm.ply] || 0);
    const r = mm.selected ? 3.6 : 2.8;
    fillCircle(ctx, mx, my, r + 1.2, 'rgba(20,10,6,0.9)');
    fillCircle(ctx, mx, my, r, mm.kind === 'mate' ? '#d8402c' : '#e2603c');
    if (mm.selected) ring(ctx, mx, my, r + 2.2, 'rgba(255,236,196,0.9)', 1);
  }

  // 左右角标：红优 / 红劣（低对比，不与曲线抢）
  text(ctx, '红优', c.x + 5, c.y + 7, { size: 7, weight: 600, color: 'rgba(232,190,110,0.52)', align: 'left', spacing: 0.4 });
  text(ctx, '红劣', c.x + 5, c.y + c.h - 7, { size: 7, weight: 600, color: 'rgba(116,204,194,0.52)', align: 'left', spacing: 0.4 });
  ctx.restore();
}

// ---------------------------------------------------------------------------
// 绘制：棋谱列表（当前步 ±3 手，当前步高亮）
// ---------------------------------------------------------------------------

function drawMoveList(ctx, m) {
  fillRR(ctx, MOVE_BG.x, MOVE_BG.y, MOVE_BG.w, MOVE_BG.h, 6, 'rgba(0,0,0,0.24)');
  strokeRR(ctx, MOVE_BG.x + 0.5, MOVE_BG.y + 0.5, MOVE_BG.w - 1, MOVE_BG.h - 1, 5.5, 'rgba(217,164,65,0.14)', 1);

  diamond(ctx, INNER_LEFT + 3, MOVE_HEADER_Y, 2.2, 'rgba(232,190,110,0.55)');
  text(ctx, '棋谱', INNER_LEFT + 9, MOVE_HEADER_Y, {
    size: 9, weight: 700, color: 'rgba(232,201,138,0.92)', align: 'left', spacing: 1.4,
  });
  const counter = m.total === 0
    ? '暂无棋谱'
    : (m.step === 0 ? '开局 · 共 ' + m.total + ' 手' : '第 ' + m.step + ' / ' + m.total + ' 手');
  text(ctx, counter, INNER_RIGHT, MOVE_HEADER_Y, {
    size: 8.5, weight: 500, color: MUTED, align: 'right', spacing: 0.4,
  });

  const momentPly = new Set(m.moments.map((x) => x.ply));
  const rows = moveRowSlots();
  const entries = moveEntries(m);
  for (const entry of entries) {
    const row = rows[entry.slot];
    const ply = entry.ply;
    const isCurrent = ply === m.step;
    const isMoment = momentPly.has(ply);
    const side = entry.data.side === 'black' ? 'black' : 'red';
    const notation = safeString(entry.data.notation, 16) || ('第 ' + ply + ' 手');
    if (isCurrent) fillRR(ctx, row.x + 1, row.y + 1, row.w - 2, row.h - 2, 4, 'rgba(217,164,65,0.16)');
    if (isCurrent || isMoment) {
      fillRR(ctx, row.x + 1, row.y + 2.5, 2.4, row.h - 5, 1.2,
        isCurrent ? 'rgba(245,208,138,0.95)' : 'rgba(214,92,58,0.9)');
    }
    const color = isCurrent ? '#f8e6bd' : side === 'red' ? 'rgba(232,201,138,0.92)' : 'rgba(176,196,208,0.9)';
    text(ctx, truncate(ctx, notation, 10, isCurrent ? 700 : 600, row.w - 96), row.x + 9, row.y + row.h / 2 + 0.5, {
      size: 10, weight: isCurrent ? 700 : 600, color, align: 'left', spacing: 0.6,
    });
    const ev = m.curve[ply] || 0;
    text(ctx, evalShort(ev), row.x + row.w - 8, row.y + row.h / 2 + 0.5, {
      size: 8, weight: 600, color: evalTone(ev), align: 'right', spacing: 0.2,
    });
    text(ctx, String(ply), row.x + row.w - 42, row.y + row.h / 2 + 0.5, {
      size: 7.5, weight: 500, color: 'rgba(150,138,116,0.78)', align: 'right', spacing: 0.2,
    });
  }
}

// ---------------------------------------------------------------------------
// 绘制：胜负手 chips + 底部按钮
// ---------------------------------------------------------------------------

function chipTone(kind) {
  if (kind === 'blunder') return '#e0633f';
  if (kind === 'mate') return '#d8402c';
  return '#d9a441';
}

function drawChips(ctx, m) {
  const chips = chipLayout(m.moments);
  if (!chips.length) {
    if (m.review && m.total > 0) {
      text(ctx, '本局无明显胜负手', VIEW.width / 2, CHIPS_Y + CHIP_H / 2, {
        size: 8.5, weight: 500, color: DIM, spacing: 1.2,
      });
    }
    return;
  }
  for (const chip of chips) {
    const r = chip.rect;
    const tone = chipTone(chip.kind);
    fillRR(ctx, r.x, r.y + 1.6, r.w, r.h, 12, 'rgba(0,0,0,0.34)');
    fillRR(ctx, r.x, r.y, r.w, r.h, 12, chip.selected ? 'rgba(168,72,36,0.82)' : 'rgba(244,230,200,0.055)');
    strokeRR(ctx, r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1, 11.5,
      chip.selected ? 'rgba(247,203,124,0.9)' : 'rgba(217,164,65,0.30)', chip.selected ? 1.4 : 1);
    fillCircle(ctx, r.x + 9, r.y + r.h / 2, 2.6, tone);
    const label = truncate(ctx, chip.label, 8.5, 600, r.w - 24);
    text(ctx, label, r.x + 16 + (r.w - 22) / 2, r.y + r.h / 2 + 0.5, {
      size: 8.5, weight: 600, color: chip.selected ? '#fdf1d6' : '#cbb891', spacing: 0.3,
    });
  }
}

function drawNavButton(ctx, rect, label, size, enabled, active) {
  drawButton(ctx, {
    x: rect.x,
    y: rect.y,
    w: rect.w,
    h: rect.h,
    r: 9,
    variant: 'ghost',
    label,
    labelSize: size,
    letterSpacing: 0.8,
    labelColor: active ? '#f6d99a' : (enabled ? '#e8d8b4' : '#8f8269'),
  }, { disabled: !enabled, focus: !!active });
}

function drawBottomButtons(ctx, m) {
  const base = baseButtonRects();
  const prevRect = base.prev;
  const nextRect = base.next;
  const hintRect = base.hint;
  const closeRect = base.close;

  drawNavButton(ctx, prevRect, '‹ 上一步', 10.5, m.step > 0, false);
  drawNavButton(ctx, nextRect, '下一步 ›', 10.5, m.step < m.total, false);
  if (m.hintApplicable) {
    const loading = m.hintLoading;
    drawNavButton(ctx, hintRect, loading ? '军师推演中…' : '军师指点', loading ? 9 : 10.5, !loading, !!m.hint && !loading);
  }
  drawNavButton(ctx, closeRect, '关闭', 10.5, true, false);
}

// ---------------------------------------------------------------------------
// 主绘制入口
// ---------------------------------------------------------------------------

/**
 * 绘制完整复盘面板（契约 §17.2）。
 * model: { view, review, step, pos, lastMove, hint, hintLoading, reduced, title, subtitle }；
 * 增量可选 model.game（用于读取装备中的棋盘/棋子皮肤；缺省用默认外观）。
 * 返回 { panel, board, curve, buttons, hint, chips?, labels?, step, total }；拿不到 canvas 返回 null。
 * 纯函数、确定性；任何非法输入降级为空复盘态，不抛错。
 */
export function drawReviewPanel(ctx, model) {
  try {
    if (!ctx || typeof ctx.save !== 'function' || typeof ctx.fillRect !== 'function') return null;
    const m = normalizeModel(model);
    const layout = reviewLayout();
    const boardRect = layout.board;
    let arrow = null;

    ctx.save();
    try {
      drawPanelBody(ctx, m.reduced);

      // 内容裁进面板内框：任何文字/图形都不会溢出 360×640 面板边界
      const p = layout.panel;
      rr(ctx, p.x + 2, p.y + 2, p.w - 4, p.h - 4, 13);
      ctx.clip();

      drawHeader(ctx, m, m.reduced);

      drawBoardLayer(ctx, m, boardRect);
      drawLastMove(ctx, m, boardRect, m.reduced);
      arrow = hintArrowLayout(m.hint, boardRect);
      drawHintArrow(ctx, arrow, m.reduced);

      drawInfoLine(ctx, m);
      drawCurve(ctx, m);
      drawMoveList(ctx, m);
      drawChips(ctx, m);
      drawBottomButtons(ctx, m);
    } finally {
      ctx.restore();
    }

    const buttons = reviewButtonRects(model);
    const chips = chipLayout(m.moments);
    return {
      panel: layout.panel,
      board: layout.board,
      curve: layout.curve,
      buttons,
      hint: arrow,
      chips,
      step: m.step,
      total: m.total,
      labels: {
        title: m.header.title,
        subtitle: m.header.subtitle,
        prev: '‹ 上一步',
        next: '下一步 ›',
        hint: !m.hintApplicable ? '' : (m.hintLoading ? '军师推演中…' : '军师指点'),
        close: '关闭',
        info: infoLine(m).left,
      },
    };
  } catch (err) {
    // 测试/排障钩子：置位 globalThis.__REVIEW_PANEL_DEBUG__ 时把异常抛出来。
    if (globalThis && globalThis.__REVIEW_PANEL_DEBUG__) throw err;
    return null;
  }
}

export default {
  REVIEW_PANEL,
  reviewLayout,
  reviewButtonRects,
  drawReviewPanel,
};
