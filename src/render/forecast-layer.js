// src/render/forecast-layer.js — v1.5-B 军师推演层（契约 §16.3，冻结导出）。
// 在棋盘上画 3 步双方推演：① 我方金色实线粗箭头 + 起点环 + 终点准星；② 对方冷银蓝虚线；
// ③ 我方金色细虚线；序号 ①②③ 画在箭头中点；吃子红爆点 + capturedLabel；check→「将」角标、mate→「杀」角标；
// 棋盘上缘内侧半透明标题「军师推演 · 3 步」。
// 纯渲染模块：不读 DOM/存储、不 import skins.js；Node 无 canvas 环境安全；箭头线宽 ≤3、端点半径 ≤ 一格。
import { VIEW, BOARD, squarePoint } from '../config.js';
import { FONT, clamp, fillRR, strokeRR, fillCircle, ring, mulberry32 } from './theme.js';

/** 每步揭示间隔（秒）：0 → 第 1 步，0.35 → 第 2 步，0.70 → 第 3 步。 */
export const FORECAST_REVEAL_INTERVAL = 0.35;
/** 棋盘上缘半透明标题。 */
export const FORECAST_TITLE = '军师推演 · 3 步';
/** 最多 3 步。 */
export const FORECAST_MAX_STEPS = 3;

// 标题画在 HUD 下沿与棋盘上沿之间的空隙（HUD 卡片底 y≈80，棋盘顶 y≈92）。
const TITLE_Y = 88;
const TITLE_H = 14;
const GOLD = '#ffd27a';
const GOLD_SOLID = '#f8c25e';
const ICE = '#bcd8f0';
const INK = 'rgba(14,9,6,0.78)';
const OUTLINE = 'rgba(34,19,8,0.55)';

function finiteInt(v) {
  return typeof v === 'number' && Number.isInteger(v) ? v : null;
}

function stepValid(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const from = finiteInt(raw.from);
  const to = finiteInt(raw.to);
  if (from == null || to == null || from < 0 || from > 89 || to < 0 || to > 89 || from === to) return null;
  const side = raw.side === 'black' ? 'black' : raw.side === 'red' ? 'red' : null;
  if (!side) return null;
  const captured = finiteInt(raw.captured);
  return {
    side,
    from,
    to,
    notation: typeof raw.notation === 'string' ? raw.notation : '',
    captured: captured == null || captured === 0 ? null : captured,
    capturedLabel: typeof raw.capturedLabel === 'string' && raw.capturedLabel ? raw.capturedLabel : null,
    check: !!raw.check,
    mate: !!raw.mate,
  };
}

/** 归一化推演步骤：过滤非法（越界/起点终点相同/侧别不明），最多 3 步，不改入参。 */
export function normalizeForecastSteps(steps) {
  const out = [];
  if (!Array.isArray(steps)) return out;
  for (const raw of steps) {
    const step = stepValid(raw);
    if (!step) continue;
    out.push(step);
    if (out.length >= FORECAST_MAX_STEPS) break;
  }
  return out;
}

/**
 * 已揭示步数 0..3。
 * opts.forced 为数字时固定揭示步数（快照/测试）；opts.reduced 直接全显 3 步。
 */
export function revealStepCount(t, opts = {}) {
  const o = opts && typeof opts === 'object' ? opts : {};
  if (typeof o.forced === 'number' && Number.isFinite(o.forced)) {
    return clamp(Math.floor(o.forced), 0, FORECAST_MAX_STEPS);
  }
  if (o.reduced) return FORECAST_MAX_STEPS;
  const time = Number(t);
  if (!Number.isFinite(time) || time < 0) return 0;
  return Math.min(FORECAST_MAX_STEPS, 1 + Math.floor(time / FORECAST_REVEAL_INTERVAL));
}

/** 每步视觉样式（① 金粗实线 / ② 银蓝虚线 / ③ 亮金细虚线）；线宽满足可读性下限（①≥3.2、③≥2.0）。 */
function styleFor(index, side) {
  if (index === 0) return { color: side === 'black' ? ICE : GOLD_SOLID, width: 3.4, dash: null, thin: false };
  if (index === 1) return { color: side === 'black' ? ICE : GOLD_SOLID, width: 2.6, dash: [6, 5], thin: false };
  return { color: side === 'black' ? ICE : GOLD, width: 2.1, dash: [3, 4], thin: true };
}

const INDEX_LABELS = ['①', '②', '③'];

/**
 * 纯布局：标题 + 每步箭头/起点环/终点准星/中点序号/吃子与将军角标（纯数据）。
 * 返回 { title:{x,y,text,size}, arrows:[...] }；无合法步骤时 arrows 为空数组。
 */
export function layoutForecast(steps) {
  const norm = normalizeForecastSteps(steps);
  const title = { x: VIEW.width / 2, y: TITLE_Y, text: FORECAST_TITLE, size: 11 };
  const arrows = norm.map((step, i) => {
    const from = squarePoint(step.from);
    const to = squarePoint(step.to);
    const style = styleFor(i, step.side);
    const ang = Math.atan2(to.y - from.y, to.x - from.x);
    const mid = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
    return {
      index: i,
      side: step.side,
      label: INDEX_LABELS[i],
      from,
      to,
      mid,
      angle: ang,
      color: style.color,
      width: style.width,
      dash: style.dash,
      thin: style.thin,
      startRing: { x: from.x, y: from.y, r: 13 },
      reticle: { x: to.x, y: to.y, r: 10 },
      captured: step.captured,
      capturedLabel: step.capturedLabel,
      check: step.check,
      mate: step.mate,
      notation: step.notation,
    };
  });
  return { title, arrows };
}

function measureWidth(ctx, str, size) {
  try {
    if (ctx && typeof ctx.measureText === 'function') {
      ctx.save();
      ctx.font = '700 ' + size + 'px ' + FONT;
      const w = ctx.measureText(String(str)).width;
      ctx.restore();
      return Number.isFinite(w) ? w : 0;
    }
  } catch (err) { /* 回退估算 */ }
  return Array.from(String(str)).length * size;
}

function drawTitle(ctx, title, alpha) {
  const w = measureWidth(ctx, title.text, title.size) + 24;
  const h = TITLE_H;
  const x = title.x - w / 2;
  const y = title.y - h / 2;
  ctx.save();
  ctx.globalAlpha *= alpha * 0.94;
  fillRR(ctx, x, y, w, h, 7, 'rgba(12,8,5,0.52)');
  strokeRR(ctx, x + 0.5, y + 0.5, w - 1, h - 1, 6.5, 'rgba(217,164,65,0.40)', 0.8);
  ctx.font = '700 ' + title.size + 'px ' + FONT;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(248,232,200,0.96)';
  ctx.fillText(title.text, title.x, title.y + 0.5);
  ctx.restore();
}

function drawArrowHead(ctx, ax, ay, ang, color, size) {
  ctx.beginPath();
  ctx.fillStyle = OUTLINE;
  ctx.moveTo(ax, ay);
  ctx.lineTo(ax - Math.cos(ang - 0.52) * (size + 2.4), ay - Math.sin(ang - 0.52) * (size + 2.4));
  ctx.lineTo(ax - Math.cos(ang + 0.52) * (size + 2.4), ay - Math.sin(ang + 0.52) * (size + 2.4));
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.fillStyle = color;
  ctx.moveTo(ax, ay);
  ctx.lineTo(ax - Math.cos(ang - 0.5) * size, ay - Math.sin(ang - 0.5) * size);
  ctx.lineTo(ax - Math.cos(ang + 0.5) * size, ay - Math.sin(ang + 0.5) * size);
  ctx.closePath();
  ctx.fill();
}

function drawStartRing(ctx, arrow) {
  const r = arrow.startRing;
  // 深色衬底 + 亮色本体（木色棋盘上保证对比）
  ring(ctx, r.x, r.y, r.r, OUTLINE, 3.6);
  ring(ctx, r.x, r.y, r.r, arrow.color, 2.2);
  fillCircle(ctx, r.x, r.y, 2.4, arrow.color);
}

function drawReticle(ctx, arrow) {
  const { x, y, r } = arrow.reticle;
  ring(ctx, x, y, r, OUTLINE, 4);
  ring(ctx, x, y, r, arrow.color, 2);
  ctx.save();
  ctx.lineCap = 'round';
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    ctx.moveTo(x + dx * (r + 2.4), y + dy * (r + 2.4));
    ctx.lineTo(x + dx * (r + 8), y + dy * (r + 8));
  }
  ctx.stroke();
  ctx.strokeStyle = arrow.color;
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    ctx.moveTo(x + dx * (r + 2.4), y + dy * (r + 2.4));
    ctx.lineTo(x + dx * (r + 8), y + dy * (r + 8));
  }
  ctx.stroke();
  ctx.restore();
}

function drawIndexBadge(ctx, arrow) {
  const { x, y } = arrow.mid;
  fillCircle(ctx, x, y, 8.2, INK);
  ring(ctx, x, y, 8.2, OUTLINE, 3);
  ring(ctx, x, y, 8.2, arrow.color, 1.6);
  ctx.save();
  ctx.font = '700 10px ' + FONT;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#fff3d6';
  ctx.fillText(arrow.label, x, y + 0.4);
  ctx.restore();
}

function labelText(ctx, text, x, y, color) {
  ctx.save();
  ctx.font = '700 10px ' + FONT;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 3;
  ctx.strokeStyle = 'rgba(20,10,5,0.85)';
  ctx.strokeText(text, x, y);
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
  ctx.restore();
}

function drawCaptureBurst(ctx, arrow, rng) {
  const { x, y } = arrow.reticle;
  ctx.save();
  ctx.lineCap = 'round';
  for (let i = 0; i < 8; i += 1) {
    const ang = (i / 8) * Math.PI * 2;
    const r0 = 10.5;
    const r1 = 15 + rng() * 6;
    ctx.beginPath();
    ctx.strokeStyle = 'rgba(28,12,6,0.75)';
    ctx.lineWidth = 4;
    ctx.moveTo(x + Math.cos(ang) * r0, y + Math.sin(ang) * r0);
    ctx.lineTo(x + Math.cos(ang) * r1, y + Math.sin(ang) * r1);
    ctx.stroke();
    ctx.beginPath();
    ctx.strokeStyle = 'rgba(255,120,84,0.98)';
    ctx.lineWidth = 2.2;
    ctx.moveTo(x + Math.cos(ang) * r0, y + Math.sin(ang) * r0);
    ctx.lineTo(x + Math.cos(ang) * r1, y + Math.sin(ang) * r1);
    ctx.stroke();
  }
  fillCircle(ctx, x, y, 3, 'rgba(255,140,100,1)');
  ctx.restore();
  if (arrow.capturedLabel) labelText(ctx, '吃' + arrow.capturedLabel, x + 13, y - 13, 'rgba(255,178,150,1)');
}

function drawCheckBadge(ctx, arrow, char, tone) {
  const x = arrow.reticle.x + 14;
  const y = arrow.reticle.y - 14;
  fillCircle(ctx, x, y, 8.6, 'rgba(12,7,4,0.88)');
  ring(ctx, x, y, 8.6, tone, 1.8);
  ctx.save();
  ctx.font = '700 10.5px ' + FONT;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = tone;
  ctx.fillText(char, x, y + 0.3);
  ctx.restore();
}

function drawArrow(ctx, arrow) {
  const { from, to, angle, color } = arrow;
  const r0 = arrow.startRing.r + 2;
  const r1 = arrow.reticle.r + 4;
  const sx = from.x + Math.cos(angle) * r0;
  const sy = from.y + Math.sin(angle) * r0;
  const ex = to.x - Math.cos(angle) * r1;
  const ey = to.y - Math.sin(angle) * r1;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  // 先画深色衬底，再画亮色本体（木色棋盘上保证对比）。
  ctx.lineWidth = arrow.width + 2.4;
  ctx.strokeStyle = OUTLINE;
  if (arrow.dash) ctx.setLineDash(arrow.dash);
  ctx.beginPath();
  ctx.moveTo(sx, sy);
  ctx.lineTo(ex, ey);
  ctx.stroke();
  ctx.lineWidth = arrow.width;
  ctx.strokeStyle = color;
  ctx.beginPath();
  ctx.moveTo(sx, sy);
  ctx.lineTo(ex, ey);
  ctx.stroke();
  ctx.setLineDash([]);
  drawArrowHead(ctx, ex, ey, angle, color, arrow.thin ? 8 : 9.5);
  ctx.restore();
}

function drawOneStep(ctx, arrow, alpha, reduced) {
  ctx.save();
  ctx.globalAlpha *= alpha;
  drawStartRing(ctx, arrow);
  drawArrow(ctx, arrow);
  drawReticle(ctx, arrow);
  drawIndexBadge(ctx, arrow);
  if (arrow.captured != null) {
    const rng = mulberry32((arrow.index + 1) * 977 + arrow.to);
    drawCaptureBurst(ctx, arrow, rng);
  } else if (arrow.capturedLabel) {
    // 只有 label 没有编码时也给出吃子标注（防御 AI 脏数据）
    labelText(ctx, '吃' + arrow.capturedLabel, arrow.reticle.x + 13, arrow.reticle.y - 13, 'rgba(255,178,150,1)');
  }
  if (arrow.mate) drawCheckBadge(ctx, arrow, '杀', '#ffd27a');
  else if (arrow.check) drawCheckBadge(ctx, arrow, '将', '#ff9a72');
  ctx.restore();
}

/**
 * 绘制推演层（棋盘层，画在棋子之后；不遮挡棋子识别）。
 * opts: { steps, revealT=0, reduced=false, forced=null, alpha=1 }
 * 返回 { title, drawn }（drawn=已绘制步数），无 ctx/无合法步骤返回 null。
 */
export function drawForecastLayer(ctx, opts = {}) {
  try {
    if (!ctx || typeof ctx.save !== 'function') return null;
    const o = opts && typeof opts === 'object' ? opts : {};
    const steps = normalizeForecastSteps(o.steps);
    if (!steps.length) return null;
    const lay = layoutForecast(steps);
    const alpha = clamp(Number.isFinite(Number(o.alpha)) ? Number(o.alpha) : 1);
    if (alpha <= 0) return { title: lay.title, drawn: 0 };
    const count = Math.min(steps.length, revealStepCount(o.revealT, o));
    ctx.save();
    ctx.globalAlpha *= alpha;
    drawTitle(ctx, lay.title, 1);
    ctx.restore();
    for (let i = 0; i < count; i += 1) {
      let local = 1;
      if (o.forced == null && !o.reduced) {
        const t = Number(o.revealT);
        const time = Number.isFinite(t) ? t : 0;
        local = clamp((time - i * FORECAST_REVEAL_INTERVAL + 0.1) / 0.1);
      }
      try {
        drawOneStep(ctx, lay.arrows[i], local, !!o.reduced);
      } catch (err) { /* 单步失败不影响其它步 */ }
    }
    return { title: lay.title, drawn: count };
  } catch (err) {
    return null;
  }
}

export default {
  FORECAST_REVEAL_INTERVAL, FORECAST_TITLE, FORECAST_MAX_STEPS,
  normalizeForecastSteps, revealStepCount, layoutForecast, drawForecastLayer,
};
