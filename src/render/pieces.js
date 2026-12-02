// 棋子：象牙木圆子，径向渐变 + 高光 + 侧边厚度 + 阴刻汉字。
// 浏览器把每枚棋子预渲染进离屏 canvas（按 dpr 超采样），frame 里只 drawImage；
// Node 无 document 时直接矢量绘制，保证无头快照与浏览器观感一致。
import { pieceLabel } from '../rules/index.js';
import { FONT, TAU, ellipsePath, mulberry32, createOffscreen } from './theme.js';

/** 视觉半径：略小于 config 的 15.5，给木框留呼吸；落子命中仍由 config 决定。 */
export const PIECE_R = 12.2;
const PAD = 5.5;
const SIZE = Math.ceil((PIECE_R + PAD) * 2);

const FACE = {
  red: ['#fcf1d4', '#f6e5bd', '#ecd2a0', '#d9b87e', '#bd9456'],
  black: ['#f9f1dc', '#f1e4c6', '#e5d0a6', '#d1b783', '#b8925a'],
};

function paintDisc(ctx, piece) {
  const isRed = piece > 0;
  const r = PIECE_R;
  const face = isRed ? FACE.red : FACE.black;
  const label = pieceLabel(piece);

  // 落影（椭圆柔光）
  const sh = ctx.createRadialGradient(0, r * 0.46, r * 0.2, 0, r * 0.46, r * 1.2);
  sh.addColorStop(0, 'rgba(30,17,6,0.5)');
  sh.addColorStop(0.6, 'rgba(30,17,6,0.24)');
  sh.addColorStop(1, 'rgba(30,17,6,0)');
  ctx.save();
  ellipsePath(ctx, 0, r * 0.5, r * 1.18, r * 0.92);
  ctx.fillStyle = sh;
  ctx.fill();
  ctx.restore();

  // 侧边厚度（底部露出一线木色）
  ctx.beginPath();
  ctx.arc(0, 1.9, r, 0, TAU);
  ctx.fillStyle = isRed ? '#7d5226' : '#6b4a28';
  ctx.fill();

  // 正面
  const g = ctx.createRadialGradient(-r * 0.34, -r * 0.42, r * 0.08, 0, r * 0.06, r * 1.02);
  g.addColorStop(0, face[0]);
  g.addColorStop(0.4, face[1]);
  g.addColorStop(0.72, face[2]);
  g.addColorStop(0.9, face[3]);
  g.addColorStop(1, face[4]);
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, TAU);
  ctx.fillStyle = g;
  ctx.fill();

  // 底部内阴影，增加圆子体积
  const bg = ctx.createRadialGradient(0, r * 0.62, r * 0.1, 0, r * 0.5, r * 1.12);
  bg.addColorStop(0, 'rgba(150,100,44,0)');
  bg.addColorStop(0.7, 'rgba(140,90,38,0.06)');
  bg.addColorStop(1, 'rgba(112,68,26,0.28)');
  ctx.save();
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, TAU);
  ctx.clip();
  ctx.fillStyle = bg;
  ctx.fillRect(-r, -r, r * 2, r * 2);
  ctx.restore();

  // 左上加光（釉面）
  ctx.save();
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, TAU);
  ctx.clip();
  const gloss = ctx.createRadialGradient(-r * 0.36, -r * 0.46, r * 0.05, -r * 0.36, -r * 0.46, r * 0.98);
  gloss.addColorStop(0, 'rgba(255,255,250,0.34)');
  gloss.addColorStop(0.5, 'rgba(255,255,248,0.08)');
  gloss.addColorStop(1, 'rgba(255,255,248,0)');
  ctx.fillStyle = gloss;
  ctx.fillRect(-r, -r, r * 2, r * 2);
  ctx.restore();

  // 极淡木纹圆环
  const rng = mulberry32(isRed ? 11 : 23);
  ctx.save();
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, TAU);
  ctx.clip();
  for (let i = 0; i < 3; i += 1) {
    const rr0 = r * (0.25 + i * 0.23);
    ctx.beginPath();
    ctx.arc(rng() * 2 - 1, rng() * 2 - 1, rr0, 0, TAU);
    ctx.strokeStyle = 'rgba(132,86,34,0.055)';
    ctx.lineWidth = 0.8 + rng() * 0.8;
    ctx.stroke();
  }
  ctx.restore();

  // 外圈 + 内圈
  ctx.beginPath();
  ctx.arc(0, 0, r - 0.6, 0, TAU);
  ctx.strokeStyle = 'rgba(84,50,19,0.68)';
  ctx.lineWidth = 1.25;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(0, 0, r - 3.1, 0, TAU);
  ctx.strokeStyle = isRed ? 'rgba(150,38,22,0.62)' : 'rgba(58,42,24,0.62)';
  ctx.lineWidth = 1.15;
  ctx.stroke();

  // 上缘高光弧
  ctx.beginPath();
  ctx.arc(0, 0, r - 2.1, -2.72, -1.12);
  ctx.strokeStyle = isRed ? 'rgba(255,252,240,0.55)' : 'rgba(255,252,240,0.5)';
  ctx.lineWidth = 1.25;
  ctx.lineCap = 'round';
  ctx.stroke();
  // 下缘反光
  ctx.beginPath();
  ctx.arc(0, 0, r - 2.1, 0.55, 1.55);
  ctx.strokeStyle = 'rgba(90,54,20,0.16)';
  ctx.stroke();

  // 阴刻汉字：下沉浅色边 + 主色字 + 细描加粗
  const size = Math.round(r * 1.5);
  ctx.font = '700 ' + size + 'px ' + FONT;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(255,250,232,0.42)';
  ctx.fillText(label, 0.6, 0.85);
  ctx.fillStyle = isRed ? '#a3281a' : '#272118';
  ctx.fillText(label, 0, 0.2);
  ctx.strokeStyle = isRed ? 'rgba(120,26,14,0.55)' : 'rgba(28,22,15,0.5)';
  ctx.lineWidth = 0.55;
  ctx.strokeText(label, 0, 0.2);
}

export function createPiecePainter(game) {
  const dpr = (game && game.renderer && game.renderer.dpr) || 1;
  const quality = Math.min(4, Math.max(2, dpr * 1.5));
  const cache = new Map();

  function sprite(piece) {
    let cv = cache.get(piece);
    if (cv !== undefined) return cv;
    try {
      cv = createOffscreen(game, SIZE * quality, SIZE * quality);
      const c = cv ? cv.getContext('2d') : null;
      if (!cv || !c) {
        cv = null;
      } else {
        c.scale(quality, quality);
        c.translate(SIZE / 2, SIZE / 2);
        paintDisc(c, piece);
      }
    } catch (err) {
      cv = null;
    }
    cache.set(piece, cv);
    return cv;
  }

  return {
    size: SIZE,
    radius: PIECE_R,
    /**
     * draw(ctx, piece, x, y, opts)
     * opts: {scale=1, alpha=1}
     */
    draw(ctx, piece, x, y, opts = {}) {
      if (!piece) return;
      const scale = opts.scale == null ? 1 : opts.scale;
      const alpha = opts.alpha == null ? 1 : opts.alpha;
      if (alpha <= 0.002) return;
      const cv = sprite(piece);
      if (cv) {
        ctx.save();
        ctx.globalAlpha *= alpha;
        ctx.imageSmoothingEnabled = true;
        if (typeof ctx.imageSmoothingQuality !== 'undefined') ctx.imageSmoothingQuality = 'high';
        const w = SIZE * scale;
        ctx.drawImage(cv, x - w / 2, y - w / 2, w, w);
        ctx.restore();
        return;
      }
      ctx.save();
      ctx.globalAlpha *= alpha;
      ctx.translate(x, y);
      if (scale !== 1) ctx.scale(scale, scale);
      paintDisc(ctx, piece);
      ctx.restore();
    },
    invalidate() {
      cache.clear();
    },
  };
}
