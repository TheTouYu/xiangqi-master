// v1.4 军师点拨面板（契约 §14.4）。
// 对局底部卷轴卡片：走法记谱 + 一句话结论 + 2-3 条理由 + 预计变化 + 棋理。
// 纯渲染模块：不读 DOM/存储、不 import skins.js；Node 无 document 环境安全。
// 布局全部走纯函数（可注入 measure），绘制只消费布局结果，保证 360×640 不溢出。
import {
  C, FONT, clamp, easeOutCubic, text, fillRR, strokeRR, fillCircle, ring,
  goldRule, diamond, softGlow, softShadow, drawSeal,
} from './theme.js';

/** 面板占据底部信息区（不遮棋盘：棋盘底 y=444）。 */
export const COACH_PANEL = { x: 10, y: 446, w: 340, h: 174 };

/** 关闭 × 热区（≥32×32，契约 §14.4）。 */
export const COACH_DISMISS = { x: 306, y: 452, w: 34, h: 34 };

/** 入场时长（秒）：0.18s 上滑淡入。 */
export const COACH_ENTER_DURATION = 0.18;

const PAD_X = 16;
const LEFT = COACH_PANEL.x + PAD_X;              // 26
const RIGHT = COACH_PANEL.x + COACH_PANEL.w - PAD_X; // 334
const TITLE_Y = COACH_PANEL.y + 16;              // 462
const MOVE_Y = COACH_PANEL.y + 51;               // 497
const RULE_Y = COACH_PANEL.y + 64;               // 510
const REASON_TOP = COACH_PANEL.y + 75;           // 521
const REASON_STEP = 16.5;
const LINE_Y = COACH_PANEL.y + 124;              // 570
const TIP_Y = COACH_PANEL.y + 143;               // 589

const NOTATION_SIZE = 19.5;
const VERDICT_SIZE = 10.5;
const REASON_SIZE = 9.5;
const LINE_SIZE = 9;
const TIP_SIZE = 9;

const REASON_ICONS = {
  攻: { bg: 'rgba(190,64,38,0.24)', line: 'rgba(214,110,78,0.72)', text: '#f0b090' },
  守: { bg: 'rgba(120,160,86,0.20)', line: 'rgba(159,196,124,0.62)', text: '#c8e0a8' },
  变: { bg: 'rgba(217,164,65,0.18)', line: 'rgba(232,186,105,0.62)', text: '#f0d49e' },
  理: { bg: 'rgba(176,156,116,0.16)', line: 'rgba(206,186,146,0.48)', text: '#e6d3ac' },
};

function pickIcon(icon) {
  return Object.prototype.hasOwnProperty.call(REASON_ICONS, icon) ? icon : '理';
}

/** 面板外框（纯数据）。 */
export function coachPanelRect() {
  return { x: COACH_PANEL.x, y: COACH_PANEL.y, w: COACH_PANEL.w, h: COACH_PANEL.h };
}

/** 关闭按钮热区（纯数据）。 */
export function coachDismissRect() {
  return { x: COACH_DISMISS.x, y: COACH_DISMISS.y, w: COACH_DISMISS.w, h: COACH_DISMISS.h };
}

/** 矩形命中（含边界）。 */
export function hitRect(rect, x, y) {
  if (!rect) return false;
  const px = Number(x);
  const py = Number(y);
  if (!Number.isFinite(px) || !Number.isFinite(py)) return false;
  return px >= rect.x && px <= rect.x + rect.w && py >= rect.y && py <= rect.y + rect.h;
}

/** 面板命中：返回 'dismiss' | 'panel' | null。 */
export function hitCoachPanel(rects, x, y) {
  if (!rects) return null;
  if (hitRect(rects.dismiss, x, y)) return 'dismiss';
  if (hitRect(rects.panel, x, y)) return 'panel';
  return null;
}

/** 默认 measure（无 canvas 的纯测试回退）：中文按 1em、其它按 0.56em 粗估，偏保守。 */
function fallbackMeasure(str, size) {
  const chars = Array.from(String(str == null ? '' : str));
  let w = 0;
  for (const ch of chars) w += /[\u2E80-\u9FFF\uF900-\uFAFF\uFF00-\uFFEF]/.test(ch) ? size : size * 0.56;
  return w;
}

/**
 * 归一化 lesson：空/非法返回 null；字段裁剪到契约上限（防御 AI 脏数据）。
 * 不改写内容语义，只保证渲染安全。
 */
export function normalizeLesson(lesson) {
  if (!lesson || typeof lesson !== 'object') return null;
  const from = Number(lesson.from);
  const to = Number(lesson.to);
  const hasMove = Number.isFinite(from) && Number.isFinite(to) && from >= 0 && to >= 0 && from !== to;
  const notation = typeof lesson.notation === 'string' ? lesson.notation.trim() : '';
  const verdict = typeof lesson.verdict === 'string' ? lesson.verdict.trim() : '';
  const reasons = [];
  if (Array.isArray(lesson.reasons)) {
    for (const raw of lesson.reasons) {
      if (!raw || typeof raw !== 'object') continue;
      const body = typeof raw.text === 'string' ? raw.text.trim() : '';
      if (!body) continue;
      reasons.push({ icon: pickIcon(raw.icon), text: body });
      if (reasons.length >= 3) break;
    }
  }
  const line = [];
  if (Array.isArray(lesson.line)) {
    for (const raw of lesson.line) {
      if (!raw || typeof raw !== 'object') continue;
      const body = typeof raw.notation === 'string' ? raw.notation.trim() : '';
      if (!body) continue;
      line.push({ side: raw.side === 'black' ? 'black' : 'red', notation: body });
      if (line.length >= 4) break;
    }
  }
  const tip = typeof lesson.tip === 'string' ? lesson.tip.trim() : '';
  if (!hasMove && !notation && !verdict && !reasons.length && !line.length && !tip) return null;
  return { from, to, notation, verdict, reasons, line, tip };
}

/** 归一化剩余次数：仅接受有限非负数，其余返回 null（不显示）。 */
export function normalizeRemaining(remaining) {
  const n = Number(remaining);
  if (!Number.isFinite(n)) return null;
  return Math.max(0, Math.floor(n));
}

/** 宽度内截断，超宽补「…」；maxWidth 过小返回空串。 */
export function truncateToWidth(str, measure, maxWidth, size, weight) {
  const m = typeof measure === 'function' ? measure : fallbackMeasure;
  const src = String(str == null ? '' : str);
  if (!src || !(maxWidth > 0)) return '';
  if (m(src, size, weight) <= maxWidth) return src;
  const chars = Array.from(src);
  const ell = '…';
  if (m(ell, size, weight) > maxWidth) return '';
  let lo = 0;
  let hi = chars.length - 1;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    const test = chars.slice(0, mid).join('') + ell;
    if (m(test, size, weight) <= maxWidth) lo = mid;
    else hi = mid - 1;
  }
  return chars.slice(0, Math.max(0, lo)).join('') + ell;
}

/**
 * 纯布局：返回所有文本的位置/宽度与热区，绘制层只按它落笔。
 * opts: { lesson, remaining, measure? }
 * 返回 null 当 lesson 无效。
 */
export function layoutCoachPanel(opts = {}) {
  const lesson = normalizeLesson(opts.lesson);
  if (!lesson) return null;
  const m = typeof opts.measure === 'function' ? opts.measure : fallbackMeasure;
  const remaining = normalizeRemaining(opts.remaining);
  const panel = coachPanelRect();
  const dismiss = coachDismissRect();

  const title = {
    kind: 'title', text: '军师点拨', x: LEFT + 24, y: TITLE_Y,
    size: 13, weight: 700, align: 'left', color: '#f0d49e',
  };
  title.width = m(title.text, title.size, title.weight);

  const usesText = remaining == null ? '' : '剩 ' + remaining + ' 次';
  const uses = usesText
    ? {
      kind: 'uses', text: usesText, x: dismiss.x - 10, y: TITLE_Y,
      size: 8.5, weight: 600, align: 'right',
      color: remaining > 0 ? 'rgba(196,174,138,0.82)' : 'rgba(190,120,96,0.9)',
    }
    : null;
  if (uses) uses.width = m(uses.text, uses.size, uses.weight);

  // 走法记谱（大字）+ 一句话结论（右对齐）。
  const notation = {
    kind: 'notation', text: truncateToWidth(lesson.notation, m, 118, NOTATION_SIZE, 700),
    x: LEFT, y: MOVE_Y, size: NOTATION_SIZE, weight: 700, align: 'left', color: '#f8e8c4',
  };
  notation.width = m(notation.text, notation.size, notation.weight);
  const verdictX = notation.text ? Math.min(RIGHT, LEFT + notation.width + 14) : LEFT;
  const verdictMax = Math.max(0, RIGHT - verdictX - (notation.text ? 0 : 0));
  const verdict = lesson.verdict
    ? {
      kind: 'verdict',
      text: truncateToWidth(lesson.verdict, m, notation.text ? verdictMax : RIGHT - LEFT, VERDICT_SIZE, 600),
      x: notation.text ? RIGHT : LEFT, y: MOVE_Y,
      size: VERDICT_SIZE, weight: 600, align: notation.text ? 'right' : 'left',
      color: 'rgba(232,201,138,0.95)',
    }
    : null;
  if (verdict) verdict.width = m(verdict.text, verdict.size, verdict.weight);

  const reasonMax = RIGHT - (LEFT + 20);
  const reasons = lesson.reasons.map((r, i) => {
    const row = {
      kind: 'reason', icon: r.icon, x: LEFT + 20, y: REASON_TOP + i * REASON_STEP,
      cx: LEFT + 7.5, cy: REASON_TOP + i * REASON_STEP,
      text: truncateToWidth(r.text, m, reasonMax, REASON_SIZE, 500),
      size: REASON_SIZE, weight: 500, align: 'left', color: 'rgba(228,214,186,0.94)',
    };
    row.width = m(row.text, row.size, row.weight);
    return row;
  });

  const lineChain = lesson.line.map((it) => it.notation).join(' → ');
  const prefixW = m('预计变化', 8, 500);
  const lineText = lineChain
    ? truncateToWidth(lineChain, m, RIGHT - (LEFT + prefixW + 10), LINE_SIZE, 500)
    : '';
  const line = lineText
    ? {
      kind: 'line', text: lineText, x: LEFT + prefixW + 10, y: LINE_Y,
      size: LINE_SIZE, weight: 500, align: 'left',
      color: 'rgba(216,192,152,0.92)', prefix: '预计变化',
      prefixX: LEFT, prefixY: LINE_Y, prefixSize: 8, prefixWeight: 500,
      prefixColor: 'rgba(170,152,120,0.78)',
    }
    : null;
  if (line) line.width = m(line.text, line.size, line.weight);

  const tipText = lesson.tip
    ? truncateToWidth(lesson.tip, m, RIGHT - (LEFT + 40), TIP_SIZE, 500)
    : '';
  const tip = tipText
    ? {
      kind: 'tip', text: tipText, x: LEFT + 40, y: TIP_Y,
      size: TIP_SIZE, weight: 500, align: 'left',
      color: 'rgba(226,208,172,0.9)',
    }
    : null;
  if (tip) tip.width = m(tip.text, tip.size, tip.weight);

  const texts = [title, uses, notation, verdict, line, tip]
    .concat(reasons)
    .filter(Boolean);

  return {
    panel, dismiss,
    title, uses, notation, verdict, reasons, line, tip,
    texts,
    inner: { left: LEFT, right: RIGHT, top: REASON_TOP, bottom: COACH_PANEL.y + COACH_PANEL.h },
  };
}

function measureWith(ctx) {
  return (str, size, weight) => {
    const s = String(str == null ? '' : str);
    if (!s) return 0;
    ctx.save();
    ctx.font = (weight == null ? 500 : weight) + ' ' + size + 'px ' + FONT;
    const w = ctx.measureText(s).width;
    ctx.restore();
    return w;
  };
}

function drawPanelBody(ctx, lay) {
  const p = lay.panel;
  softShadow(ctx, p.x + p.w / 2, p.y + p.h / 2 + 7, p.w * 0.56, p.h * 0.52, 0.45);
  fillRR(ctx, p.x, p.y + 2.6, p.w, p.h, 15, 'rgba(0,0,0,0.42)');
  const g = ctx.createLinearGradient(0, p.y, 0, p.y + p.h);
  g.addColorStop(0, '#332416');
  g.addColorStop(0.55, '#21170e');
  g.addColorStop(1, '#17100a');
  fillRR(ctx, p.x, p.y, p.w, p.h, 15, g);
  fillRR(ctx, p.x + 5, p.y + 5, p.w - 10, p.h - 10, 11, 'rgba(16,11,7,0.30)');
  softGlow(ctx, p.x + p.w / 2, p.y + 6, p.w * 0.44, 'rgba(232,186,105,ALPHA)', 0.10);

  strokeRR(ctx, p.x + 0.5, p.y + 0.5, p.w - 1, p.h - 1, 14.5, 'rgba(217,164,65,0.52)', 1.2);
  strokeRR(ctx, p.x + 4.5, p.y + 4.5, p.w - 9, p.h - 9, 10.5, 'rgba(217,164,65,0.13)', 1);

  // 左侧卷轴轴杆：细金杆 + 两端菱形，点出「卷轴」质感。
  const barG = ctx.createLinearGradient(0, p.y + 14, 0, p.y + p.h - 14);
  barG.addColorStop(0, 'rgba(232,186,105,0.55)');
  barG.addColorStop(0.5, 'rgba(217,164,65,0.30)');
  barG.addColorStop(1, 'rgba(232,186,105,0.50)');
  fillRR(ctx, p.x + 2.4, p.y + 14, 2.4, p.h - 28, 1.2, barG);
  diamond(ctx, p.x + 3.6, p.y + 12.4, 2.6, 'rgba(240,196,110,0.62)');
  diamond(ctx, p.x + 3.6, p.y + p.h - 12.4, 2.6, 'rgba(240,196,110,0.62)');

  // 四角细饰（与模态框同语言，但更轻）。
  ctx.save();
  ctx.strokeStyle = 'rgba(240,199,120,0.30)';
  ctx.lineWidth = 1;
  const d = 8;
  for (const sgn of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
    const cxc = sgn[0] === 1 ? p.x + 9 : p.x + p.w - 9;
    const cyc = sgn[1] === 1 ? p.y + 9 : p.y + p.h - 9;
    ctx.beginPath();
    ctx.moveTo(cxc - sgn[0] * d, cyc);
    ctx.lineTo(cxc, cyc);
    ctx.lineTo(cxc, cyc - sgn[1] * d);
    ctx.stroke();
  }
  ctx.restore();
}

function drawDismiss(ctx, lay) {
  const d = lay.dismiss;
  fillRR(ctx, d.x, d.y + 1.2, d.w, d.h, 10, 'rgba(0,0,0,0.30)');
  fillRR(ctx, d.x, d.y, d.w, d.h, 10, 'rgba(244,230,200,0.055)');
  strokeRR(ctx, d.x + 0.5, d.y + 0.5, d.w - 1, d.h - 1, 9.5, 'rgba(217,164,65,0.26)', 1);
  const cx = d.x + d.w / 2;
  const cy = d.y + d.h / 2;
  ctx.save();
  ctx.strokeStyle = 'rgba(238,216,174,0.88)';
  ctx.lineWidth = 1.6;
  ctx.lineCap = 'round';
  const s = 4.6;
  ctx.beginPath();
  ctx.moveTo(cx - s, cy - s);
  ctx.lineTo(cx + s, cy + s);
  ctx.moveTo(cx + s, cy - s);
  ctx.lineTo(cx - s, cy + s);
  ctx.stroke();
  ctx.restore();
}

function drawContent(ctx, lay, t) {
  // 标题行：小朱印「军」+ 标题 + 剩余次数。
  const title = lay.title;
  const sealX = lay.inner.left + 9;
  softGlow(ctx, sealX, title.y, 15, 'rgba(190,64,38,ALPHA)', 0.16 + 0.05 * (0.5 + 0.5 * Math.sin(t * 2.2)));
  drawSeal(ctx, sealX, title.y, 17, '军', {
    angle: -0.06, glow: false, shadow: false, charSize: 10.5,
  });
  text(ctx, title.text, title.x, title.y, {
    size: title.size, weight: title.weight, color: title.color, align: 'left', spacing: 2.2,
    shadow: { color: 'rgba(0,0,0,0.4)', blur: 2, y: 1 },
  });
  if (lay.uses) {
    text(ctx, lay.uses.text, lay.uses.x, lay.uses.y, {
      size: lay.uses.size, weight: lay.uses.weight, color: lay.uses.color, align: 'right', spacing: 0.5,
    });
  }
  drawDismiss(ctx, lay);

  // 记谱大字 + 结论。
  const notation = lay.notation;
  if (notation.text) {
    text(ctx, notation.text, notation.x, notation.y, {
      size: notation.size, weight: notation.weight, color: notation.color, align: 'left',
      spacing: 1.4, maxWidth: RIGHT - LEFT,
      shadow: { color: 'rgba(0,0,0,0.5)', blur: 3, y: 1 },
    });
  }
  if (lay.verdict) {
    text(ctx, lay.verdict.text, lay.verdict.x, lay.verdict.y + 1, {
      size: lay.verdict.size, weight: lay.verdict.weight, color: lay.verdict.color,
      align: lay.verdict.align, spacing: 0.4, maxWidth: RIGHT - LEFT,
    });
  }

  goldRule(ctx, lay.inner.left, RULE_Y, lay.inner.right, RULE_Y, 0.16, 1);
  diamond(ctx, (lay.inner.left + lay.inner.right) / 2, RULE_Y, 2.2, 'rgba(232,190,110,0.42)');

  // 2-3 条理由：攻/守/变/理 小圆标。
  for (const row of lay.reasons) {
    const tone = REASON_ICONS[row.icon] || REASON_ICONS.理;
    fillCircle(ctx, row.cx, row.cy, 7.5, tone.bg);
    ring(ctx, row.cx, row.cy, 7.5, tone.line, 0.8);
    ctx.save();
    ctx.font = '700 7.5px ' + FONT;
    ctx.fillStyle = tone.text;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(row.icon, row.cx, row.cy + 0.3);
    ctx.restore();
    text(ctx, row.text, row.x, row.cy + 0.3, {
      size: row.size, weight: row.weight, color: row.color, align: 'left',
      spacing: 0.3, maxWidth: lay.inner.right - row.x,
    });
  }

  // 预计变化。
  if (lay.line) {
    text(ctx, lay.line.prefix, lay.line.prefixX, lay.line.prefixY, {
      size: lay.line.prefixSize, weight: lay.line.prefixWeight, color: lay.line.prefixColor,
      align: 'left', spacing: 0.2,
    });
    text(ctx, lay.line.text, lay.line.x, lay.line.y, {
      size: lay.line.size, weight: lay.line.weight, color: lay.line.color, align: 'left',
      spacing: 0.2, maxWidth: lay.inner.right - lay.line.x,
    });
  }

  // 棋理：小金标 + 一句可迁移的道理。
  if (lay.tip) {
    fillRR(ctx, lay.inner.left, lay.tip.y - 7, 30, 14, 7, 'rgba(217,164,65,0.12)');
    strokeRR(ctx, lay.inner.left + 0.5, lay.tip.y - 6.5, 29, 13, 6.5, 'rgba(217,164,65,0.34)', 0.8);
    text(ctx, '棋理', lay.inner.left + 15, lay.tip.y + 0.3, {
      size: 7.2, weight: 700, color: '#e8c98a', spacing: 0.6,
    });
    text(ctx, lay.tip.text, lay.tip.x, lay.tip.y, {
      size: lay.tip.size, weight: lay.tip.weight, color: lay.tip.color, align: 'left',
      spacing: 0.3, maxWidth: lay.inner.right - lay.tip.x,
    });
  }
}

/**
 * 画军师点拨面板。
 * opts: { lesson, remaining, t=0, enterT=COACH_ENTER_DURATION }
 * 返回 { panel, dismiss }（面板可见/可关闭热区）；lesson 为空返回 null。
 */
export function drawCoachPanel(ctx, opts = {}) {
  if (!ctx || typeof ctx.save !== 'function') return null;
  const lay = layoutCoachPanel({
    lesson: opts.lesson,
    remaining: opts.remaining,
    measure: measureWith(ctx),
  });
  if (!lay) return null;

  const enterT = Number.isFinite(Number(opts.enterT)) ? Number(opts.enterT) : COACH_ENTER_DURATION;
  const t = Number.isFinite(Number(opts.t)) ? Number(opts.t) : 0;
  const k = easeOutCubic(clamp(enterT / COACH_ENTER_DURATION));

  ctx.save();
  ctx.globalAlpha *= k;
  ctx.translate(0, (1 - k) * 14);
  drawPanelBody(ctx, lay);
  drawContent(ctx, lay, t);
  ctx.restore();

  return { panel: coachPanelRect(), dismiss: coachDismissRect() };
}
