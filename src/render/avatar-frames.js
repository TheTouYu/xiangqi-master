// src/render/avatar-frames.js — 头像框（v1.4 契约 §14.4）。
// 只装饰称号印章 / 头像的外圈：不遮挡印章文字、不改变任何数据或信息量；纯 Canvas 2D，Node / 浏览器双端安全。
// token.id 与 src/game/cosmetics.js 的 FRAMES 一一对应（启动期自检，多/少/改名都会立刻暴露）。
// 半径约定（size = 印章边长，与 drawSeal 的 size 同义）：
//   - 印章本体外接圆半径 = size * 0.707；所有装饰半径 ≥ size * 0.76，保证不压印章；
//   - 50px / 70px 两档下线条 ≥ 0.9 逻辑像素，缩略图（22–26px）也能看出形状差异。
import { FRAMES } from '../game/cosmetics.js';
import { TAU, ring, fillCircle, diamond, clamp, softGlow } from './theme.js';

export const DEFAULT_FRAME_ID = 'frame.simple';

/**
 * 头像框 token：rings 为同心圆环（rf=半径系数，相对 size），kind 决定外圈纹样。
 * glow 为柔光（可关）；所有色值自带 alpha，渲染层只叠加 globalAlpha 做整体淡入。
 */
export const FRAME_TOKENS = [
  {
    id: 'frame.simple',
    name: '素心环',
    kind: 'simple',
    rings: [
      { rf: 0.79, color: 'rgba(228,212,176,0.62)', lw: 1.3 },
      { rf: 0.875, color: 'rgba(228,212,176,0.22)', lw: 0.8 },
    ],
    accent: 'rgba(238,218,178,0.9)',
    accent2: 'rgba(238,218,178,0.42)',
    glow: null,
  },
  {
    id: 'frame.cloud',
    name: '流云纹',
    kind: 'cloud',
    rings: [
      { rf: 0.79, color: 'rgba(158,206,198,0.8)', lw: 1.25 },
      { rf: 0.885, color: 'rgba(158,206,198,0.24)', lw: 0.8 },
    ],
    accent: 'rgba(186,226,218,0.92)',
    accent2: 'rgba(120,176,168,0.7)',
    glow: 'rgba(120,200,190,ALPHA)',
  },
  {
    id: 'frame.bamboo',
    name: '竹节环',
    kind: 'bamboo',
    rings: [
      { rf: 0.79, color: 'rgba(166,196,112,0.82)', lw: 1.35 },
      { rf: 0.875, color: 'rgba(166,196,112,0.2)', lw: 0.8 },
    ],
    accent: 'rgba(196,222,142,0.95)',
    accent2: 'rgba(126,158,78,0.8)',
    glow: 'rgba(160,200,110,ALPHA)',
  },
  {
    id: 'frame.gold',
    name: '鎏金蟠龙',
    kind: 'gold',
    rings: [
      { rf: 0.775, color: 'rgba(240,196,110,0.92)', lw: 1.8 },
      { rf: 0.9, color: 'rgba(250,224,150,0.5)', lw: 0.9 },
      { rf: 0.73, color: 'rgba(240,196,110,0.22)', lw: 0.7 },
    ],
    accent: 'rgba(250,222,146,0.95)',
    accent2: 'rgba(206,150,60,0.9)',
    glow: 'rgba(240,196,110,ALPHA)',
  },
  {
    id: 'frame.star',
    name: '星穹环',
    kind: 'star',
    rings: [
      { rf: 0.79, color: 'rgba(150,186,240,0.78)', lw: 1.2 },
      { rf: 0.9, color: 'rgba(150,186,240,0.18)', lw: 0.8 },
    ],
    accent: 'rgba(214,232,255,0.95)',
    accent2: 'rgba(146,182,236,0.8)',
    glow: 'rgba(130,170,240,ALPHA)',
  },
  {
    id: 'frame.crane',
    name: '仙鹤衔芝',
    kind: 'crane',
    rings: [
      { rf: 0.79, color: 'rgba(236,240,246,0.82)', lw: 1.25 },
      { rf: 0.88, color: 'rgba(236,240,246,0.22)', lw: 0.8 },
    ],
    accent: 'rgba(248,250,252,0.96)',
    accent2: 'rgba(214,110,86,0.95)',
    glow: 'rgba(232,240,248,ALPHA)',
  },
];

// ---------------------------------------------------------------------------
// 启动期自检：token id 必须与 cosmetics FRAMES 完全一致。
// ---------------------------------------------------------------------------
(function assertFrameIds() {
  const defIds = FRAMES.map((d) => d.id).slice().sort();
  const tokenIds = FRAME_TOKENS.map((t) => t.id).slice().sort();
  const same = defIds.length === tokenIds.length && defIds.every((id, i) => id === tokenIds[i]);
  if (!same) throw new Error('[avatar-frames] frame ids 与 cosmetics.js 不一致: ' + defIds + ' vs ' + tokenIds);
})();

const FRAME_BY_ID = {};
for (const token of FRAME_TOKENS) FRAME_BY_ID[token.id] = token;

/** 按 id 取 token；未知 id 回退默认「素心环」（旧档/脏数据不崩）。 */
export function frameTokenById(id) {
  return FRAME_BY_ID[id] || FRAME_BY_ID[DEFAULT_FRAME_ID] || FRAME_TOKENS[0];
}

/** 头像框全部 token（与 cosmetics FRAMES 同序）。 */
export function frameTokenList() {
  return FRAME_TOKENS.slice();
}

// ---------------------------------------------------------------------------
// 纹样绘制（局部坐标以 (0,0) 为中心，size 为印章边长）
// ---------------------------------------------------------------------------

function starPath(ctx, cx, cy, r) {
  ctx.beginPath();
  ctx.moveTo(cx, cy - r);
  ctx.quadraticCurveTo(cx + r * 0.18, cy - r * 0.18, cx + r, cy);
  ctx.quadraticCurveTo(cx + r * 0.18, cy + r * 0.18, cx, cy + r);
  ctx.quadraticCurveTo(cx - r * 0.18, cy + r * 0.18, cx - r, cy);
  ctx.quadraticCurveTo(cx - r * 0.18, cy - r * 0.18, cx, cy - r);
  ctx.closePath();
}

function cloudCurl(ctx, u, color, lw) {
  ctx.strokeStyle = color;
  ctx.lineWidth = lw;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(0, 0, u * 2.1, Math.PI * 0.12, Math.PI * 1.12);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(u * 2.2, u * 1.35, u * 1.6, Math.PI * 1.0, Math.PI * 1.95);
  ctx.stroke();
  fillCircle(ctx, u * 1.35, u * 2.4, Math.max(0.7, u * 0.5), color);
}

function bambooLeaf(ctx, u, color, lw, flip) {
  ctx.strokeStyle = color;
  ctx.lineWidth = lw;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.bezierCurveTo(u * 1.6, -u * 1.1 * flip, u * 4.2, -u * 1.5 * flip, u * 5.4, -u * 2.9 * flip);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(u * 0.4, -u * 0.35 * flip);
  ctx.bezierCurveTo(u * 2.0, -u * 2.0 * flip, u * 3.0, -u * 2.6 * flip, u * 3.4, -u * 3.8 * flip);
  ctx.stroke();
}

function spiralCurl(ctx, u, color, lw) {
  ctx.strokeStyle = color;
  ctx.lineWidth = lw;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(0, 0, u * 2.6, Math.PI * 0.35, Math.PI * 1.85);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(u * 0.9, u * 0.5, u * 1.7, Math.PI * 0.5, Math.PI * 1.95);
  ctx.stroke();
  fillCircle(ctx, u * 2.1, u * 1.6, Math.max(0.65, u * 0.42), color);
}

function craneGlyph(ctx, u, color, crown) {
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(0.85, u * 0.55);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-u * 2.6, u * 1.1);
  ctx.quadraticCurveTo(-u * 0.4, -u * 0.9, u * 2.3, -u * 0.4);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-u * 0.5, u * 0.35);
  ctx.quadraticCurveTo(u * 0.9, -u * 2.2, u * 2.9, -u * 1.9);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-u * 0.2, u * 0.1);
  ctx.quadraticCurveTo(u * 0.4, u * 1.5, u * 1.7, u * 1.7);
  ctx.stroke();
  fillCircle(ctx, u * 2.55, -u * 1.55, Math.max(0.7, u * 0.5), crown);
}

// ---------------------------------------------------------------------------
// 绘制入口：drawAvatarFrame(ctx, cx, cy, size, tokenOrId, opts)
// opts: { angle=-0.045, alpha=1, glow=true, showAccent=true }
// 建议先调用本函数、再画印章（drawSeal），同角度同圆心；装饰全在印章外接圆之外，后画也不会遮字。
// 返回实际使用的 token（未知 id 时返回回退 token），调用方可用于状态判断。
// ---------------------------------------------------------------------------
export function drawAvatarFrame(ctx, cx, cy, size, tokenOrId, opts = {}) {
  const token = typeof tokenOrId === 'string'
    ? frameTokenById(tokenOrId)
    : (tokenOrId && tokenOrId.id ? tokenOrId : frameTokenById(DEFAULT_FRAME_ID));
  const s = Number(size);
  if (!ctx || !Number.isFinite(s) || s <= 2) return token;
  const alpha = clamp(opts.alpha == null ? 1 : Number(opts.alpha) || 0);
  if (alpha <= 0.002) return token;
  const angle = opts.angle == null ? -0.045 : Number(opts.angle) || 0;
  const k = s / 70; // token 线宽按 70px 印章设计，等比缩放但保底 0.9px
  const lwOf = (v) => Math.max(0.9, v * k);
  const u = Math.max(1, s * 0.028); // 纹样单元尺寸

  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.translate(cx, cy);
  if (angle) ctx.rotate(angle);

  // 外圈柔光：只照亮环外，不影响印章本体
  if (opts.glow !== false && token.glow) {
    const gr = s * 1.02;
    const g = ctx.createRadialGradient(0, 0, s * 0.5, 0, 0, gr);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(0.55, token.glow.replace('ALPHA', '0.22'));
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, gr, 0, TAU);
    ctx.fill();
  }

  // 同心圆环
  for (let i = 0; i < token.rings.length; i += 1) {
    const def = token.rings[i];
    ring(ctx, 0, 0, s * def.rf, def.color, lwOf(def.lw));
  }

  // 外圈纹样（全部在半径 ≥ 0.76*size 的环带内）
  if (opts.showAccent !== false) {
    const R = s * 0.845;
    const accent = token.accent;
    const accent2 = token.accent2 || accent;
    if (token.kind === 'simple') {
      for (let i = 0; i < 4; i += 1) {
        const ang = Math.PI / 4 + (i * Math.PI) / 2;
        diamond(ctx, Math.cos(ang) * s * 0.9, Math.sin(ang) * s * 0.9, Math.max(1.1, s * 0.026), accent);
      }
      for (let i = 0; i < 4; i += 1) {
        const ang = (i * Math.PI) / 2;
        fillCircle(ctx, Math.cos(ang) * R, Math.sin(ang) * R, Math.max(0.8, s * 0.02), accent2);
      }
    } else if (token.kind === 'cloud') {
      for (let i = 0; i < 4; i += 1) {
        const ang = Math.PI / 4 + (i * Math.PI) / 2;
        ctx.save();
        ctx.translate(Math.cos(ang) * R, Math.sin(ang) * R);
        ctx.rotate(ang + Math.PI / 2);
        cloudCurl(ctx, u, i % 2 === 0 ? accent : accent2, Math.max(0.9, s * 0.024));
        ctx.restore();
      }
    } else if (token.kind === 'bamboo') {
      // 竹节：环上留 8 段缺口 + 节点短线
      const segments = 8;
      const segArc = TAU / segments;
      for (let i = 0; i < segments; i += 1) {
        const a0 = i * segArc + segArc * 0.12;
        const a1 = (i + 1) * segArc - segArc * 0.12;
        ctx.beginPath();
        ctx.arc(0, 0, s * 0.845, a0, a1);
        ctx.strokeStyle = accent;
        ctx.lineWidth = lwOf(1.5);
        ctx.stroke();
        const mid = (a0 + a1) / 2;
        const nx = Math.cos(mid);
        const ny = Math.sin(mid);
        ctx.beginPath();
        ctx.moveTo(nx * s * 0.79, ny * s * 0.79);
        ctx.lineTo(nx * s * 0.9, ny * s * 0.9);
        ctx.strokeStyle = accent2;
        ctx.lineWidth = lwOf(1.1);
        ctx.stroke();
      }
      // 两片竹叶
      for (let i = 0; i < 2; i += 1) {
        const ang = i === 0 ? -Math.PI / 2 : Math.PI / 2;
        ctx.save();
        ctx.translate(Math.cos(ang) * s * 0.9, Math.sin(ang) * s * 0.9);
        ctx.rotate(ang + Math.PI / 2);
        bambooLeaf(ctx, u * 1.1, accent, Math.max(0.9, s * 0.022), i === 0 ? 1 : -1);
        ctx.restore();
      }
    } else if (token.kind === 'gold') {
      for (let i = 0; i < 4; i += 1) {
        const ang = Math.PI / 4 + (i * Math.PI) / 2;
        ctx.save();
        ctx.translate(Math.cos(ang) * R, Math.sin(ang) * R);
        ctx.rotate(ang + Math.PI / 2);
        spiralCurl(ctx, u, i % 2 === 0 ? accent : accent2, Math.max(0.95, s * 0.026));
        ctx.restore();
      }
      // 蟠龙鳞点
      for (let i = 0; i < 8; i += 1) {
        const ang = (i * TAU) / 8;
        fillCircle(ctx, Math.cos(ang) * s * 0.9, Math.sin(ang) * s * 0.9, Math.max(0.6, s * 0.014), accent2);
      }
    } else if (token.kind === 'star') {
      for (let i = 0; i < 6; i += 1) {
        const ang = -Math.PI / 2 + (i * TAU) / 6;
        const x = Math.cos(ang) * s * 0.9;
        const y = Math.sin(ang) * s * 0.9;
        starPath(ctx, x, y, Math.max(1.4, s * 0.045));
        ctx.fillStyle = i % 2 === 0 ? accent : accent2;
        ctx.fill();
      }
      for (let i = 0; i < 6; i += 1) {
        const ang = -Math.PI / 2 + Math.PI / 6 + (i * TAU) / 6;
        fillCircle(ctx, Math.cos(ang) * s * 0.78, Math.sin(ang) * s * 0.78, Math.max(0.6, s * 0.013), accent2);
      }
    } else if (token.kind === 'crane') {
      for (let i = 0; i < 2; i += 1) {
        const ang = i === 0 ? -Math.PI / 2 : Math.PI / 2;
        ctx.save();
        ctx.translate(Math.cos(ang) * s * 0.9, Math.sin(ang) * s * 0.9);
        ctx.rotate(ang + Math.PI / 2);
        if (i === 1) ctx.scale(-1, 1);
        craneGlyph(ctx, u * 1.15, accent, token.accent2);
        // 仙鹤衔芝：鹤首旁一点金芝
        fillCircle(ctx, u * 3.1, -u * 2.5, Math.max(0.7, u * 0.6), 'rgba(226,196,120,0.95)');
        ctx.restore();
      }
    }
  }

  ctx.restore();
  return token;
}

// ---------------------------------------------------------------------------
// 迷你头像框：对局 HUD 玩家卡 30px 内头像圆外框（v1.5-A 契约 §15）。
// 与 drawAvatarFrame 的关系：同一套 token，只取前 2 个同心环 + ≤4 个简化纹样标记；
//   size = 头像框外接方框边长（play.js HUD 传 28，头像圆半径约 0.375×size，画在方框内侧）；
//   线宽 ≥ 0.8px、默认不画 glow，26–30px 下仍能凭环色 + 纹样区分不同头像框。
// 约定同 drawAvatarFrame：返回实际使用的 token（未知 id 回退默认），非法 ctx/size 不绘制也不抛错。
// ---------------------------------------------------------------------------
const MINI_RING_RF = [0.4125, 0.468]; // 内环 / 外环半径系数（相对 size）
const MINI_MARK_RF = 0.468; // 简化纹样中心半径系数（压在外环上，像环上的珠饰）
const MINI_MARK_ANGLES = [Math.PI * 0.25, Math.PI * 0.75, Math.PI * 1.25, Math.PI * 1.75];

function miniRingWidth(def, s) {
  const base = Number(def && def.lw);
  return Math.max(0.8, Math.min(1.5, (Number.isFinite(base) ? base : 1.2) * (s / 38)));
}

/** 简化纹样：≤4 个标记，形状按 kind 归类，颜色只用 accent / accent2（不引入新色）。 */
function miniMark(ctx, kind, x, y, u, angle, color, color2) {
  if (kind === 'star') {
    starPath(ctx, x, y, u * 1.15);
    ctx.fillStyle = color;
    ctx.fill();
    return;
  }
  if (kind === 'simple') {
    diamond(ctx, x, y, u * 0.9, color);
    return;
  }
  if (kind === 'bamboo') {
    // 竹节：沿切向一小段短线，四个方位等距排列
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle + Math.PI / 2);
    ctx.strokeStyle = color;
    ctx.lineWidth = 0.8;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-u * 0.85, 0);
    ctx.lineTo(u * 0.85, 0);
    ctx.stroke();
    ctx.restore();
    return;
  }
  // cloud / gold / crane：圆点珠饰
  fillCircle(ctx, x, y, u * 0.62, color2 || color);
}

/**
 * 迷你头像框（对局 HUD 30px 卡专用）：drawAvatarFrameMini(ctx, cx, cy, size, tokenOrId, opts={}) -> token
 * opts: { alpha=1, glow=false, angle=0, showAccent=true }
 * 只画内 / 外两个同心环 + 4 个简化纹样标记；头像圆由调用方在本函数之后绘制（装饰全在头像圆之外）。
 */
export function drawAvatarFrameMini(ctx, cx, cy, size, tokenOrId, opts = {}) {
  const token = typeof tokenOrId === 'string'
    ? frameTokenById(tokenOrId)
    : (tokenOrId && tokenOrId.id ? tokenOrId : frameTokenById(DEFAULT_FRAME_ID));
  const s = Number(size);
  const x = Number(cx);
  const y = Number(cy);
  // 健壮性：ctx 不可用 / size 非法 / 圆心非法 → 只返回 token，不绘制也不抛错
  if (!ctx || typeof ctx.save !== 'function' || typeof ctx.beginPath !== 'function') return token;
  if (!Number.isFinite(s) || s <= 2 || !Number.isFinite(x) || !Number.isFinite(y)) return token;
  const alpha = clamp(opts.alpha == null ? 1 : Number(opts.alpha) || 0);
  if (alpha <= 0.002) return token;
  const rings = Array.isArray(token.rings) ? token.rings.slice(0, MINI_RING_RF.length) : [];
  const accent = token.accent || 'rgba(238,218,178,0.9)';
  const accent2 = token.accent2 || accent;
  const angle = opts.angle == null ? 0 : Number(opts.angle) || 0;

  // save/restore 用 try/finally 兜底：同一帧多次调用也不会漏 restore 污染后续绘制
  ctx.save();
  try {
    ctx.globalAlpha *= alpha;
    ctx.translate(x, y);
    if (angle) ctx.rotate(angle);

    // 可选柔光：默认关闭（30px 下柔光只会糊成一团）；只有调用方显式 opts.glow=true 才加
    if (opts.glow === true && token.glow) {
      softGlow(ctx, 0, 0, s * 0.56, token.glow, 0.16);
    }

    // ≤2 个同心环：token 前 2 个环按「内 → 外」映射到 26–30px 环带（颜色沿用 token.rings）
    for (let i = 0; i < MINI_RING_RF.length; i += 1) {
      const def = rings[i];
      if (!def) continue;
      ring(ctx, 0, 0, s * MINI_RING_RF[i], def.color || accent, miniRingWidth(def, s));
    }

    // ≤4 个简化纹样标记：只保留能一眼区分 kind 的形状，压在外环上
    if (opts.showAccent !== false) {
      const mr = s * MINI_MARK_RF;
      const u = Math.max(1.05, s * 0.042);
      const kind = token.kind || 'simple';
      for (let i = 0; i < MINI_MARK_ANGLES.length; i += 1) {
        const ang = MINI_MARK_ANGLES[i];
        miniMark(ctx, kind, Math.cos(ang) * mr, Math.sin(ang) * mr, u, ang,
          i % 2 === 0 ? accent : accent2, i % 2 === 0 ? accent2 : accent);
      }
    }
  } finally {
    ctx.restore();
  }
  return token;
}
