// 棋盘静态层：木框 + 宣纸面 + 楚河汉界 + 九宫 + 兵炮位。
// 首次绘制后缓存到离屏 canvas（浏览器）；Node 无 document 时逐帧直绘，保证无头可跑。
import { BOARD, LAYOUT } from '../config.js';
import {
  C, FONT, TAU, rr, fillRR, strokeRR, circle, fillCircle, ring,
  diamond, goldRule, createCachedLayer, mulberry32, engraveText, text,
} from './theme.js';

/** 棋子视觉半径：比 config 的 15.5 略收，避免最外圈压住木框。落子命中仍走 config。 */
export const PIECE_R = 14;
/** 棋盘外框区域（契约 §5：须落在 LAYOUT.board 内）。 */
const F = LAYOUT.board;
/** 木框内沿 → 纸面。 */
const S = { x: F.x + 7, y: F.y + 7, w: F.w - 14, h: F.h - 14 };
/** 九路十行交叉点边界。 */
const G = {
  x: BOARD.x,
  y: BOARD.y,
  right: BOARD.x + BOARD.width,
  bottom: BOARD.y + BOARD.height,
  cell: BOARD.cell,
};

function paintBoard(ctx) {
  const rng = mulberry32(0x5eed1a2b);
  paintFrame(ctx, rng);
  paintSurface(ctx, rng);
  paintGrid(ctx);
  paintWear(ctx, rng);
}

// ---------------------------------------------------------------------------
// 木框：深胡桃木 + 描金细边 + 包角
// ---------------------------------------------------------------------------

function paintFrame(ctx, rng) {
  // 外投影（压在纸面之外的暗边，范围仍在 LAYOUT.board 内）
  fillRR(ctx, F.x - 0.5, F.y - 0.5, F.w + 1, F.h + 1, 13.5, 'rgba(8,5,3,0.55)');

  // 框体渐变：左上受光、右下入影
  const g = ctx.createLinearGradient(F.x, F.y, F.x + F.w * 0.85, F.y + F.h);
  g.addColorStop(0, '#8a5f36');
  g.addColorStop(0.18, '#6d4728');
  g.addColorStop(0.52, '#55361d');
  g.addColorStop(0.82, '#3d2613');
  g.addColorStop(1, '#2a190b');
  fillRR(ctx, F.x, F.y, F.w, F.h, 12, g);

  // 框体木纹
  ctx.save();
  rr(ctx, F.x, F.y, F.w, F.h, 12);
  ctx.clip();
  for (let i = 0; i < 20; i += 1) {
    const y = F.y - 4 + (i / 19) * (F.h + 8);
    ctx.beginPath();
    ctx.moveTo(F.x - 6, y);
    ctx.bezierCurveTo(F.x + F.w * 0.3, y + 2.2, F.x + F.w * 0.66, y - 2, F.x + F.w + 6, y + 1.4);
    ctx.strokeStyle = i % 3 === 0 ? 'rgba(30,17,7,0.22)' : 'rgba(196,142,82,0.07)';
    ctx.lineWidth = i % 3 === 0 ? 1.2 : 0.8;
    ctx.stroke();
  }
  // 框体上的零星结疤
  for (let i = 0; i < 3; i += 1) {
    const kx = F.x + 8 + rng() * (F.w - 16);
    const ky = F.y + 3 + rng() * 8;
    ctx.beginPath();
    ctx.ellipse ? ctx.ellipse(kx, ky, 6 + rng() * 5, 1.4, 0.1, 0, TAU) : ctx.arc(kx, ky, 3, 0, TAU);
    ctx.strokeStyle = 'rgba(28,15,6,0.28)';
    ctx.lineWidth = 1;
    ctx.stroke();
  }
  ctx.restore();

  // 外沿：暗线 + 描金细边 + 上缘受光
  strokeRR(ctx, F.x + 0.6, F.y + 0.6, F.w - 1.2, F.h - 1.2, 11.4, 'rgba(6,3,2,0.62)', 1.7);
  strokeRR(ctx, F.x + 2.4, F.y + 2.4, F.w - 4.8, F.h - 4.8, 9.8, 'rgba(217,164,65,0.34)', 1.1);
  ctx.save();
  rr(ctx, F.x + 2, F.y + 2, F.w - 4, F.h - 4, 10);
  ctx.clip();
  const rimTop = ctx.createLinearGradient(0, F.y, 0, F.y + 5);
  rimTop.addColorStop(0, 'rgba(255,224,170,0.28)');
  rimTop.addColorStop(1, 'rgba(255,224,170,0)');
  ctx.fillStyle = rimTop;
  ctx.fillRect(F.x, F.y, F.w, 5);
  const rimLeft = ctx.createLinearGradient(F.x, 0, F.x + 4, 0);
  rimLeft.addColorStop(0, 'rgba(255,224,170,0.18)');
  rimLeft.addColorStop(1, 'rgba(255,224,170,0)');
  ctx.fillStyle = rimLeft;
  ctx.fillRect(F.x, F.y, 4, F.h);
  const rimBottom = ctx.createLinearGradient(0, F.y + F.h - 6, 0, F.y + F.h);
  rimBottom.addColorStop(0, 'rgba(0,0,0,0)');
  rimBottom.addColorStop(1, 'rgba(0,0,0,0.42)');
  ctx.fillStyle = rimBottom;
  ctx.fillRect(F.x, F.y + F.h - 6, F.w, 6);
  ctx.restore();
  // 木框与纸面交界：凹缝
  strokeRR(ctx, S.x - 1.2, S.y - 1.2, S.w + 2.4, S.h + 2.4, 7, 'rgba(24,13,5,0.5)', 2.4);

  // 框体内沿受光 / 入影
  ctx.save();
  rr(ctx, S.x, S.y, S.w, S.h, 6);
  ctx.clip();
  const topLight = ctx.createLinearGradient(0, S.y, 0, S.y + 14);
  topLight.addColorStop(0, 'rgba(255,222,168,0.25)');
  topLight.addColorStop(1, 'rgba(255,222,168,0)');
  ctx.fillStyle = topLight;
  ctx.fillRect(S.x, S.y, S.w, 14);
  const bottomShade = ctx.createLinearGradient(0, S.y + S.h - 16, 0, S.y + S.h);
  bottomShade.addColorStop(0, 'rgba(0,0,0,0)');
  bottomShade.addColorStop(1, 'rgba(0,0,0,0.45)');
  ctx.fillStyle = bottomShade;
  ctx.fillRect(S.x, S.y + S.h - 16, S.w, 16);
  ctx.restore();

  // 四角铜包角（黄铜片 + 铆钉）
  paintCornerPlates(ctx);
}

// ---------------------------------------------------------------------------
// 宣纸面：暖色渐变 + 纸纤维 + 木头纹理 + 内沿阴影
// ---------------------------------------------------------------------------

function paintSurface(ctx, rng) {
  // 纸面主体
  const g = ctx.createLinearGradient(S.x, S.y, S.x + S.w * 0.6, S.y + S.h);
  g.addColorStop(0, '#f4e5c0');
  g.addColorStop(0.26, '#ecd6a9');
  g.addColorStop(0.62, '#e4cb98');
  g.addColorStop(1, '#d3b27c');
  fillRR(ctx, S.x, S.y, S.w, S.h, 6, g);

  ctx.save();
  rr(ctx, S.x, S.y, S.w, S.h, 6);
  ctx.clip();

  // 大块晕染（不均匀的纸/木面）
  for (let i = 0; i < 7; i += 1) {
    const mx = S.x + 20 + rng() * (S.w - 40);
    const my = S.y + 20 + rng() * (S.h - 40);
    const mr = 50 + rng() * 120;
    const mg = ctx.createRadialGradient(mx, my, 4, mx, my, mr);
    if (i % 3 === 0) {
      mg.addColorStop(0, 'rgba(255,248,224,0.20)');
    } else if (i % 3 === 1) {
      mg.addColorStop(0, 'rgba(146,98,42,0.07)');
    } else {
      mg.addColorStop(0, 'rgba(120,78,34,0.05)');
    }
    mg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = mg;
    ctx.fillRect(S.x, S.y, S.w, S.h);
  }

  // 横向木纹
  for (let i = 0; i < 34; i += 1) {
    const y = S.y + 3 + (i / 33) * (S.h - 6) + rng() * 1.6;
    const amp = 1.2 + rng() * 3.4;
    ctx.beginPath();
    ctx.moveTo(S.x - 4, y);
    ctx.bezierCurveTo(
      S.x + S.w * 0.28, y + amp,
      S.x + S.w * 0.62, y - amp,
      S.x + S.w + 4, y + amp * 0.5
    );
    const dark = i % 4 !== 0;
    ctx.strokeStyle = dark ? 'rgba(138,90,38,' + (0.035 + rng() * 0.035) + ')' : 'rgba(255,246,220,' + (0.05 + rng() * 0.04) + ')';
    ctx.lineWidth = 0.7 + rng() * 0.7;
    ctx.stroke();
  }

  // 纸纤维：短细线
  for (let i = 0; i < 90; i += 1) {
    const x = S.x + 4 + rng() * (S.w - 8);
    const y = S.y + 4 + rng() * (S.h - 8);
    const len = 1.5 + rng() * 4;
    const vertical = rng() > 0.8;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(vertical ? x + rng() * 0.8 : x + len, vertical ? y + len : y + rng() * 0.8);
    ctx.strokeStyle = rng() > 0.55 ? 'rgba(255,248,226,0.13)' : 'rgba(120,80,34,0.08)';
    ctx.lineWidth = 0.6;
    ctx.stroke();
  }

  // 四边内阴影（纸面微微凹进木框）
  const edge = 16;
  const mkV = (x, y, w, h, from, to) => {
    const eg = ctx.createLinearGradient(x, y, x, y + h);
    eg.addColorStop(0, from);
    eg.addColorStop(1, to);
    ctx.fillStyle = eg;
    ctx.fillRect(x, y, w, h);
  };
  mkV(S.x, S.y, S.w, edge, 'rgba(92,56,22,0.20)', 'rgba(92,56,22,0)');
  mkV(S.x, S.y + S.h - edge, S.w, edge, 'rgba(92,56,22,0)', 'rgba(70,40,14,0.24)');
  const lf = ctx.createLinearGradient(S.x, 0, S.x + edge, 0);
  lf.addColorStop(0, 'rgba(92,56,22,0.17)');
  lf.addColorStop(1, 'rgba(92,56,22,0)');
  ctx.fillStyle = lf;
  ctx.fillRect(S.x, S.y, edge, S.h);
  const rt = ctx.createLinearGradient(S.x + S.w - edge, 0, S.x + S.w, 0);
  rt.addColorStop(0, 'rgba(92,56,22,0)');
  rt.addColorStop(1, 'rgba(70,40,14,0.2)');
  ctx.fillStyle = rt;
  ctx.fillRect(S.x + S.w - edge, S.y, edge, S.h);

  // 深层暗角
  const vg = ctx.createRadialGradient(S.x + S.w / 2, S.y + S.h / 2, S.w * 0.28, S.x + S.w / 2, S.y + S.h / 2, S.w * 0.78);
  vg.addColorStop(0, 'rgba(0,0,0,0)');
  vg.addColorStop(1, 'rgba(96,58,20,0.16)');
  ctx.fillStyle = vg;
  ctx.fillRect(S.x, S.y, S.w, S.h);
  ctx.restore();

  // 纸面内沿：暗线 + 描金
  strokeRR(ctx, S.x + 0.5, S.y + 0.5, S.w - 1, S.h - 1, 6, 'rgba(58,34,14,0.45)', 1.2);
  strokeRR(ctx, S.x + 2.5, S.y + 2.5, S.w - 5, S.h - 5, 5, 'rgba(217,164,65,0.22)', 1);

  // 内层装饰线（九宫外围）
  strokeRR(ctx, G.x - 6.5, G.y - 6.5, G.right - G.x + 13, G.bottom - G.y + 13, 3, 'rgba(104,66,28,0.30)', 1);
  for (const p of [[G.x - 6.5, G.y - 6.5], [G.right + 6.5, G.y - 6.5], [G.x - 6.5, G.bottom + 6.5], [G.right + 6.5, G.bottom + 6.5]]) {
    fillCircle(ctx, p[0], p[1], 1.5, 'rgba(104,66,28,0.4)');
  }
}

// ---------------------------------------------------------------------------
// 棋盘线：阴刻线（下缘受光）+ 九宫斜线 + 兵炮位角标 + 楚河汉界
// ---------------------------------------------------------------------------

function paintGrid(ctx) {
  const left = G.x;
  const right = G.right;
  const top = G.y;
  const bottom = G.bottom;
  const cell = G.cell;

  const horizontals = [];
  for (let i = 0; i < 10; i += 1) horizontals.push([left, top + i * cell, right, top + i * cell]);
  const verticals = [];
  for (let i = 0; i < 9; i += 1) {
    const x = left + i * cell;
    if (i === 0 || i === 8) verticals.push([x, top, x, bottom]);
    else {
      verticals.push([x, top, x, top + 4 * cell]);
      verticals.push([x, top + 5 * cell, x, bottom]);
    }
  }
  const diagonals = [
    [left + 3 * cell, top, left + 5 * cell, top + 2 * cell],
    [left + 5 * cell, top, left + 3 * cell, top + 2 * cell],
    [left + 3 * cell, top + 7 * cell, left + 5 * cell, top + 9 * cell],
    [left + 5 * cell, top + 7 * cell, left + 3 * cell, top + 9 * cell],
  ];

  ctx.save();
  ctx.lineCap = 'round';

  // 第一遍：亮边（凹槽下缘）
  ctx.strokeStyle = 'rgba(255,242,214,0.30)';
  ctx.lineWidth = 0.9;
  for (const ln of horizontals) line(ctx, ln[0], ln[1] + 0.9, ln[2], ln[3] + 0.9);
  for (const ln of verticals) line(ctx, ln[0] + 0.9, ln[1], ln[2] + 0.9, ln[3]);
  for (const ln of diagonals) line(ctx, ln[0] + 0.9, ln[1] + 0.9, ln[2] + 0.9, ln[3] + 0.9);

  // 第二遍：墨线
  ctx.strokeStyle = 'rgba(88,55,24,0.82)';
  ctx.lineWidth = 1.1;
  for (const ln of horizontals) line(ctx, ln[0], ln[1], ln[2], ln[3]);
  for (const ln of verticals) line(ctx, ln[0], ln[1], ln[2], ln[3]);
  for (const ln of diagonals) line(ctx, ln[0], ln[1], ln[2], ln[3]);

  // 外框加粗
  ctx.strokeStyle = 'rgba(84,52,22,0.9)';
  ctx.lineWidth = 1.7;
  strokeRR(ctx, left - 1.2, top - 1.2, right - left + 2.4, bottom - top + 2.4, 2);

  // 兵 / 炮位角标
  const marks = [];
  for (const y of [1, 7]) for (const x of [2, 8]) marks.push([x, y]);
  for (const y of [3, 6]) for (const x of [1, 3, 5, 7]) marks.push([x, y]);
  const gap = 2.7;
  const arm = 4.3;
  for (const m of marks) {
    const px = left + m[0] * cell;
    const py = top + m[1] * cell;
    ctx.strokeStyle = 'rgba(88,55,24,0.5)';
    ctx.lineWidth = 1.05;
    for (const sx of [-1, 1]) {
      for (const sy of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(px + sx * gap, py + sy * (gap + arm));
        ctx.lineTo(px + sx * gap, py + sy * gap);
        ctx.lineTo(px + sx * (gap + arm), py + sy * gap);
        ctx.stroke();
      }
    }
  }
  ctx.restore();

  paintRiver(ctx);
}

function line(ctx, x1, y1, x2, y2) {
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
}

// ---------------------------------------------------------------------------
// 楚河汉界
// ---------------------------------------------------------------------------

function paintRiver(ctx) {
  const left = G.x;
  const top = G.y;
  const cell = G.cell;
  const riverY = top + 4.5 * cell;

  ctx.save();
  // 河面极淡的暖光，让楚河汉界有层次
  const rg = ctx.createLinearGradient(0, top + 4 * cell, 0, top + 5 * cell);
  rg.addColorStop(0, 'rgba(255,244,218,0.10)');
  rg.addColorStop(0.5, 'rgba(255,244,218,0)');
  rg.addColorStop(1, 'rgba(120,78,34,0.06)');
  ctx.fillStyle = rg;
  ctx.fillRect(left, top + 4 * cell, 8 * cell, cell);

  const chars = [
    ['楚', left + 2.5 * cell - 15],
    ['河', left + 2.5 * cell + 15],
    ['汉', left + 5.5 * cell - 15],
    ['界', left + 5.5 * cell + 15],
  ];
  for (const ch of chars) {
    engraveText(ctx, ch[0], ch[1], riverY, {
      size: 21,
      weight: 600,
      color: 'rgba(96,62,28,0.88)',
      highlight: 'rgba(255,248,224,0.5)',
      dx: 0.7,
      dy: 1,
    });
  }

  // 中央小饰：三枚菱形金印（河心留白，不抢楚河汉界）
  const cy = riverY;
  diamond(ctx, left + 3.5 * cell, cy, 1.9, 'rgba(217,164,65,0.26)');
  diamond(ctx, left + 4 * cell, cy, 2.5, 'rgba(179,53,31,0.30)');
  diamond(ctx, left + 4.5 * cell, cy, 1.9, 'rgba(217,164,65,0.26)');

  // 字下水纹（极淡，只在两组字下）
  ctx.strokeStyle = 'rgba(104,66,28,0.13)';
  ctx.lineWidth = 0.8;
  for (const gx of [left + 2.5 * cell, left + 6.5 * cell]) {
    ctx.beginPath();
    for (let dx = -26; dx <= 26; dx += 3.5) {
      const yy = cy + 16 + Math.sin(dx * 0.34) * 0.9 + Math.sin(dx * 0.11) * 0.5;
      if (dx === -26) ctx.moveTo(gx + dx, yy);
      else ctx.lineTo(gx + dx, yy);
    }
    ctx.stroke();
  }
  ctx.restore();
}

// ---------------------------------------------------------------------------
// 使用痕迹：细微划痕与污渍，让棋盘不“新得发假”
// ---------------------------------------------------------------------------

function paintWear(ctx, rng) {
  ctx.save();
  rr(ctx, S.x, S.y, S.w, S.h, 6);
  ctx.clip();

  for (let i = 0; i < 7; i += 1) {
    const x = S.x + 20 + rng() * (S.w - 40);
    const y = S.y + 20 + rng() * (S.h - 40);
    const a = rng() * TAU;
    const len = 6 + rng() * 22;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
    ctx.strokeStyle = rng() > 0.4 ? 'rgba(255,250,232,0.10)' : 'rgba(92,58,22,0.10)';
    ctx.lineWidth = 0.7;
    ctx.stroke();
  }
  // 旧渍
  for (let i = 0; i < 5; i += 1) {
    const x = S.x + rng() * S.w;
    const y = S.y + rng() * S.h;
    const r = 1 + rng() * 2.6;
    const g = ctx.createRadialGradient(x, y, 0.2, x, y, r);
    g.addColorStop(0, 'rgba(96,58,22,0.10)');
    g.addColorStop(1, 'rgba(96,58,22,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}

// ---------------------------------------------------------------------------
// 黄铜包角：L 形铜片压在木框四角，做出老棋盘的金属护角质感
// ---------------------------------------------------------------------------

function paintCornerPlates(ctx) {
  const inset = 2.4;
  const len = 20;
  const th = 4.4;
  const corners = [
    [F.x + inset, F.y + inset, 1, 1],
    [F.x + F.w - inset, F.y + inset, -1, 1],
    [F.x + inset, F.y + F.h - inset, 1, -1],
    [F.x + F.w - inset, F.y + F.h - inset, -1, -1],
  ];
  for (const c of corners) {
    const cx = c[0];
    const cy = c[1];
    const sx = c[2];
    const sy = c[3];
    const g = ctx.createLinearGradient(cx, cy, cx + sx * len, cy + sy * len);
    g.addColorStop(0, '#f0d49a');
    g.addColorStop(0.35, '#d2a862');
    g.addColorStop(0.75, '#a87c3c');
    g.addColorStop(1, '#7d5a26');
    ctx.save();
    // 投影
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    rr(ctx, sx === 1 ? cx : cx - len, sy === 1 ? cy - th + 1 : cy + 1, len, th, 1.6);
    ctx.fill();
    rr(ctx, sx === 1 ? cx - th + 1 : cx + 1, sy === 1 ? cy : cy - len, th, len, 1.6);
    ctx.fill();
    // 铜片
    ctx.fillStyle = g;
    rr(ctx, sx === 1 ? cx : cx - len, sy === 1 ? cy : cy - th, len, th, 1.6);
    ctx.fill();
    rr(ctx, sx === 1 ? cx : cx - th, sy === 1 ? cy : cy - len, th, len, 1.6);
    ctx.fill();
    // 高光 / 描边
    ctx.strokeStyle = 'rgba(255,246,216,0.42)';
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    ctx.moveTo(cx + sx * len, cy + sy * 1.2);
    ctx.lineTo(cx + sx * 3, cy + sy * 1.2);
    ctx.moveTo(cx + sx * 1.2, cy + sy * len);
    ctx.lineTo(cx + sx * 1.2, cy + sy * 3);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(54,32,10,0.5)';
    ctx.lineWidth = 0.7;
    rr(ctx, sx === 1 ? cx : cx - len, sy === 1 ? cy : cy - th, len, th, 1.6);
    ctx.stroke();
    rr(ctx, sx === 1 ? cx : cx - th, sy === 1 ? cy : cy - len, th, len, 1.6);
    ctx.stroke();
    // 铆钉
    for (const [ox, oy] of [[9, 2.3], [2.3, 9], [18, 2.3], [2.3, 18]]) {
      fillCircle(ctx, cx + sx * ox, cy + sy * oy, 1.05, 'rgba(64,40,14,0.55)');
      fillCircle(ctx, cx + sx * (ox - 0.5), cy + sy * (oy - 0.5), 0.55, 'rgba(255,242,205,0.5)');
    }
    ctx.restore();
  }
}

// ---------------------------------------------------------------------------

export function createBoardPainter(game) {
  const layer = createCachedLayer(game, F.w, F.h, (ctx) => {
    ctx.translate(-F.x, -F.y);
    paintBoard(ctx);
  });

  return {
    /** 在 frame.js 中调用；只画棋盘区域。 */
    draw(ctx) {
      layer.draw(ctx, F.x, F.y);
    },
    invalidate() {
      layer.invalidate();
    },
  };
}
