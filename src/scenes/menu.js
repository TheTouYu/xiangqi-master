// 主菜单：印章式 Logo + 开始对弈 + 棋力进程 + 音效/玩法/重置。
// 只使用 game.app（progress/settings/audio/go）与 game.input.taps；全中文文案。
import { VIEW, NO_UNDO_FROM_LEVEL, TIME_CONTROLS } from '../config.js';
import {
  C, TAU, FONT, text, drawButton, drawSeal, drawIcon, drawToast, drawModalFrame,
  fillRR, strokeRR, fillCircle, ring, goldRule, diamond, softGlow,
  clamp, easeOutCubic, easeOutBack, pulse, createCachedLayer, paintSceneBackdrop, mulberry32,
} from '../render/theme.js';
import { drawCountBadge } from '../render/badges.js';
import { frameTokenById, drawAvatarFrame, DEFAULT_FRAME_ID } from '../render/avatar-frames.js';

const LEVEL_NAMES = ['新手', '入门', '业余', '三级棋士', '二级棋士', '一级棋士', '棋协大师', '国家大师', '特级大师', '棋圣'];

// 玩法说明（v1.4：提示升级为「军师点拨」L10 棋力 + 讲解；第 4 阶起落子无悔正向披露）。
// NO_UNDO_FROM_LEVEL 是规则唯一来源（契约 §14.2），文案用模板引用，避免改规则后文案过期。
export const HELP_SECTIONS = [
  {
    title: '行棋',
    body: '红先黑后。帅将九宫一步，仕士斜行，相象走田，马走日，车走直线，炮隔子吃，兵过河可横走。',
  },
  {
    title: '胜负',
    body: '将死或困毙对方即胜。长将判负；六十回合无吃子判和。',
  },
  {
    title: '操作',
    body: '点选己方棋子，再点落点。金色光圈为选中，金色圆点为可走位，红环表示可吃子。',
  },
  {
    title: '提示',
    body: '军师点拨：用第 10 阶最强棋力为你算一手，并讲清为什么这样落子（每局 3 次）。',
  },
  {
    title: '十阶 · 棋士',
    body: '共十阶，每胜一阶解锁下一阶；前三阶默认开放。第 ' + NO_UNDO_FROM_LEVEL + ' 阶起落子无悔，棋士也会复盘你的赢法（不超过本阶水平）。',
  },
  {
    title: '时间',
    body: '总时间可选 ' + TIME_CONTROLS.map((t) => t.name + '（' + Math.round(t.main / 60) + ' 分钟）').join(' / ')
      + '；每步另有倒计时上限 ' + TIME_CONTROLS.map((t) => (t.moveLimit / 60) + ' 分钟').join(' / ')
      + '，开局前 3 步每步 30 秒；总时间用尽后不判负，改为每步保底 30 秒，单步再超时才判负。',
  },
  {
    title: '本局收获',
    body: '结算后自动弹出本局解锁的皮肤/成就与棋力变化，点「一键装备」立即换装。音效与背景音乐可在 棋缘 · 棋力档案 → 设置 关闭。',
  },
];

/**
 * 主菜单印章外圈用哪个头像框：读已装备 frame，缺字段/旧档/异常一律兜底默认「素心环」。
 * 纯函数（progress 快照 → id），便于单测；frameTokenById 内部还有未知 id 兜底。
 */
export function menuFrameId(progress) {
  try {
    const cosmetics = progress && progress.cosmetics;
    const id = cosmetics && cosmetics.equipped && cosmetics.equipped.frame;
    // 未知 id / 脏数据由 frameTokenById 回退默认 token；.id 保证返回值一定是合法 frame id。
    if (typeof id === 'string' && id) return frameTokenById(id).id;
  } catch (err) { /* 降级到默认框 */ }
  return DEFAULT_FRAME_ID;
}

const LAYOUT_MENU = {
  seal: { cx: 180, cy: 107, size: 70 },
  titleY: 192,
  subtitleY: 220,
  ornamentY: 244,
  progress: { x: 30, y: 262, w: 300, h: 58 },
  primary: { x: 50, y: 336, w: 260, h: 56, r: 15 },
  sound: { x: 50, y: 406, w: 126, h: 44, r: 12 },
  help: { x: 184, y: 406, w: 126, h: 44, r: 12 },
  stats: { x: 50, y: 464, w: 260, h: 54 },
  reset: { x: 130, y: 534, w: 100, h: 22 },
  collection: { x: 250, y: 24, w: 96, h: 32, r: 10 },
  quoteY: 574,
  footerY: 616,
  helpPanel: { x: 30, y: 84, w: 300, h: 470 },
  resetPanel: { x: 42, y: 200, w: 276, h: 238 },
};

function hit(r, x, y) {
  return x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
}

function wrapText(ctx, str, maxWidth, size, weight) {
  ctx.save();
  ctx.font = weight + ' ' + size + 'px ' + FONT;
  const out = [];
  const NO_LINE_START = '。，、；：？！）」』】》”’…—';
  let line = '';
  for (const ch of Array.from(String(str))) {
    const test = line + ch;
    if (ctx.measureText(test).width > maxWidth && line) {
      if (NO_LINE_START.indexOf(ch) >= 0) {
        // 避头点：标点跟随上一行，不另起一行
        out.push(test);
        line = '';
      } else {
        out.push(line);
        line = ch;
      }
    } else {
      line = test;
    }
  }
  if (line) out.push(line);
  ctx.restore();
  return out;
}

export function createMenuScene(game) {
  const app = game.app;
  const W = VIEW.width;
  const H = VIEW.height;
  const L = LAYOUT_MENU;

  let t = 0;
  let toast = '';
  let toastT = 0;
  let overlay = null; // 'help' | 'reset'
  let overlayT = 0;
  let pressed = '';
  let pressT = 0;

  const moteRng = mulberry32(0x51e44);
  const motes = [];
  for (let i = 0; i < 16; i += 1) {
    motes.push({
      x: moteRng() * W,
      y: moteRng() * H,
      sp: 2 + moteRng() * 7,
      amp: 4 + moteRng() * 11,
      ph: moteRng() * TAU,
      r: 0.6 + moteRng() * 1.2,
      a: 0.03 + moteRng() * 0.07,
    });
  }

  const bg = createCachedLayer(game, W, H, (ctx) => {
    paintSceneBackdrop(ctx, {
      width: W,
      height: H,
      watermark: '弈',
      wmSize: 350,
      wmX: 180,
      wmY: 288,
      wmAngle: -0.06,
      wmAlpha: 0.016,
      seed: 31,
    });
  });

  function say(msg) {
    toast = msg;
    toastT = 2.2;
  }

  function press(id) {
    pressed = id;
    pressT = 0.14;
  }

  function isDown(id) {
    return pressed === id && pressT > 0;
  }

  function openOverlay(kind) {
    overlay = kind;
    overlayT = 0;
  }

  function closeOverlay() {
    overlay = null;
    overlayT = 0;
  }

  function startGame() {
    app.audio.play('click');
    app.go('levels');
  }

  function openCollection() {
    app.audio.play('click');
    if (typeof app.openCollection === 'function') app.openCollection('profile');
    else if (typeof app.go === 'function') app.go('collection');
  }

  /** 棋缘未读总数（progress v1.2 提供；旧档/未落地时 0，不阻塞菜单）。 */
  function unseenTotal() {
    try {
      const u = app.progress && app.progress.unseen;
      if (u && Number.isFinite(Number(u.total))) return Math.max(0, Math.floor(Number(u.total)));
    } catch (err) { /* 降级 */ }
    return 0;
  }

  /** 当前称号：progress v2 提供；旧档/单测缺失时用最低称号兜底（仅展示）。 */
  function titleName() {
    try {
      const t = app.progress && app.progress.title;
      if (t && t.name) return t.name;
    } catch (err) { /* 降级 */ }
    return '初入弈境';
  }

  function doReset() {
    // 只重置对局进度，保留收藏与成就（契约 §11.2）
    if (typeof app.progress.reset === 'function') app.progress.reset('progress');
    app.audio.play('click');
    closeOverlay();
    say('已重置对局进度：收藏与成就保留');
  }

  function handleTap(x, y) {
    if (overlay) {
      const panel = overlay === 'help' ? L.helpPanel : L.resetPanel;
      if (overlay === 'help') {
        const btn = { x: panel.x + 62, y: panel.y + panel.h - 58, w: panel.w - 124, h: 40 };
        if (hit(btn, x, y)) { app.audio.play('click'); closeOverlay(); return; }
      } else {
        const cancel = { x: panel.x + 26, y: panel.y + panel.h - 58, w: 102, h: 40 };
        const confirm = { x: panel.x + panel.w - 128, y: panel.y + panel.h - 58, w: 102, h: 40 };
        if (hit(cancel, x, y)) { app.audio.play('click'); closeOverlay(); return; }
        if (hit(confirm, x, y)) { doReset(); return; }
      }
      if (x < panel.x || x > panel.x + panel.w || y < panel.y || y > panel.y + panel.h) {
        app.audio.play('click');
        closeOverlay();
      }
      return;
    }
    if (hit(L.collection, x, y)) { press('collection'); openCollection(); return; }
    if (hit(L.primary, x, y)) { press('primary'); startGame(); return; }
    if (hit(L.sound, x, y)) {
      press('sound');
      app.audio.play('click');
      const on = app.settings.toggleSound();
      say(on ? '音效已开启' : '音效已关闭');
      return;
    }
    if (hit(L.help, x, y)) { press('help'); app.audio.play('click'); openOverlay('help'); return; }
    if (hit(L.reset, x, y)) { press('reset'); app.audio.play('click'); openOverlay('reset'); return; }
  }

  function drawOrnament(ctx, y, half, alpha) {
    goldRule(ctx, 180 - half, y, 180 - 12, y, alpha, 1);
    goldRule(ctx, 180 + 12, y, 180 + half, y, alpha, 1);
    diamond(ctx, 180, y, 3, 'rgba(232,190,110,' + (alpha + 0.2) + ')');
  }

  function drawProgressCard(ctx, intro) {
    const p = L.progress;
    const prog = app.progress;
    const unlocked = clamp(prog.unlocked, 1, 10);
    const cleared = prog.clearedCount();
    const nextName = unlocked < 10 ? LEVEL_NAMES[unlocked] : '';

    ctx.save();
    ctx.globalAlpha *= intro;
    softGlow(ctx, p.x + p.w / 2, p.y + p.h / 2, p.w * 0.55, 'rgba(217,164,65,ALPHA)', 0.05);
    fillRR(ctx, p.x, p.y + 1.5, p.w, p.h, 14, 'rgba(0,0,0,0.28)');
    fillRR(ctx, p.x, p.y, p.w, p.h, 14, 'rgba(18,12,8,0.55)');
    strokeRR(ctx, p.x + 0.5, p.y + 0.5, p.w - 1, p.h - 1, 13.5, 'rgba(217,164,65,0.20)', 1);


    text(ctx, '称号 · ' + titleName(), p.x + 16, p.y + 18, {
      size: 11, weight: 700, color: '#f0dca8', align: 'left', spacing: 0.8, maxWidth: 210,
    });
    text(ctx, unlocked + ' / 10 阶', p.x + p.w - 16, p.y + 18, { size: 11, weight: 700, color: C.gold, align: 'right', spacing: 0.5 });

    // 进度条
    const barX = p.x + 16;
    const barY = p.y + 31;
    const barW = p.w - 32;
    const barH = 6;
    fillRR(ctx, barX, barY, barW, barH, 3, 'rgba(0,0,0,0.45)');
    strokeRR(ctx, barX + 0.5, barY + 0.5, barW - 1, barH - 1, 2.5, 'rgba(217,164,65,0.14)', 0.8);
    const ratio = unlocked / 10;
    if (ratio > 0.02) {
      const fw = Math.max(barH, barW * ratio);
      const g = ctx.createLinearGradient(barX, 0, barX + fw, 0);
      g.addColorStop(0, '#8f2416');
      g.addColorStop(0.6, '#c9782f');
      g.addColorStop(1, '#e8bc70');
      fillRR(ctx, barX, barY, fw, barH, 3, g);
      softGlow(ctx, barX + fw - 2, barY + barH / 2, 12, 'rgba(240,196,110,ALPHA)', 0.35);
      fillCircle(ctx, barX + fw - 2, barY + barH / 2, 1.6, 'rgba(255,240,208,0.9)');
    }
    // 十阶刻度
    ctx.strokeStyle = 'rgba(12,8,4,0.38)';
    ctx.lineWidth = 0.8;
    for (let i = 1; i < 10; i += 1) {
      const tx = barX + barW * (i / 10);
      ctx.beginPath();
      ctx.moveTo(tx, barY + 0.4);
      ctx.lineTo(tx, barY + barH - 0.4);
      ctx.stroke();
    }

    text(ctx, '已通关 ' + cleared + ' 阶', p.x + 16, p.y + 47, { size: 9.5, weight: 500, color: C.dim, align: 'left', spacing: 0.5 });
    text(ctx, nextName ? '下一阶 · ' + nextName : '十阶全开 · 问鼎棋圣', p.x + p.w - 16, p.y + 47, { size: 9.5, weight: 500, color: nextName ? C.muted : C.gold, align: 'right', spacing: 0.5 });
    ctx.restore();
  }

  function drawStats(ctx, intro) {
    const s = L.stats;
    const prog = app.progress;
    let wins = 0;
    const winMap = prog.wins || {};
    for (const k in winMap) if (Object.prototype.hasOwnProperty.call(winMap, k)) wins += winMap[k];
    const plays = prog.plays || 0;
    const rate = plays > 0 ? Math.round((wins / plays) * 100) + '%' : '—';
    const cols = [
      { label: '对局', value: String(plays) },
      { label: '胜局', value: String(wins) },
      { label: '胜率', value: rate },
    ];
    ctx.save();
    ctx.globalAlpha *= intro;
    fillRR(ctx, s.x, s.y + 1.2, s.w, s.h, 13, 'rgba(0,0,0,0.25)');
    fillRR(ctx, s.x, s.y, s.w, s.h, 13, 'rgba(18,12,8,0.4)');
    strokeRR(ctx, s.x + 0.5, s.y + 0.5, s.w - 1, s.h - 1, 12.5, 'rgba(217,164,65,0.13)', 1);
    const colW = s.w / 3;
    for (let i = 0; i < 3; i += 1) {
      const cx = s.x + colW * (i + 0.5);
      text(ctx, cols[i].value, cx, s.y + 21, {
        size: 19,
        weight: 700,
        color: i === 1 ? C.gold : i === 2 ? '#d3b783' : C.text,
        spacing: 0.5,
        shadow: { color: 'rgba(0,0,0,0.4)', blur: 2, y: 1 },
      });
      text(ctx, cols[i].label, cx, s.y + 38, { size: 9, weight: 500, color: C.dim, spacing: 2 });
      if (i < 2) {
        const lx = s.x + colW * (i + 1);
        goldRule(ctx, lx, s.y + 13, lx, s.y + s.h - 13, 0.10, 1);
      }
    }
    ctx.restore();
  }

  function drawHelpOverlay(ctx) {
    const p = L.helpPanel;
    const k = easeOutCubic(clamp(overlayT / 0.22));
    ctx.save();
    ctx.globalAlpha = k;
    drawModalFrame(ctx, p, { r: 18 });
    ctx.translate(0, (1 - k) * 12);
    // 标题
    text(ctx, '玩法说明', p.x + p.w / 2, p.y + 36, { size: 18, weight: 700, color: C.text, spacing: 4, shadow: { color: 'rgba(0,0,0,0.45)', blur: 2, y: 1 } });
    drawOrnament(ctx, p.y + 56, 74, 0.22);

    // 自适应排版：内容多（新增「棋士」披露）时按 10.5 → 10 → 9.5 逐级压缩，保证不压到按钮。
    const startY = p.y + 80;
    const buttonY = p.y + p.h - 58;
    const cands = [
      { size: 10.5, step: 17, gap: 12, titleGap: 20, w: 500 },
      { size: 10, step: 15.5, gap: 9, titleGap: 18, w: 500 },
      { size: 9.5, step: 14.5, gap: 6.5, titleGap: 16, w: 500 },
      { size: 9, step: 13.8, gap: 5.5, titleGap: 15, w: 500 },
    ];
    let layout = null;
    for (const cand of cands) {
      const blocks = HELP_SECTIONS.map((sec) => ({ sec, lines: wrapText(ctx, sec.body, p.w - 48, cand.size, cand.w) }));
      let total = 0;
      for (const b of blocks) total += cand.titleGap + b.lines.length * cand.step + cand.gap;
      layout = { cand, blocks, total };
      if (startY + total <= buttonY - 10) break;
    }
    ctx.save();
    let cy = startY;
    for (const b of layout.blocks) {
      // 小节：金色竖条 + 标题
      fillRR(ctx, p.x + 24, cy - 6, 2.4, 12, 1.2, 'rgba(217,164,65,0.75)');
      text(ctx, b.sec.title, p.x + 34, cy, { size: 11.5, weight: 700, color: C.gold, align: 'left', spacing: 1.5 });
      cy += layout.cand.titleGap;
      for (const line of b.lines) {
        text(ctx, line, p.x + 24, cy, { size: layout.cand.size, weight: 500, color: C.muted, align: 'left', spacing: 0.2 });
        cy += layout.cand.step;
      }
      cy += layout.cand.gap;
    }
    ctx.restore();

    const btn = { x: p.x + 62, y: p.y + p.h - 58, w: p.w - 124, h: 40, r: 12, variant: 'primary', label: '知道了', labelSize: 15, letterSpacing: 2 };
    drawButton(ctx, btn, { pressed: isDown('help-ok') ? 0.6 : 0 });
    ctx.restore();
  }

  function drawResetOverlay(ctx) {
    const p = L.resetPanel;
    const k = easeOutCubic(clamp(overlayT / 0.22));
    ctx.save();
    ctx.globalAlpha = k;
    drawModalFrame(ctx, p, { r: 18 });
    ctx.translate(0, (1 - k) * 12);

    // 印章小标
    drawSeal(ctx, p.x + p.w / 2, p.y + 42, 34, '慎', { angle: -0.06, glow: false, charSize: 21 });
    text(ctx, '重置对局进度', p.x + p.w / 2, p.y + 78, { size: 17, weight: 700, color: C.text, spacing: 2 });
    drawOrnament(ctx, p.y + 98, 66, 0.2);
    const body = wrapText(ctx, '仅重置对局进度（保留收藏与成就）：清空胜场、通关记录与解锁进度，恢复到默认前三阶开放。此操作不可撤销。', p.w - 64, 10.5, 500);
    let cy = p.y + 120;
    for (const line of body) {
      text(ctx, line, p.x + p.w / 2, cy, { size: 10.5, weight: 500, color: C.muted, spacing: 0.2 });
      cy += 18;
    }
    const cancel = { x: p.x + 26, y: p.y + p.h - 58, w: 102, h: 40, r: 12, variant: 'ghost', label: '取消', labelSize: 14 };
    const confirm = { x: p.x + p.w - 128, y: p.y + p.h - 58, w: 102, h: 40, r: 12, variant: 'danger', label: '确认重置', labelSize: 13, letterSpacing: 1 };
    drawButton(ctx, cancel, { pressed: isDown('reset-cancel') ? 0.6 : 0 });
    drawButton(ctx, confirm, { pressed: isDown('reset-confirm') ? 0.6 : 0 });
    ctx.restore();
  }

  return {
    enter() {
      t = 0;
      toastT = 0;
      overlay = null;
      overlayT = 0;
      pressed = '';
      pressT = 0;
    },
    exit() {
      overlay = null;
    },
    update(dt) {
      t += dt;
      if (toastT > 0) toastT = Math.max(0, toastT - dt);
      if (pressT > 0) pressT = Math.max(0, pressT - dt);
      if (overlay) overlayT += dt;
      // 弹层打开时按钮按压状态保留到关闭
      if (game.input.wasPressed('Escape') && overlay) {
        overlay = null;
        overlayT = 0;
      }
      for (const tapPoint of game.input.taps) handleTap(tapPoint.x, tapPoint.y);
    },
    draw(r) {
      const ctx = r.ctx;
      if (!ctx) return;
      bg.draw(ctx);

      // 漂浮微尘（动态，非常轻）
      ctx.save();
      for (let i = 0; i < motes.length; i += 1) {
        const m = motes[i];
        const y = ((m.y - t * m.sp) % (H + 20) + H + 20) % (H + 20) - 10;
        const x = m.x + Math.sin(t * 0.22 + m.ph) * m.amp;
        const a = m.a * (0.65 + 0.35 * Math.sin(t * 0.7 + m.ph));
        fillCircle(ctx, x, y, m.r, 'rgba(226,192,130,' + a.toFixed(3) + ')');
      }
      ctx.restore();

      const intro = easeOutCubic(clamp(t / 0.16));
      const rise = (1 - intro) * 8;
      ctx.save();
      ctx.translate(0, rise);

      // 顶部装饰
      ctx.globalAlpha = intro;
      drawOrnament(ctx, 40, 52, 0.2);

      // 棋缘入口（右上，收藏 / 棋士录 / 档案）
      const col = L.collection;
      const colPress = isDown('collection') ? 1 : 0;
      softGlow(ctx, col.x + col.w * 0.4, col.y + col.h / 2, col.w * 0.6, 'rgba(190,64,38,ALPHA)', 0.1 + 0.06 * (1 - colPress));
      fillRR(ctx, col.x, col.y + 1.4 + colPress * 1.6, col.w, col.h, col.r, 'rgba(0,0,0,0.28)');
      fillRR(ctx, col.x, col.y + colPress * 1.6, col.w, col.h, col.r, 'rgba(244,230,200,0.07)');
      strokeRR(ctx, col.x + 0.5, col.y + colPress * 1.6 + 0.5, col.w - 1, col.h - 1, col.r - 0.5, 'rgba(217,164,65,0.32)', 1);
      drawSeal(ctx, col.x + 19, col.y + col.h / 2 + colPress * 1.6, 18, '缘', {
        angle: -0.07, glow: false, shadow: false, charSize: 11.5, textColor: '#f8ecd3',
      });
      text(ctx, '棋缘', col.x + 34, col.y + col.h / 2 + 0.5 + colPress * 1.6, {
        size: 12, weight: 600, color: '#ecd9b2', align: 'left', spacing: 1.2,
      });
      drawIcon(ctx, 'chevron', col.x + col.w - 13, col.y + col.h / 2 + colPress * 1.6, 8, 'rgba(240,199,120,0.85)');
      // 未读红点：棋缘里还有本局新解锁的皮肤/成就/画像没看
      const unread = unseenTotal();
      if (unread > 0) {
        drawCountBadge(ctx, col.x + col.w - 3, col.y + 3 + colPress * 1.6, unread, { r: 6.4 });
      }

      // 印章 Logo：v1.4 起外圈画「已装备头像框」（默认素心环，纯装饰不遮字，契约 §14.4）。
      const sealK = clamp((t - 0.02) / 0.24);
      const sealEase = easeOutBack(sealK);
      const sz = L.seal.size * (0.86 + sealEase * 0.14);
      ctx.save();
      ctx.globalAlpha *= clamp(sealK * 1.4);
      ctx.translate(L.seal.cx, L.seal.cy);
      // 同圆心同角度：先画框、再画朱印（印章会盖住框内侧装饰，保证不压字/不花）。
      drawAvatarFrame(ctx, 0, 0, sz * 0.97, menuFrameId(app.progress), { angle: -0.045, glow: true });
      drawSeal(ctx, 0, 0, sz, '弈', { angle: -0.045, glow: true, charSize: sz * 0.6 });
      ctx.restore();

      // 标题
      ctx.save();
      ctx.globalAlpha = intro;
      text(ctx, '弈境', 180, L.titleY, {
        size: 35,
        weight: 700,
        color: '#f5e9cf',
        spacing: 9,
        shadow: { color: 'rgba(0,0,0,0.55)', blur: 5, y: 2 },
      });
      text(ctx, '中 国 象 棋', 180, L.subtitleY, { size: 13, weight: 600, color: 'rgba(217,164,65,0.9)', spacing: 8 });
      drawOrnament(ctx, L.ornamentY, 46, 0.24);
      ctx.restore();

      drawProgressCard(ctx, intro);
      ctx.save();
      ctx.globalAlpha = intro;
      ctx.translate(0, 0);
      drawButton(ctx, Object.assign({}, L.primary, {
        variant: 'primary',
        label: '开始对弈',
        sub: '十阶棋力 · 赢棋解锁',
        letterSpacing: 3,
      }), { pressed: isDown('primary') ? 0.7 : 0 });
      // 主按钮两侧金饰
      goldRule(ctx, 30, L.primary.y + L.primary.h / 2, 42, L.primary.y + L.primary.h / 2, 0.28, 1);
      goldRule(ctx, W - 42, L.primary.y + L.primary.h / 2, W - 30, L.primary.y + L.primary.h / 2, 0.28, 1);
      diamond(ctx, 25, L.primary.y + L.primary.h / 2, 2, 'rgba(232,190,110,0.4)');
      diamond(ctx, W - 25, L.primary.y + L.primary.h / 2, 2, 'rgba(232,190,110,0.4)');
      ctx.restore();

      ctx.save();
      ctx.globalAlpha = intro;
      drawButton(ctx, Object.assign({}, L.sound, {
        variant: 'ghost',
        icon: app.settings.sound ? 'speaker' : 'speaker-off',
        label: app.settings.sound ? '音效：开' : '音效：关',
        labelSize: 13,
        iconColor: app.settings.sound ? C.muted : C.faint,
        iconGap: 6,
      }), { pressed: isDown('sound') ? 0.7 : 0 });
      drawButton(ctx, Object.assign({}, L.help, {
        variant: 'ghost',
        icon: 'help',
        label: '玩法说明',
        labelSize: 13,
        iconGap: 6,
      }), { pressed: isDown('help') ? 0.7 : 0 });
      ctx.restore();

      drawStats(ctx, intro);

      ctx.save();
      ctx.globalAlpha = intro;
      drawButton(ctx, Object.assign({}, L.reset, { variant: 'link', label: '重置进度', labelSize: 10.5, color: 'rgba(137,122,95,0.8)' }), {
        pressed: isDown('reset') ? 0.7 : 0,
      });
      text(ctx, '落子无悔 · 一子定乾坤', 180, L.quoteY, { size: 9.5, weight: 500, color: 'rgba(155,139,110,0.55)', spacing: 2.5 });
      goldRule(ctx, 150, 598, 210, 598, 0.10, 1);
      text(ctx, '弈境 · 中国象棋', 180, L.footerY, { size: 8.5, weight: 500, color: 'rgba(137,122,95,0.55)', spacing: 2 });
      ctx.restore();

      ctx.restore(); // rise

      if (toastT > 0) {
        const a = Math.min(1, toastT * 3);
        drawToast(ctx, toast, 180, 18, 320, a);
      }

      if (overlay === 'help') drawHelpOverlay(ctx);
      else if (overlay === 'reset') drawResetOverlay(ctx);
    },
  };
}
