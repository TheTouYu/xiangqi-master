// 棋子：木/玉/琉璃圆子，径向渐变 + 高光 + 侧边厚度 + 阴刻汉字。
// 材质与字色来自 src/render/skins.js 的棋子 token（piece.ivory 与 v1.0 写死色值 1:1）；
// 精灵缓存按 token.id 失效重建。浏览器预渲染进离屏 canvas；Node 无 document 时矢量直绘。
import { pieceLabel } from '../rules/index.js';
import { FONT, TAU, ellipsePath, mulberry32, createOffscreen } from './theme.js';
import { getPieceSkin } from './skins.js';

/** 视觉半径：略小于 config 的 15.5，给木框留呼吸；落子命中仍由 config 决定。 */
export const PIECE_R = 12.2;
const PAD = 5.5;
const SIZE = Math.ceil((PIECE_R + PAD) * 2);

function paintDisc(ctx, piece, t) {
  const isRed = piece > 0;
  const r = PIECE_R;
  const face = isRed ? t.faces.red : t.faces.black;
  const label = pieceLabel(piece);
  const innerRing = isRed ? t.innerRing.red : t.innerRing.black;
  const hiArc = isRed ? t.hiArc.red : t.hiArc.black;
  const labelColor = isRed ? t.label.red : t.label.black;
  const labelStroke = isRed ? t.labelStroke.red : t.labelStroke.black;

  // 落影（椭圆柔光）
  const sh = ctx.createRadialGradient(0, r * 0.46, r * 0.2, 0, r * 0.46, r * 1.2);
  sh.addColorStop(0, 'rgba(' + t.shadowRGB + ',0.5)');
  sh.addColorStop(0.6, 'rgba(' + t.shadowRGB + ',0.24)');
  sh.addColorStop(1, 'rgba(' + t.shadowRGB + ',0)');
  ctx.save();
  ellipsePath(ctx, 0, r * 0.5, r * 1.18, r * 0.92);
  ctx.fillStyle = sh;
  ctx.fill();
  ctx.restore();

  // 侧边厚度（底部露出一线底色）
  ctx.beginPath();
  ctx.arc(0, 1.9, r, 0, TAU);
  ctx.fillStyle = isRed ? t.side.red : t.side.black;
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
  bg.addColorStop(0, t.bottom[0]);
  bg.addColorStop(0.7, t.bottom[1]);
  bg.addColorStop(1, t.bottom[2]);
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
  gloss.addColorStop(0, t.gloss[0]);
  gloss.addColorStop(0.5, t.gloss[1]);
  gloss.addColorStop(1, t.gloss[2]);
  ctx.fillStyle = gloss;
  ctx.fillRect(-r, -r, r * 2, r * 2);
  ctx.restore();

  // 极淡纹理圆环
  const rng = mulberry32(isRed ? 11 : 23);
  ctx.save();
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, TAU);
  ctx.clip();
  for (let i = 0; i < 3; i += 1) {
    const rr0 = r * (0.25 + i * 0.23);
    ctx.beginPath();
    ctx.arc(rng() * 2 - 1, rng() * 2 - 1, rr0, 0, TAU);
    ctx.strokeStyle = t.woodRing;
    ctx.lineWidth = 0.8 + rng() * 0.8;
    ctx.stroke();
  }
  ctx.restore();

  // 外圈 + 内圈（外圈线宽可按 token 加粗：浅色棋盘上保证外缘看得见）
  ctx.beginPath();
  ctx.arc(0, 0, r - 0.6, 0, TAU);
  ctx.strokeStyle = t.outerRing;
  ctx.lineWidth = t.outerRingWidth == null ? 1.25 : t.outerRingWidth;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(0, 0, r - 3.1, 0, TAU);
  ctx.strokeStyle = innerRing;
  ctx.lineWidth = 1.15;
  ctx.stroke();

  // 上缘高光弧
  ctx.beginPath();
  ctx.arc(0, 0, r - 2.1, -2.72, -1.12);
  ctx.strokeStyle = hiArc;
  ctx.lineWidth = 1.25;
  ctx.lineCap = 'round';
  ctx.stroke();
  // 下缘反光
  ctx.beginPath();
  ctx.arc(0, 0, r - 2.1, 0.55, 1.55);
  ctx.strokeStyle = t.lowArc;
  ctx.stroke();

  // 可选外发光（琉璃）
  if (t.glow) {
    ctx.save();
    ctx.globalAlpha *= 0.5;
    const gl = ctx.createRadialGradient(0, 0, r * 0.72, 0, 0, r * 1.28);
    gl.addColorStop(0, 'rgba(0,0,0,0)');
    gl.addColorStop(0.35, t.glow);
    gl.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = gl;
    ctx.beginPath();
    ctx.arc(0, 0, r * 1.3, 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  // 字底衬（可选）：在字口周围压暗/提亮一档，深色子面与浅色子面都更清楚。
  // 默认 piece.ivory 不带该字段 → 完全保持 v1.0 原观感。
  if (t.labelPad) {
    const padRgb = isRed ? t.labelPad.red : t.labelPad.black;
    if (padRgb) {
      const peak = t.labelPad.alpha == null ? 0.4 : t.labelPad.alpha;
      ctx.save();
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, TAU);
      ctx.clip();
      const pad = ctx.createRadialGradient(0, r * 0.04, r * 0.02, 0, r * 0.04, r * 0.96);
      pad.addColorStop(0, 'rgba(' + padRgb + ',' + peak + ')');
      pad.addColorStop(0.58, 'rgba(' + padRgb + ',' + peak * 0.46 + ')');
      pad.addColorStop(1, 'rgba(' + padRgb + ',0)');
      ctx.fillStyle = pad;
      ctx.fillRect(-r, -r, r * 2, r * 2);
      ctx.restore();
    }
  }

  // 阴刻汉字：可选的暗/亮字晕 + 下沉浅色边 + 主色字 + 细描加粗
  const size = Math.round(r * 1.5);
  ctx.font = '700 ' + size + 'px ' + FONT;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = t.engraveHi;
  ctx.fillText(label, 0.6, 0.85);
  const halo = t.labelHalo ? (isRed ? t.labelHalo.red : t.labelHalo.black) : null;
  if (halo) {
    ctx.strokeStyle = halo;
    ctx.lineWidth = 2.3;
    ctx.strokeText(label, 0, 0.2);
  }
  ctx.fillStyle = labelColor;
  ctx.fillText(label, 0, 0.2);
  ctx.strokeStyle = labelStroke;
  ctx.lineWidth = t.labelStrokeWidth == null ? 0.55 : t.labelStrokeWidth;
  ctx.strokeText(label, 0, 0.2);
}

export function createPiecePainter(game) {
  const dpr = (game && game.renderer && game.renderer.dpr) || 1;
  const quality = Math.min(4, Math.max(2, dpr * 1.5));
  let activeToken = getPieceSkin(game);
  let activeId = activeToken.id;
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
        paintDisc(c, piece, activeToken);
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
      const token = getPieceSkin(game);
      if (token.id !== activeId) {
        activeId = token.id;
        activeToken = token;
        cache.clear();
      }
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
      paintDisc(ctx, piece, activeToken);
      ctx.restore();
    },
    invalidate() {
      cache.clear();
    },
    /** 当前棋子皮肤 id（调试/测试用）。 */
    skinId() { return activeId; },
  };
}
