// 弈境·中国象棋 —— 视觉主题基础层。
// 宣纸暖木 + 朱红印章 + 描金；零资产、纯 Canvas 2D，Node/浏览器双端安全。
// 这里只放色板、数学/路径原语、字体、共享控件（按钮/印章/图标/背景层），
// 具体棋盘与棋子分别在 board.js / pieces.js。

export const TAU = Math.PI * 2;

export const FONT = "'CJK', 'Noto Serif CJK SC', 'Songti SC', 'Noto Serif', serif";
export const FONT_SANS = "'CJK', 'Noto Sans CJK SC', 'PingFang SC', sans-serif";

export const C = {
  bg0: '#080605',
  bg1: '#120c08',
  bg2: '#1e150e',
  bg3: '#2a1d12',
  frame0: '#74502e',
  frame1: '#4d2f18',
  frame2: '#2d1a0c',
  surface0: '#f2e2bc',
  surface1: '#e8d2a4',
  surface2: '#d9bb85',
  surfaceDeep: '#c6a267',
  line: '#5b3a1b',
  lineSoft: 'rgba(91,58,27,0.55)',
  lineLight: 'rgba(255,240,210,0.22)',
  ink: '#221d16',
  inkSoft: '#4b3c2a',
  gold: '#d9a441',
  goldHi: '#f5d08a',
  goldSoft: 'rgba(217,164,65,0.55)',
  goldDeep: '#9a6d21',
  verm: '#b3351f',
  vermHi: '#d9593a',
  vermDeep: '#7c1c10',
  paper: '#f4e6c8',
  text: '#f2e6cc',
  muted: '#b9a684',
  dim: '#897a5f',
  faint: '#5f5446',
  jade: '#8fae6e',
  jadeDim: 'rgba(143,174,110,0.6)',
};

// ---------------------------------------------------------------------------
// 数学 / 缓动
// ---------------------------------------------------------------------------

export function clamp(v, a = 0, b = 1) {
  return v < a ? a : v > b ? b : v;
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function easeOutCubic(t) {
  return 1 - Math.pow(1 - clamp(t), 3);
}

export function easeInOutCubic(t) {
  const x = clamp(t);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

export function easeOutQuad(t) {
  const x = clamp(t);
  return 1 - (1 - x) * (1 - x);
}

export function easeOutBack(t) {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  const x = clamp(t) - 1;
  return 1 + c3 * x * x * x + c1 * x * x;
}

/** 确定性伪随机（纹理/星点用，同一 seed 每帧一致）。 */
export function mulberry32(seed) {
  let s = (seed >>> 0) || 1;
  return function rng() {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 正弦脉冲 0..1（呼吸/闪烁），t 单位秒。 */
export function pulse(t, speed = 1, phase = 0) {
  return 0.5 + 0.5 * Math.sin(t * speed * TAU + phase);
}

// ---------------------------------------------------------------------------
// 路径原语（不依赖 ctx.roundRect，Node 安全）
// ---------------------------------------------------------------------------

export function rr(ctx, x, y, w, h, r = 0) {
  const radius = Math.max(0, Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2));
  ctx.beginPath();
  if (radius <= 0.01) {
    ctx.rect(x, y, w, h);
    return;
  }
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

export function fillRR(ctx, x, y, w, h, r, fill) {
  rr(ctx, x, y, w, h, r);
  ctx.fillStyle = fill;
  ctx.fill();
}

export function strokeRR(ctx, x, y, w, h, r, stroke, lw = 1) {
  rr(ctx, x, y, w, h, r);
  ctx.strokeStyle = stroke;
  ctx.lineWidth = lw;
  ctx.stroke();
}

export function circle(ctx, x, y, r) {
  ctx.beginPath();
  ctx.arc(x, y, Math.max(0, r), 0, TAU);
}

export function fillCircle(ctx, x, y, r, fill) {
  circle(ctx, x, y, r);
  ctx.fillStyle = fill;
  ctx.fill();
}

export function ring(ctx, x, y, r, color, lw = 1) {
  circle(ctx, x, y, r);
  ctx.strokeStyle = color;
  ctx.lineWidth = lw;
  ctx.stroke();
}

/** 椭圆路径（兼容没有 ctx.ellipse 的实现）。 */
export function ellipsePath(ctx, x, y, rx, ry, rotation = 0) {
  if (typeof ctx.ellipse === 'function') {
    ctx.beginPath();
    ctx.ellipse(x, y, Math.max(0.01, rx), Math.max(0.01, ry), rotation, 0, TAU);
    return;
  }
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rotation);
  ctx.scale(1, ry / Math.max(0.01, rx));
  ctx.beginPath();
  ctx.arc(0, 0, Math.max(0.01, rx), 0, TAU);
  ctx.restore();
}

/** 柔和椭圆投影（不用 shadowBlur，性能与跨端一致）。 */
export function softShadow(ctx, x, y, rx, ry, alpha = 0.4, color = '0,0,0') {
  const g = ctx.createRadialGradient(x, y, Math.max(0.01, rx * 0.15), x, y, rx);
  g.addColorStop(0, 'rgba(' + color + ',' + alpha + ')');
  g.addColorStop(0.62, 'rgba(' + color + ',' + alpha * 0.55 + ')');
  g.addColorStop(1, 'rgba(' + color + ',0)');
  ctx.save();
  ellipsePath(ctx, x, y, rx, ry);
  ctx.fillStyle = g;
  ctx.fill();
  ctx.restore();
}

/** 径向柔光；color 里用 ALPHA 占位。 */
export function softGlow(ctx, x, y, radius, color, alpha = 0.35) {
  if (radius <= 0) return;
  const g = ctx.createRadialGradient(x, y, radius * 0.05, x, y, radius);
  g.addColorStop(0, color.replace('ALPHA', String(alpha)));
  g.addColorStop(0.55, color.replace('ALPHA', String(alpha * 0.45)));
  g.addColorStop(1, color.replace('ALPHA', '0'));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, TAU);
  ctx.fill();
}

/** 描金细节线：主线 + 下方一道暗影，做出金丝压进木头的感觉。 */
export function goldRule(ctx, x1, y1, x2, y2, alpha = 0.5, lw = 1) {
  ctx.save();
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(0,0,0,0.35)';
  ctx.lineWidth = lw + 0.8;
  ctx.beginPath();
  ctx.moveTo(x1, y1 + 0.7);
  ctx.lineTo(x2, y2 + 0.7);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(232,186,105,' + alpha + ')';
  ctx.lineWidth = lw;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
  ctx.restore();
}

/** 金色菱形分隔装饰。 */
export function diamond(ctx, cx, cy, size, color) {
  ctx.beginPath();
  ctx.moveTo(cx, cy - size);
  ctx.lineTo(cx + size, cy);
  ctx.lineTo(cx, cy + size);
  ctx.lineTo(cx - size, cy);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
}

// ---------------------------------------------------------------------------
// 文字
// ---------------------------------------------------------------------------

/**
 * 统一文字绘制。
 * opts: {size=14, weight=600, color, align='center', baseline='middle', alpha=1,
 *        spacing=0（字间距，>0 时逐字绘制）, family=FONT, shadow=null, maxWidth=0}
 */
export function text(ctx, str, x, y, opts = {}) {
  const size = opts.size == null ? 14 : opts.size;
  const weight = opts.weight == null ? 600 : opts.weight;
  const align = opts.align || 'center';
  const baseline = opts.baseline || 'middle';
  const spacing = opts.spacing || 0;
  const alpha = opts.alpha == null ? 1 : opts.alpha;
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.font = weight + ' ' + size + 'px ' + (opts.family || FONT);
  ctx.fillStyle = opts.color || C.text;
  ctx.textBaseline = baseline;
  if (opts.shadow) {
    ctx.shadowColor = opts.shadow.color || 'rgba(0,0,0,0.55)';
    ctx.shadowBlur = opts.shadow.blur == null ? 3 : opts.shadow.blur;
    ctx.shadowOffsetX = opts.shadow.x || 0;
    ctx.shadowOffsetY = opts.shadow.y == null ? 1 : opts.shadow.y;
  }
  if (!spacing) {
    ctx.textAlign = align;
    if (opts.maxWidth) ctx.fillText(str, x, y, opts.maxWidth);
    else ctx.fillText(str, x, y);
    ctx.restore();
    return ctx.measureText(str).width;
  }
  const chars = Array.from(String(str));
  const widths = [];
  let total = 0;
  ctx.textAlign = 'left';
  for (let i = 0; i < chars.length; i += 1) {
    const w = ctx.measureText(chars[i]).width;
    widths.push(w);
    total += w;
  }
  total += spacing * (chars.length - 1);
  let cx = align === 'center' ? x - total / 2 : align === 'right' ? x - total : x;
  for (let i = 0; i < chars.length; i += 1) {
    ctx.fillText(chars[i], cx, y);
    cx += widths[i] + spacing;
  }
  ctx.restore();
  return total;
}

/** 刻字效果：浅色下沉阴影 + 主色字。 */
export function engraveText(ctx, str, x, y, opts = {}) {
  const size = opts.size == null ? 14 : opts.size;
  ctx.save();
  ctx.font = (opts.weight == null ? 600 : opts.weight) + ' ' + size + 'px ' + (opts.family || FONT);
  ctx.textAlign = opts.align || 'center';
  ctx.textBaseline = opts.baseline || 'middle';
  ctx.globalAlpha *= opts.alpha == null ? 1 : opts.alpha;
  ctx.fillStyle = opts.highlight || 'rgba(255,246,224,0.38)';
  ctx.fillText(str, x + (opts.dx == null ? 0.6 : opts.dx), y + (opts.dy == null ? 0.9 : opts.dy));
  ctx.fillStyle = opts.color || C.line;
  ctx.fillText(str, x, y);
  ctx.restore();
}

// ---------------------------------------------------------------------------
// 静态层缓存：浏览器用离屏 canvas 只画一次；Node（无 document）回退直绘。
// ---------------------------------------------------------------------------

/**
 * 创建一个离屏画布：浏览器 OffscreenCanvas → DOM canvas → Node（@napi-rs/canvas）
 * 主画布同款构造器。全部失败返回 null，调用方逐帧直绘即可（无头也能跑）。
 */
export function createOffscreen(game, w, h) {
  const width = Math.max(1, Math.round(w));
  const height = Math.max(1, Math.round(h));
  try {
    if (typeof OffscreenCanvas !== 'undefined') {
      const oc = new OffscreenCanvas(width, height);
      if (oc && typeof oc.getContext === 'function') return oc;
    }
  } catch (err) {
    /* 继续尝试下一种 */
  }
  try {
    if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
      const cv = document.createElement('canvas');
      cv.width = width;
      cv.height = height;
      if (cv && typeof cv.getContext === 'function') return cv;
    }
  } catch (err) {
    /* 继续尝试下一种 */
  }
  try {
    const main = game && game.renderer && game.renderer.canvas;
    const Ctor = main && main.constructor;
    if (typeof Ctor === 'function') {
      const cv = new Ctor(width, height);
      if (cv && typeof cv.getContext === 'function') return cv;
    }
  } catch (err) {
    /* 不支持离屏 */
  }
  return null;
}

/**
 * createCachedLayer(game, w, h, paint) -> { draw(ctx, dx, dy), invalidate() }
 * paint(ctx) 以局部坐标 (0,0) 为左上角绘制 w×h 内容。
 */
export function createCachedLayer(game, w, h, paint) {
  const dpr = (game && game.renderer && game.renderer.dpr) || 1;
  const quality = Math.min(3, Math.max(1, dpr));
  let cache = null;
  let attempted = false;

  function build() {
    attempted = true;
    try {
      const cv = createOffscreen(game, w * quality, h * quality);
      if (!cv) return null;
      const c = cv.getContext('2d');
      if (!c) return null;
      c.scale(quality, quality);
      paint(c);
      return cv;
    } catch (err) {
      return null;
    }
  }

  return {
    draw(ctx, dx = 0, dy = 0) {
      if (!attempted) cache = build();
      if (cache) {
        ctx.save();
        ctx.imageSmoothingEnabled = true;
        if (typeof ctx.imageSmoothingQuality !== 'undefined') ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(cache, dx, dy, w, h);
        ctx.restore();
        return;
      }
      ctx.save();
      ctx.translate(dx, dy);
      paint(ctx);
      ctx.restore();
    },
    invalidate() {
      cache = null;
      attempted = false;
    },
  };
}

// ---------------------------------------------------------------------------
// 图标（纯路径，不依赖 emoji / 字体）
// ---------------------------------------------------------------------------

/**
 * drawIcon(ctx, name, cx, cy, size, color)
 * name: speaker / speaker-off / help / lock / check / chevron / back / reset / play
 */
export function drawIcon(ctx, name, cx, cy, size, color) {
  const s = size;
  const h = s / 2;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = Math.max(1, s * 0.085);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (name === 'speaker' || name === 'speaker-off') {
    ctx.beginPath();
    ctx.moveTo(cx - h * 0.62, cy - h * 0.26);
    ctx.lineTo(cx - h * 0.3, cy - h * 0.26);
    ctx.lineTo(cx + h * 0.06, cy - h * 0.62);
    ctx.lineTo(cx + h * 0.06, cy + h * 0.62);
    ctx.lineTo(cx - h * 0.3, cy + h * 0.26);
    ctx.lineTo(cx - h * 0.62, cy + h * 0.26);
    ctx.closePath();
    ctx.fill();
    if (name === 'speaker') {
      ctx.beginPath();
      ctx.arc(cx + h * 0.1, cy, h * 0.36, -0.9, 0.9);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx + h * 0.1, cy, h * 0.66, -0.8, 0.8);
      ctx.stroke();
    } else {
      ctx.strokeStyle = '#d9593a';
      ctx.lineWidth = Math.max(1.2, s * 0.1);
      ctx.beginPath();
      ctx.moveTo(cx - h * 0.52, cy + h * 0.46);
      ctx.lineTo(cx + h * 0.66, cy - h * 0.52);
      ctx.stroke();
    }
  } else if (name === 'help') {
    ctx.beginPath();
    ctx.arc(cx, cy, h * 0.82, 0, TAU);
    ctx.stroke();
    ctx.font = '700 ' + Math.round(s * 0.95) + 'px ' + FONT;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('?', cx, cy + s * 0.02);
  } else if (name === 'lock') {
    ctx.lineWidth = Math.max(1.2, s * 0.11);
    ctx.beginPath();
    ctx.arc(cx, cy - h * 0.2, h * 0.42, Math.PI * 1.02, Math.PI * 1.98);
    ctx.stroke();
    fillRR(ctx, cx - h * 0.62, cy - h * 0.16, h * 1.24, h * 0.9, h * 0.16, color);
    fillCircle(ctx, cx, cy + h * 0.26, h * 0.12, 'rgba(20,14,9,0.9)');
  } else if (name === 'check') {
    ctx.lineWidth = Math.max(1.6, s * 0.14);
    ctx.beginPath();
    ctx.moveTo(cx - h * 0.62, cy + h * 0.02);
    ctx.lineTo(cx - h * 0.16, cy + h * 0.46);
    ctx.lineTo(cx + h * 0.66, cy - h * 0.46);
    ctx.stroke();
  } else if (name === 'chevron') {
    ctx.lineWidth = Math.max(1.4, s * 0.13);
    ctx.beginPath();
    ctx.moveTo(cx - h * 0.22, cy - h * 0.5);
    ctx.lineTo(cx + h * 0.3, cy);
    ctx.lineTo(cx - h * 0.22, cy + h * 0.5);
    ctx.stroke();
  } else if (name === 'back') {
    ctx.lineWidth = Math.max(1.5, s * 0.14);
    ctx.beginPath();
    ctx.moveTo(cx + h * 0.26, cy - h * 0.5);
    ctx.lineTo(cx - h * 0.3, cy);
    ctx.lineTo(cx + h * 0.26, cy + h * 0.5);
    ctx.stroke();
  } else if (name === 'reset') {
    ctx.lineWidth = Math.max(1.4, s * 0.12);
    ctx.beginPath();
    ctx.arc(cx, cy, h * 0.66, -Math.PI * 0.35, Math.PI * 1.35);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx + h * 0.5, cy - h * 0.86);
    ctx.lineTo(cx + h * 0.86, cy - h * 0.34);
    ctx.lineTo(cx + h * 0.2, cy - h * 0.26);
    ctx.closePath();
    ctx.fill();
  } else if (name === 'play') {
    ctx.beginPath();
    ctx.moveTo(cx - h * 0.42, cy - h * 0.62);
    ctx.lineTo(cx + h * 0.7, cy);
    ctx.lineTo(cx - h * 0.42, cy + h * 0.62);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

// ---------------------------------------------------------------------------
// 朱红印章
// ---------------------------------------------------------------------------

/**
 * drawSeal(ctx, cx, cy, size, char, opts)
 * opts: {angle=-0.045, alpha=1, charSize=size*0.62, color=C.verm, glow=true, shadow=true}
 */
export function drawSeal(ctx, cx, cy, size, char, opts = {}) {
  const angle = opts.angle == null ? -0.045 : opts.angle;
  const alpha = opts.alpha == null ? 1 : opts.alpha;
  const body = opts.color || C.verm;
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.translate(cx, cy);
  ctx.rotate(angle);

  if (opts.glow !== false) {
    softGlow(ctx, 0, 0, size * 1.02, 'rgba(179,53,31,ALPHA)', 0.22);
  }
  if (opts.shadow !== false) {
    ctx.save();
    ctx.translate(size * 0.02, size * 0.055);
    fillRR(ctx, -size / 2, -size / 2, size, size, size * 0.11, 'rgba(0,0,0,0.38)');
    ctx.restore();
  }

  const half = size / 2;
  const j = size * 0.035;
  ctx.beginPath();
  ctx.moveTo(-half + j, -half);
  ctx.lineTo(half - j * 0.6, -half + j * 0.3);
  ctx.lineTo(half, half - j);
  ctx.lineTo(half - j * 0.8, half);
  ctx.lineTo(-half + j * 0.5, half - j * 0.4);
  ctx.lineTo(-half, -half + j * 0.8);
  ctx.closePath();
  const g = ctx.createLinearGradient(-half, -half, half, half);
  g.addColorStop(0, opts.colorTop || '#c8402a');
  g.addColorStop(0.55, body);
  g.addColorStop(1, opts.colorBottom || '#8e2114');
  ctx.fillStyle = g;
  ctx.fill();

  ctx.globalAlpha *= 0.75;
  ctx.lineWidth = Math.max(1, size * 0.022);
  ctx.strokeStyle = 'rgba(250,232,196,0.42)';
  ctx.beginPath();
  ctx.rect(-half + size * 0.06, -half + size * 0.06, size * 0.88, size * 0.88);
  ctx.stroke();
  ctx.globalAlpha /= 0.75;

  const cs = opts.charSize == null ? size * 0.6 : opts.charSize;
  ctx.font = '700 ' + Math.round(cs) + 'px ' + (opts.family || FONT);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = opts.textColor || '#f8ecd3';
  ctx.fillText(char, 0, size * 0.015);

  const rng = mulberry32(Math.round(size * 131 + char.charCodeAt(0)));
  ctx.fillStyle = 'rgba(0,0,0,0.16)';
  for (let i = 0; i < 5; i += 1) {
    const edge = i % 4;
    const t = rng();
    const d = size * 0.055;
    const px = edge === 0 || edge === 2 ? -half + size * 0.12 + t * size * 0.76 : edge === 1 ? half - d : -half;
    const py = edge === 1 || edge === 3 ? -half + size * 0.12 + t * size * 0.76 : edge === 0 ? -half : half - d;
    ctx.fillRect(px, py, d, d);
  }
  ctx.restore();
}

// ---------------------------------------------------------------------------
// 共享控件：按钮
// ---------------------------------------------------------------------------

function measureTextWidth(ctx, str, size, weight) {
  if (!str) return 0;
  ctx.save();
  ctx.font = weight + ' ' + size + 'px ' + FONT;
  const w = ctx.measureText(str).width;
  ctx.restore();
  return w;
}

/**
 * drawButton(ctx, b, st)
 * b: {x,y,w,h,r=13, variant:'primary'|'ghost'|'danger'|'link', label, sub, icon,
 *      iconColor, labelSize, subSize, alpha, letterSpacing}
 * st: {pressed:0..1, disabled:false, focus:false}
 */
export function drawButton(ctx, b, st = {}) {
  const pressed = clamp(st.pressed || 0);
  const alpha = b.alpha == null ? 1 : b.alpha;
  const r = b.r == null ? 13 : b.r;
  const x = b.x;
  const w = b.w;
  const h = b.h;
  const y = b.y;
  const disabled = !!st.disabled;
  if (alpha <= 0.001) return;

  ctx.save();
  ctx.globalAlpha *= alpha;
  if (disabled) ctx.globalAlpha *= 0.5;

  if (b.variant === 'link') {
    const baseY = y + h / 2;
    text(ctx, b.label, b.x + b.w / 2, baseY, {
      size: b.labelSize || 11,
      weight: 500,
      color: st.pressed ? '#d9593a' : b.color || C.dim,
      spacing: 1,
    });
    if (b.underline !== false) {
      const tw = measureTextWidth(ctx, b.label, b.labelSize || 11, 500);
      goldRule(ctx, b.x + w / 2 - tw / 2, baseY + 10, b.x + w / 2 + tw / 2, baseY + 10, 0.16);
    }
    ctx.restore();
    return;
  }

  const lift = pressed * 2.2;
  const yy = y + lift;
  const scale = 1 - pressed * 0.012;
  ctx.translate(x + w / 2, yy + h / 2);
  ctx.scale(scale, scale);
  ctx.translate(-(x + w / 2), -(yy + h / 2));

  if (b.variant === 'primary') {
    softGlow(ctx, x + w / 2, yy + h / 2, w * 0.62, 'rgba(200,74,44,ALPHA)', 0.16 + (1 - pressed) * 0.06);
    fillRR(ctx, x, yy + 3.2, w, h, r, 'rgba(62,14,6,0.85)');
    const g = ctx.createLinearGradient(x, yy, x, yy + h);
    g.addColorStop(0, pressed ? '#b34528' : '#d3613c');
    g.addColorStop(0.42, pressed ? '#9c2c17' : '#b83a20');
    g.addColorStop(1, pressed ? '#7e1a0c' : '#8d2212');
    fillRR(ctx, x, yy, w, h, r, g);
    ctx.save();
    rr(ctx, x + 1, yy + 1, w - 2, h - 2, r - 1);
    ctx.clip();
    const gloss = ctx.createLinearGradient(x, yy, x, yy + h * 0.52);
    gloss.addColorStop(0, 'rgba(255,224,180,0.30)');
    gloss.addColorStop(1, 'rgba(255,224,180,0)');
    ctx.fillStyle = gloss;
    ctx.fillRect(x, yy, w, h * 0.55);
    ctx.restore();
    strokeRR(ctx, x + 0.6, yy + 0.6, w - 1.2, h - 1.2, r - 0.6, 'rgba(247,203,124,' + (0.5 + (1 - pressed) * 0.16) + ')', 1.2);
    ctx.strokeStyle = 'rgba(247,211,142,0.32)';
    ctx.lineWidth = 1;
    const cxd = 8;
    for (const sgn of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
      const bx = sgn[0] === 1 ? x + cxd + 3 : x + w - cxd - 3;
      const by = sgn[1] === 1 ? yy + cxd : yy + h - cxd;
      ctx.beginPath();
      ctx.moveTo(bx - sgn[0] * 3, by);
      ctx.lineTo(bx, by);
      ctx.lineTo(bx, by - sgn[1] * 3);
      ctx.stroke();
    }
  } else if (b.variant === 'danger') {
    softGlow(ctx, x + w / 2, yy + h / 2, w * 0.55, 'rgba(200,70,40,ALPHA)', 0.13);
    fillRR(ctx, x, yy + 2.6, w, h, r, 'rgba(50,10,5,0.8)');
    const g = ctx.createLinearGradient(x, yy, x, yy + h);
    g.addColorStop(0, pressed ? '#a32f1c' : '#c1472a');
    g.addColorStop(1, pressed ? '#761407' : '#8c1f10');
    fillRR(ctx, x, yy, w, h, r, g);
    strokeRR(ctx, x + 0.6, yy + 0.6, w - 1.2, h - 1.2, r - 0.6, 'rgba(245,190,120,0.55)', 1.1);
  } else {
    const fill = st.focus ? 'rgba(217,164,65,0.14)' : 'rgba(244,230,200,' + (0.05 + (1 - pressed) * 0.015) + ')';
    fillRR(ctx, x, yy + 1.6, w, h, r, 'rgba(0,0,0,0.28)');
    fillRR(ctx, x, yy, w, h, r, fill);
    ctx.save();
    rr(ctx, x + 1, yy + 1, w - 2, h - 2, r - 1);
    ctx.clip();
    const gloss = ctx.createLinearGradient(x, yy, x, yy + h * 0.6);
    gloss.addColorStop(0, 'rgba(255,246,220,0.10)');
    gloss.addColorStop(1, 'rgba(255,246,220,0)');
    ctx.fillStyle = gloss;
    ctx.fillRect(x, yy, w, h * 0.6);
    ctx.restore();
    strokeRR(ctx, x + 0.5, yy + 0.5, w - 1, h - 1, r - 0.5, 'rgba(217,164,65,' + (st.focus ? 0.5 : 0.27) + ')', 1);
  }

  const cx = x + w / 2;
  const cy = yy + h / 2;
  const iconSize = b.iconSize || (b.sub ? 14 : 13);
  let labelX = cx;
  if (b.icon) {
    const gap = b.iconGap == null ? 7 : b.iconGap;
    const labelWidth = measureTextWidth(ctx, b.label || '', b.labelSize || 14, 600);
    const total = iconSize + gap + labelWidth;
    const startX = cx - total / 2;
    drawIcon(ctx, b.icon, startX + iconSize / 2, cy - (b.sub ? 3 : 0), iconSize, b.iconColor || (b.variant === 'primary' ? C.paper : C.muted));
    labelX = startX + iconSize + gap + labelWidth / 2;
  }
  if (b.label) {
    text(ctx, b.label, labelX, cy - (b.sub ? 7 : 0), {
      size: b.labelSize || (b.variant === 'primary' ? 17 : 13.5),
      weight: b.variant === 'primary' ? 700 : 600,
      color: b.labelColor || (b.variant === 'primary' ? '#fff2d8' : C.text),
      spacing: b.letterSpacing == null ? (b.variant === 'primary' ? 2 : 0.5) : b.letterSpacing,
      shadow: b.variant === 'primary' ? { color: 'rgba(70,16,6,0.45)', blur: 2, y: 1 } : null,
    });
  }
  if (b.sub) {
    text(ctx, b.sub, labelX, cy + 12.5, {
      size: b.subSize || 9.5,
      weight: 500,
      color: b.variant === 'primary' ? 'rgba(255,238,208,0.74)' : C.dim,
      spacing: 1,
    });
  }
  ctx.restore();
}

// ---------------------------------------------------------------------------
// 场景背景（深色木/墨底 + 淡棋盘 + 水墨光晕 + 暗角）
// ---------------------------------------------------------------------------

/**
 * paintSceneBackdrop(ctx, opts)
 * opts: {width=360, height=640, watermark='弈', wmSize=330, wmX, wmY,
 *        grid=true, glowTop=true, seed=7}
 */
export function paintSceneBackdrop(ctx, opts = {}) {
  const w = opts.width || 360;
  const h = opts.height || 640;
  const rng = mulberry32(opts.seed == null ? 7 : opts.seed);

  const base = ctx.createLinearGradient(0, 0, 0, h);
  base.addColorStop(0, '#231810');
  base.addColorStop(0.34, '#1a120c');
  base.addColorStop(0.72, '#120d09');
  base.addColorStop(1, '#0a0705');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, w, h);

  if (opts.glowTop !== false) {
    const top = ctx.createRadialGradient(w * 0.5, h * 0.13, 10, w * 0.5, h * 0.13, w * 0.9);
    top.addColorStop(0, 'rgba(217,164,65,0.13)');
    top.addColorStop(0.55, 'rgba(180,120,50,0.05)');
    top.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = top;
    ctx.fillRect(0, 0, w, h);
  }
  const bottom = ctx.createRadialGradient(w * 0.86, h * 0.94, 8, w * 0.86, h * 0.94, w * 0.8);
  bottom.addColorStop(0, 'rgba(160,50,28,0.11)');
  bottom.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = bottom;
  ctx.fillRect(0, 0, w, h);

  if (opts.grid !== false) {
    ctx.save();
    ctx.strokeStyle = 'rgba(217,176,96,0.05)';
    ctx.lineWidth = 1;
    const x0 = w / 2 - 4 * 44;
    const y0 = h / 2 - 4.5 * 52;
    for (let i = 0; i < 9; i += 1) {
      ctx.beginPath();
      ctx.moveTo(x0 + i * 44, y0);
      ctx.lineTo(x0 + i * 44, y0 + 9 * 52);
      ctx.stroke();
    }
    for (let i = 0; i < 10; i += 1) {
      ctx.beginPath();
      ctx.moveTo(x0, y0 + i * 52);
      ctx.lineTo(x0 + 8 * 44, y0 + i * 52);
      ctx.stroke();
    }
    ctx.restore();
  }

  for (let i = 0; i < 4; i += 1) {
    const gx = rng() * w;
    const gy = rng() * h;
    const gr = 90 + rng() * 160;
    const g = ctx.createRadialGradient(gx, gy, 4, gx, gy, gr);
    const light = i % 2 === 0;
    g.addColorStop(0, light ? 'rgba(120,86,48,0.04)' : 'rgba(0,0,0,0.075)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }

  if (opts.watermark) {
    ctx.save();
    ctx.globalAlpha = opts.wmAlpha == null ? 0.028 : opts.wmAlpha;
    ctx.font = '700 ' + (opts.wmSize || 300) + 'px ' + FONT;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.translate(opts.wmX == null ? w / 2 : opts.wmX, opts.wmY == null ? h * 0.42 : opts.wmY);
    ctx.rotate(opts.wmAngle == null ? -0.055 : opts.wmAngle);
    ctx.fillStyle = '#f0d9a8';
    ctx.fillText(opts.watermark, 0, 0);
    ctx.restore();
  }

  ctx.save();
  for (let i = 0; i < 170; i += 1) {
    const x = rng() * w;
    const y = rng() * h;
    const a = 0.012 + rng() * 0.022;
    ctx.fillStyle = 'rgba(240,214,168,' + a + ')';
    ctx.fillRect(x, y, 1, 1);
  }
  ctx.restore();

  const vg = ctx.createRadialGradient(w / 2, h * 0.46, h * 0.26, w / 2, h * 0.46, h * 0.78);
  vg.addColorStop(0, 'rgba(0,0,0,0)');
  vg.addColorStop(0.72, 'rgba(0,0,0,0.22)');
  vg.addColorStop(1, 'rgba(0,0,0,0.58)');
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, w, h);

  const edgeTop = ctx.createLinearGradient(0, 0, 0, 44);
  edgeTop.addColorStop(0, 'rgba(0,0,0,0.42)');
  edgeTop.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = edgeTop;
  ctx.fillRect(0, 0, w, 44);
  const edgeBottom = ctx.createLinearGradient(0, h - 64, 0, h);
  edgeBottom.addColorStop(0, 'rgba(0,0,0,0)');
  edgeBottom.addColorStop(1, 'rgba(0,0,0,0.5)');
  ctx.fillStyle = edgeBottom;
  ctx.fillRect(0, h - 64, w, 64);
}

/** 顶部返回按钮 / 标题栏通用底板。 */
export function drawTopChrome(ctx, opts = {}) {
  const backPressed = clamp(opts.backPressed || 0);
  const back = opts.back || { x: 14, y: 14, w: 42, h: 38 };
  fillRR(ctx, back.x, back.y + 1.5, back.w, back.h, 11, 'rgba(0,0,0,0.3)');
  fillRR(ctx, back.x, back.y, back.w, back.h, 11, 'rgba(244,230,200,0.06)');
  strokeRR(ctx, back.x + 0.5, back.y + 0.5, back.w - 1, back.h - 1, 10.5, 'rgba(217,164,65,0.26)', 1);
  drawIcon(ctx, 'back', back.x + back.w / 2 + 1, back.y + back.h / 2, 14, backPressed ? C.goldHi : C.muted);
  if (opts.title) {
    text(ctx, opts.title, opts.titleX == null ? 68 : opts.titleX, opts.titleY == null ? 30 : opts.titleY, {
      size: opts.titleSize || 20,
      weight: 700,
      color: C.text,
      align: 'left',
      spacing: 2,
      shadow: { color: 'rgba(0,0,0,0.4)', blur: 2, y: 1 },
    });
  }
  if (opts.sub) {
    text(ctx, opts.sub, opts.titleX == null ? 68 : opts.titleX, opts.subY == null ? 49 : opts.subY, {
      size: 9.5,
      weight: 500,
      color: C.dim,
      align: 'left',
      spacing: 0.5,
    });
  }
  if (opts.rightTop) {
    text(ctx, opts.rightTop, opts.rightX == null ? 346 : opts.rightX, opts.rightTopY == null ? 27 : opts.rightTopY, {
      size: 12,
      weight: 600,
      color: C.gold,
      align: 'right',
      spacing: 0.5,
    });
  }
  if (opts.rightSub) {
    text(ctx, opts.rightSub, opts.rightX == null ? 346 : opts.rightX, opts.rightSubY == null ? 45 : opts.rightSubY, {
      size: 9.5,
      weight: 500,
      color: C.dim,
      align: 'right',
      spacing: 0.5,
    });
  }
  if (opts.rule !== false) {
    goldRule(ctx, 14, opts.ruleY == null ? 62 : opts.ruleY, 346, opts.ruleY == null ? 62 : opts.ruleY, 0.18, 1);
  }
}

/** 轻量 toast（顶部/底部通用）。返回绘制宽度。 */
export function drawToast(ctx, msg, x, y, maxW, alpha = 1) {
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.font = '600 11.5px ' + FONT;
  const tw = ctx.measureText(msg).width;
  const w = Math.min(maxW, tw + 34);
  const h = 32;
  const bx = x - w / 2;
  ctx.translate(0, (1 - alpha) * -6);
  fillRR(ctx, bx, y + 2, w, h, h / 2, 'rgba(0,0,0,0.42)');
  fillRR(ctx, bx, y, w, h, h / 2, 'rgba(24,17,11,0.95)');
  strokeRR(ctx, bx + 0.5, y + 0.5, w - 1, h - 1, h / 2 - 0.5, 'rgba(217,164,65,0.38)', 1);
  fillCircle(ctx, bx + 13, y + h / 2, 2, 'rgba(217,164,65,0.85)');
  text(ctx, msg, x + 4, y + h / 2 + 0.5, { size: 11.5, weight: 600, color: '#ecdcb8', spacing: 0.4 });
  ctx.restore();
  return w;
}

/** 模态层底板（含遮罩、描金外框、角落装饰）。 */
export function drawModalFrame(ctx, rect, opts = {}) {
  const x = rect.x;
  const y = rect.y;
  const w = rect.w;
  const h = rect.h;
  const r = opts.r == null ? 16 : opts.r;
  ctx.fillStyle = 'rgba(6,4,3,0.74)';
  ctx.fillRect(0, 0, 360, 640);
  softShadow(ctx, x + w / 2, y + h / 2 + 8, w * 0.62, h * 0.55, 0.5);
  const g = ctx.createLinearGradient(x, y, x, y + h);
  g.addColorStop(0, '#2a1d12');
  g.addColorStop(0.6, '#1c130c');
  g.addColorStop(1, '#140e09');
  fillRR(ctx, x, y, w, h, r, g);
  strokeRR(ctx, x + 0.5, y + 0.5, w - 1, h - 1, r - 0.5, 'rgba(217,164,65,0.42)', 1.2);
  strokeRR(ctx, x + 4.5, y + 4.5, w - 9, h - 9, r - 3.5, 'rgba(217,164,65,0.13)', 1);
  ctx.strokeStyle = 'rgba(240,199,120,0.5)';
  ctx.lineWidth = 1.2;
  const d = 11;
  for (const sgn of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
    const cxc = sgn[0] === 1 ? x + 9 : x + w - 9;
    const cyc = sgn[1] === 1 ? y + 9 : y + h - 9;
    ctx.beginPath();
    ctx.moveTo(cxc - sgn[0] * d, cyc);
    ctx.lineTo(cxc, cyc);
    ctx.lineTo(cxc, cyc - sgn[1] * d);
    ctx.stroke();
  }
  return rect;
}
