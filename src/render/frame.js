// 棋盘 + 棋子渲染器（契约 §7）：draw(r, model) / update(dt, model) / notify(event, payload) / reset()。
// 只负责 LAYOUT.board 区域：木框棋盘、棋子、选中光圈、可走点、最后一步、将军红雾、
// 走子滑动缓动、吃子粒子。HUD / 提示箭头 / 弹层由 play.js 负责。
import { BOARD, LAYOUT, squarePoint } from '../config.js';
import {
  TAU, clamp, easeInOutCubic, pulse,
  fillRR, fillCircle, ring, softShadow, softGlow, mulberry32,
} from './theme.js';
import { createBoardPainter } from './board.js';
import { createPiecePainter, PIECE_R } from './pieces.js';

const MAX_PARTICLES = 40;
const BOARD_RECT = LAYOUT.board;

function findKingSquare(pos, side) {
  const want = side === 'red' ? 1 : -1;
  for (let sq = 0; sq < 90; sq += 1) if (pos.board[sq] === want) return sq;
  return -1;
}

function cornerTicks(ctx, x, y, d, arm) {
  ctx.beginPath();
  for (let sx = -1; sx <= 1; sx += 2) {
    for (let sy = -1; sy <= 1; sy += 2) {
      ctx.moveTo(x + sx * d, y + sy * (d - arm));
      ctx.lineTo(x + sx * d, y + sy * d);
      ctx.lineTo(x + sx * (d - arm), y + sy * d);
    }
  }
  ctx.stroke();
}

export function createFrameRenderer(game) {
  const board = createBoardPainter(game);
  const pieces = createPiecePainter(game);
  const rng = mulberry32(0x9e3779b9);

  let time = 0;
  let particles = [];
  let rings = [];
  let checkFlash = 0;
  let selectFlash = 0;
  let lastModel = null;
  let pendingFx = null; // 落子/吃子特效等动画到位后再触发

  // 走子动画时钟：优先信任 play.js 传入的 anim.elapsed；
  // 若外部没有推进 elapsed，则用 renderer 自己的 dt 兜底，保证动画始终会走完。
  let animKey = '';
  let animLocal = 0;
  let animPrevElapsed = 0;

  function spawnParticle(p) {
    if (particles.length >= MAX_PARTICLES) particles.shift();
    particles.push(p);
  }

  function spawnRing(x, y, color, opts = {}) {
    rings.push({
      x,
      y,
      r: opts.r0 == null ? 6 : opts.r0,
      vr: opts.vr == null ? 90 : opts.vr,
      life: opts.life == null ? 0.42 : opts.life,
      maxLife: opts.life == null ? 0.42 : opts.life,
      color,
      lw: opts.lw == null ? 1.6 : opts.lw,
    });
  }

  function spawnCapture(sq, piece) {
    const p = squarePoint(sq);
    const isRed = piece > 0;
    const chipColors = isRed
      ? ['#e8cf9c', '#d9b477', '#b3351f', '#8f2416']
      : ['#e4cf9e', '#d0b077', '#2a241c', '#4a3b28'];
    for (let i = 0; i < 16; i += 1) {
      const a = rng() * TAU;
      const speed = 40 + rng() * 104;
      spawnParticle({
        type: 'chip',
        x: p.x + Math.cos(a) * 5,
        y: p.y + Math.sin(a) * 5,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed - 34,
        g: 250,
        life: 0.36 + rng() * 0.46,
        maxLife: 0.82,
        size: 1.9 + rng() * 2.6,
        rot: rng() * TAU,
        vrot: (rng() - 0.5) * 14,
        color: chipColors[Math.floor(rng() * chipColors.length)],
      });
    }
    for (let i = 0; i < 5; i += 1) {
      const a = rng() * TAU;
      const speed = 20 + rng() * 46;
      spawnParticle({
        type: 'spark',
        x: p.x,
        y: p.y,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed - 16,
        g: 60,
        life: 0.22 + rng() * 0.2,
        maxLife: 0.42,
        size: 1.2 + rng() * 1.3,
        rot: 0,
        vrot: 0,
        color: 'rgba(246,194,98,0.95)',
      });
    }
    spawnRing(p.x, p.y, 'rgba(230,96,58,0.8)', { r0: 6, vr: 160, life: 0.42, lw: 2.4 });
    spawnRing(p.x, p.y, 'rgba(255,226,170,0.85)', { r0: 4, vr: 230, life: 0.2, lw: 2.6 });
    spawnRing(p.x, p.y, 'rgba(246,214,150,0.5)', { r0: 3, vr: 96, life: 0.32, lw: 1.2 });
    checkFlash = Math.max(checkFlash, 0.25);
  }

  function spawnLanding(sq, strong) {
    const p = squarePoint(sq);
    const n = strong ? 7 : 4;
    for (let i = 0; i < n; i += 1) {
      const a = rng() * TAU;
      const speed = 10 + rng() * 30;
      spawnParticle({
        type: 'dust',
        x: p.x + Math.cos(a) * 6,
        y: p.y + 6 + Math.sin(a) * 4,
        vx: Math.cos(a) * speed,
        vy: -6 - rng() * 12,
        g: 40,
        life: 0.2 + rng() * 0.22,
        maxLife: 0.42,
        size: 1.6 + rng() * 2.2,
        rot: 0,
        vrot: 0,
        color: 'rgba(214,180,128,0.6)',
      });
    }
    spawnRing(p.x, p.y, 'rgba(232,190,120,0.4)', { r0: 4, vr: strong ? 90 : 62, life: 0.3, lw: 1.2 });
  }

  function spawnSelect(sq) {
    const p = squarePoint(sq);
    for (let i = 0; i < 4; i += 1) {
      const a = rng() * TAU;
      spawnParticle({
        type: 'spark',
        x: p.x + Math.cos(a) * (PIECE_R + 2),
        y: p.y + Math.sin(a) * (PIECE_R + 2),
        vx: Math.cos(a) * 16,
        vy: Math.sin(a) * 16 - 14,
        g: -10,
        life: 0.3 + rng() * 0.15,
        maxLife: 0.45,
        size: 1 + rng() * 0.9,
        rot: 0,
        vrot: 0,
        color: 'rgba(244,205,120,0.95)',
      });
    }
    selectFlash = 1;
  }

  // -------------------------------------------------------------------------

  function drawLastMove(ctx, lastMove) {
    if (!lastMove) return;
    const from = squarePoint(lastMove.from);
    const to = squarePoint(lastMove.to);
    const d = BOARD.cell * 0.43;
    const arm = 5;
    ctx.save();
    ctx.lineCap = 'round';
    // 起点：旧标记，弱金
    fillRR(ctx, from.x - d, from.y - d, d * 2, d * 2, 3, 'rgba(217,164,65,0.055)');
    ctx.strokeStyle = 'rgba(217,164,65,0.34)';
    ctx.lineWidth = 1.6;
    cornerTicks(ctx, from.x, from.y, d, arm);
    // 终点：亮金标记 + 微光
    fillRR(ctx, to.x - d, to.y - d, d * 2, d * 2, 3, 'rgba(233,186,104,0.10)');
    ctx.strokeStyle = 'rgba(240,198,116,0.85)';
    ctx.lineWidth = 2;
    cornerTicks(ctx, to.x, to.y, d, arm);
    ctx.restore();
  }

  function drawTargetMarks(ctx, model) {
    const targets = model.targets || [];
    if (!targets.length || model.selected == null) return;
    const boardArr = model.pos.board;
    ctx.save();
    for (let i = 0; i < targets.length; i += 1) {
      const sq = targets[i];
      const p = squarePoint(sq);
      const occupied = boardArr[sq] !== 0;
      const ph = pulse(time, 0.8, i * 0.7);
      if (occupied) {
        // 可吃子：朱红环 + 四角短标
        ctx.globalAlpha = 0.62 + 0.28 * ph;
        fillCircle(ctx, p.x, p.y, PIECE_R + 3.4, 'rgba(196,60,36,0.10)');
        ring(ctx, p.x, p.y, PIECE_R + 3, 'rgba(214,74,46,0.92)', 2);
        ctx.strokeStyle = 'rgba(214,74,46,0.7)';
        ctx.lineWidth = 1.8;
        cornerTicks(ctx, p.x, p.y, BOARD.cell * 0.45, 3.4);
      } else {
        // 空位：描金圆点，带呼吸光
        ctx.globalAlpha = 0.72 + 0.26 * ph;
        softGlow(ctx, p.x, p.y, 13, 'rgba(242,199,110,ALPHA)', 0.3);
        fillCircle(ctx, p.x, p.y, 4.6, 'rgba(74,48,20,0.34)');
        fillCircle(ctx, p.x, p.y, 3.3, 'rgba(235,184,88,0.92)');
        fillCircle(ctx, p.x - 0.5, p.y - 0.7, 1.35, 'rgba(255,244,212,0.95)');
      }
    }
    ctx.restore();
  }

  function drawSelected(ctx, model) {
    if (model.selected == null || model.selected < 0) return;
    const p = squarePoint(model.selected);
    const ph = pulse(time, 1.05, 0);
    const breathe = 0.55 + 0.45 * ph;
    ctx.save();
    // 金色底光
    softGlow(ctx, p.x, p.y, PIECE_R + 15, 'rgba(240,196,106,ALPHA)', 0.16 + 0.12 * ph);
    // 主光圈
    ctx.globalAlpha = 0.72 + 0.25 * ph;
    ring(ctx, p.x, p.y, PIECE_R + 3.2, 'rgba(245,205,120,0.95)', 1.9);
    // 外侧旋转虚线环
    if (typeof ctx.setLineDash === 'function') {
      ctx.globalAlpha = 0.3 + 0.2 * breathe;
      ctx.setLineDash([4.5, 6.5]);
      if (typeof ctx.lineDashOffset !== 'undefined') ctx.lineDashOffset = -time * 16;
      ring(ctx, p.x, p.y, PIECE_R + 6.4, 'rgba(245,212,140,0.8)', 1.2);
      ctx.setLineDash([]);
    }
    if (selectFlash > 0) {
      ctx.globalAlpha = selectFlash * 0.45;
      ring(ctx, p.x, p.y, PIECE_R + 9 + (1 - selectFlash) * 7, 'rgba(255,224,160,0.9)', 1.6);
    }
    ctx.restore();
  }

  function drawCheckHalo(ctx, model) {
    if (!model.checkSide) return;
    const kingSq = findKingSquare(model.pos, model.checkSide);
    if (kingSq < 0) return;
    const p = squarePoint(kingSq);
    const ph = pulse(time, 1.7, 0);
    ctx.save();
    softGlow(ctx, p.x, p.y, BOARD.cell * 1.12, 'rgba(198,48,28,ALPHA)', 0.30 + 0.13 * ph);
    // 两圈向外扩散的红环
    for (let k = 0; k < 2; k += 1) {
      const phase = ((time * 0.6 + k * 0.5) % 1);
      ctx.globalAlpha = (1 - phase) * 0.45;
      ring(ctx, p.x, p.y, 14 + phase * 26, 'rgba(214,70,44,0.9)', 2);
    }
    if (checkFlash > 0) {
      ctx.globalAlpha = checkFlash * 0.5;
      ring(ctx, p.x, p.y, PIECE_R + 6, 'rgba(255,180,130,0.9)', 2.4);
    }
    ctx.restore();
  }

  function drawAnim(ctx, model) {
    const a = model.anim;
    if (!a || typeof a.from !== 'number' || typeof a.to !== 'number') return false;
    const duration = a.duration > 0 ? a.duration : 0.2;
    const elapsed = Math.max(a.elapsed || 0, animLocal);
    if (elapsed >= duration + 0.06) return false;
    const t = clamp(elapsed / duration);
    const ease = easeInOutCubic(t);
    const from = squarePoint(a.from);
    const to = squarePoint(a.to);
    const lift = Math.sin(Math.PI * t) * 7;
    const x = from.x + (to.x - from.x) * ease;
    const y = from.y + (to.y - from.y) * ease;

    ctx.save();
    // 落影：抬手越高影子越小越淡
    const shadowScale = 1 - (lift / 7) * 0.24;
    const sa = 0.32 - (lift / 7) * 0.12;
    softShadow(ctx, x, y + 4.2, PIECE_R * 1.02 * shadowScale, PIECE_R * 0.7 * shadowScale, sa, '26,15,6');
    ctx.restore();

    // 被吃棋子：在终点迅速淡出、微放大
    if (a.captured) {
      const fade = clamp(1 - t * 2.1);
      if (fade > 0.01) {
        const cp = squarePoint(a.to);
        pieces.draw(ctx, a.captured, cp.x, cp.y, { alpha: fade * 0.9, scale: 1 + (1 - fade) * 0.18 });
      }
    }

    // 运动残影
    if (t > 0.06 && t < 0.94) {
      for (let i = 3; i >= 1; i -= 1) {
        const tt = clamp(t - i * 0.055);
        const ee = easeInOutCubic(tt);
        const gx = from.x + (to.x - from.x) * ee;
        const gy = from.y + (to.y - from.y) * ee - Math.sin(Math.PI * tt) * 7;
        ctx.save();
        ctx.globalAlpha = 0.055 * (4 - i);
        ctx.translate(gx, gy);
        ctx.beginPath();
        ctx.arc(0, 0, PIECE_R - 1, 0, TAU);
        ctx.fillStyle = a.piece > 0 ? 'rgba(240,200,140,0.9)' : 'rgba(220,200,170,0.9)';
        ctx.fill();
        ctx.restore();
      }
    }

    // 抬起 + 微放大
    const scale = 1 + Math.sin(Math.PI * t) * 0.07;
    pieces.draw(ctx, a.piece, x, y - lift, { scale });
    return true;
  }

  function drawParticles(ctx) {
    for (let i = 0; i < particles.length; i += 1) {
      const p = particles[i];
      const a = clamp(p.life / p.maxLife);
      if (a <= 0) continue;
      ctx.save();
      ctx.globalAlpha = a;
      if (p.type === 'chip') {
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.size / 2, -p.size / 3, p.size, p.size * 0.66);
      } else if (p.type === 'dust') {
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * (1.4 - a * 0.5), 0, TAU);
        ctx.fill();
      } else {
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, TAU);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  function drawRings(ctx) {
    for (let i = 0; i < rings.length; i += 1) {
      const g = rings[i];
      const a = clamp(g.life / g.maxLife);
      if (a <= 0) continue;
      ctx.save();
      ctx.globalAlpha = a * 0.9;
      ctx.strokeStyle = g.color;
      ctx.lineWidth = g.lw;
      ctx.beginPath();
      ctx.arc(g.x, g.y, g.r, 0, TAU);
      ctx.stroke();
      ctx.restore();
    }
  }

  // -------------------------------------------------------------------------

  return {
    reset() {
      particles = [];
      rings = [];
      checkFlash = 0;
      selectFlash = 0;
      pendingFx = null;
      animKey = '';
      animLocal = 0;
      animPrevElapsed = 0;
      lastModel = null;
    },

    notify(event, payload = {}) {
      if (event === 'select' && typeof payload.sq === 'number') spawnSelect(payload.sq);
      else if (event === 'move' && typeof payload.to === 'number') pendingFx = { kind: 'move', sq: payload.to };
      else if (event === 'capture' && typeof payload.sq === 'number') pendingFx = { kind: 'capture', sq: payload.sq, piece: payload.piece || 5 };
      else if (event === 'check') {
        checkFlash = 1;
        if (lastModel && lastModel.pos) {
          const side = payload.side || (lastModel.checkSide === 'red' ? 'red' : 'black');
          const sq = findKingSquare(lastModel.pos, side);
          if (sq >= 0) {
            const p = squarePoint(sq);
            spawnRing(p.x, p.y, 'rgba(224,84,52,0.8)', { r0: 10, vr: 130, life: 0.5, lw: 2.4 });
          }
        }
      } else if (event === 'unlock') {
        for (let i = 0; i < 10; i += 1) {
          const x = BOARD.x + rng() * BOARD.width;
          const y = BOARD.y + BOARD.height * (0.4 + rng() * 0.6);
          spawnParticle({
            type: 'spark',
            x, y, vx: (rng() - 0.5) * 20, vy: -20 - rng() * 40, g: -20,
            life: 0.5 + rng() * 0.4, maxLife: 0.9, size: 1.1 + rng() * 1.4,
            rot: 0, vrot: 0, color: 'rgba(246,208,120,0.95)',
          });
        }
      }
    },

    update(dt, model) {
      time += dt;
      checkFlash = Math.max(0, checkFlash - dt * 2.4);
      selectFlash = Math.max(0, selectFlash - dt * 3.2);
      if (dt > 0) {
        for (let i = particles.length - 1; i >= 0; i -= 1) {
          const p = particles[i];
          p.life -= dt;
          if (p.life <= 0) { particles.splice(i, 1); continue; }
          p.vy += p.g * dt;
          p.vx *= 1 - 1.6 * dt;
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          if (p.vrot) p.rot += p.vrot * dt;
        }
        for (let i = rings.length - 1; i >= 0; i -= 1) {
          const g = rings[i];
          g.life -= dt;
          if (g.life <= 0) { rings.splice(i, 1); continue; }
          g.r += g.vr * dt;
        }
      }
      // 待触发特效：等走子动画接近落点再爆开，避免“棋子还没到、特效先炸”
      const aModel = model && model.anim;
      if (pendingFx) {
        if (aModel) {
          const duration = aModel.duration > 0 ? aModel.duration : 0.2;
          if (animLocal >= duration * 0.58 || animLocal > 0.4) {
            if (pendingFx.kind === 'capture') spawnCapture(pendingFx.sq, pendingFx.piece);
            else spawnLanding(pendingFx.sq, false);
            pendingFx = null;
          }
        } else {
          if (pendingFx.kind === 'capture') spawnCapture(pendingFx.sq, pendingFx.piece);
          else spawnLanding(pendingFx.sq, false);
          pendingFx = null;
        }
      }
      // 外部动画时钟兜底
      const a = model && model.anim;
      if (a) {
        const key = a.from + '|' + a.to + '|' + (a.piece || 0);
        if (key !== animKey) {
          animKey = key;
          animLocal = 0;
          animPrevElapsed = a.elapsed || 0;
        } else {
          const e = a.elapsed || 0;
          const delta = e - animPrevElapsed;
          animPrevElapsed = e;
          if (delta > 0.0001) animLocal = e;
          else animLocal += dt;
        }
      } else {
        animKey = '';
        animLocal = 0;
      }
      if (model) lastModel = model;
    },

    draw(r, model) {
      const ctx = r && r.ctx;
      if (!ctx) return;
      const m = model || {};
      lastModel = m;

      ctx.save();
      // 限制在棋盘外框区域（上下各放宽 3px，避免最外圈棋子被裁平）；
      // 之外全部交还 play.js 的 HUD / 信息区。
      ctx.beginPath();
      ctx.rect(BOARD_RECT.x - 1, BOARD_RECT.y - 2, BOARD_RECT.w + 2, BOARD_RECT.h + 4);
      ctx.clip();

      board.draw(ctx);

      if (!m.pos) {
        ctx.restore();
        return;
      }

      drawLastMove(ctx, m.lastMove);
      drawCheckHalo(ctx, m);
      drawTargetMarks(ctx, m);

      // 棋子
      const anim = m.anim;
      const movingKey = anim ? anim.from + '|' + anim.to + '|' + (anim.piece || 0) : '';
      const skipA = anim && animKey === movingKey ? anim.from : -1;
      const skipB = anim && animKey === movingKey ? anim.to : -1;
      const boardArr = m.pos.board;
      for (let sq = 0; sq < 90; sq += 1) {
        const piece = boardArr[sq];
        if (!piece) continue;
        if (sq === skipA || sq === skipB) continue;
        const p = squarePoint(sq);
        pieces.draw(ctx, piece, p.x, p.y);
      }

      if (anim) drawAnim(ctx, m);

      drawSelected(ctx, m);
      drawParticles(ctx);
      drawRings(ctx);

      ctx.restore();
    },
  };
}
