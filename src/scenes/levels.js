// 选关：十阶棋力列表。锁定 / 可挑战 / 已通关三态 + 顶部进度 + 锁定提示。
// 只使用 game.app（progress/audio/startMatch/backToMenu）与 game.input.taps。
import { VIEW } from '../config.js';
import {
  C, TAU, FONT, text, drawTopChrome, drawIcon, drawSeal, drawToast, fillRR, strokeRR, fillCircle, ring,
  goldRule, diamond, softGlow, clamp, easeOutCubic, createCachedLayer, paintSceneBackdrop, mulberry32,
} from '../render/theme.js';
import { drawNewDot } from '../render/badges.js';

const LEVEL_NAMES = ['新手', '入门', '业余', '三级棋士', '二级棋士', '一级棋士', '棋协大师', '国家大师', '特级大师', '棋圣'];
const LEVEL_TAGS = ['初识棋路', '略通攻守', '小有心得', '棋力初成', '攻守兼备', '算路渐深', '运筹帷幄', '国手风范', '登峰造极', '弈道无双'];

const TOP = 82;
const ROW_H = 44;
const ROW_GAP = 6;
const ROW_X = 15;
const ROW_W = 330;
const BACK = { x: 14, y: 14, w: 42, h: 38 };

function rowRect(i) {
  return { x: ROW_X, y: TOP + i * (ROW_H + ROW_GAP), w: ROW_W, h: ROW_H };
}

function hit(r, x, y) {
  return x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
}

export function createLevelSelectScene(game) {
  const app = game.app;
  const W = VIEW.width;
  const H = VIEW.height;

  let t = 0;
  let toast = '';
  let toastT = 0;
  let pressedRow = 0;
  let pressT = 0;
  let unseenMasters = new Set(); // 未读的棋士画像（progress.unseen.masters）

  const bg = createCachedLayer(game, W, H, (ctx) => {
    paintSceneBackdrop(ctx, {
      width: W,
      height: H,
      watermark: null,
      seed: 47,
    });
  });

  function say(msg) {
    toast = msg;
    toastT = 2.2;
  }

  function goBack() {
    app.audio.play('click');
    if (typeof app.backToMenu === 'function') app.backToMenu();
    else if (typeof app.go === 'function') app.go('menu');
  }

  /** 棋士档案（app.aiProfile 由 Lead/ai-dev 提供；缺失时整行优雅降级）。 */
  function getProfile(id) {
    try {
      if (typeof app.aiProfile === 'function') return app.aiProfile(id);
    } catch (err) { /* 降级 */ }
    return null;
  }

  function moodVisible() {
    try { return app.settings.mood !== false; } catch (err) { return true; }
  }

  /** 未读画像的阶数集合（旧档无 unseen 时为空）。 */
  function unseenMasterLevels() {
    const out = new Set();
    try {
      const u = app.progress && app.progress.unseen;
      const list = u && Array.isArray(u.masters) ? u.masters : [];
      for (const m of list) {
        const n = Number(m && m.levelId);
        if (Number.isFinite(n)) out.add(n);
      }
    } catch (err) { /* 降级 */ }
    return out;
  }

  function measure(ctx, str, size, weight) {
    ctx.save();
    ctx.font = (weight || 500) + ' ' + size + 'px ' + FONT;
    const w = ctx.measureText(str).width;
    ctx.restore();
    return w;
  }

  /** AI 契约 mood.key = 'good' | 'normal' | 'low'（'bad' 仅作旧数据兜底）。 */
  function moodColor(key) {
    if (key === 'good') return 'rgba(159,196,124,0.95)';
    if (key === 'low' || key === 'bad') return 'rgba(214,116,88,0.95)';
    return 'rgba(217,164,65,0.9)';
  }

  function handleTap(x, y) {
    if (hit(BACK, x, y)) { goBack(); return; }
    for (let i = 0; i < 10; i += 1) {
      const r = rowRect(i);
      if (!hit(r, x, y)) continue;
      const id = i + 1;
      pressedRow = id;
      pressT = 0.14;
      if (app.progress.isUnlocked(id)) {
        app.audio.play('click');
        app.startMatch(id);
      } else {
        app.audio.play('click');
        const prev = LEVEL_NAMES[id - 2] || '上一阶';
        say('先战胜「' + prev + '」才能解锁「' + LEVEL_NAMES[id - 1] + '」');
      }
      return;
    }
  }

  function drawProgress(ctx, intro) {
    const unlocked = clamp(app.progress.unlocked, 1, 10);
    const y = 68;
    const x = 14;
    const w = W - 28;
    ctx.save();
    ctx.globalAlpha = intro;
    fillRR(ctx, x, y, w, 4.5, 2.5, 'rgba(0,0,0,0.45)');
    const ratio = unlocked / 10;
    if (ratio > 0.01) {
      const fw = Math.max(4.5, w * ratio);
      const g = ctx.createLinearGradient(x, 0, x + fw, 0);
      g.addColorStop(0, '#8f2416');
      g.addColorStop(0.55, '#c9782f');
      g.addColorStop(1, '#e8bc70');
      fillRR(ctx, x, y, fw, 4.5, 2.5, g);
      softGlow(ctx, x + fw - 1, y + 2.2, 10, 'rgba(240,196,110,ALPHA)', 0.3);
    }
    ctx.restore();
  }

  function drawRow(ctx, i) {
    const id = i + 1;
    const b = rowRect(i);
    const prog = app.progress;
    const unlocked = prog.isUnlocked(id);
    const cleared = prog.isCleared(id);
    const wins = prog.winCount(id);
    const best = prog.bestMoves(id);
    const prevName = id > 1 ? LEVEL_NAMES[id - 2] : '';
    const profile = getProfile(id);

    const press = pressedRow === id && pressT > 0 ? clamp(pressT / 0.14) : 0;
    const cy = b.y + b.h / 2;

    ctx.save();
    ctx.globalAlpha = unlocked ? 1 : 0.86;

    // 卡片底
    if (cleared) {
      fillRR(ctx, b.x, b.y + 1.6, b.w, b.h, 11, 'rgba(0,0,0,0.26)');
      const g = ctx.createLinearGradient(b.x, b.y, b.x + b.w, b.y + b.h);
      g.addColorStop(0, 'rgba(126,40,23,0.34)');
      g.addColorStop(0.55, 'rgba(88,32,18,0.22)');
      g.addColorStop(1, 'rgba(52,26,14,0.18)');
      fillRR(ctx, b.x, b.y, b.w, b.h, 11, g);
      strokeRR(ctx, b.x + 0.5, b.y + 0.5, b.w - 1, b.h - 1, 10.5, 'rgba(217,164,65,0.44)', 1);
      fillRR(ctx, b.x + 1.4, b.y + 8, 2.2, b.h - 16, 1.1, 'rgba(230,178,94,0.6)');
    } else if (unlocked) {
      fillRR(ctx, b.x, b.y + 1.6, b.w, b.h, 11, 'rgba(0,0,0,0.24)');
      const g = ctx.createLinearGradient(b.x, b.y, b.x, b.y + b.h);
      g.addColorStop(0, 'rgba(246,232,204,0.085)');
      g.addColorStop(1, 'rgba(246,232,204,0.035)');
      fillRR(ctx, b.x, b.y, b.w, b.h, 11, g);
      strokeRR(ctx, b.x + 0.5, b.y + 0.5, b.w - 1, b.h - 1, 10.5, 'rgba(217,164,65,0.34)', 1);
      fillRR(ctx, b.x + 1.4, b.y + 8, 2.2, b.h - 16, 1.1, 'rgba(217,164,65,0.42)');
    } else {
      fillRR(ctx, b.x, b.y, b.w, b.h, 11, 'rgba(27,20,13,0.46)');
      strokeRR(ctx, b.x + 0.5, b.y + 0.5, b.w - 1, b.h - 1, 10.5, 'rgba(217,164,65,0.13)', 1);
    }

    // 按压高光
    if (press > 0) {
      ctx.globalAlpha *= 1;
      fillRR(ctx, b.x, b.y, b.w, b.h, 11, 'rgba(240,204,132,' + (0.07 * press) + ')');
    }

    // 序号徽章
    const bx = b.x + 26;
    if (cleared) {
      softGlow(ctx, bx, cy, 18, 'rgba(190,64,38,ALPHA)', 0.28);
      fillCircle(ctx, bx, cy, 14, '#a52f1c');
      ring(ctx, bx, cy, 14, 'rgba(245,208,138,0.55)', 1.1);
      ring(ctx, bx, cy, 11.6, 'rgba(20,8,4,0.28)', 0.8);
      text(ctx, String(id), bx, cy + 0.5, { size: 13, weight: 700, color: '#f8ecd3', spacing: 0 });
    } else if (unlocked) {
      fillCircle(ctx, bx, cy, 14, 'rgba(38,26,15,0.9)');
      ring(ctx, bx, cy, 14, 'rgba(232,186,105,0.55)', 1.1);
      text(ctx, String(id), bx, cy + 0.5, { size: 13, weight: 700, color: C.gold, spacing: 0 });
    } else {
      fillCircle(ctx, bx, cy, 14, 'rgba(24,18,12,0.9)');
      ring(ctx, bx, cy, 14, 'rgba(217,164,65,0.16)', 1);
      text(ctx, String(id), bx, cy + 0.5, { size: 13, weight: 700, color: 'rgba(137,122,95,0.7)', spacing: 0 });
    }

    // 名称 + 棋士道号 + 风格（如「七级棋士 · 玄机子 · 沉稳」）
    const nameStr = LEVEL_NAMES[i];
    text(ctx, nameStr, b.x + 50, b.y + 16, {
      size: 12.5,
      weight: 700,
      color: unlocked ? (cleared ? '#f6e6c4' : C.text) : 'rgba(168,150,120,0.88)',
      align: 'left',
      spacing: 1,
    });
    let nameEnd = b.x + 50 + measure(ctx, nameStr, 12.5, 700);
    if (profile) {
      if (profile.master) {
        text(ctx, '· ' + profile.master, nameEnd + 5, b.y + 16, {
          size: 9.5, weight: 600,
          color: unlocked ? 'rgba(221,190,134,0.92)' : 'rgba(150,132,104,0.8)',
          align: 'left', spacing: 0.4,
        });
        nameEnd += 5 + measure(ctx, '· ' + profile.master, 9.5, 600);
      }
      if (profile.styleLabel) {
        text(ctx, '· ' + profile.styleLabel, nameEnd + 4, b.y + 16.5, {
          size: 8.5, weight: 500,
          color: unlocked ? 'rgba(170,150,116,0.9)' : 'rgba(129,114,90,0.72)',
          align: 'left', spacing: 0.3,
        });
      }
    }
    // 副标题：战绩 + 棋士已复盘次数（C5 披露）
    const reviews = profile && profile.growth && Number.isFinite(Number(profile.growth.reviews))
      ? Number(profile.growth.reviews)
      : (function reviewFallback() {
        try { const mem = app.progress.aiMemory && app.progress.aiMemory(id); return mem && mem.reviews ? mem.reviews : 0; } catch (err) { return 0; }
      })();
    let sub;
    if (cleared) sub = '已胜 ' + wins + ' 局' + (best ? ' · 最佳 ' + best + ' 手' : '');
    else if (unlocked) sub = wins > 0 ? '胜 ' + wins + ' 局 · 可再战' : '尚未挑战';
    else sub = '战胜「' + prevName + '」解锁';
    if (unlocked && reviews > 0) sub += ' · 复盘 ' + reviews + ' 次';
    text(ctx, sub, b.x + 50, b.y + 32, {
      size: 9,
      weight: 500,
      color: unlocked ? (cleared ? 'rgba(214,186,138,0.8)' : 'rgba(185,166,132,0.75)') : 'rgba(129,114,90,0.72)',
      align: 'left',
      spacing: 0.3,
      maxWidth: 200,
    });
    // 今日手风小标记（可在棋缘/设置关闭；锁定的棋阶不展示）
    if (unlocked && profile && profile.mood && moodVisible()) {
      const subW = Math.min(measure(ctx, sub, 9, 500), 200);
      const mx = b.x + 50 + subW + 9;
      const label = profile.mood.label || '';
      if (label && mx + 8 + measure(ctx, label, 7.5, 600) < 254) {
        fillCircle(ctx, mx + 2.5, b.y + 32, 2.2, moodColor(profile.mood.key));
        text(ctx, label, mx + 8, b.y + 32.5, {
          size: 7.5, weight: 600, color: moodColor(profile.mood.key), align: 'left', spacing: 0.3,
        });
      }
    }

    // 右侧状态
    const rx = b.x + b.w - 16;
    if (cleared) {
      drawSeal(ctx, rx - 10, cy, 18.5, '胜', {
        angle: -0.07, glow: false, shadow: false, charSize: 12, textColor: '#f8ecd3',
      });
      ctx.save();
      ctx.font = '600 9.5px ' + FONT;
      const labelW = ctx.measureText('已通关').width;
      ctx.restore();
      drawIcon(ctx, 'check', rx - 28 - labelW - 8, cy, 9.5, 'rgba(236,190,112,0.9)');
      text(ctx, '已通关', rx - 28, cy + 0.5, { size: 9.5, weight: 600, color: C.gold, align: 'right', spacing: 1.2 });
    } else if (unlocked) {
      text(ctx, '挑战', rx - 16, cy + 0.5, { size: 10.5, weight: 700, color: 'rgba(240,199,120,0.95)', align: 'right', spacing: 1.5 });
      drawIcon(ctx, 'chevron', rx - 2, cy, 10, 'rgba(240,199,120,0.95)');
    } else {
      drawIcon(ctx, 'lock', rx - 9, cy - 1, 10, 'rgba(137,122,95,0.6)');
      text(ctx, '未解锁', rx - 23, cy + 0.5, { size: 9, weight: 500, color: 'rgba(120,106,84,0.8)', align: 'right', spacing: 1 });
    }

    // 已击败：棋士画像小标识（不动行高 / 点击区），未读时带红点
    if (cleared && profile) {
      const pcx = b.x + b.w - 12;
      const pcy = b.y + 8.5;
      fillCircle(ctx, pcx, pcy, 6, 'rgba(20,12,8,0.9)');
      ring(ctx, pcx, pcy, 6, 'rgba(232,186,105,0.55)', 0.9);
      text(ctx, Array.from(String(profile.master || '棋'))[0], pcx, pcy + 0.3, {
        size: 8, weight: 700, color: '#f3dca6', spacing: 0,
      });
      if (unseenMasters.has(id)) drawNewDot(ctx, pcx + 5, pcy - 5, 2.6);
    }

    ctx.restore();
  }

  return {
    enter() {
      t = 0;
      toastT = 0;
      pressedRow = 0;
      pressT = 0;
    },
    exit() {},
    update(dt) {
      t += dt;
      if (toastT > 0) toastT = Math.max(0, toastT - dt);
      if (pressT > 0) pressT = Math.max(0, pressT - dt);
      if (game.input.wasPressed('Escape')) goBack();
      for (const tapPoint of game.input.taps) handleTap(tapPoint.x, tapPoint.y);
    },
    draw(r) {
      const ctx = r.ctx;
      if (!ctx) return;
      bg.draw(ctx);

      const prog = app.progress;
      const unlocked = clamp(prog.unlocked, 1, 10);
      const intro = easeOutCubic(clamp(t / 0.16));

      ctx.save();
      ctx.globalAlpha = intro;
      drawTopChrome(ctx, {
        backPressed: 0,
        title: '十阶棋力',
        sub: '赢下一阶 · 解锁下一阶',
        rightTop: unlocked + ' / 10',
        rightSub: '已通关 ' + prog.clearedCount(),
        ruleY: 62,
      });
      ctx.restore();

      drawProgress(ctx, intro);

      // 列表
      unseenMasters = unseenMasterLevels();
      ctx.save();
      for (let i = 0; i < 10; i += 1) drawRow(ctx, i);
      ctx.restore();

      if (toastT > 0) {
        const a = Math.min(1, toastT * 3);
        drawToast(ctx, toast, 180, 576, 322, a);
      } else {
        // 页脚提示
        ctx.save();
        ctx.globalAlpha = intro;
        goldRule(ctx, 140, 594, 220, 594, 0.10, 1);
        text(ctx, '点击棋阶开始对弈 · 通关后自动解锁下一阶', 180, 606, {
          size: 9,
          weight: 500,
          color: 'rgba(137,122,95,0.62)',
          spacing: 0.8,
        });
        ctx.restore();
      }
    },
  };
}
