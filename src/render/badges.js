// 未读红点 / NEW 标签 / 数量徽标：收藏感知的轻量视觉组件。
// 纯 Canvas 2D + theme 原语，Node / 浏览器双端安全；不依赖任何存档结构（调用方传计数）。
import { fillCircle, fillRR, ring, strokeRR, text, softGlow, clamp } from './theme.js';

/** 红点：用于「有未读内容」的入口。cx/cy 为圆心。 */
export function drawNewDot(ctx, cx, cy, r = 3.2, opts = {}) {
  if (r <= 0) return;
  const color = opts.color || '#d9593a';
  ctx.save();
  if (opts.glow !== false) softGlow(ctx, cx, cy, r * 3.4, 'rgba(217,64,40,ALPHA)', 0.4);
  fillCircle(ctx, cx, cy, r, color);
  ring(ctx, cx, cy, r, 'rgba(255,232,196,0.55)', 0.8);
  fillCircle(ctx, cx - r * 0.22, cy - r * 0.26, r * 0.32, 'rgba(255,244,220,0.85)');
  ctx.restore();
}

/** 数量徽标：未读数（1..max，超过显示 max+）。 */
export function drawCountBadge(ctx, cx, cy, count, opts = {}) {
  const n = Math.max(0, Math.floor(Number(count) || 0));
  if (n <= 0) return;
  const max = opts.max == null ? 9 : opts.max;
  const label = n > max ? max + '+' : String(n);
  const r = opts.r == null ? (label.length > 1 ? 7.2 : 6.2) : opts.r;
  ctx.save();
  softGlow(ctx, cx, cy, r * 3, 'rgba(217,64,40,ALPHA)', 0.42);
  fillCircle(ctx, cx, cy, r, '#c2412a');
  ring(ctx, cx, cy, r, 'rgba(255,232,196,0.6)', 0.9);
  text(ctx, label, cx, cy + 0.3, {
    size: label.length > 1 ? r * 1.18 : r * 1.3,
    weight: 700, color: '#fff3dc', spacing: 0,
  });
  ctx.restore();
}

/** 「新」标签：用在卡片右上角。返回实际宽度，便于避让。 */
export function drawNewTag(ctx, x, y, opts = {}) {
  const label = opts.label || '新';
  const h = opts.h == null ? 11 : opts.h;
  const size = opts.size == null ? 7 : opts.size;
  ctx.save();
  ctx.font = '700 ' + size + 'px "CJK", serif';
  const w = Math.max(h + 4, Math.ceil(ctx.measureText(label).width) + 9);
  const r = h / 2;
  if (opts.glow !== false) softGlow(ctx, x + w / 2, y + h / 2, h * 2.2, 'rgba(217,64,40,ALPHA)', 0.35);
  fillRR(ctx, x, y, w, h, r, opts.bg || '#b3351f');
  strokeRR(ctx, x + 0.5, y + 0.5, w - 1, h - 1, r - 0.5, 'rgba(255,224,180,0.55)', 0.8);
  text(ctx, label, x + w / 2, y + h / 2 + 0.3, { size, weight: 700, color: '#ffe9c8', spacing: 0 });
  ctx.restore();
  return w;
}

/** 「NEW」英文小标签（更省宽），返回宽度。 */
export function drawNewEnTag(ctx, x, y, opts = {}) {
  return drawNewTag(ctx, x, y, Object.assign({ label: 'NEW', size: 6.2, h: 10 }, opts));
}

/** 在矩形右上角画「新」标签（自动留 4px 内边距）。 */
export function drawNewTagInRect(ctx, rect, opts = {}) {
  const w = drawNewTag(ctx, rect.x + rect.w - 24, rect.y + 4, opts);
  void clamp;
  return w;
}
