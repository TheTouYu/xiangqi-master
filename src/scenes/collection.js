// 棋缘场景：棋力档案 / 收藏（棋盘·棋子皮肤）/ 棋士录 / 荣誉成就。
// 红线：外观、称号、成就只影响展示，绝不改变棋局规则/视野/信息量；数据全部来自本地 progress v2。
// 360×640 竖屏中文 UI；四页均无需滚动；换装即时生效（渲染层按皮肤 token.id 重建缓存）。
import { VIEW } from '../config.js';
import {
  C, FONT, text, drawIcon, drawSeal, drawButton, drawToast, drawModalFrame, drawTopChrome,
  fillRR, strokeRR, fillCircle, ring, goldRule, diamond, softGlow,
  clamp, easeOutCubic, createCachedLayer, paintSceneBackdrop, mulberry32,
} from '../render/theme.js';
import { skinList, boardSkinById, pieceSkinById } from '../render/skins.js';
import { drawNewDot, drawCountBadge, drawNewTag } from '../render/badges.js';
import { cosmeticDef, ACHIEVEMENTS } from '../game/cosmetics.js';
import { LEVELS } from '../ai/levels.js';
import { pieceLabel } from '../rules/index.js';

const W = VIEW.width;
const H = VIEW.height;
const BACK = { x: 14, y: 14, w: 42, h: 38 };
const TABS = [
  { id: 'profile', label: '棋力档案' },
  { id: 'skins', label: '收藏' },
  { id: 'grove', label: '棋士录' },
  { id: 'honor', label: '荣誉' },
];
const TAB_Y = 68;
const TAB_H = 28;
const TAB_X = 14;
const TAB_W = 332;
const CONTENT_Y = 104;

function hit(r, x, y) {
  return x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
}

function tabRect(i) {
  const gap = 4;
  const w = (TAB_W - gap * (TABS.length - 1)) / TABS.length;
  return { x: TAB_X + i * (w + gap), y: TAB_Y, w, h: TAB_H };
}

/** 安全访问 app 上的新接口（旧档/单测无此字段时优雅降级，绝不让棋缘页崩）。 */
function safe(fn, fallback) {
  try {
    const v = fn();
    return v == null ? fallback : v;
  } catch (err) {
    return fallback;
  }
}

function wrapText(ctx, str, maxWidth, size, weight) {
  ctx.save();
  ctx.font = weight + ' ' + size + 'px ' + FONT;
  const out = [];
  const NO_LINE_START = '。，、；：？！）」』】》”’…—';
  let line = '';
  for (const ch of Array.from(String(str || ''))) {
    const test = line + ch;
    if (ctx.measureText(test).width > maxWidth && line) {
      if (NO_LINE_START.indexOf(ch) >= 0) { out.push(test); line = ''; }
      else { out.push(line); line = ch; }
    } else line = test;
  }
  if (line) out.push(line);
  ctx.restore();
  return out;
}

/** 本地统计的每日连胜/日期：兼容 stats.dailyStreak 与 v2 的 stats.daily 两种形态。 */
function dailyStreak(stats) {
  if (stats && Number.isFinite(Number(stats.dailyStreak))) return Number(stats.dailyStreak);
  return (stats && stats.daily && Number(stats.daily.streak)) || 0;
}
function dailyDate(stats) {
  if (stats && typeof stats.dailyDate === 'string') return stats.dailyDate;
  return (stats && stats.daily && stats.daily.lastWinDay) || '';
}

function totalWins(prog) {
  let n = 0;
  const map = safe(() => prog.wins, {}) || {};
  for (const k in map) if (Object.prototype.hasOwnProperty.call(map, k)) n += map[k] || 0;
  return n;
}

/** 收藏解锁进度：用 cosmetics.js 的 condition 计算（条件透明可见、无随机）。 */
function cosmeticProgress(prog, id, stats) {
  const found = safe(() => cosmeticDef(id), null);
  const cond = found && found.def && found.def.condition;
  if (!cond) return { cur: 0, target: 0 };
  if (cond.type === 'default') return { cur: 1, target: 1 };
  if (cond.type === 'clear') return { cur: safe(() => prog.clearedCount(), 0), target: cond.count };
  if (cond.type === 'wins') return { cur: totalWins(prog), target: cond.count };
  if (cond.type === 'stat') {
    let cur = stats && Number.isFinite(Number(stats[cond.key])) ? Number(stats[cond.key]) : null;
    if (cur == null && cond.key === 'dailyStreak') cur = dailyStreak(stats);
    return { cur: cur || 0, target: cond.count };
  }
  if (cond.type === 'achievement') {
    return { cur: safe(() => prog.hasAchievement(cond.id), false) ? 1 : 0, target: 1 };
  }
  return { cur: 0, target: 0 };
}

export function createCollectionScene(game) {
  const app = game.app;
  let t = 0;
  let toast = '';
  let toastT = 0;
  let uploading = false; // 「上传对局数据」进行中
  let tab = 'profile';
  let pressed = '';
  let pressT = 0;
  let detailLevel = 0; // 棋士录详情弹层（0=关）
  let detailT = 0;
  let skillT = 0; // 通用弹层动画时间

  const bg = createCachedLayer(game, W, H, (ctx) => {
    paintSceneBackdrop(ctx, {
      width: W, height: H, watermark: '缘', wmSize: 330, wmX: 180, wmY: 300,
      wmAngle: -0.06, wmAlpha: 0.014, seed: 83,
    });
  });

  // ------------------------------------------------------------------------
  // 数据
  // ------------------------------------------------------------------------

  function progress() { return app.progress; }

  function titleInfo() {
    return safe(() => progress().title, { name: '初入弈境', desc: '' }) || { name: '初入弈境' };
  }

  function playerInfo() {
    return safe(() => progress().player, {
      rating: 1200, rd: 350, games: 0, delta: 0, label: '初学棋童', recommendLevel: 1, form: '尚无对局',
    });
  }

  function statsInfo() {
    return safe(() => progress().stats, {}) || {};
  }

  function skinRows(type) {
    const prog = progress();
    let list = safe(() => prog.cosmeticList(type), null);
    if (!Array.isArray(list) || !list.length) {
      // 兜底：即使 progress 是旧接口，也展示全部静态定义（未解锁态）。
      const tokens = type === 'board' ? skinList().boards : skinList().pieces;
      const cos = safe(() => prog.cosmetics, { owned: [], equipped: {} }) || { owned: [], equipped: {} };
      const equipped = cos.equipped || {};
      const eqId = type === 'board' ? equipped.board : equipped.pieces;
      list = tokens.map((tk) => ({
        id: tk.id,
        name: tk.name,
        desc: '',
        conditionText: '',
        unlocked: (cos.owned || []).indexOf(tk.id) >= 0,
        equipped: eqId === tk.id,
      }));
    }
    return list;
  }

  function groveProfiles() {
    const prog = progress();
    const list = [];
    for (let i = 0; i < LEVELS.length; i += 1) {
      const level = LEVELS[i];
      const id = level.id;
      const profile = safe(() => (typeof app.aiProfile === 'function' ? app.aiProfile(id) : null), null);
      const wins = safe(() => prog.winCount(id), 0);
      const losses = safe(() => prog.lossCount(id), 0);
      const cleared = safe(() => prog.isCleared(id), false);
      const unlocked = safe(() => prog.isUnlocked(id), false);
      list.push({
        level,
        profile,
        wins,
        losses,
        cleared,
        unlocked,
        visible: !!(profile && (cleared || wins + losses > 0)),
      });
    }
    return list;
  }

  // ------------------------------------------------------------------------
  // v1.2 收藏感知：未读 / 成长时间线 / 难度票 / 本地导出
  // ------------------------------------------------------------------------

  function unseenInfo() {
    const raw = safe(() => progress().unseen, null) || {};
    const norm = (arr) => (Array.isArray(arr) ? arr : []);
    const achievements = norm(raw.achievements);
    const cosmetics = norm(raw.cosmetics);
    const masters = norm(raw.masters);
    const total = Number.isFinite(Number(raw.total))
      ? Number(raw.total)
      : achievements.length + cosmetics.length + masters.length;
    return { achievements, cosmetics, masters, total };
  }

  function unseenSets() {
    const u = unseenInfo();
    return {
      achievements: new Set(u.achievements.map((a) => a && a.id).filter(Boolean)),
      cosmetics: new Set(u.cosmetics.map((c) => c && c.id).filter(Boolean)),
      masterLevels: new Set(u.masters.map((m) => m && Number(m.levelId)).filter((n) => Number.isFinite(n))),
      masterIds: new Set(u.masters.map((m) => m && m.id).filter(Boolean)),
      total: u.total,
      raw: u,
    };
  }

  function isMasterUnseen(unseen, levelId) {
    return !!unseen && (unseen.masterLevels.has(levelId) || unseen.masterIds.has('master.' + levelId));
  }

  function markSeen(type, id) {
    if (!id) return;
    try {
      const fn = progress().markSeen;
      if (typeof fn === 'function') fn.call(progress(), type, id);
    } catch (err) { /* 旧档无此 API 时忽略 */ }
  }

  /** 离开某页签时把该页内容标记为已读：浏览时仍能看到「新」，离开后红点消失。 */
  function markTabSeen(which) {
    if (which !== 'skins' && which !== 'grove' && which !== 'honor') return;
    const u = unseenInfo();
    if (which === 'honor') for (const a of u.achievements) markSeen('achievement', a.id);
    else if (which === 'skins') for (const c of u.cosmetics) markSeen('cosmetic', c.id);
    else for (const m of u.masters) markSeen('master', m.id || ('master.' + m.levelId));
  }

  function recentMatches(n = 8) {
    const api = safe(() => progress().recentMatches(n), null);
    if (Array.isArray(api) && api.length) return api.slice(0, n);
    const hist = safe(() => progress().matchHistory, []) || [];
    return hist.slice(-n).reverse().map((m) => ({
      t: m.t, l: m.l, k: m.k, reason: m.reason, p: m.p, s: m.s, u: m.u, h: m.h, fb: m.fb, rt: m.rt,
    }));
  }

  function fmtDay(at) {
    const n = Number(at);
    if (!Number.isFinite(n) || n <= 0) return '';
    const d = new Date(n);
    return String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  const FB_TEXT = { tooHard: '太难', justRight: '刚好', tooEasy: '太简单' };

  /** 成长时间线：优先 progress.timeline()；新 API 未落地时用「成就解锁 + 最近对局」兜底。 */
  function timelineRows(limit = 8) {
    const api = safe(() => progress().timeline(limit), null);
    if (Array.isArray(api) && api.length) return api.slice(0, limit);
    const out = [];
    const ach = safe(() => progress().achievementState(), []) || [];
    for (const a of ach) {
      if (a.unlocked) out.push({ kind: 'achievement', name: a.name, desc: a.desc || '', at: a.at || 0 });
    }
    for (const m of recentMatches(limit)) {
      const lv = Number(m.l) || 1;
      const k = m.k === 'win' ? '胜' : m.k === 'lose' ? '负' : '和';
      out.push({
        kind: 'match',
        name: '第 ' + lv + ' 阶 · ' + k,
        desc: (m.p ? m.p + ' 手' : (m.reason || '')) + (m.fb ? ' · ' + (FB_TEXT[m.fb] || m.fb) : ''),
        at: m.t || 0,
        levelId: lv,
        result: m.k,
      });
    }
    out.sort((a, b) => (Number(b.at) || 0) - (Number(a.at) || 0));
    return out.slice(0, limit);
  }

  function feedbackInfo() {
    const fb = safe(() => progress().feedbackStats, null) || {};
    return {
      tooHard: Number(fb.tooHard) || 0,
      justRight: Number(fb.justRight) || 0,
      tooEasy: Number(fb.tooEasy) || 0,
    };
  }

  function buildExportData() {
    const api = safe(() => progress().exportData, null);
    if (typeof api === 'function') {
      try { return api.call(progress()); } catch (err) { /* 走兜底 */ }
    }
    const prog = progress();
    return {
      app: '弈境·中国象棋',
      version: '1.3.0',
      exportedAt: new Date().toISOString(),
      title: safe(() => prog.title, null),
      player: safe(() => prog.player, null),
      stats: safe(() => prog.stats, null),
      plays: safe(() => prog.plays, 0),
      cleared: safe(() => prog.clearedCount(), 0),
      achievements: safe(() => prog.achievementState(), []),
      cosmetics: safe(() => prog.cosmetics, null),
      feedbackStats: feedbackInfo(),
      matches: recentMatches(100),
    };
  }

  /** 「导出对局数据」：浏览器 Blob 下载；Node/无 DOM 环境失败 toast，不阻塞场景。 */
  function doExport() {
    let data;
    try {
      data = buildExportData();
    } catch (err) {
      say('导出失败：无法读取本地数据');
      return;
    }
    try {
      const hasDom = typeof document !== 'undefined' && typeof Blob !== 'undefined'
        && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function';
      if (!hasDom) throw new Error('no-dom');
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'xiangqi-数据.json';
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      if (a.parentNode) a.parentNode.removeChild(a);
      setTimeout(() => { try { URL.revokeObjectURL(url); } catch (err) {} }, 1500);
      say('已导出对局数据 JSON（仅本地下载）');
    } catch (err) {
      say('导出失败：当前环境不支持文件下载');
    }
  }

  /** 上传按钮是否可用（旧版本 app 无 uploadFeedback 时不展示）。 */
  function uploadAvailable() {
    return typeof app.uploadFeedback === 'function';
  }

  /** 导出按钮矩形：与上传按钮并排时左移，只有导出时保持居中。 */
  function exportBtnRect() {
    return uploadAvailable() ? EXPORT_BTN_PAIR : EXPORT_BTN;
  }

  /** 「上传对局数据」：POST 同源 /api/feedback（仅局域网、匿名、只落本机文件）。 */
  async function doUpload() {
    if (uploading) return;
    if (typeof app.uploadFeedback !== 'function') {
      say('上传失败：需用局域网版打开（npm run serve:lan）');
      return;
    }
    uploading = true;
    try {
      const res = await app.uploadFeedback();
      if (res && res.ok) {
        const count = Math.max(0, Math.round(Number(res.count) || 0));
        say('已上传 ' + count + ' 份快照（仅本机局域网）');
      } else {
        say('上传失败：需用局域网版打开（npm run serve:lan）');
      }
    } catch (err) {
      say('上传失败：需用局域网版打开（npm run serve:lan）');
    } finally {
      uploading = false;
    }
  }

  // ------------------------------------------------------------------------
  // 通用绘制
  // ------------------------------------------------------------------------

  function say(msg) { toast = msg; toastT = 2.2; }

  function press(id) { pressed = id; pressT = 0.14; }
  function isDown(id) { return pressed === id && pressT > 0; }

  function panel(ctx, x, y, w, h, r) {
    fillRR(ctx, x, y + 1.6, w, h, r, 'rgba(0,0,0,0.26)');
    fillRR(ctx, x, y, w, h, r, 'rgba(18,12,8,0.5)');
    strokeRR(ctx, x + 0.5, y + 0.5, w - 1, h - 1, r - 0.5, 'rgba(217,164,65,0.17)', 1);
  }

  function drawToggle(ctx, r, on, pressedK) {
    const h = r.h;
    const w = r.w;
    const cx = r.x + w / 2;
    const cy = r.y + h / 2;
    fillRR(ctx, r.x, r.y, w, h, h / 2, on ? 'rgba(140,44,26,0.85)' : 'rgba(30,22,15,0.9)');
    strokeRR(ctx, r.x + 0.5, r.y + 0.5, w - 1, h - 1, h / 2 - 0.5, on ? 'rgba(240,198,116,0.6)' : 'rgba(217,164,65,0.22)', 1);
    const kx = on ? r.x + w - h / 2 : r.x + h / 2;
    if (on) softGlow(ctx, kx, cy, h * 0.9, 'rgba(240,196,106,ALPHA)', 0.28);
    fillCircle(ctx, kx, cy - pressedK * 0.5, h / 2 - 3.2, on ? '#f3dca6' : 'rgba(190,178,150,0.85)');
    fillCircle(ctx, kx - 1, cy - 1.4, h / 2 - 5.6, on ? 'rgba(255,248,224,0.55)' : 'rgba(255,248,224,0.28)');
    text(ctx, on ? '开' : '关', on ? r.x - 10 : r.x + w + 10, cy, {
      size: 8.5, weight: 600, color: on ? C.gold : C.dim, align: on ? 'right' : 'left', spacing: 0.5,
    });
  }

  function drawTabs(ctx, intro) {
    const unseen = unseenSets();
    ctx.save();
    ctx.globalAlpha *= intro;
    fillRR(ctx, TAB_X, TAB_Y, TAB_W, TAB_H, 9, 'rgba(10,7,5,0.5)');
    strokeRR(ctx, TAB_X + 0.5, TAB_Y + 0.5, TAB_W - 1, TAB_H - 1, 8.5, 'rgba(217,164,65,0.14)', 1);
    for (let i = 0; i < TABS.length; i += 1) {
      const r = tabRect(i);
      const active = TABS[i].id === tab;
      if (active) {
        fillRR(ctx, r.x + 1, r.y + 1, r.w - 2, r.h - 2, 7.5, 'rgba(179,53,31,0.28)');
        strokeRR(ctx, r.x + 1, r.y + 1, r.w - 2, r.h - 2, 7.5, 'rgba(232,186,105,0.4)', 1);
        goldRule(ctx, r.x + 16, r.y + r.h - 4, r.x + r.w - 16, r.y + r.h - 4, 0.4, 1);
      }
      text(ctx, TABS[i].label, r.x + r.w / 2, r.y + r.h / 2 + 0.5, {
        size: active ? 11.5 : 11,
        weight: active ? 700 : 500,
        color: active ? '#f6e6c4' : 'rgba(178,158,124,0.82)',
        spacing: 0.6,
      });
      // 未读红点：对应页签还有「新」内容（离开页签浏览后清除）
      const id = TABS[i].id;
      const count = id === 'honor' ? unseen.achievements.size
        : id === 'skins' ? unseen.cosmetics.size
          : id === 'grove' ? unseen.masterIds.size : 0;
      if (count > 0) drawCountBadge(ctx, r.x + r.w - 9, r.y + 8, count, { r: 5.6 });
    }
    ctx.restore();
  }

  // ------------------------------------------------------------------------
  // Tab 1：棋力档案
  // ------------------------------------------------------------------------

  const TOGGLE_LEARN = { x: 286, y: 502, w: 44, h: 24 };
  const TOGGLE_MOOD = { x: 286, y: 536, w: 44, h: 24 };
  const EXPORT_BTN = { x: 105, y: 580, w: 150, h: 30, r: 10 };
  const EXPORT_BTN_PAIR = { x: 26, y: 580, w: 148, h: 30, r: 10 };
  const UPLOAD_BTN = { x: 186, y: 580, w: 148, h: 30, r: 10 };

  function drawProfile(ctx, intro) {
    const prog = progress();
    const title = titleInfo();
    const player = playerInfo();
    const stats = statsInfo();
    const cleared = safe(() => prog.clearedCount(), 0);
    const titleChar = Array.from(String(title.name || '弈'))[0];
    const form = player.form || '尚无对局';
    const ratingText = Number.isFinite(Number(player.rating)) ? String(player.rating) : '—';
    const rdText = Number.isFinite(Number(player.rd)) ? '± ' + player.rd : '± —';
    const delta = Number(player.delta) || 0;
    const recommend = Number(player.recommendLevel) || 1;
    const fb = feedbackInfo();
    // 过滤 at=0 的默认收藏（默认拥有不算「解锁记录」），新玩家能看到空态引导
    const timeline = timelineRows(10).filter((it) => Number(it.at) > 0 || it.kind === 'match').slice(0, 8);
    const colW = 332 / 3;

    ctx.save();
    ctx.globalAlpha *= intro;

    // 称号卡（压缩版，为成长时间线腾出空间）
    panel(ctx, 14, 100, 332, 96, 13);
    softGlow(ctx, 60, 148, 40, 'rgba(190,64,38,ALPHA)', 0.16);
    drawSeal(ctx, 60, 148, 50, titleChar, { angle: -0.06, charSize: 30, glow: false });
    text(ctx, '当前称号', 100, 117, { size: 8.5, weight: 500, color: C.dim, align: 'left', spacing: 1.2 });
    text(ctx, title.name || '初入弈境', 100, 138, {
      size: 19, weight: 700, color: '#f5e5c0', align: 'left', spacing: 2,
      shadow: { color: 'rgba(0,0,0,0.45)', blur: 2, y: 1 },
    });
    text(ctx, '棋力 ' + ratingText + ' ' + rdText, 100, 157, {
      size: 11.5, weight: 600, color: C.gold, align: 'left', spacing: 0.6,
    });
    // 段位标签
    const labelStr = player.label || '初学棋童';
    ctx.save();
    ctx.font = '600 8.5px ' + FONT;
    const lw = ctx.measureText(labelStr).width + 16;
    ctx.restore();
    fillRR(ctx, 100, 165, lw, 16, 8, 'rgba(217,164,65,0.12)');
    strokeRR(ctx, 100.5, 165.5, lw - 1, 15, 7.5, 'rgba(217,164,65,0.34)', 1);
    text(ctx, labelStr, 100 + lw / 2, 173, { size: 8.5, weight: 600, color: '#e8cf9e', spacing: 0.8 });
    // 棋力变化 / 通关进度 / 推荐阶
    if (delta !== 0) {
      text(ctx, (delta > 0 ? '+' : '') + delta, 328, 157, {
        size: 12, weight: 700, color: delta > 0 ? '#9fc47c' : 'rgba(214,116,88,0.95)', align: 'right', spacing: 0.4,
      });
    }
    text(ctx, '通关 ' + cleared + '/10 · 推荐第 ' + recommend + ' 阶', 328, 174, {
      size: 8.5, weight: 500, color: C.dim, align: 'right', spacing: 0.6,
    });
    text(ctx, '仅建议 · 解锁仍须获胜', 328, 186, {
      size: 7.5, weight: 500, color: 'rgba(137,122,95,0.75)', align: 'right', spacing: 0.4,
    });

    // 近况 + 难度票
    panel(ctx, 14, 204, 332, 88, 13);
    const cols = [
      { label: '连胜', value: String(stats.winStreak || 0), sub: '最高 ' + (stats.maxWinStreak || 0) },
      { label: '近 5 局', value: form.length > 8 ? form.slice(0, 8) : form, sub: '累计 ' + (safe(() => prog.plays, 0) || 0) + ' 局' },
      { label: '无提示胜', value: String(stats.noHintWins || 0), sub: '无悔棋胜 ' + (stats.noUndoWins || 0) },
    ];
    for (let i = 0; i < 3; i += 1) {
      const cx = 14 + colW * (i + 0.5);
      text(ctx, cols[i].label, cx, 219, { size: 8.5, weight: 500, color: C.dim, spacing: 1.4 });
      text(ctx, cols[i].value, cx, 239, {
        size: i === 1 ? 13 : 16, weight: 700,
        color: i === 1 ? C.text : '#f2ddb0', spacing: 0.8,
        shadow: { color: 'rgba(0,0,0,0.4)', blur: 2, y: 1 },
      });
      text(ctx, cols[i].sub, cx, 253, { size: 7.6, weight: 500, color: 'rgba(150,132,102,0.85)', spacing: 0.4 });
      if (i < 2) goldRule(ctx, 14 + colW * (i + 1), 214, 14 + colW * (i + 1), 258, 0.1, 1);
    }
    goldRule(ctx, 30, 264, 330, 264, 0.1, 1);
    text(ctx, '难度票', 30, 276, { size: 8, weight: 500, color: C.dim, align: 'left', spacing: 1.2 });
    const chips = [
      { label: '太难', v: fb.tooHard },
      { label: '刚好', v: fb.justRight },
      { label: '太简单', v: fb.tooEasy },
    ];
    for (let i = 0; i < chips.length; i += 1) {
      const chipX = 92 + i * 76;
      fillRR(ctx, chipX, 268, 70, 15, 7.5, 'rgba(244,230,200,0.06)');
      strokeRR(ctx, chipX + 0.5, 268.5, 69, 14, 7, 'rgba(217,164,65,0.22)', 0.8);
      text(ctx, chips[i].label + ' ' + chips[i].v, chipX + 35, 276, {
        size: 8, weight: 600, color: chips[i].v > 0 ? '#e8cf9e' : 'rgba(137,122,95,0.8)', spacing: 0.5,
      });
    }

    // 成长时间线（最近 8 条：解锁 + 对局）
    panel(ctx, 14, 300, 332, 190, 13);
    text(ctx, '成长时间线', 30, 317, { size: 10.5, weight: 700, color: C.gold, align: 'left', spacing: 1.5 });
    text(ctx, '最近 ' + timeline.length + ' 条', 330, 317, {
      size: 8, weight: 500, color: C.dim, align: 'right', spacing: 0.5,
    });
    goldRule(ctx, 30, 326, 330, 326, 0.1, 1);
    if (!timeline.length) {
      text(ctx, '还没有解锁记录', 180, 394, { size: 10.5, weight: 600, color: C.muted, spacing: 1 });
      text(ctx, '赢下一局，皮肤 / 成就 / 棋士画像都会记在这里', 180, 414, {
        size: 8, weight: 500, color: 'rgba(137,122,95,0.85)', spacing: 0.6,
      });
    } else {
      const KIND_COLOR = {
        achievement: 'rgba(217,164,65,0.95)',
        cosmetic: 'rgba(217,116,88,0.95)',
        master: 'rgba(159,196,124,0.95)',
        match: 'rgba(170,150,118,0.9)',
      };
      for (let i = 0; i < timeline.length && i < 8; i += 1) {
        const item = timeline[i] || {};
        const y = 338 + i * 18;
        const color = KIND_COLOR[item.kind] || KIND_COLOR.match;
        fillCircle(ctx, 32, y, 2.3, color);
        const name = (item.kind === 'match' ? '对局 · ' : '') + (item.name || '');
        text(ctx, name, 41, y, {
          size: 8.2, weight: 600, color: item.kind === 'match' ? 'rgba(196,176,142,0.92)' : '#ecdcb8',
          align: 'left', spacing: 0.2, maxWidth: 168,
        });
        const right = [fmtDay(item.at), item.desc || ''].filter(Boolean).join(' · ');
        if (right) {
          text(ctx, right, 330, y, {
            size: 7.2, weight: 500, color: 'rgba(150,132,102,0.85)', align: 'right', spacing: 0.1, maxWidth: 156,
          });
        }
      }
    }

    // 设置（AI 复盘成长 / 今日手风显示）
    panel(ctx, 14, 496, 332, 76, 13);
    const settings = app.settings;
    const learnOn = safe(() => settings.aiLearn !== false, true);
    const moodOn = safe(() => settings.mood !== false, true);
    text(ctx, 'AI 复盘成长', 30, 512, { size: 10.5, weight: 700, color: C.text, align: 'left', spacing: 0.8 });
    text(ctx, '第 4 阶起棋士会复盘你的赢法，但绝不超过本阶水平', 30, 526, {
      size: 7.6, weight: 500, color: C.dim, align: 'left', spacing: 0.2,
    });
    drawToggle(ctx, TOGGLE_LEARN, learnOn, isDown('toggle-learn') ? 1 : 0);
    text(ctx, '今日手风显示', 30, 546, { size: 10.5, weight: 700, color: C.text, align: 'left', spacing: 0.8 });
    text(ctx, '在棋士录 / 选关页显示棋士当日状态与台词', 30, 560, {
      size: 7.6, weight: 500, color: C.dim, align: 'left', spacing: 0.2,
    });
    drawToggle(ctx, TOGGLE_MOOD, moodOn, isDown('toggle-mood') ? 1 : 0);

    // 数据通道（收藏感知：玩家能把成长记录带走；局域网版可匿名上传汇总）
    drawButton(ctx, Object.assign({}, exportBtnRect(), {
      variant: 'ghost', label: '导出对局数据', labelSize: 11, letterSpacing: 1.2,
    }), { pressed: isDown('export') ? 0.6 : 0 });
    if (uploadAvailable()) {
      drawButton(ctx, Object.assign({}, UPLOAD_BTN, {
        variant: 'ghost',
        label: uploading ? '上传中…' : '上传对局数据',
        labelSize: 11,
        letterSpacing: 1.2,
      }), { pressed: isDown('upload') ? 0.6 : 0, disabled: uploading });
      text(ctx, '导出仅本地 · 上传仅限本机局域网', 180, 622, {
        size: 7.8, weight: 500, color: 'rgba(137,122,95,0.7)', spacing: 0.8,
      });
    } else {
      text(ctx, '仅本地下载 JSON · 不上传', 180, 622, {
        size: 7.8, weight: 500, color: 'rgba(137,122,95,0.7)', spacing: 0.8,
      });
    }
    ctx.restore();
  }
  // ------------------------------------------------------------------------
  // Tab 2：收藏（棋盘 / 棋子皮肤）
  // ------------------------------------------------------------------------

  function drawMiniBoard(ctx, x, y, w, boardToken, pieceToken) {
    const h = w * 1.125;
    const pv = boardToken.preview;
    fillRR(ctx, x, y, w, h, 4, pv.frame);
    fillRR(ctx, x + 2.5, y + 2.5, w - 5, h - 5, 3, pv.surface);
    ctx.save();
    ctx.strokeStyle = pv.line;
    ctx.lineWidth = 0.7;
    for (let i = 1; i < 4; i += 1) {
      const gx = x + 2.5 + ((w - 5) * i) / 4;
      ctx.beginPath(); ctx.moveTo(gx, y + 5); ctx.lineTo(gx, y + h - 5); ctx.stroke();
      const gy = y + 2.5 + ((h - 5) * i) / 4;
      ctx.beginPath(); ctx.moveTo(x + 5, gy); ctx.lineTo(x + w - 5, gy); ctx.stroke();
    }
    ctx.restore();
    // 三枚示意子（当前棋子皮肤）
    const r = Math.max(6, w * 0.115);
    const spots = [[0.32, 0.3, 1], [0.66, 0.52, -5], [0.4, 0.74, 4]];
    for (const s of spots) {
      const cx = x + w * s[0];
      const cy = y + h * s[1];
      drawMiniPiece(ctx, cx, cy, r, pieceToken, s[2]);
    }
    strokeRR(ctx, x + 0.5, y + 0.5, w - 1, h - 1, 3.5, pv.label, 0.8);
  }

  function drawMiniPiece(ctx, cx, cy, r, token, piece) {
    const sign = piece > 0 ? 1 : -1;
    const face = sign > 0 ? token.faces.red : token.faces.black;
    const g = ctx.createRadialGradient(cx - r * 0.34, cy - r * 0.42, r * 0.08, cx, cy + r * 0.06, r * 1.02);
    g.addColorStop(0, face[0]);
    g.addColorStop(0.45, face[1]);
    g.addColorStop(0.8, face[3]);
    g.addColorStop(1, face[4]);
    fillCircle(ctx, cx, cy + r * 0.08, r, 'rgba(' + token.shadowRGB + ',0.35)');
    fillCircle(ctx, cx, cy, r, g);
    ring(ctx, cx, cy, r - 0.6, token.outerRing, 1);
    ring(ctx, cx, cy, r - 2.2, sign > 0 ? token.innerRing.red : token.innerRing.black, 0.9);
    text(ctx, pieceLabel(piece), cx, cy + 0.4, {
      size: Math.round(r * 1.15), weight: 700,
      color: sign > 0 ? token.label.red : token.label.black, spacing: 0,
    });
  }

  function drawSkinCard(ctx, row, r, type, stats, unseen) {
    const boardToken = boardSkinById(safe(() => progress().cosmetics.equipped.board, 'board.wood'));
    const pieceToken = pieceSkinById(safe(() => progress().cosmetics.equipped.pieces, 'piece.ivory'));
    const unlocked = !!row.unlocked;
    const equipped = !!row.equipped;
    fillRR(ctx, r.x, r.y + 1.4, r.w, r.h, 10, 'rgba(0,0,0,0.24)');
    fillRR(ctx, r.x, r.y, r.w, r.h, 10, unlocked ? 'rgba(246,232,204,0.06)' : 'rgba(18,13,9,0.5)');
    strokeRR(ctx, r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1, 9.5,
      equipped ? 'rgba(232,186,105,0.6)' : unlocked ? 'rgba(217,164,65,0.3)' : 'rgba(217,164,65,0.12)', 1);
    if (equipped) fillRR(ctx, r.x + 1.2, r.y + 8, 2.2, r.h - 16, 1.1, 'rgba(232,186,105,0.7)');

    // 左上角小样
    const swY = r.y + 8;
    if (type === 'board') {
      drawMiniBoard(ctx, r.x + 7, swY, 22, boardToken, pieceToken);
    } else {
      drawMiniPiece(ctx, r.x + 18, swY + 12, 10.5, pieceToken, 1);
    }
    // 未读红点：新解锁、还没看过的外观（离开收藏页后清除）
    if (unlocked && unseen && unseen.cosmetics.has(row.id)) {
      drawNewDot(ctx, r.x + (type === 'board' ? 31 : 28), r.y + 10, 3.1);
    }
    const tx = r.x + 37;
    text(ctx, row.name, tx, r.y + 14, {
      size: 9.5, weight: 700, color: unlocked ? '#f2e2c0' : 'rgba(168,150,120,0.9)',
      align: 'left', spacing: 0.5, maxWidth: r.w - 44,
    });
    text(ctx, row.conditionText || row.desc || '', tx, r.y + 27, {
      size: 7.2, weight: 500, color: unlocked ? 'rgba(180,160,126,0.85)' : 'rgba(129,114,90,0.8)',
      align: 'left', spacing: 0.2, maxWidth: r.w - 44,
    });
    let stateText;
    let stateColor;
    if (equipped) { stateText = '已装备'; stateColor = C.gold; }
    else if (unlocked) { stateText = '已解锁 · 点按装备'; stateColor = 'rgba(214,186,138,0.9)'; }
    else {
      const pr = cosmeticProgress(progress(), row.id, stats);
      stateText = pr.target > 1 ? '未解锁 ' + Math.min(pr.cur, pr.target) + '/' + pr.target : '未解锁';
      stateColor = 'rgba(137,122,95,0.9)';
    }
    text(ctx, stateText, tx, r.y + 46, { size: 8, weight: 600, color: stateColor, align: 'left', spacing: 0.6, maxWidth: r.w - 44 });
    if (!unlocked) {
      drawIcon(ctx, 'lock', r.x + r.w - 13, r.y + r.h - 13, 8, 'rgba(137,122,95,0.55)');
    }
  }

  function drawSkins(ctx, intro) {
    const prog = progress();
    const stats = statsInfo();
    const unseen = unseenSets();
    const boardRows = skinRows('board');
    const pieceRows = skinRows('pieces');
    const cos = safe(() => prog.cosmetics, { equipped: {} }) || { equipped: {} };
    const eqBoard = boardSkinById(cos.equipped ? cos.equipped.board : 'board.wood');
    const eqPiece = pieceSkinById(cos.equipped ? cos.equipped.pieces : 'piece.ivory');
    const boardOwned = boardRows.filter((r) => r.unlocked).length;
    const pieceOwned = pieceRows.filter((r) => r.unlocked).length;

    ctx.save();
    ctx.globalAlpha *= intro;

    // 当前装备预览
    panel(ctx, 14, CONTENT_Y, 332, 84, 13);
    drawMiniBoard(ctx, 22, CONTENT_Y + 5, 66, eqBoard, eqPiece);
    text(ctx, '棋盘 · ' + eqBoard.name, 102, CONTENT_Y + 20, { size: 11.5, weight: 700, color: '#f2e2c0', align: 'left', spacing: 0.8 });
    text(ctx, '棋子 · ' + eqPiece.name, 102, CONTENT_Y + 38, { size: 11.5, weight: 700, color: '#f2e2c0', align: 'left', spacing: 0.8 });
    text(ctx, '点按已解锁卡片即时装备，对局立刻生效', 102, CONTENT_Y + 56, {
      size: 8, weight: 500, color: C.dim, align: 'left', spacing: 0.3,
    });
    text(ctx, '外观只影响展示', 102, CONTENT_Y + 69, {
      size: 8, weight: 500, color: 'rgba(137,122,95,0.8)', align: 'left', spacing: 0.3,
    });
    drawMiniPiece(ctx, 292, CONTENT_Y + 42, 13, eqPiece, 1);
    drawMiniPiece(ctx, 322, CONTENT_Y + 42, 13, eqPiece, -1);

    // 棋盘网格
    const gridY1 = 196;
    text(ctx, '棋盘', 18, gridY1 + 6, { size: 12, weight: 700, color: C.gold, align: 'left', spacing: 2 });
    text(ctx, boardOwned + ' / ' + boardRows.length + ' 已解锁', 344, gridY1 + 6, {
      size: 9, weight: 500, color: C.dim, align: 'right', spacing: 0.5,
    });
    goldRule(ctx, 18, gridY1 + 15, 344, gridY1 + 15, 0.12, 1);
    const cardW = (332 - 12) / 3;
    const cardH = 62;
    const gap = 6;
    for (let i = 0; i < boardRows.length; i += 1) {
      const rr = {
        x: 14 + (i % 3) * (cardW + gap),
        y: gridY1 + 24 + Math.floor(i / 3) * (cardH + gap),
        w: cardW, h: cardH,
      };
      rr.row = boardRows[i];
      drawSkinCard(ctx, boardRows[i], rr, 'board', stats, unseen);
    }

    // 棋子网格
    const gridY2 = 362;
    text(ctx, '棋子', 18, gridY2 + 6, { size: 12, weight: 700, color: C.gold, align: 'left', spacing: 2 });
    text(ctx, pieceOwned + ' / ' + pieceRows.length + ' 已解锁', 344, gridY2 + 6, {
      size: 9, weight: 500, color: C.dim, align: 'right', spacing: 0.5,
    });
    goldRule(ctx, 18, gridY2 + 15, 344, gridY2 + 15, 0.12, 1);
    for (let i = 0; i < pieceRows.length; i += 1) {
      const rr = {
        x: 14 + (i % 3) * (cardW + gap),
        y: gridY2 + 24 + Math.floor(i / 3) * (cardH + gap),
        w: cardW, h: cardH,
      };
      rr.row = pieceRows[i];
      drawSkinCard(ctx, pieceRows[i], rr, 'pieces', stats, unseen);
    }

    // 当前棋子大样
    const sampleY = 548;
    text(ctx, '当前棋子 · ' + eqPiece.name, 180, 522, { size: 9, weight: 600, color: C.muted, spacing: 1.2 });
    const samples = [1, -1, 5, -4, 6];
    for (let i = 0; i < samples.length; i += 1) {
      drawMiniPiece(ctx, 86 + i * 47, sampleY, 17, eqPiece, samples[i]);
    }
    text(ctx, '解锁条件全部可见 · 无随机 · 不逼日常', 180, 592, {
      size: 8.5, weight: 500, color: 'rgba(137,122,95,0.7)', spacing: 1,
    });
    ctx.restore();
  }

  // ------------------------------------------------------------------------
  // Tab 3：棋士录（10 张棋士卡 + 详情弹层）
  // ------------------------------------------------------------------------

  function groveCardRect(i) {
    const gap = 6;
    const w = (332 - gap) / 2;
    return { x: 14 + (i % 2) * (w + gap), y: CONTENT_Y + 18 + Math.floor(i / 2) * (88 + gap), w, h: 88, index: i };
  }

  function moodOn() {
    return safe(() => app.settings.mood !== false, true);
  }

  function drawGroveCard(ctx, entry, r, unseen) {
    const p = entry.profile;
    const level = entry.level;
    fillRR(ctx, r.x, r.y + 1.4, r.w, r.h, 11, 'rgba(0,0,0,0.24)');
    if (!entry.visible) {
      fillRR(ctx, r.x, r.y, r.w, r.h, 11, 'rgba(16,12,9,0.5)');
      strokeRR(ctx, r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1, 10.5, 'rgba(217,164,65,0.1)', 1);
      text(ctx, '第 ' + level.id + ' 阶', r.x + 10, r.y + 14, { size: 8, weight: 500, color: 'rgba(137,122,95,0.8)', align: 'left', spacing: 1 });
      // 剪影
      const cx = r.x + r.w / 2;
      const cy = r.y + 44;
      fillCircle(ctx, cx, cy, 21, 'rgba(0,0,0,0.42)');
      fillCircle(ctx, cx, cy - 6, 8, 'rgba(70,58,44,0.5)');
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy + 22, 15, Math.PI * 1.08, Math.PI * 1.92);
      ctx.fillStyle = 'rgba(70,58,44,0.5)';
      ctx.fill();
      ctx.restore();
      drawIcon(ctx, 'lock', cx, cy + 2, 13, 'rgba(217,164,65,0.5)');
      text(ctx, '击败解锁', cx, r.y + 76, { size: 8.5, weight: 600, color: 'rgba(217,164,65,0.72)', spacing: 1.4 });
      return;
    }
    const cleared = entry.cleared;
    if (cleared) {
      const g = ctx.createLinearGradient(r.x, r.y, r.x + r.w, r.y + r.h);
      g.addColorStop(0, 'rgba(126,40,23,0.28)');
      g.addColorStop(1, 'rgba(52,26,14,0.16)');
      fillRR(ctx, r.x, r.y, r.w, r.h, 11, g);
      strokeRR(ctx, r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1, 10.5, 'rgba(217,164,65,0.4)', 1);
      fillRR(ctx, r.x + 1.3, r.y + 9, 2.2, r.h - 18, 1.1, 'rgba(230,178,94,0.6)');
    } else {
      fillRR(ctx, r.x, r.y, r.w, r.h, 11, 'rgba(246,232,204,0.05)');
      strokeRR(ctx, r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1, 10.5, 'rgba(217,164,65,0.24)', 1);
      fillRR(ctx, r.x + 1.3, r.y + 9, 2.2, r.h - 18, 1.1, 'rgba(217,164,65,0.3)');
    }
    text(ctx, '第 ' + level.id + ' 阶 · ' + (p.levelName || level.name), r.x + 11, r.y + 13, {
      size: 7.5, weight: 500, color: 'rgba(168,148,116,0.9)', align: 'left', spacing: 0.5, maxWidth: r.w - 22,
    });
    text(ctx, p.master || (level.master || level.name), r.x + 11, r.y + 32, {
      size: 15.5, weight: 700, color: cleared ? '#f6e6c4' : '#e8d8b6', align: 'left', spacing: 1.2,
      shadow: { color: 'rgba(0,0,0,0.4)', blur: 2, y: 1 }, maxWidth: r.w - 60,
    });
    // 风格标签
    const styleLabel = p.styleLabel || '';
    if (styleLabel) {
      ctx.save();
      ctx.font = '600 8px ' + FONT;
      const sw = ctx.measureText(styleLabel).width + 12;
      ctx.restore();
      fillRR(ctx, r.x + 11, r.y + 41, sw, 14, 7, 'rgba(217,164,65,0.12)');
      strokeRR(ctx, r.x + 11.5, r.y + 41.5, sw - 1, 13, 6.5, 'rgba(217,164,65,0.3)', 0.8);
      text(ctx, styleLabel, r.x + 11 + sw / 2, r.y + 48, { size: 8, weight: 600, color: '#e8cf9e', spacing: 0.8 });
    }
    // 今日手风
    if (moodOn() && p.mood) {
      // AI 契约：mood.key = 'good' | 'normal' | 'low'（'bad' 仅作旧数据兜底）
      const moodKey = p.mood.key;
      const moodColor = moodKey === 'good' ? 'rgba(159,196,124,0.95)' : (moodKey === 'low' || moodKey === 'bad') ? 'rgba(214,116,88,0.95)' : 'rgba(217,164,65,0.9)';
      fillCircle(ctx, r.x + r.w - 52, r.y + 30, 2.4, moodColor);
      text(ctx, p.mood.label || '', r.x + r.w - 45, r.y + 30, {
        size: 7.5, weight: 600, color: moodColor, align: 'left', spacing: 0.3, maxWidth: 44,
      });
    }
    // 已击败：画像印章（收藏感知高亮）+ 未读红点
    if (cleared) {
      const pcx = r.x + r.w - 20;
      const pcy = r.y + 17;
      fillCircle(ctx, pcx, pcy, 10, 'rgba(20,12,8,0.85)');
      ring(ctx, pcx, pcy, 10, 'rgba(232,186,105,0.55)', 1);
      text(ctx, Array.from(String(p.master || level.master || '棋'))[0], pcx, pcy + 0.5, {
        size: 11, weight: 700, color: '#f3dca6', spacing: 0,
      });
      if (isMasterUnseen(unseen, level.id)) drawNewDot(ctx, pcx + 8, pcy - 8, 3.1);
    }
    // 已复盘 / 成长
    const growth = p.growth || {};
    text(ctx, growth.label || ('已复盘 ' + (growth.reviews || 0) + ' 次'), r.x + 11, r.y + 67, {
      size: 7.3, weight: 500, color: cleared ? 'rgba(214,186,138,0.85)' : 'rgba(170,150,118,0.85)',
      align: 'left', spacing: 0.2, maxWidth: r.w - 22,
    });
    const bandText = '评分带 ' + ((p.band && p.band[0]) || '—') + '–' + ((p.band && p.band[1]) || '—');
    text(ctx, cleared ? '已解锁画像 · ' + bandText : bandText, r.x + 11, r.y + 79, {
      size: 7.2, weight: cleared ? 600 : 500,
      color: cleared ? 'rgba(232,196,132,0.95)' : 'rgba(137,122,95,0.9)',
      align: 'left', spacing: 0.2, maxWidth: r.w - 22,
    });
    drawIcon(ctx, 'chevron', r.x + r.w - 9, r.y + r.h - 10, 7, 'rgba(217,164,65,0.45)');
  }

  function drawGrove(ctx, intro) {
    const list = groveProfiles();
    const unseen = unseenSets();
    const known = list.filter((e) => e.visible).length;
    const portraits = list.filter((e) => e.cleared).length;
    ctx.save();
    ctx.globalAlpha *= intro;
    text(ctx, '棋士录', 18, CONTENT_Y + 1, { size: 11, weight: 700, color: C.gold, align: 'left', spacing: 2 });
    const groveNew = list.filter((e) => e.cleared && isMasterUnseen(unseen, e.level.id)).length;
    text(ctx, '画像 ' + portraits + '/10' + (groveNew ? ' · 新 ' + groveNew : '') + ' · 点卡查看', 344, CONTENT_Y + 1, {
      size: 8.5, weight: 500, color: groveNew ? C.gold : C.dim, align: 'right', spacing: 0.4,
    });
    goldRule(ctx, 18, CONTENT_Y + 10, 344, CONTENT_Y + 10, 0.12, 1);
    for (let i = 0; i < list.length; i += 1) drawGroveCard(ctx, list[i], groveCardRect(i), unseen);
    text(ctx, '第 4 阶起，棋士会复盘你的赢法但不会超过本阶水平 · 可关', 180, 596, {
      size: 8.2, weight: 500, color: 'rgba(137,122,95,0.7)', spacing: 0.8,
    });
    ctx.restore();
  }

  function detailRect() { return { x: 26, y: 92, w: 308, h: 456 }; }

  function drawGroveDetail(ctx) {
    const entry = groveProfiles().find((e) => e.level.id === detailLevel);
    if (!entry || !entry.visible || !entry.profile) return;
    const p = entry.profile;
    const r = detailRect();
    const k = easeOutCubic(clamp(detailT / 0.2));
    ctx.save();
    ctx.globalAlpha = k;
    drawModalFrame(ctx, r, { r: 18 });
    ctx.translate(0, (1 - k) * 10);

    const cls = entry.cleared ? '已击败 · 已收录' : '已交手 · 未击败';
    text(ctx, '棋士录 · 第 ' + p.levelId + ' 阶', r.x + r.w / 2, r.y + 30, {
      size: 9.5, weight: 500, color: C.dim, spacing: 1.6,
    });
    // 印章头像
    softGlow(ctx, r.x + 58, r.y + 82, 34, 'rgba(190,64,38,ALPHA)', 0.2);
    drawSeal(ctx, r.x + 58, r.y + 80, 48, Array.from(String(p.master || '弈'))[0], { angle: -0.05, charSize: 29, glow: false });
    text(ctx, p.master || '无名棋士', r.x + 98, r.y + 64, {
      size: 20, weight: 700, color: '#f5e5c0', align: 'left', spacing: 1.6,
      shadow: { color: 'rgba(0,0,0,0.4)', blur: 2, y: 1 },
    });
    text(ctx, (p.levelName || entry.level.name) + ' · ' + (p.styleLabel || ''), r.x + 98, r.y + 84, {
      size: 9.5, weight: 600, color: C.gold, align: 'left', spacing: 0.8,
    });
    text(ctx, cls, r.x + 98, r.y + 101, { size: 8.5, weight: 500, color: C.dim, align: 'left', spacing: 0.6 });
    goldRule(ctx, r.x + 24, r.y + 118, r.x + r.w - 24, r.y + 118, 0.16, 1);

    // 棋训
    const quote = '「' + (p.motto || '手谈一局，胜负有礼。') + '」';
    text(ctx, quote, r.x + r.w / 2, r.y + 140, { size: 10.5, weight: 500, color: '#e6d4ac', spacing: 0.4, maxWidth: r.w - 44 });

    // 今日手风
    let cy = r.y + 164;
    text(ctx, '今日手风', r.x + 24, cy, { size: 9, weight: 600, color: C.gold, align: 'left', spacing: 1.4 });
    const mood = p.mood || { label: '未知', qi: 50, quote: '' };
    text(ctx, mood.label + '（气机 ' + (mood.qi == null ? 50 : mood.qi) + '）', r.x + r.w - 24, cy, {
      size: 9, weight: 600, color: '#e8d8b6', align: 'right', spacing: 0.4,
    });
    // 气机条
    cy += 10;
    fillRR(ctx, r.x + 24, cy, r.w - 48, 5, 2.5, 'rgba(0,0,0,0.5)');
    const qi = clamp((Number(mood.qi) || 0) / 100);
    const g = ctx.createLinearGradient(r.x + 24, 0, r.x + r.w - 24, 0);
    g.addColorStop(0, '#8f2416');
    g.addColorStop(0.6, '#c9782f');
    g.addColorStop(1, '#e8bc70');
    if (qi > 0.03) fillRR(ctx, r.x + 24, cy, (r.w - 48) * qi, 5, 2.5, g);
    cy += 18;
    const moodLines = wrapText(ctx, mood.quote || '手风平稳，以正合。', r.w - 48, 9, 500);
    for (const line of moodLines) {
      text(ctx, line, r.x + 24, cy, { size: 9, weight: 500, color: C.muted, align: 'left', spacing: 0.3 });
      cy += 15;
    }

    // 数据行
    cy = Math.max(cy + 8, r.y + 232);
    const rows = [
      ['棋士画像', entry.cleared ? '已解锁 · 已收录棋士录' : '击败后解锁（当前剪影）'],
      ['评分带', (p.band ? p.band[0] + ' – ' + p.band[1] : '—') + (p.rating ? '（当前 ' + p.rating + '）' : '')],
      ['已复盘', (p.growth && p.growth.reviews ? p.growth.reviews : entry.wins) + ' 次' + (p.growth && p.growth.hasLine ? ' · 已记住你的开局线' : '')],
      ['记住的杀型', (p.growth && p.growth.motif && p.growth.motif.label) || '尚未学到'],
      ['成长状态', (p.growth && p.growth.label) || '按本阶基线对弈'],
    ];
    for (const row of rows) {
      text(ctx, row[0], r.x + 24, cy, { size: 8.5, weight: 500, color: C.dim, align: 'left', spacing: 0.8 });
      text(ctx, row[1], r.x + r.w - 24, cy, { size: 9, weight: 600, color: '#ecdcb8', align: 'right', spacing: 0.3, maxWidth: r.w - 120 });
      goldRule(ctx, r.x + 24, cy + 10, r.x + r.w - 24, cy + 10, 0.08, 1);
      cy += 26;
    }

    // 披露
    const disclosure = p.disclosure || '该棋士会复盘你的赢法，但不会超过本阶水平。';
    const dLines = wrapText(ctx, '披露：' + disclosure, r.w - 48, 8.5, 500);
    cy += 2;
    for (const line of dLines) {
      text(ctx, line, r.x + 24, cy, { size: 8.5, weight: 500, color: 'rgba(150,132,102,0.9)', align: 'left', spacing: 0.2 });
      cy += 14;
    }

    // 关闭按钮
    const btn = { x: r.x + 62, y: r.y + r.h - 54, w: r.w - 124, h: 38, r: 12, variant: 'primary', label: '知道了', labelSize: 14, letterSpacing: 2 };
    drawButton(ctx, btn, { pressed: isDown('detail-ok') ? 0.6 : 0 });
    ctx.restore();
  }

  // ------------------------------------------------------------------------
  // Tab 4：荣誉
  // ------------------------------------------------------------------------

  function achievementRows() {
    const prog = progress();
    const list = safe(() => prog.achievementState(), null);
    if (Array.isArray(list) && list.length) return list;
    return ACHIEVEMENTS.map((a) => ({
      id: a.id, name: a.name, desc: a.desc, icon: a.icon, unlocked: false, at: null,
    }));
  }

  function achievementCell(i) {
    const gap = 6;
    const w = (332 - gap) / 2;
    return { x: 14 + (i % 2) * (w + gap), y: 128 + Math.floor(i / 2) * (44 + 5), w, h: 44, index: i };
  }

  function drawHonor(ctx, intro) {
    const rows = achievementRows();
    const unseen = unseenSets();
    const unlocked = rows.filter((a) => a.unlocked).length;
    ctx.save();
    ctx.globalAlpha *= intro;
    text(ctx, '成就册', 18, CONTENT_Y + 8, { size: 11, weight: 700, color: C.gold, align: 'left', spacing: 2 });
    text(ctx, '已解锁 ' + unlocked + ' / ' + rows.length, 344, CONTENT_Y + 8, {
      size: 9.5, weight: 600, color: unlocked > 0 ? C.gold : C.dim, align: 'right', spacing: 0.6,
    });
    goldRule(ctx, 18, CONTENT_Y + 16, 344, CONTENT_Y + 16, 0.12, 1);
    // 总进度条
    fillRR(ctx, 18, CONTENT_Y + 21, 324, 4, 2, 'rgba(0,0,0,0.5)');
    if (unlocked > 0) {
      const g = ctx.createLinearGradient(18, 0, 342, 0);
      g.addColorStop(0, '#8f2416');
      g.addColorStop(0.6, '#c9782f');
      g.addColorStop(1, '#e8bc70');
      fillRR(ctx, 18, CONTENT_Y + 21, 324 * (unlocked / rows.length), 4, 2, g);
    }
    for (let i = 0; i < rows.length; i += 1) {
      const a = rows[i];
      const r = achievementCell(i);
      fillRR(ctx, r.x, r.y + 1.2, r.w, r.h, 10, 'rgba(0,0,0,0.22)');
      fillRR(ctx, r.x, r.y, r.w, r.h, 10, a.unlocked ? 'rgba(246,232,204,0.065)' : 'rgba(16,12,9,0.45)');
      strokeRR(ctx, r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1, 9.5,
        a.unlocked ? 'rgba(217,164,65,0.36)' : 'rgba(217,164,65,0.1)', 1);
      const cx = r.x + 20;
      const cy = r.y + 22;
      if (a.unlocked) {
        softGlow(ctx, cx, cy, 17, 'rgba(190,64,38,ALPHA)', 0.2);
        drawSeal(ctx, cx, cy, 24, a.icon || '荣', { angle: -0.05, glow: false, shadow: false, charSize: 14, textColor: '#f8ecd3' });
        if (unseen.achievements.has(a.id)) drawNewDot(ctx, cx + 12, cy - 11, 3.1);
      } else {
        fillCircle(ctx, cx, cy, 12, 'rgba(28,21,14,0.9)');
        ring(ctx, cx, cy, 12, 'rgba(217,164,65,0.16)', 1);
        drawIcon(ctx, 'lock', cx, cy, 10, 'rgba(137,122,95,0.5)');
      }
      text(ctx, a.name, r.x + 39, r.y + 14, {
        size: 9.5, weight: 700, color: a.unlocked ? '#f2e2c0' : 'rgba(160,142,112,0.9)',
        align: 'left', spacing: 0.6, maxWidth: r.w - 46,
      });
      text(ctx, a.desc, r.x + 39, r.y + 30, {
        size: 7.2, weight: 500, color: a.unlocked ? 'rgba(188,166,128,0.85)' : 'rgba(125,110,88,0.8)',
        align: 'left', spacing: 0.2, maxWidth: r.w - 46,
      });
      if (a.unlocked) {
        text(ctx, '已解锁', r.x + r.w - 8, r.y + r.h - 7, {
          size: 7, weight: 600, color: 'rgba(217,164,65,0.75)', align: 'right', spacing: 0.5,
        });
      }
    }
    text(ctx, '成就只记录本地战绩，不给棋局任何加成', 180, 622, {
      size: 8.2, weight: 500, color: 'rgba(137,122,95,0.7)', spacing: 0.8,
    });
    ctx.restore();
  }

  // ------------------------------------------------------------------------
  // 交互
  // ------------------------------------------------------------------------

  function setTab(name) {
    const found = TABS.some((x) => x.id === name);
    if (!found) return false;
    // 离开旧页签时把该页「新」内容标记已读（浏览期间仍可见 NEW/红点）
    if (tab !== name) markTabSeen(tab);
    tab = name;
    app.collectionTab = name;
    detailLevel = 0;
    detailT = 0;
    return true;
  }

  function toggleLearn() {
    const settings = app.settings;
    if (typeof settings.toggleAiLearn === 'function') settings.toggleAiLearn();
    app.audio.play('click');
    say(safe(() => settings.aiLearn, true) ? 'AI 复盘成长：已开启' : 'AI 复盘成长：已关闭（棋士不再学习）');
  }

  function toggleMood() {
    const settings = app.settings;
    if (typeof settings.toggleMood === 'function') settings.toggleMood();
    app.audio.play('click');
    say(safe(() => settings.mood, true) ? '今日手风显示：已开启' : '今日手风显示：已关闭');
  }

  function goBack() {
    app.audio.play('click');
    if (typeof app.backToMenu === 'function') app.backToMenu();
    else if (typeof app.go === 'function') app.go('menu');
  }

  function skinCardRects() {
    const prog = progress();
    const stats = statsInfo();
    const out = [];
    const cardW = (332 - 12) / 3;
    const cardH = 62;
    const gap = 6;
    const boardRows = skinRows('board');
    const pieceRows = skinRows('pieces');
    const pushGrid = (rows, y0, type) => {
      for (let i = 0; i < rows.length; i += 1) {
        out.push({
          x: 14 + (i % 3) * (cardW + gap),
          y: y0 + 24 + Math.floor(i / 3) * (cardH + gap),
          w: cardW, h: cardH, row: rows[i], type,
        });
      }
    };
    pushGrid(boardRows, 196, 'board');
    pushGrid(pieceRows, 362, 'pieces');
    void prog;
    void stats;
    return out;
  }

  function handleTap(x, y) {
    if (detailLevel) {
      const r = detailRect();
      const btn = { x: r.x + 62, y: r.y + r.h - 54, w: r.w - 124, h: 38 };
      if (hit(btn, x, y) || !hit(r, x, y)) {
        app.audio.play('click');
        detailLevel = 0;
        detailT = 0;
        return;
      }
      return;
    }
    if (hit(BACK, x, y)) { press('back'); goBack(); return; }
    for (let i = 0; i < TABS.length; i += 1) {
      if (hit(tabRect(i), x, y)) {
        press('tab-' + i);
        app.audio.play('click');
        setTab(TABS[i].id);
        skillT = 0;
        return;
      }
    }
    if (tab === 'profile') {
      if (hit(TOGGLE_LEARN, x, y)) { press('toggle-learn'); toggleLearn(); return; }
      if (hit(TOGGLE_MOOD, x, y)) { press('toggle-mood'); toggleMood(); return; }
      if (hit(exportBtnRect(), x, y)) { press('export'); app.audio.play('click'); doExport(); return; }
      if (uploadAvailable() && hit(UPLOAD_BTN, x, y)) { press('upload'); app.audio.play('click'); doUpload(); return; }
    } else if (tab === 'skins') {
      for (const c of skinCardRects()) {
        if (!hit(c, x, y)) continue;
        press(c.row.id);
        if (!c.row.unlocked) {
          app.audio.play('click');
          say('未解锁：' + (c.row.conditionText || c.row.desc || '完成对应条件后解锁'));
          return;
        }
        if (c.row.equipped) {
          app.audio.play('click');
          say('「' + c.row.name + '」已在装备中');
          return;
        }
        const ok = safe(() => progress().equipCosmetic(c.row.id), false);
        app.audio.play(ok ? 'click' : 'click');
        if (ok) say('已装备「' + c.row.name + '」· 对局立即生效');
        else say('装备失败：该外观尚未拥有');
        return;
      }
    } else if (tab === 'grove') {
      const list = groveProfiles();
      for (let i = 0; i < list.length; i += 1) {
        if (!hit(groveCardRect(i), x, y)) continue;
        if (!list[i].visible) {
          app.audio.play('click');
          say('击败第 ' + list[i].level.id + ' 阶棋士后，收录其道号与棋风');
          return;
        }
        app.audio.play('click');
        detailLevel = list[i].level.id;
        detailT = 0;
        return;
      }
    }
  }

  // ------------------------------------------------------------------------

  return {
    enter() {
      t = 0;
      toast = '';
      toastT = 0;
      pressed = '';
      pressT = 0;
      detailLevel = 0;
      detailT = 0;
      skillT = 0;
      const wanted = app.collectionTab;
      if (TABS.some((x) => x.id === wanted)) tab = wanted;
    },
    exit() {
      markTabSeen(tab);
      detailLevel = 0;
    },
    update(dt) {
      t += dt;
      skillT += dt;
      if (toastT > 0) toastT = Math.max(0, toastT - dt);
      if (pressT > 0) pressT = Math.max(0, pressT - dt);
      if (detailLevel) detailT += dt;
      if (game.input.wasPressed('Escape')) {
        if (detailLevel) { detailLevel = 0; detailT = 0; }
        else goBack();
      }
      for (const tapPoint of game.input.taps) handleTap(tapPoint.x, tapPoint.y);
    },
    draw(r) {
      const ctx = r.ctx;
      if (!ctx) return;
      bg.draw(ctx);
      const intro = easeOutCubic(clamp(t / 0.16));
      ctx.save();
      ctx.translate(0, (1 - intro) * 6);
      drawTopChrome(ctx, {
        title: '棋缘',
        sub: '称号 · 收藏 · 棋士录 · 荣誉',
        rightTop: titleInfo().name,
        rightSub: '当前称号',
        ruleY: 62,
      });
      ctx.restore();
      drawTabs(ctx, intro);
      if (tab === 'profile') drawProfile(ctx, intro);
      else if (tab === 'skins') drawSkins(ctx, intro);
      else if (tab === 'grove') drawGrove(ctx, intro);
      else drawHonor(ctx, intro);

      if (toastT > 0) drawToast(ctx, toast, 180, 18, 320, Math.min(1, toastT * 3));
      if (detailLevel) drawGroveDetail(ctx);
    },
    debug: {
      setTab(name) { return setTab(name); },
      /** 快照工具通用读取（collection 无对局状态，返回当前页签）。 */
      status() { return { scene: 'collection', tab }; },
      getTab() { return tab; },
      openDetail(levelId) {
        const list = groveProfiles();
        const found = list.find((e) => e.level.id === Number(levelId));
        if (!found || !found.visible) return false;
        detailLevel = found.level.id;
        detailT = 1;
        return true;
      },
      closeDetail() { detailLevel = 0; detailT = 0; },
    },
  };
}