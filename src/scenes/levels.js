// 选关：十阶棋力列表 + v1.3「棋士成长可视化」（契约 §13.3）。
// 行内一眼：评级 / 成长偏移（+N / 待复盘 / 成长关闭）/ 学会的杀型或换谱 / 今日手风 / 成长阶段进度条；
// 右侧独立热区（30×28）打开「棋士成长」面板；顶部成长总览横幅突出「AI 会长大」。
// 红线：成长只是展示，不影响棋局规则与信息量；L1-L3 显示「新手期 · 不施压」。
import {
  VIEW, NO_UNDO_FROM_LEVEL, TIME_CONTROLS, DEFAULT_TIME_CONTROL, timeControlById,
} from '../config.js';
import {
  C, FONT, text, drawTopChrome, drawIcon, drawSeal, drawToast, fillRR, strokeRR, fillCircle, ring,
  goldRule, softGlow, clamp, easeOutCubic, createCachedLayer, paintSceneBackdrop, drawModalFrame, drawButton,
} from '../render/theme.js';
import { drawNewDot } from '../render/badges.js';

const LEVEL_NAMES = ['新手', '入门', '业余', '三级棋士', '二级棋士', '一级棋士', '棋协大师', '国家大师', '特级大师', '棋圣'];

// v1.7-B/C：顶部时间档 segmented 控件（契约 §18.3）+ 行内 3 段位进度条（契约 §19.3）。
const TOP = 132;      // 列表首行 y（时间档 y=66..96、成长横幅 y=100..127 之下）
const ROW_H = 43;
const ROW_GAP = 2;
const ROW_X = 15;
const ROW_W = 330;
const BACK = { x: 14, y: 14, w: 42, h: 38 };
const BANNER = { x: 14, y: 100, w: 332, h: 27 };
// 时间档控件：左侧小标「时间档」+ 3 等分 segmented（快棋 / 标准 / 长考）。
const TIMEBAR = { x: 60, y: 66, w: 285, h: 30 };
const TIMEBAR_GAP = 5;
const TIMEBAR_LABEL = { x: 15, y: 81 };
const TIME_SEG_W = (TIMEBAR.w - TIMEBAR_GAP * 2) / 3;
const PANEL = { x: 20, y: 76, w: 320, h: 490 };
const BTN_PLAY = { x: PANEL.x + 18, y: 502, w: 190, h: 40 };
const BTN_CLOSE = { x: PANEL.x + 212, y: 502, w: 90, h: 40 };

const CHIP_TOP = 23;     // 行内胶囊中心（相对行顶）
const STAGE_Y = 35.5;    // 行内阶段/段位行中心（相对行顶，留出底部圆角余量）

// 段位积分（契约 §19.1）：0..300，每 100 分为 I/II/III 段；行内画 3 根小段条。
const SEG_MAX = 300;
const SEG_SIZE = 100;
const SEG_ROMAN = ['I', 'II', 'III'];
const NO_UNDO_TAG = '落子无悔'; // v1.4：第 NO_UNDO_FROM_LEVEL 阶起的行内小标记

/** 胶囊 tone → 颜色。 */
const TONES = {
  good: { text: 'rgba(178,212,142,0.96)', bg: 'rgba(122,160,86,0.13)', line: 'rgba(159,196,124,0.30)' },
  normal: { text: 'rgba(232,200,142,0.95)', bg: 'rgba(217,164,65,0.10)', line: 'rgba(217,164,65,0.24)' },
  warn: { text: 'rgba(226,150,112,0.96)', bg: 'rgba(190,90,58,0.14)', line: 'rgba(214,116,88,0.34)' },
  dim: { text: 'rgba(165,147,117,0.9)', bg: 'rgba(150,132,104,0.08)', line: 'rgba(160,143,112,0.2)' },
};
const VALUE_TONES = {
  good: 'rgba(178,212,142,0.96)',
  warn: 'rgba(226,150,112,0.96)',
  dim: 'rgba(152,136,110,0.9)',
  normal: 'rgba(232,220,192,0.94)',
};

function rowRect(i) {
  return { x: ROW_X, y: TOP + i * (ROW_H + ROW_GAP), w: ROW_W, h: ROW_H };
}

/** 行内成长热区：30×28（≥28×28，与整行点击/挑战按钮不重叠）。 */
function growthRect(i) {
  const b = rowRect(i);
  return { x: b.x + b.w - 38, y: b.y + 7, w: 30, h: 28 };
}

/** v1.7-B（契约 §18.3）：时间档 segmented 热区（3 等分）。 */
function timeBarRect(i) {
  const k = Math.max(0, Math.min(TIME_CONTROLS.length - 1, Math.round(Number(i)) || 0));
  return { x: TIMEBAR.x + k * (TIME_SEG_W + TIMEBAR_GAP), y: TIMEBAR.y, w: TIME_SEG_W, h: TIMEBAR.h };
}

/** 「5分」式档位摘要（v1.9.2 契约 §25：总时间包干，无加秒；行内取紧凑写法）。 */
function timeMainLabel(control) {
  const main = Math.round((Number(control && control.main) || 0) / 60);
  return main + '分';
}

/** 时间档积分倍率文案（×1.3 / ×1.0 / ×0.75）。 */
function timeMultLabel(control) {
  const m = Number(control && control.pointMult);
  const v = Number.isFinite(m) && m > 0 ? m : 1;
  if (v === 1) return '×1.0';
  if (Number.isInteger(Math.round(v * 100) / 10)) return '×' + v.toFixed(1);
  return '×' + String(v);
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
  let pressedBtn = '';
  let btnT = 0;
  let unseenMasters = new Set(); // 未读的棋士画像（progress.unseen.masters）

  // v1.3 成长数据缓存：enter / 首次绘制时算一次，不对每帧 10 阶重算（契约 §13.3）。
  let views = [];
  let segments = [];
  let overview = null;
  let moodOn = true;
  let viewsReady = false;
  const FALLBACK_OVERVIEW = {
    headline: '十阶棋士尚未复盘',
    subline: '赢下一局，他们就会开始学你的棋路（永远不超过本阶水平）',
  };

  // 成长详情面板状态。
  let growthOpen = false;
  let growthId = 1;
  let panelT = 0;

  const bg = createCachedLayer(game, W, H, (ctx) => {
    paintSceneBackdrop(ctx, { width: W, height: H, watermark: null, seed: 47 });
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

  /** 棋士档案（兼容旧字段；成长数据缺失时整行优雅降级）。 */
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
    if (!str) return 0;
    ctx.save();
    ctx.font = (weight || 500) + ' ' + size + 'px ' + FONT;
    const w = ctx.measureText(str).width;
    ctx.restore();
    return w;
  }

  /** 单行按宽度截断补「…」（行内小字用，避免压到右侧热区）。 */
  function fitText(ctx, str, size, weight, maxW) {
    const s = String(str == null ? '' : str);
    if (!s || !(maxW > 4)) return '';
    if (measure(ctx, s, size, weight) <= maxW) return s;
    const chars = Array.from(s);
    let out = '';
    for (let i = 0; i < chars.length; i += 1) {
      if (measure(ctx, out + chars[i] + '…', size, weight) > maxW) break;
      out += chars[i];
    }
    return out ? out + '…' : '';
  }

  /** 按宽度折行（面板 hint 用），最多 maxLines 行，截断补「…」。 */
  function wrapLines(ctx, str, maxW, size, weight, maxLines) {
    const chars = Array.from(String(str || ''));
    const lines = [];
    let cur = '';
    let truncated = false;
    ctx.save();
    ctx.font = (weight || 500) + ' ' + size + 'px ' + FONT;
    for (let i = 0; i < chars.length; i += 1) {
      const ch = chars[i];
      if (ch === '\n') {
        lines.push(cur);
        cur = '';
        if (maxLines && lines.length >= maxLines) { truncated = i < chars.length - 1; break; }
        continue;
      }
      const test = cur + ch;
      if (cur && ctx.measureText(test).width > maxW) {
        lines.push(cur);
        cur = ch;
        if (maxLines && lines.length >= maxLines) {
          truncated = i < chars.length - 1;
          break;
        }
      } else {
        cur = test;
      }
    }
    if (cur && (!maxLines || lines.length < maxLines)) lines.push(cur);
    // 避头尾：末行只剩标点时并回上一行，避免「。」单独成行。
    if (lines.length > 1 && Array.from(lines[lines.length - 1]).length <= 2 && /^[。，、；：」』）!?！？…]+$/.test(lines[lines.length - 1])) {
      lines[lines.length - 2] += lines.pop();
    }
    ctx.restore();
    if (truncated && lines.length) {
      lines[lines.length - 1] = lines[lines.length - 1].replace(/…?$/, '…');
    }
    return lines;
  }

  /** AI 今日手风 key → 颜色（'bad' 仅旧数据兜底）。 */
  function moodColor(key) {
    if (key === 'good') return 'rgba(159,196,124,0.95)';
    if (key === 'low' || key === 'bad') return 'rgba(214,116,88,0.95)';
    return 'rgba(217,164,65,0.9)';
  }

  // -------------------------------------------------------------------------
  // v1.7-C 段位积分缓存（契约 §19.3）+ v1.7-B 时间档（契约 §18.3）
  // -------------------------------------------------------------------------
  const FALLBACK_SEGMENT = Object.freeze({
    points: 0, segment: 1, segPoints: 0, cleared: false, nextAt: SEG_SIZE, max: SEG_MAX,
  });

  /** 读一阶段位数据（旧 app / 存档异常时降级为 0 分 I 段，不影响其他显示）。 */
  function readSegment(id) {
    let info = null;
    try {
      if (app.progress && typeof app.progress.segmentInfo === 'function') info = app.progress.segmentInfo(id);
    } catch (err) { info = null; }
    if (!info || typeof info !== 'object') return Object.assign({}, FALLBACK_SEGMENT);
    const points = clamp(Math.round(Number(info.points) || 0), 0, SEG_MAX);
    const segment = clamp(Math.round(Number(info.segment) || 1), 1, 3);
    return {
      points,
      segment,
      segPoints: clamp(Math.round(Number(info.segPoints) || 0), 0, SEG_SIZE),
      cleared: !!info.cleared,
      nextAt: clamp(Math.round(Number(info.nextAt) || SEG_SIZE), 0, SEG_MAX),
      max: SEG_MAX,
    };
  }

  function refreshSegments() {
    const out = [];
    for (let i = 0; i < 10; i += 1) out.push(readSegment(i + 1));
    segments = out;
  }

  /** 当前时间档（读 settings；旧 app 无该字段时回退标准档）。 */
  function currentTc() {
    let id = null;
    try { id = app.settings ? app.settings.timeControl : null; } catch (err) { id = null; }
    if (!id) id = DEFAULT_TIME_CONTROL;
    return timeControlById(id);
  }

  function setTimeControl(id) {
    const control = timeControlById(id);
    try {
      if (app.settings && typeof app.settings.setTimeControl === 'function') app.settings.setTimeControl(control.id);
    } catch (err) { /* 设置写入失败不阻塞选关 */ }
    return control;
  }

  // -------------------------------------------------------------------------
  // 成长数据：缓存 + 面板 debug 接口
  // -------------------------------------------------------------------------
  function refreshGrowth() {
    const next = [];
    for (let i = 0; i < 10; i += 1) {
      let v = null;
      try {
        if (typeof app.growthView === 'function') v = app.growthView(i + 1);
      } catch (err) { v = null; }
      next.push(v && typeof v === 'object' ? v : null);
    }
    views = next;
    let ov = null;
    try {
      if (typeof app.growthOverview === 'function') ov = app.growthOverview();
    } catch (err) { ov = null; }
    overview = ov && typeof ov.headline === 'string' && typeof ov.subline === 'string' ? ov : FALLBACK_OVERVIEW;
    moodOn = moodVisible();
    refreshSegments();
    viewsReady = true;
  }

  function openGrowth(levelId) {
    const n = Math.round(Number(levelId));
    if (!Number.isFinite(n) || n < 1 || n > 10) return;
    if (!viewsReady || views.length !== 10) refreshGrowth();
    growthId = n;
    growthOpen = true;
    panelT = 0;
    pressedBtn = '';
    btnT = 0;
    try { app.audio.play('click'); } catch (err) { /* 静默 */ }
  }

  function closeGrowth() {
    growthOpen = false;
    panelT = 0;
    pressedBtn = '';
    btnT = 0;
  }

  /** 成长热区矩形（水平：行内第 levelId 阶；非法 id 返回 null），供真浏览器 E2E 点击。 */
  function growthButtonRect(levelId) {
    const n = Math.round(Number(levelId));
    if (!Number.isFinite(n) || n < 1 || n > 10) return null;
    const r = growthRect(n - 1);
    return { x: r.x, y: r.y, w: r.w, h: r.h };
  }

  function growthInfo() {
    const view = views[growthId - 1] || null;
    const rect = (r) => (r ? { x: r.x, y: r.y, w: r.w, h: r.h } : null);
    return {
      open: growthOpen,
      levelId: growthId,
      chips: view && Array.isArray(view.chips) ? view.chips.slice() : [],
      detailRows: view && Array.isArray(view.detailRows) ? view.detailRows.slice() : [],
      stage: view && view.growth && view.growth.stage ? Object.assign({}, view.growth.stage) : null,
      hint: view && view.hint ? view.hint : '',
      // 真浏览器 E2E 用：面板关闭时为 null。
      panel: growthOpen ? rect(PANEL) : null,
      startButton: growthOpen ? rect(BTN_PLAY) : null,
      closeButton: growthOpen ? rect(BTN_CLOSE) : null,
    };
  }

  // -------------------------------------------------------------------------
  // 交互
  // -------------------------------------------------------------------------
  function handleTap(x, y) {
    if (growthOpen) { handlePanelTap(x, y); return; }
    if (hit(BACK, x, y)) { goBack(); return; }
    // v1.7-B（契约 §18.3）：顶部时间档切换——只改默认档并持久化，不开始对局。
    for (let i = 0; i < TIME_CONTROLS.length; i += 1) {
      if (!hit(timeBarRect(i), x, y)) continue;
      const control = TIME_CONTROLS[i];
      if (currentTc().id === control.id) {
        app.audio.play('click');
        say('时间档 · ' + control.name + ' ' + timeMainLabel(control) + '（已选中）');
        return;
      }
      pressedBtn = 'tc:' + control.id;
      btnT = 0.14;
      app.audio.play('click');
      const applied = setTimeControl(control.id);
      say('时间档 · ' + applied.name + ' ' + timeMainLabel(applied) + ' · 胜局积分 ' + timeMultLabel(applied));
      return;
    }
    for (let i = 0; i < 10; i += 1) {
      const b = rowRect(i);
      if (!hit(b, x, y)) continue;
      const id = i + 1;
      // 右侧成长热区优先：不触发开局。
      if (hit(growthRect(i), x, y)) {
        pressedBtn = 'growth-' + id;
        btnT = 0.14;
        openGrowth(id);
        return;
      }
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

  function handlePanelTap(x, y) {
    if (hit(BTN_PLAY, x, y)) {
      pressedBtn = 'play';
      btnT = 0.14;
      if (app.progress.isUnlocked(growthId)) {
        closeGrowth();
        app.audio.play('click');
        app.startMatch(growthId);
      } else {
        app.audio.play('click');
        const prev = LEVEL_NAMES[growthId - 2] || '上一阶';
        say('先战胜「' + prev + '」才能解锁「' + LEVEL_NAMES[growthId - 1] + '」');
      }
      return;
    }
    if (hit(BTN_CLOSE, x, y)) {
      pressedBtn = 'close';
      btnT = 0.14;
      app.audio.play('click');
      closeGrowth();
      return;
    }
    // 点空白（面板外）关闭。
    if (!hit(PANEL, x, y)) {
      closeGrowth();
    }
  }

  // -------------------------------------------------------------------------
  // v1.7-B：时间档 segmented 控件（契约 §18.3）
  // -------------------------------------------------------------------------
  function drawTimeBar(ctx, intro) {
    if (intro <= 0.001) return;
    const current = currentTc();
    ctx.save();
    ctx.globalAlpha *= intro;
    text(ctx, '时间档', TIMEBAR_LABEL.x, TIMEBAR_LABEL.y, {
      size: 8.5, weight: 700, color: 'rgba(206,182,140,0.9)', align: 'left', spacing: 0.8,
    });
    for (let i = 0; i < TIME_CONTROLS.length; i += 1) {
      const control = TIME_CONTROLS[i];
      const r = timeBarRect(i);
      const on = control.id === current.id;
      const press = pressedBtn === 'tc:' + control.id && btnT > 0 ? clamp(btnT / 0.14) : 0;
      const yy = r.y + press * 1.2;
      fillRR(ctx, r.x, yy + 1.6, r.w, r.h, 9, 'rgba(0,0,0,0.32)');
      if (on) {
        softGlow(ctx, r.x + r.w / 2, yy + r.h / 2, r.w * 0.52, 'rgba(240,196,110,ALPHA)', 0.14);
        const g = ctx.createLinearGradient(r.x, yy, r.x, yy + r.h);
        g.addColorStop(0, 'rgba(126,84,38,0.94)');
        g.addColorStop(0.55, 'rgba(96,62,28,0.94)');
        g.addColorStop(1, 'rgba(62,38,18,0.94)');
        fillRR(ctx, r.x, yy, r.w, r.h, 9, g);
        strokeRR(ctx, r.x + 0.5, yy + 0.5, r.w - 1, r.h - 1, 8.5, 'rgba(245,208,138,0.82)', 1.2);
        fillCircle(ctx, r.x + 9, yy + 8.5, 1.8, 'rgba(250,220,150,0.95)');
      } else {
        fillRR(ctx, r.x, yy, r.w, r.h, 9, press > 0 ? 'rgba(244,230,200,0.09)' : 'rgba(244,230,200,0.045)');
        strokeRR(ctx, r.x + 0.5, yy + 0.5, r.w - 1, r.h - 1, 8.5, 'rgba(217,164,65,0.22)', 1);
      }
      text(ctx, control.name, r.x + r.w / 2 + (on ? 4 : 0), yy + 10, {
        size: 8.5, weight: on ? 700 : 600,
        color: on ? '#f8e6bd' : 'rgba(198,182,150,0.92)', spacing: 1,
      });
      text(ctx, timeMainLabel(control) + ' · ' + timeMultLabel(control), r.x + r.w / 2 + (on ? 4 : 0), yy + 21, {
        size: 7, weight: 600,
        color: on ? 'rgba(244,214,158,0.95)' : 'rgba(160,146,120,0.85)', spacing: 0.4,
      });
    }
    ctx.restore();
  }

  // -------------------------------------------------------------------------
  // 顶部成长总览横幅
  // -------------------------------------------------------------------------
  function drawBanner(ctx, intro) {
    if (!overview) return;
    const b = BANNER;
    ctx.save();
    ctx.globalAlpha *= intro;

    fillRR(ctx, b.x, b.y + 1.6, b.w, b.h, 10, 'rgba(0,0,0,0.30)');
    const g = ctx.createLinearGradient(b.x, b.y, b.x + b.w, b.y + b.h);
    g.addColorStop(0, 'rgba(122,58,22,0.30)');
    g.addColorStop(0.55, 'rgba(86,44,18,0.20)');
    g.addColorStop(1, 'rgba(46,30,16,0.14)');
    fillRR(ctx, b.x, b.y, b.w, b.h, 10, g);
    strokeRR(ctx, b.x + 0.5, b.y + 0.5, b.w - 1, b.h - 1, 9.5, 'rgba(217,164,65,0.32)', 1);

    // 左「长」小印：一眼点题「AI 会长大」。
    const icx = b.x + 19;
    const icy = b.y + 14.5;
    softGlow(ctx, icx, icy, 16, 'rgba(190,150,70,ALPHA)', 0.18);
    fillCircle(ctx, icx, icy, 8.6, 'rgba(48,30,14,0.9)');
    ring(ctx, icx, icy, 8.6, 'rgba(232,186,105,0.5)', 1);
    text(ctx, '长', icx, icy + 0.4, { size: 8.5, weight: 700, color: '#f3dca6', spacing: 0 });

    // 右侧「AI 会长大」标签。
    const tagLabel = 'AI 会长大';
    const tagW = measure(ctx, tagLabel, 7.5, 700) + 12;
    const tagX = b.x + b.w - 12 - tagW;
    const tagY = b.y + 5.5;
    fillRR(ctx, tagX, tagY, tagW, 15, 7.5, 'rgba(143,174,110,0.14)');
    strokeRR(ctx, tagX + 0.4, tagY + 0.4, tagW - 0.8, 14.2, 7.1, 'rgba(143,174,110,0.40)', 0.8);
    text(ctx, tagLabel, tagX + tagW / 2, tagY + 7.9, {
      size: 7.5, weight: 700, color: 'rgba(180,210,148,0.95)', spacing: 0.5,
    });

    const textX = b.x + 33;
    const maxW = tagX - textX - 8;
    text(ctx, overview.headline || '', textX, b.y + 8.5, {
      size: 9.5, weight: 600, color: '#f0d49e', align: 'left', spacing: 0.4, maxWidth: maxW,
    });
    text(ctx, overview.subline || '', textX, b.y + 18.5, {
      size: 7.4, weight: 500, color: 'rgba(198,176,140,0.86)', align: 'left', spacing: 0.2, maxWidth: maxW,
    });

    // 底边：十阶解锁进度（v1.2 进度条的紧凑延续）。
    const px = b.x + 8;
    const pw = b.w - 16;
    const py = b.y + b.h - 4;
    fillRR(ctx, px, py, pw, 2.2, 1.1, 'rgba(0,0,0,0.42)');
    const ratio = clamp((app.progress.unlocked || 1) / 10);
    if (ratio > 0.01) {
      const fw = Math.max(2.2, pw * ratio);
      const pg = ctx.createLinearGradient(px, 0, px + fw, 0);
      pg.addColorStop(0, '#8f2416');
      pg.addColorStop(0.55, '#c9782f');
      pg.addColorStop(1, '#e8bc70');
      fillRR(ctx, px, py, fw, 2.2, 1.1, pg);
      softGlow(ctx, px + fw - 1, py + 1.1, 8, 'rgba(240,196,110,ALPHA)', 0.25);
    }
    ctx.restore();
  }

  // -------------------------------------------------------------------------
  // 行内「一眼」组件
  // -------------------------------------------------------------------------
  function stageMeta(view, unlocked) {
    if (!unlocked) return { label: '未解锁', progress: 0, key: 'locked' };
    if (!view) return { label: '成长状态不可用', progress: 0, key: 'off' };
    const st = view.growth && view.growth.stage ? view.growth.stage : null;
    const label = st && st.label ? st.label : '成长中';
    return { label, progress: clamp(st && Number.isFinite(Number(st.progress)) ? Number(st.progress) : 0), key: st ? st.key : 'off' };
  }

  /** 行内成长胶囊（最多 4 枚，按 GrowthView.chips 优先级；超出/放不下就跳过）。 */
  function drawChips(ctx, startX, y, limitX, chips) {
    let x = startX;
    let lastForm = false;
    for (const chip of chips) {
      const label = String((chip && chip.text) || '');
      if (!label) continue;
      const w = measure(ctx, label, 7.2, 600) + 9;
      if (x + w > limitX) break;
      const tone = TONES[chip.tone] || TONES.normal;
      fillRR(ctx, x, y - 6.5, w, 13, 6.5, tone.bg);
      strokeRR(ctx, x + 0.4, y - 6.1, w - 0.8, 12.2, 6.1, tone.line, 0.7);
      text(ctx, label, x + w / 2, y + 0.4, { size: 7.2, weight: 600, color: tone.text, spacing: 0 });
      if (chip.key === 'form') lastForm = true;
      x += w + 4;
    }
    return { x, lastForm };
  }

  /** 今日手风：彩色圆点 + 手风名（settings.mood=false 时整块隐藏）。 */
  function drawMood(ctx, x, y, limitX, view) {
    if (!moodOn || !view || !view.form) return x;
    const label = String(view.form.label || '');
    if (!label) return x;
    const w = 10 + measure(ctx, label, 7.2, 600);
    if (x + w > limitX) return x;
    const col = moodColor(view.form.key);
    fillCircle(ctx, x + 4.6, y, 2.3, col);
    text(ctx, label, x + 10, y + 0.4, {
      size: 7.2, weight: 600, color: col, align: 'left', spacing: 0.3,
    });
    return x + w;
  }

  /** v1.4「落子无悔」小标记：行底右侧金线小胶囊，纯披露不可点（不占成长胶囊位置）。 */
  function noUndoTagRect(ctx, b) {
    const w = measure(ctx, NO_UNDO_TAG, 7.2, 700) + 11;
    return { x: b.x + b.w - 44 - w, y: b.y + STAGE_Y - 6.5, w, h: 13 };
  }

  function drawNoUndoTag(ctx, b, tag) {
    fillRR(ctx, tag.x, tag.y, tag.w, tag.h, 6.5, 'rgba(217,164,65,0.10)');
    strokeRR(ctx, tag.x + 0.4, tag.y + 0.4, tag.w - 0.8, tag.h - 0.8, 6.1, 'rgba(217,164,65,0.30)', 0.7);
    text(ctx, NO_UNDO_TAG, tag.x + tag.w / 2, b.y + STAGE_Y + 0.3, {
      size: 7.2, weight: 700, color: 'rgba(232,200,142,0.9)', spacing: 0.2,
    });
  }

  /**
   * 行底：v1.7-C 段位 3 小段进度（契约 §19.3：3 小段条 + 当前段罗马数字 + points/300）
   * + v1.3 成长阶段细条（保留行内一眼）+ 「落子无悔」标记。
   */
  function drawRankLine(ctx, b, view, segInfo, unlocked, levelId) {
    const tag = levelId >= NO_UNDO_FROM_LEVEL ? noUndoTagRect(ctx, b) : null;
    const y = b.y + STAGE_Y;
    const x = b.x + 50;
    const seg = segInfo || FALLBACK_SEGMENT;

    // 当前段罗马数字徽章（I / II / III）。
    const roman = SEG_ROMAN[clamp(seg.segment, 1, 3) - 1] || 'I';
    const badgeW = 16;
    const badgeH = 11;
    if (unlocked) {
      fillRR(ctx, x, y - badgeH / 2, badgeW, badgeH, 5.5, 'rgba(217,164,65,0.16)');
      strokeRR(ctx, x + 0.4, y - badgeH / 2 + 0.4, badgeW - 0.8, badgeH - 0.8, 5.1, 'rgba(240,199,120,0.46)', 0.8);
      text(ctx, roman, x + badgeW / 2, y + 0.3, { size: 7, weight: 700, color: '#f3dca6', spacing: 0 });
    } else {
      fillRR(ctx, x, y - badgeH / 2, badgeW, badgeH, 5.5, 'rgba(150,132,104,0.08)');
      strokeRR(ctx, x + 0.4, y - badgeH / 2 + 0.4, badgeW - 0.8, badgeH - 0.8, 5.1, 'rgba(150,132,104,0.18)', 0.7);
      text(ctx, roman, x + badgeW / 2, y + 0.3, { size: 7, weight: 700, color: 'rgba(137,122,95,0.7)', spacing: 0 });
    }

    // 3 根小段条：每根 = 100 分（满段金条；当前段按已得分数部分填充；锁阶全灰）。
    const barW = 13;
    const barH = 4;
    const barGap = 2.5;
    const barX = x + badgeW + 5;
    const pts = unlocked ? seg.points : 0;
    for (let k = 0; k < 3; k += 1) {
      const bx = barX + k * (barW + barGap);
      const by = y - barH / 2;
      fillRR(ctx, bx, by, barW, barH, barH / 2, 'rgba(0,0,0,0.42)');
      const fill = clamp((pts - k * SEG_SIZE) / SEG_SIZE);
      if (fill > 0.02) {
        const fw = Math.max(1.6, barW * fill);
        const g = ctx.createLinearGradient(bx, 0, bx + fw, 0);
        g.addColorStop(0, '#8f6a2f');
        g.addColorStop(0.6, '#c99a3f');
        g.addColorStop(1, '#e8bc70');
        fillRR(ctx, bx, by, fw, barH, barH / 2, g);
        softGlow(ctx, bx + fw - 0.5, by + barH / 2, 6, 'rgba(240,196,110,ALPHA)', 0.22);
      }
    }

    // points / 300（已通关阶固定 300/300；锁阶 0/300 灰显）。
    const ptsText = pts + '/' + seg.max;
    const ptsX = barX + 3 * barW + 2 * barGap + 6;
    const full = unlocked && seg.points >= SEG_MAX;
    text(ctx, ptsText, ptsX, y + 0.3, {
      size: 6.6, weight: 600,
      color: full ? 'rgba(240,200,130,0.95)'
        : (unlocked ? 'rgba(204,182,140,0.85)' : 'rgba(137,122,95,0.65)'),
      align: 'left', spacing: 0.2,
    });

    // v1.3 成长阶段细条：段位信息右侧剩余空间（给「落子无悔」让位）。
    // v1.7-C 去重：L1-L3 第二行胶囊已写「新手期·不施压」、关闭时也已写「成长关闭」，
    // 底部不再重复同一个词（v1.5 手风重复同类问题）；L4+ 已复盘/阶段变化时才显示。
    const stage = unlocked && view ? stageMeta(view, unlocked) : null;
    const stageDuplicated = !!stage && (stage.key === 'rookie' || stage.key === 'off');
    if (unlocked && view && stage && !stageDuplicated) {
      const labelX = ptsX + measure(ctx, ptsText, 6.6, 600) + 10;
      const barEnd = tag ? tag.x - 6 : b.x + b.w - 48;
      if (barEnd - labelX > 34) {
        const meta = stageMeta(view, unlocked);
        const label = fitText(ctx, meta.label, 6.6, 600, barEnd - labelX - 22);
        const lw = label
          ? text(ctx, label, labelX, y + 0.3, {
            size: 6.6, weight: 600,
            color: meta.key === 'peak' ? 'rgba(178,212,142,0.9)' : 'rgba(204,176,122,0.78)',
            align: 'left', spacing: 0.2,
          })
          : 0;
        const growBarX = labelX + lw + (label ? 4 : 0);
        const growW = barEnd - growBarX;
        if (growW >= 16) {
          const gy = y - 1.2;
          fillRR(ctx, growBarX, gy, growW, 2.4, 1.2, 'rgba(0,0,0,0.4)');
          const p = clamp(meta.progress);
          if (p > 0.02) {
            const fw = Math.max(2.4, growW * p);
            const g2 = ctx.createLinearGradient(growBarX, 0, growBarX + growW, 0);
            g2.addColorStop(0, '#8f6a2f');
            g2.addColorStop(0.6, '#c99a3f');
            g2.addColorStop(1, '#e8bc70');
            fillRR(ctx, growBarX, gy, fw, 2.4, 1.2, g2);
          } else {
            fillRR(ctx, growBarX, gy, growW, 2.4, 1.2, 'rgba(246,232,204,0.035)');
          }
        }
      }
    }

    if (tag) drawNoUndoTag(ctx, b, tag);
  }

  /** 右侧「成长」热区按钮（打开棋士成长面板，不触发开局）。 */
  function drawGrowthZone(ctx, i, view, cleared) {
    const z = growthRect(i);
    const id = i + 1;
    const press = pressedBtn === 'growth-' + id && btnT > 0 ? clamp(btnT / 0.14) : 0;
    const yy = z.y + press * 1.2;
    const grown = !!(view && (view.growth.reviews > 0 || view.growth.ratingOffset > 0));
    if (grown) softGlow(ctx, z.x + z.w / 2, yy + z.h / 2, 22, 'rgba(159,196,124,ALPHA)', 0.14);
    fillRR(ctx, z.x, yy + 1.5, z.w, z.h, 9, 'rgba(0,0,0,0.32)');
    const g = ctx.createLinearGradient(z.x, yy, z.x, yy + z.h);
    g.addColorStop(0, press > 0 ? 'rgba(88,68,36,0.94)' : 'rgba(62,46,26,0.9)');
    g.addColorStop(1, 'rgba(30,22,13,0.92)');
    fillRR(ctx, z.x, yy, z.w, z.h, 9, g);
    strokeRR(ctx, z.x + 0.5, yy + 0.5, z.w - 1, z.h - 1, 8.5, grown ? 'rgba(159,196,124,0.42)' : 'rgba(217,164,65,0.34)', 1);
    // 迷你上升柱 + 「成长」文字。
    const barBase = yy + 13.5;
    const barsX = z.x + 9.5;
    for (let k = 0; k < 3; k += 1) {
      const hgt = 3.4 + k * 2.6;
      fillRR(ctx, barsX + k * 4.2, barBase - hgt, 2.6, hgt, 1.1, grown ? 'rgba(176,210,140,0.85)' : 'rgba(232,190,122,0.72)');
    }
    text(ctx, '成长', z.x + z.w / 2, yy + 21.5, {
      size: 6.6, weight: 700, color: grown ? 'rgba(196,222,160,0.92)' : 'rgba(226,196,140,0.9)', spacing: 0.4,
    });
    if (unseenMasters.has(id)) drawNewDot(ctx, z.x + z.w - 2.5, yy + 1.5, 2.6);
    void cleared;
  }

  // -------------------------------------------------------------------------
  // 十阶列表
  // -------------------------------------------------------------------------
  function drawRow(ctx, i) {
    const id = i + 1;
    const b = rowRect(i);
    const prog = app.progress;
    const unlocked = prog.isUnlocked(id);
    const cleared = prog.isCleared(id);
    const wins = prog.winCount(id);
    const best = prog.bestMoves(id);
    const view = views[i] || null;
    // v1.3 起道号/棋风都来自 enter 时缓存的 GrowthView；只有极旧 app 才读 persona（避免每帧 buildProfile）。
    const profile = view ? null : getProfile(id);
    const line1Y = b.y + 12.5;
    const chipY = b.y + CHIP_TOP;
    const statusRight = b.x + b.w - 44; // 成长热区左侧

    const press = pressedRow === id && pressT > 0 ? clamp(pressT / 0.14) : 0;

    ctx.save();
    ctx.globalAlpha = unlocked ? 1 : 0.86;

    // 卡片底（v1.2 视觉不变）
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

    if (press > 0) {
      fillRR(ctx, b.x, b.y, b.w, b.h, 11, 'rgba(240,204,132,' + (0.07 * press) + ')');
    }

    // 序号徽章
    const bx = b.x + 26;
    const by = b.y + b.h / 2;
    if (cleared) {
      softGlow(ctx, bx, by, 18, 'rgba(190,64,38,ALPHA)', 0.28);
      fillCircle(ctx, bx, by, 14, '#a52f1c');
      ring(ctx, bx, by, 14, 'rgba(245,208,138,0.55)', 1.1);
      ring(ctx, bx, by, 11.6, 'rgba(20,8,4,0.28)', 0.8);
      text(ctx, String(id), bx, by + 0.5, { size: 13, weight: 700, color: '#f8ecd3', spacing: 0 });
    } else if (unlocked) {
      fillCircle(ctx, bx, by, 14, 'rgba(38,26,15,0.9)');
      ring(ctx, bx, by, 14, 'rgba(232,186,105,0.55)', 1.1);
      text(ctx, String(id), bx, by + 0.5, { size: 13, weight: 700, color: C.gold, spacing: 0 });
    } else {
      fillCircle(ctx, bx, by, 14, 'rgba(24,18,12,0.9)');
      ring(ctx, bx, by, 14, 'rgba(217,164,65,0.16)', 1);
      text(ctx, String(id), bx, by + 0.5, { size: 13, weight: 700, color: 'rgba(137,122,95,0.7)', spacing: 0 });
    }

    // 第一行：阶名 + 道号 + 棋风
    const nameStr = LEVEL_NAMES[i];
    text(ctx, nameStr, b.x + 50, line1Y, {
      size: 12.5,
      weight: 700,
      color: unlocked ? (cleared ? '#f6e6c4' : C.text) : 'rgba(168,150,120,0.88)',
      align: 'left',
      spacing: 1,
    });
    let nameEnd = b.x + 50 + measure(ctx, nameStr, 12.5, 700);
    const masterName = view ? view.master : (profile && profile.master);
    const styleLabel = view ? view.styleLabel : (profile && profile.styleLabel);
    if (masterName) {
      const seg = '· ' + masterName;
      const segW = measure(ctx, seg, 9.5, 600);
      if (nameEnd + 5 + segW < 250) {
        text(ctx, seg, nameEnd + 5, line1Y, {
          size: 9.5, weight: 600,
          color: unlocked ? 'rgba(221,190,134,0.92)' : 'rgba(150,132,104,0.8)',
          align: 'left', spacing: 0.4,
        });
        nameEnd += 5 + segW;
      }
    }
    if (styleLabel) {
      const seg = '· ' + styleLabel;
      const segW = measure(ctx, seg, 8.5, 500);
      if (nameEnd + 4 + segW < 250) {
        text(ctx, seg, nameEnd + 4, line1Y + 0.5, {
          size: 8.5, weight: 500,
          color: unlocked ? 'rgba(170,150,116,0.9)' : 'rgba(129,114,90,0.72)',
          align: 'left', spacing: 0.3,
        });
      }
    }

    // 右上状态：挑战 / 已通关 / 未解锁（整行点击仍是开始对弈）
    if (cleared) {
      text(ctx, '已通关', statusRight, line1Y, {
        size: 9.5, weight: 600, color: C.gold, align: 'right', spacing: 1.2,
      });
      const labelW = measure(ctx, '已通关', 9.5, 600) + 2.4;
      drawIcon(ctx, 'check', statusRight - labelW - 8, line1Y, 9.5, 'rgba(236,190,112,0.9)');
    } else if (unlocked) {
      text(ctx, '挑战', statusRight - 12, line1Y, {
        size: 10.5, weight: 700, color: 'rgba(240,199,120,0.95)', align: 'right', spacing: 1.5,
      });
      drawIcon(ctx, 'chevron', statusRight - 4, line1Y, 10, 'rgba(240,199,120,0.95)');
    } else {
      text(ctx, '未解锁', statusRight, line1Y, {
        size: 9, weight: 500, color: 'rgba(120,106,84,0.8)', align: 'right', spacing: 1,
      });
      const labelW = measure(ctx, '未解锁', 9, 500) + 2;
      drawIcon(ctx, 'lock', statusRight - labelW - 8, line1Y - 0.5, 10, 'rgba(137,122,95,0.6)');
    }

    // 第二行：成长胶囊 / 锁阶解锁提示；底部阶段进度条
    if (!unlocked) {
      // v1.7-C（契约 §19.3）：锁定阶明确写「通关第 N 阶解锁」。
      const lockHint = id > 1 ? '通关第 ' + (id - 1) + ' 阶解锁' : '完成前序棋阶解锁';
      drawIcon(ctx, 'lock', b.x + 54, chipY, 9, 'rgba(137,122,95,0.7)');
      text(ctx, lockHint, b.x + 62, chipY + 0.4, {
        size: 8, weight: 500, color: 'rgba(150,132,104,0.85)', align: 'left', spacing: 0.3,
      });
    } else if (view) {
      const chipList = (Array.isArray(view.chips) ? view.chips : [])
        .filter((c) => moodOn || c.key !== 'form')
        .slice(0, 4);
      // 右侧「成长/挑战/已通关」至少留 64px：胶囊不越过 b.w-64，手风小标签只占右侧空白。
      const res = drawChips(ctx, b.x + 50, chipY, b.x + b.w - 64, chipList);
      if (moodOn && view.form && !res.lastForm) drawMood(ctx, res.x + 2, chipY, statusRight - 6, view);
    } else if (profile) {
      // 极旧版本降级：保留 v1.2 副标题。
      const reviews = profile.growth && Number.isFinite(Number(profile.growth.reviews)) ? Number(profile.growth.reviews) : 0;
      let sub;
      if (cleared) sub = '已胜 ' + wins + ' 局' + (best ? ' · 最佳 ' + best + ' 手' : '');
      else sub = wins > 0 ? '胜 ' + wins + ' 局 · 可再战' : '尚未挑战';
      if (reviews > 0) sub += ' · 复盘 ' + reviews + ' 次';
      const subW = text(ctx, sub, b.x + 50, chipY + 0.4, {
        size: 9, weight: 500, color: 'rgba(185,166,132,0.78)', align: 'left', spacing: 0.3, maxWidth: 200,
      });
      if (moodOn && profile.mood && profile.mood.label) {
        const mx = b.x + 50 + Math.min(subW || 0, 200) + 9;
        const label = profile.mood.label;
        if (mx + 8 + measure(ctx, label, 7.5, 600) < 301) {
          fillCircle(ctx, mx + 2.5, chipY + 0.4, 2.2, moodColor(profile.mood.key));
          text(ctx, label, mx + 8, chipY + 0.8, {
            size: 7.5, weight: 600, color: moodColor(profile.mood.key), align: 'left', spacing: 0.3,
          });
        }
      }
    }
    drawRankLine(ctx, b, view, segments[i] || FALLBACK_SEGMENT, unlocked, id);

    // 右侧「成长」热区入口
    drawGrowthZone(ctx, i, view, cleared);

    ctx.restore();
  }

  // -------------------------------------------------------------------------
  // 成长详情面板
  // -------------------------------------------------------------------------
  function drawGrowthPanel(ctx) {
    if (!growthOpen) return;
    const a = easeOutCubic(clamp(panelT));
    if (a <= 0.001) return;
    const p = PANEL;
    const unlocked = app.progress.isUnlocked(growthId);
    const view = views[growthId - 1] || null;
    const profile = view ? null : getProfile(growthId);
    const levelName = LEVEL_NAMES[growthId - 1];
    const master = (view && view.master) || (profile && profile.master) || levelName;
    const styleLabel = (view && view.styleLabel) || (profile && profile.styleLabel) || '';
    const motto = (view && view.motto) || (profile && profile.motto) || '';

    // 遮罩 + 面板框（随面板一起淡入）
    ctx.save();
    ctx.globalAlpha *= a;
    drawModalFrame(ctx, p);
    ctx.restore();

    ctx.save();
    ctx.globalAlpha *= a;
    ctx.translate(0, (1 - a) * 10);
    const left = p.x + 18;
    const right = p.x + p.w - 18;

    // 标题区：小字 + 印章道号 + 阶段 pill
    text(ctx, '棋士成长 · 第 ' + growthId + ' 阶', left, p.y + 16, {
      size: 8.5, weight: 600, color: 'rgba(196,174,138,0.85)', align: 'left', spacing: 1.6,
    });
    drawSeal(ctx, left + 14, p.y + 50, 34, Array.from(String(master))[0] || '棋', {
      angle: -0.06, charSize: 15, glow: false, shadow: false,
    });
    text(ctx, String(master), left + 38, p.y + 48, {
      size: 19, weight: 700, color: '#f6e6c4', align: 'left', spacing: 1.5, maxWidth: 130,
    });

    const meta = stageMeta(view, unlocked);
    const pillLabel = !unlocked ? '未解锁' : meta.label;
    const pillTone = !unlocked ? TONES.dim : (meta.key === 'peak' ? TONES.good : (meta.key === 'off' || meta.key === 'rookie' ? TONES.dim : TONES.normal));
    const pillW = measure(ctx, pillLabel, 8, 700) + 16;
    const pillX = right - pillW;
    const pillY = p.y + 39;
    fillRR(ctx, pillX, pillY, pillW, 17, 8.5, pillTone.bg);
    strokeRR(ctx, pillX + 0.4, pillY + 0.4, pillW - 0.8, 16.2, 8.1, pillTone.line, 0.8);
    text(ctx, pillLabel, pillX + pillW / 2, pillY + 8.9, {
      size: 8, weight: 700, color: pillTone.text, spacing: 0.4,
    });

    text(ctx, levelName + (styleLabel ? ' · 棋风 ' + styleLabel : ''), left + 38, p.y + 64, {
      size: 9.5, weight: 500, color: 'rgba(205,184,146,0.9)', align: 'left', spacing: 0.5, maxWidth: right - (left + 38),
    });
    if (motto) {
      text(ctx, '棋训「' + motto + '」', left, p.y + 80, {
        size: 9, weight: 500, color: 'rgba(152,134,106,0.92)', align: 'left', spacing: 0.4, maxWidth: p.w - 36,
      });
    }

    // 阶段 + 进度条
    text(ctx, '成长阶段 · ' + (unlocked ? meta.label : '未解锁'), left, p.y + 97, {
      size: 8.5, weight: 600, color: 'rgba(206,176,120,0.85)', align: 'left', spacing: 0.5,
    });
    text(ctx, Math.round(meta.progress * 100) + '%', right, p.y + 97, {
      size: 8.5, weight: 600, color: 'rgba(206,176,120,0.85)', align: 'right', spacing: 0.5,
    });
    const barY = p.y + 103;
    const barW = right - left;
    fillRR(ctx, left, barY, barW, 4.5, 2.25, 'rgba(0,0,0,0.4)');
    if (meta.progress > 0.01) {
      const fw = Math.max(4.5, barW * clamp(meta.progress));
      const g = ctx.createLinearGradient(left, 0, left + barW, 0);
      g.addColorStop(0, '#8f6a2f');
      g.addColorStop(0.6, '#c99a3f');
      g.addColorStop(1, '#e8bc70');
      fillRR(ctx, left, barY, fw, 4.5, 2.25, g);
      softGlow(ctx, left + fw - 1, barY + 2.2, 10, 'rgba(240,196,110,ALPHA)', 0.3);
    } else {
      fillRR(ctx, left, barY, barW, 4.5, 2.25, 'rgba(246,232,204,0.035)');
    }
    let nextText;
    if (!unlocked) nextText = '战胜「' + (LEVEL_NAMES[growthId - 2] || '上一阶') + '」解锁「' + levelName + '」';
    else if (view && view.growth && view.growth.stage && view.growth.stage.nextLabel) nextText = view.growth.stage.nextLabel;
    else if (view && view.hint) nextText = view.hint;
    else nextText = '';
    if (nextText) {
      text(ctx, nextText, left, p.y + 114, {
        size: 8, weight: 500,
        color: unlocked ? 'rgba(176,160,132,0.88)' : 'rgba(214,140,100,0.94)',
        align: 'left', spacing: 0.4, maxWidth: p.w - 36,
      });
    }

    goldRule(ctx, left, p.y + 125, right, p.y + 125, 0.16, 1);

    // 8 行成长明细（GrowthView.detailRows；今日手风受 settings.mood 控制）
    const rows = (view && Array.isArray(view.detailRows) ? view.detailRows : [])
      .filter((rr) => moodOn || rr.label !== '今日手风');
    const rowsTop = p.y + 136;
    const rowH = 28;
    if (!rows.length) {
      text(ctx, '成长数据暂不可用：赢下一局后棋士就会开始复盘。', left, rowsTop + 20, {
        size: 9, weight: 500, color: 'rgba(165,147,117,0.9)', align: 'left', spacing: 0.4, maxWidth: p.w - 36,
      });
    }
    for (let k = 0; k < rows.length && k < 8; k += 1) {
      const row = rows[k];
      const ry = rowsTop + k * rowH + rowH / 2;
      if (k > 0) goldRule(ctx, left, rowsTop + k * rowH, right, rowsTop + k * rowH, 0.055, 0.7);
      text(ctx, String(row.label || ''), left, ry, {
        size: 8.8, weight: 500, color: 'rgba(174,156,124,0.92)', align: 'left', spacing: 0.5,
      });
      const labelW = measure(ctx, String(row.label || ''), 8.8, 500);
      text(ctx, String(row.value == null ? '' : row.value), right, ry, {
        size: 9.2, weight: 600,
        color: VALUE_TONES[row.tone] || VALUE_TONES.normal,
        align: 'right', spacing: 0.3, maxWidth: Math.max(40, right - left - labelW - 14),
      });
    }

    goldRule(ctx, left, rowsTop + 8 * rowH + 10, right, rowsTop + 8 * rowH + 10, 0.16, 1);
    // 公平披露 hint（最多 3 行）
    const hint = (view && view.hint) || '棋士会复盘你的赢法并有限成长，所有变化都被锁在本阶评分带内；只影响他的应对，不改变棋局规则。';
    const hintLines = wrapLines(ctx, hint, p.w - 36, 8, 500, 3);
    for (let k = 0; k < hintLines.length; k += 1) {
      text(ctx, hintLines[k], left, p.y + 380 + k * 12.5, {
        size: 8, weight: 500, color: 'rgba(150,134,108,0.9)', align: 'left', spacing: 0.3,
      });
    }

    // 按钮：开始对弈（锁阶禁用 + 提示）/ 关闭
    const playPressed = pressedBtn === 'play' && btnT > 0 ? clamp(btnT / 0.14) : 0;
    const closePressed = pressedBtn === 'close' && btnT > 0 ? clamp(btnT / 0.14) : 0;
    drawButton(ctx, {
      x: BTN_PLAY.x, y: BTN_PLAY.y, w: BTN_PLAY.w, h: BTN_PLAY.h, r: 13,
      variant: 'primary', label: '开始对弈', labelSize: 15,
    }, { pressed: playPressed, disabled: !unlocked });
    drawButton(ctx, {
      x: BTN_CLOSE.x, y: BTN_CLOSE.y, w: BTN_CLOSE.w, h: BTN_CLOSE.h, r: 13,
      variant: '', label: '关闭', labelSize: 12,
    }, { pressed: closePressed });
    if (!unlocked) {
      text(ctx, '先战胜「' + (LEVEL_NAMES[growthId - 2] || '上一阶') + '」才能挑战', (p.x + p.w) / 2, p.y + 472, {
        size: 7.6, weight: 500, color: 'rgba(214,140,100,0.9)', spacing: 0.5,
      });
    }
    ctx.restore();
  }

  // -------------------------------------------------------------------------
  // v1.7-C debug：段位 / 时间档状态（永久快照 levels-segments 与真浏览器 E2E 断言用）
  // -------------------------------------------------------------------------
  function timeControlInfo() {
    const current = currentTc();
    return {
      id: current.id,
      current: {
        id: current.id,
        name: current.name,
        main: current.main,
        moveLimit: current.moveLimit,
        openingMoveLimit: current.openingMoveLimit,
        floorLimit: current.floorLimit,
        mult: current.pointMult,
        label: timeMainLabel(current),
        multLabel: timeMultLabel(current),
      },
      options: TIME_CONTROLS.map((c, i) => ({
        id: c.id,
        name: c.name,
        main: c.main,
        moveLimit: c.moveLimit,
        openingMoveLimit: c.openingMoveLimit,
        floorLimit: c.floorLimit,
        mult: c.pointMult,
        label: timeMainLabel(c),
        multLabel: timeMultLabel(c),
        rect: timeBarRect(i),
      })),
      bar: { x: TIMEBAR.x, y: TIMEBAR.y, w: TIMEBAR.w, h: TIMEBAR.h },
      label: { x: TIMEBAR_LABEL.x, y: TIMEBAR_LABEL.y },
      // 开始对局时 app.startMatch(levelId) 会使用该档（读 settings.timeControl）。
      startMatchUses: current.id,
    };
  }

  function levelsInfo() {
    const rows = [];
    for (let i = 0; i < 10; i += 1) {
      const id = i + 1;
      const b = rowRect(i);
      const seg = segments[i] || FALLBACK_SEGMENT;
      const unlocked = app.progress.isUnlocked(id);
      const cleared = app.progress.isCleared(id);
      const pts = unlocked ? seg.points : 0;
      const bars = [];
      for (let k = 0; k < 3; k += 1) {
        bars.push({
          x: b.x + 50 + 16 + 5 + k * (13 + 2.5),
          y: b.y + STAGE_Y - 2,
          w: 13,
          h: 4,
          fill: clamp((pts - k * SEG_SIZE) / SEG_SIZE),
        });
      }
      // 底部行是否再画成长阶段（与第二行胶囊去重：新手期/成长关闭不重复）。
      const view = views[i] || null;
      const stage = unlocked && view ? stageMeta(view, unlocked) : null;
      const growthLine = !!(stage && stage.key !== 'rookie' && stage.key !== 'off');
      rows.push({
        levelId: id,
        rect: { x: b.x, y: b.y, w: b.w, h: b.h },
        unlocked,
        cleared,
        status: cleared ? 'cleared' : unlocked ? 'challenge' : 'locked',
        segment: seg.segment,
        roman: SEG_ROMAN[seg.segment - 1],
        points: seg.points,
        segPoints: seg.segPoints,
        max: seg.max,
        bars,
        lockHint: unlocked ? '' : (id > 1 ? '通关第 ' + (id - 1) + ' 阶解锁' : '完成前序棋阶解锁'),
        growthRect: growthRect(i),
        // v1.7-C：底部成长阶段去重状态（快照/E2E 断言：L1-L3 新手期不应重复）。
        growthStage: stage ? stage.key : '',
        growthLabel: growthLine && stage ? stage.label : '',
        growthLine,
      });
    }
    return {
      rows,
      top: TOP,
      rowH: ROW_H,
      rowGap: ROW_GAP,
      banner: { x: BANNER.x, y: BANNER.y, w: BANNER.w, h: BANNER.h },
      footerY: 606,
      timeControl: timeControlInfo(),
    };
  }

  return {
    enter() {
      t = 0;
      toastT = 0;
      pressedRow = 0;
      pressT = 0;
      growthOpen = false;
      panelT = 0;
      pressedBtn = '';
      btnT = 0;
      refreshGrowth();
    },
    exit() {},
    update(dt) {
      t += dt;
      if (toastT > 0) toastT = Math.max(0, toastT - dt);
      if (pressT > 0) pressT = Math.max(0, pressT - dt);
      if (btnT > 0) btnT = Math.max(0, btnT - dt);
      if (growthOpen) panelT = Math.min(1, panelT + dt / 0.22);
      if (game.input.wasPressed('Escape')) {
        if (growthOpen) closeGrowth();
        else goBack();
      }
      for (const tapPoint of game.input.taps) handleTap(tapPoint.x, tapPoint.y);
    },
    draw(r) {
      const ctx = r.ctx;
      if (!ctx) return;
      bg.draw(ctx);

      const prog = app.progress;
      const unlocked = clamp(prog.unlocked, 1, 10);
      const intro = easeOutCubic(clamp(t / 0.16));
      if (!viewsReady) refreshGrowth();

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

      // v1.7-B：时间档 segmented（当前档高亮；开始对局按此档计时）。
      drawTimeBar(ctx, intro);

      drawBanner(ctx, intro);

      unseenMasters = unseenMasterLevels();
      for (let i = 0; i < 10; i += 1) drawRow(ctx, i);

      if (toastT <= 0) {
        ctx.save();
        ctx.globalAlpha = intro;
        goldRule(ctx, 140, 594, 220, 594, 0.10, 1);
        const tcNow = currentTc();
        text(ctx, '点击棋阶开始对弈 · ' + tcNow.name + ' ' + timeMainLabel(tcNow) + ' 计时 · 第 '
          + NO_UNDO_FROM_LEVEL + ' 阶起落子无悔 · 右侧「成长」', 180, 606, {
          size: 8.6, weight: 500, color: 'rgba(137,122,95,0.62)', spacing: 0.6, maxWidth: 340,
        });
        ctx.restore();
      }

      if (growthOpen) drawGrowthPanel(ctx);

      if (toastT > 0) {
        const a = Math.min(1, toastT * 3);
        drawToast(ctx, toast, 180, 576, 322, a);
      }
    },
    debug: {
      openGrowth, closeGrowth, growthInfo, growthButtonRect,
      // v1.4 规则披露（快照/测试）：第 N 阶起落子无悔，行内标记文案。
      rulesInfo: () => ({ noUndoFromLevel: NO_UNDO_FROM_LEVEL, tag: NO_UNDO_TAG }),
      // v1.7-B/C（契约 §18.3/§19.3）：选关页段位 + 时间档状态（快照/E2E 断言用）。
      levelsInfo,
      timeControlInfo,
      setTimeControl: (id) => setTimeControl(id).id,
      timeBarRect: (i) => {
        const r = timeBarRect(i);
        return { x: r.x, y: r.y, w: r.w, h: r.h };
      },
      segmentBarRect: (levelId, k) => {
        const row = Math.round(Number(levelId)) - 1;
        if (!Number.isFinite(row) || row < 0 || row > 9) return null;
        const b = rowRect(row);
        const kk = Math.max(0, Math.min(2, Math.round(Number(k)) || 0));
        return { x: b.x + 71 + kk * 15.5, y: b.y + STAGE_Y - 2, w: 13, h: 4 };
      },
    },
  };
}
