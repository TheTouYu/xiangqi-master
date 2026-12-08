// 棋缘场景：棋力档案 / 收藏（棋盘 · 棋子 · 头像框 · 特效 四分类）/ 棋士录 / 荣誉成就。
// 红线：外观、称号、成就只影响展示，绝不改变棋局规则/视野/信息量；数据全部来自本地 progress v2。
// 360×640 竖屏中文 UI；四页均无需滚动；换装即时生效（渲染层按 token.id 重建缓存）；
// 头像框只装饰称号印章外圈（v1.4 契约 §14.4），不遮挡文字；v1.5-B 增加特效分类与「下一件外观」进度（契约 §16.6）。
import { VIEW } from '../config.js';
import {
  C, FONT, text, drawIcon, drawSeal, drawButton, drawToast, drawModalFrame, drawTopChrome,
  fillRR, strokeRR, fillCircle, ring, goldRule, diamond, softGlow,
  clamp, easeOutCubic, createCachedLayer, paintSceneBackdrop, mulberry32,
} from '../render/theme.js';
import { skinList, boardSkinById, pieceSkinById } from '../render/skins.js';
import {
  FRAME_TOKENS, DEFAULT_FRAME_ID, frameTokenById, drawAvatarFrame,
} from '../render/avatar-frames.js';
import { drawNewDot, drawCountBadge, drawNewTag } from '../render/badges.js';
import { cosmeticDef, ACHIEVEMENTS, FRAMES, EFFECTS } from '../game/cosmetics.js';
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

/** 「收藏」页四分类（v1.5-B）：棋盘 / 棋子 / 头像框 / 特效；type 即 cosmetics 的类别 id。 */
const CATEGORIES = [
  { id: 'board', label: '棋盘', title: '棋盘皮肤' },
  { id: 'pieces', label: '棋子', title: '棋子皮肤' },
  { id: 'frame', label: '头像框', title: '头像框' },
  { id: 'effect', label: '特效', title: '战报特效' },
];
const CAT_Y = 196;
const CAT_H = 26;
const CAT_GAP = 4;
const GRID_HEADER_Y = 237;
const GRID_RULE_Y = 246;
const GRID_Y = 254;
const CARD_H = 62;
const CARD_GAP = 6;
const CARD_W = (332 - 12) / 3;
const GRID_FOOTER_Y = 612;

function categoryRect(i) {
  const w = (TAB_W - CAT_GAP * (CATEGORIES.length - 1)) / CATEGORIES.length;
  return { x: TAB_X + i * (w + CAT_GAP), y: CAT_Y, w, h: CAT_H };
}

function categoryMeta(id) {
  return CATEGORIES.find((c) => c.id === id) || CATEGORIES[0];
}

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

/** APK 原生桥（window.XiangqiNative）；浏览器 / 无头环境为 null。 */
function nativeBridge() {
  if (typeof window === 'undefined') return null;
  const bridge = window.XiangqiNative;
  return bridge && typeof bridge === 'object' ? bridge : null;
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

/** 已装备头像框卡片的标注（v1.5-A）：装备后对局 HUD 玩家卡头像外圈也生效；只展示，不影响棋局。 */
function frameEquippedNote(type, equipped) {
  return type === 'frame' && equipped ? '已装备 · 对局可见' : '';
}

/** 特效分类卡片的标注（v1.5-B）：装备后对局战报立即换样式；只展示，不影响棋局。 */
function effectEquippedNote(type, equipped) {
  return type === 'effect' && equipped ? '已装备 · 战报生效' : '';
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
  let category = 'board'; // 收藏页当前分类：board / pieces / frame（v1.4）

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

  /** v1.5-B「下一件外观」（契约 §16.6）：progress.nextCosmetic() + 进度条；旧 API / 全收集优雅降级。 */
  function nextCosmeticInfo() {
    const prog = progress();
    const fn = safe(() => prog.nextCosmetic, null);
    if (typeof fn !== 'function') return { available: false, all: false, next: null };
    const next = safe(() => fn.call(prog), null);
    if (!next || typeof next !== 'object' || !next.id) return { available: true, all: true, next: null };
    const need = Math.max(1, Math.floor(Number(next.need) || 1));
    const have = clamp(Math.floor(Number(next.have) || 0), 0, need);
    return {
      available: true,
      all: false,
      next: {
        id: String(next.id),
        name: String(next.name || next.id),
        type: String(next.type || ''),
        conditionText: String(next.conditionText || ''),
        rarity: Math.max(0, Math.floor(Number(next.rarity) || 0)),
        have,
        need,
        ratio: clamp(Number(next.ratio) || have / need),
      },
    };
  }

  /** v1.5-A/B 设置状态（防御式读取：旧档 / 单测没有新字段时按默认开启处理；练习模式默认关闭）。 */
  function settingsState() {
    const settings = app.settings;
    return {
      learn: safe(() => settings.aiLearn !== false, true),
      mood: safe(() => settings.mood !== false, true),
      music: safe(() => settings.music !== false, true),
      guide: safe(() => settings.guide !== false, true),
      motion: safe(() => settings.motion !== false, true),
      // v1.10（契约 §26）：练习模式默认关闭（旧档无该字段 = 关闭）。
      practice: safe(() => settings.practice === true, false),
    };
  }

  /** 当前装备的棋盘 / 棋子 / 头像框 / 特效（旧档/异常时逐项回退默认）。 */
  function equippedSkinInfo() {
    const cos = safe(() => progress().cosmetics, { owned: [], equipped: {} }) || { owned: [], equipped: {} };
    const equipped = cos.equipped || {};
    const frameId = FRAME_TOKENS.some((tk) => tk.id === equipped.frame) ? equipped.frame : DEFAULT_FRAME_ID;
    const effectDef = safe(() => {
      const found = cosmeticDef(equipped.effect);
      return found && found.type === 'effect' ? found.def : EFFECTS[0];
    }, EFFECTS[0]) || EFFECTS[0];
    return {
      boardId: boardSkinById(equipped.board).id,
      pieceId: pieceSkinById(equipped.pieces).id,
      frameId,
      effectId: effectDef.id,
      board: boardSkinById(equipped.board),
      pieces: pieceSkinById(equipped.pieces),
      frame: frameTokenById(frameId),
      effect: effectDef,
    };
  }

  function skinRows(type) {
    const prog = progress();
    let list = safe(() => prog.cosmeticList(type), null);
    if (!Array.isArray(list) || !list.length) {
      // 兜底：即使 progress 是旧接口，也展示全部静态定义（未解锁态）。
      const tokens = type === 'board' ? skinList().boards
        : type === 'pieces' ? skinList().pieces
          : type === 'frame' ? FRAMES.map((d) => ({ id: d.id, name: d.name }))
            : EFFECTS.map((d) => ({ id: d.id, name: d.name }));
      const cos = safe(() => prog.cosmetics, { owned: [], equipped: {} }) || { owned: [], equipped: {} };
      const equipped = cos.equipped || {};
      const eqId = type === 'board' ? equipped.board
        : type === 'pieces' ? equipped.pieces
          : type === 'frame' ? (equipped.frame || DEFAULT_FRAME_ID)
            : (equipped.effect || EFFECTS[0].id);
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
    // v1.8：优先导出「存档包」（含 feedback 快照 + 完整存档），APK/浏览器共用。
    const packer = safe(() => app.buildExportPack, null);
    if (typeof packer === 'function') {
      try { return app.buildExportPack(); } catch (err) { /* 走兜底 */ }
    }
    const api = safe(() => progress().exportData, null);
    if (typeof api === 'function') {
      try { return api.call(progress()); } catch (err) { /* 走兜底 */ }
    }
    const prog = progress();
    return {
      app: '弈境·中国象棋',
      version: '1.4.0',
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

  /** 「导出对局数据」：APK 走原生保存/分享（反馈回收靠它）；浏览器 Blob 下载；无 DOM 环境失败 toast。 */
  function doExport() {
    let data;
    try {
      data = buildExportData();
    } catch (err) {
      say('导出失败：无法读取本地数据');
      return;
    }
    const json = JSON.stringify(data, null, 2);
    const bridge = nativeBridge();
    if (bridge) {
      const fileName = 'xiangqi-对局数据.json';
      let res = '';
      try {
        if (typeof bridge.shareFile === 'function') res = String(bridge.shareFile(fileName, json) || '');
        if (res.indexOf('ok') !== 0 && typeof bridge.saveFile === 'function') res = String(bridge.saveFile(fileName, json) || '');
      } catch (err) {
        res = 'err:' + String(err && err.message || err);
      }
      if (res.indexOf('ok') === 0) say('已保存对局数据 · 可通过分享发回给开发者');
      else say('导出失败：' + (res.replace(/^err:/, '') || '请重试'));
      return;
    }
    try {
      const hasDom = typeof document !== 'undefined' && typeof Blob !== 'undefined'
        && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function';
      if (!hasDom) throw new Error('no-dom');
      const blob = new Blob([json], { type: 'application/json' });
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

  /** 上传按钮是否可用（APK 没有局域网通道，改用「导入存档」；旧版本 app 无 uploadFeedback 时不展示）。 */
  function uploadAvailable() {
    return typeof app.uploadFeedback === 'function' && !nativeBridge();
  }

  /** 导出按钮矩形：与上传/导入按钮并排时左移，只有导出时保持居中。 */
  function exportBtnRect() {
    return (uploadAvailable() || !!nativeBridge()) ? EXPORT_BTN_PAIR : EXPORT_BTN;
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

  /** 「导入存档」：APK 专用（WebView 文件选择器）；浏览器版不展示入口。 */
  function doImport() {
    if (!nativeBridge()) { say('导入存档：需在 APK 版使用'); return; }
    if (typeof document === 'undefined' || typeof FileReader === 'undefined') { say('导入失败：当前环境不支持读取文件'); return; }
    if (typeof app.importPack !== 'function') { say('导入失败：导入接口不可用'); return; }
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.style.display = 'none';
    function cleanup() {
      try { if (input.parentNode) input.parentNode.removeChild(input); } catch (err) { /* ignore */ }
    }
    input.addEventListener('change', () => {
      const file = input.files && input.files[0];
      if (!file) { cleanup(); return; }
      const reader = new FileReader();
      reader.onload = () => {
        let pack = null;
        try { pack = JSON.parse(String(reader.result || '')); } catch (err) { pack = null; }
        if (!pack) { say('导入失败：文件不是有效 JSON'); cleanup(); return; }
        const result = app.importPack(pack);
        if (result && result.ok) {
          say('导入成功 · 正在重新载入');
          cleanup();
          setTimeout(() => { try { window.location.reload(); } catch (err) { /* ignore */ } }, 650);
          return;
        }
        say('导入失败：' + ((result && result.error) || '存档格式不正确'));
        cleanup();
      };
      reader.onerror = () => { say('导入失败：读取文件出错'); cleanup(); };
      reader.readAsText(file);
    });
    document.body.appendChild(input);
    input.click();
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

  // v1.10 设置面板（六行开关）：成长时间线压到最近 4 条（y=300 h=104）腾出空间，
  // 设置面板 y=406 h=170 容纳 AI 复盘成长 / 今日手风 / 背景音乐 / 对局指引 / 对局动效 / 练习模式；
  // 行 label y=423/449/475/501/527/553（开关中心与 label 对齐），导出/上传按钮保持 y=580 不动。
  // v1.9：原「悔棋之约」行改为「背景音乐」；v1.10：新增「练习模式」（默认关闭）。
  const SETTINGS_PANEL = { x: 14, y: 406, w: 332, h: 170 };
  const TOGGLE_W = 44;
  const TOGGLE_H = 22;
  const TOGGLE_LEARN = { x: 286, y: 412, w: TOGGLE_W, h: TOGGLE_H };
  const TOGGLE_MOOD = { x: 286, y: 438, w: TOGGLE_W, h: TOGGLE_H };
  const TOGGLE_MUSIC = { x: 286, y: 464, w: TOGGLE_W, h: TOGGLE_H };
  const TOGGLE_GUIDE = { x: 286, y: 490, w: TOGGLE_W, h: TOGGLE_H };
  const TOGGLE_MOTION = { x: 286, y: 516, w: TOGGLE_W, h: TOGGLE_H };
  const TOGGLE_PRACTICE = { x: 286, y: 542, w: TOGGLE_W, h: TOGGLE_H };
  const SETTING_ROWS = [
    { key: 'learn', title: 'AI 复盘成长', desc: '第 4 阶起棋士会复盘你的赢法，但绝不超过本阶水平', toggle: TOGGLE_LEARN },
    { key: 'mood', title: '今日手风显示', desc: '在棋士录 / 选关页显示棋士当日状态与台词', toggle: TOGGLE_MOOD },
    { key: 'music', title: '背景音乐', desc: '古风琴曲循环 · 音效开关仍是总静音', toggle: TOGGLE_MUSIC },
    { key: 'guide', title: '对局指引', desc: '首次进入新规则时弹说明卡（如第 4 阶落子无悔），可关闭', toggle: TOGGLE_GUIDE },
    { key: 'motion', title: '对局动效', desc: '关闭 = 减弱动态：战报不抖动、粒子减量、推演静态全显', toggle: TOGGLE_MOTION },
    { key: 'practice', title: '练习模式', desc: '悔棋/提示不限次数；练习局不计积分、等级与奖励（默认关闭）', toggle: TOGGLE_PRACTICE },
  ];
  const SETTINGS_LABEL_Y = [423, 449, 475, 501, 527, 553];
  const EXPORT_BTN = { x: 105, y: 580, w: 150, h: 30, r: 10 };
  const EXPORT_BTN_PAIR = { x: 26, y: 580, w: 148, h: 30, r: 10 };
  const UPLOAD_BTN = { x: 186, y: 580, w: 148, h: 30, r: 10 };

  /** v1.5-A/B 设置面板快照（qa 快照 / E2E 用）：6 个开关状态 + 每个开关的可点按矩形（v1.10 增练习模式）。 */
  function settingsInfo() {
    const st = settingsState();
    const rect = (r) => ({ x: r.x, y: r.y, w: r.w, h: r.h });
    return {
      learn: st.learn,
      mood: st.mood,
      music: st.music,
      guide: st.guide,
      motion: st.motion,
      practice: st.practice,
      toggles: {
        learn: rect(TOGGLE_LEARN),
        mood: rect(TOGGLE_MOOD),
        music: rect(TOGGLE_MUSIC),
        guide: rect(TOGGLE_GUIDE),
        motion: rect(TOGGLE_MOTION),
        practice: rect(TOGGLE_PRACTICE),
      },
    };
  }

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
    const timeline = timelineRows(8).filter((it) => Number(it.at) > 0 || it.kind === 'match').slice(0, 4);
    const colW = 332 / 3;

    ctx.save();
    ctx.globalAlpha *= intro;

    // 称号卡（压缩版，为成长时间线腾出空间）：印章外圈按已装备头像框绘制（v1.4 §14.4）
    panel(ctx, 14, 100, 332, 96, 13);
    const frameInfo = equippedSkinInfo();
    softGlow(ctx, 60, 148, 40, 'rgba(190,64,38,ALPHA)', 0.16);
    drawAvatarFrame(ctx, 60, 148, 50, frameInfo.frame, { angle: -0.06, glow: true });
    drawSeal(ctx, 60, 148, 50, titleChar, { angle: -0.06, charSize: 30, glow: false });
    text(ctx, '当前称号', 100, 117, { size: 8.5, weight: 500, color: C.dim, align: 'left', spacing: 1.2 });
    text(ctx, title.name || '初入弈境', 100, 138, {
      size: 19, weight: 700, color: '#f5e5c0', align: 'left', spacing: 2,
      shadow: { color: 'rgba(0,0,0,0.45)', blur: 2, y: 1 },
    });
    text(ctx, '棋力 ' + ratingText + ' ' + rdText, 100, 157, {
      size: 11.5, weight: 600, color: C.gold, align: 'left', spacing: 0.6,
    });
    text(ctx, '头像框 · ' + frameInfo.frame.name, 100, 186, {
      size: 7.6, weight: 500, color: 'rgba(150,132,102,0.85)', align: 'left', spacing: 0.4,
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

    // 成长时间线（v1.10 压到最近 4 条：解锁 + 对局；为设置面板六行开关腾出空间）
    panel(ctx, 14, 300, 332, 104, 13);
    text(ctx, '成长时间线', 30, 317, { size: 10.5, weight: 700, color: C.gold, align: 'left', spacing: 1.5 });
    text(ctx, '最近 ' + timeline.length + ' 条', 330, 317, {
      size: 8, weight: 500, color: C.dim, align: 'right', spacing: 0.5,
    });
    goldRule(ctx, 30, 326, 330, 326, 0.1, 1);
    if (!timeline.length) {
      text(ctx, '还没有解锁记录', 180, 368, { size: 10.5, weight: 600, color: C.muted, spacing: 1 });
      text(ctx, '赢下一局，皮肤 / 成就 / 棋士画像都会记在这里', 180, 388, {
        size: 8, weight: 500, color: 'rgba(137,122,95,0.85)', spacing: 0.6,
      });
    } else {
      const KIND_COLOR = {
        achievement: 'rgba(217,164,65,0.95)',
        cosmetic: 'rgba(217,116,88,0.95)',
        master: 'rgba(159,196,124,0.95)',
        match: 'rgba(170,150,118,0.9)',
      };
      for (let i = 0; i < timeline.length && i < 4; i += 1) {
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

    // 设置（六行开关：AI 复盘成长 / 今日手风 / 背景音乐 / 对局指引 / 对局动效 / 练习模式；360×640 不压导出按钮）
    panel(ctx, SETTINGS_PANEL.x, SETTINGS_PANEL.y, SETTINGS_PANEL.w, SETTINGS_PANEL.h, 13);
    const settingState = settingsState();
    for (let i = 0; i < SETTING_ROWS.length; i += 1) {
      const row = SETTING_ROWS[i];
      const ly = SETTINGS_LABEL_Y[i];
      text(ctx, row.title, 30, ly, { size: 10.5, weight: 700, color: C.text, align: 'left', spacing: 0.8 });
      text(ctx, row.desc, 30, ly + 14, {
        size: 7.6, weight: 500, color: C.dim, align: 'left', spacing: 0.2,
      });
      drawToggle(ctx, row.toggle, !!settingState[row.key], isDown('toggle-' + row.key) ? 1 : 0);
    }

    // 数据通道（收藏感知：玩家能把成长记录带走；局域网版可匿名上传汇总；APK 版导出后分享给开发者）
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
    } else if (nativeBridge()) {
      drawButton(ctx, Object.assign({}, UPLOAD_BTN, {
        variant: 'ghost', label: '导入存档', labelSize: 11, letterSpacing: 1.2,
      }), { pressed: isDown('import') ? 0.6 : 0 });
      text(ctx, '导出到手机可分享给开发者 · 导入旧存档', 180, 622, {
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

  /** 特效皮肤小样（v1.5-B）：闪击／墨溅／金印／涟漪，纯装饰、确定性不闪。 */
  function drawEffectPreview(ctx, cx, cy, r, effectId, glow) {
    const found = safe(() => cosmeticDef(effectId), null);
    const id = found && found.type === 'effect' ? found.def.id : EFFECTS[0].id;
    ctx.save();
    if (glow) softGlow(ctx, cx, cy, r * 1.8, 'rgba(232,186,105,ALPHA)', 0.18);
    if (id === 'fx.ink') {
      // 墨溅：中心浓墨 + 放射墨点（确定性，不随时间抖动）
      fillCircle(ctx, cx, cy, r * 0.42, 'rgba(28,19,13,0.92)');
      const rng = mulberry32(941 + id.length * 17);
      for (let i = 0; i < 7; i += 1) {
        const ang = rng() * Math.PI * 2;
        const dist = r * (0.5 + rng() * 0.85);
        fillCircle(ctx, cx + Math.cos(ang) * dist, cy + Math.sin(ang) * dist * 0.8,
          Math.max(0.8, r * (0.08 + rng() * 0.16)), 'rgba(30,20,14,0.82)');
      }
    } else if (id === 'fx.seal') {
      // 金印：放射金线 + 方印轮廓
      ctx.strokeStyle = 'rgba(240,196,110,0.95)';
      ctx.lineWidth = Math.max(1, r * 0.09);
      for (let i = 0; i < 8; i += 1) {
        const ang = (i / 8) * Math.PI * 2 + 0.12;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(ang) * r * 0.55, cy + Math.sin(ang) * r * 0.55);
        ctx.lineTo(cx + Math.cos(ang) * r * 1.05, cy + Math.sin(ang) * r * 1.05);
        ctx.stroke();
      }
      ctx.strokeRect(cx - r * 0.44, cy - r * 0.44, r * 0.88, r * 0.88);
    } else if (id === 'fx.ripple') {
      // 涟漪：三道同心圆
      for (let i = 0; i < 3; i += 1) {
        ring(ctx, cx, cy, r * (0.35 + i * 0.3), 'rgba(169,198,226,' + (0.9 - i * 0.22).toFixed(2) + ')', Math.max(0.8, r * 0.09));
      }
    } else {
      // 闪击：一粗一细斜向快门白光 + 上下横线
      ctx.strokeStyle = 'rgba(255,248,224,0.95)';
      ctx.lineCap = 'round';
      ctx.lineWidth = Math.max(1.4, r * 0.2);
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.72, cy + r * 0.62);
      ctx.lineTo(cx + r * 0.72, cy - r * 0.62);
      ctx.stroke();
      ctx.lineWidth = Math.max(0.8, r * 0.09);
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.5, cy + r * 0.86);
      ctx.lineTo(cx + r * 0.5, cy - r * 0.86);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(240,196,110,0.7)';
      ctx.lineWidth = Math.max(0.8, r * 0.07);
      ctx.beginPath();
      ctx.moveTo(cx - r * 1.05, cy - r * 0.62);
      ctx.lineTo(cx - r * 0.25, cy - r * 0.62);
      ctx.moveTo(cx + r * 0.25, cy + r * 0.62);
      ctx.lineTo(cx + r * 1.05, cy + r * 0.62);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawSkinCard(ctx, row, r, type, stats, unseen, titleChar) {
    const boardToken = boardSkinById(safe(() => progress().cosmetics.equipped.board, 'board.wood'));
    const pieceToken = pieceSkinById(safe(() => progress().cosmetics.equipped.pieces, 'piece.ivory'));
    const unlocked = !!row.unlocked;
    const equipped = !!row.equipped;
    fillRR(ctx, r.x, r.y + 1.4, r.w, r.h, 10, 'rgba(0,0,0,0.24)');
    fillRR(ctx, r.x, r.y, r.w, r.h, 10, unlocked ? 'rgba(246,232,204,0.06)' : 'rgba(18,13,9,0.5)');
    strokeRR(ctx, r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1, 9.5,
      equipped ? 'rgba(232,186,105,0.6)' : unlocked ? 'rgba(217,164,65,0.3)' : 'rgba(217,164,65,0.12)', 1);
    if (equipped) fillRR(ctx, r.x + 1.2, r.y + 8, 2.2, r.h - 16, 1.1, 'rgba(232,186,105,0.7)');

    // 左上角小样（棋盘：棋盘缩略图；棋子：单子样；头像框：印章 + 头像框缩略）
    const swY = r.y + 8;
    if (type === 'board') {
      drawMiniBoard(ctx, r.x + 7, swY, 22, boardToken, pieceToken);
    } else if (type === 'frame') {
      drawAvatarFrame(ctx, r.x + 20, r.y + 22, 17, frameTokenById(row.id), { angle: -0.045, glow: false });
      drawSeal(ctx, r.x + 20, r.y + 22, 17, titleChar || '弈', {
        angle: -0.045, charSize: 11, glow: false, shadow: false,
      });
    } else if (type === 'effect') {
      drawEffectPreview(ctx, r.x + 20, r.y + 22, 10, row.id, true);
    } else {
      drawMiniPiece(ctx, r.x + 18, swY + 12, 10.5, pieceToken, 1);
    }
    // 未读红点：新解锁、还没看过的外观（离开收藏页后清除）
    if (unlocked && unseen && unseen.cosmetics.has(row.id)) {
      drawNewDot(ctx, r.x + (type === 'board' ? 31 : 28), r.y + 10, 3.1);
    }
    const tx = r.x + (type === 'frame' || type === 'effect' ? 38 : 37);
    text(ctx, row.name, tx, r.y + 14, {
      size: 9.5, weight: 700, color: unlocked ? '#f2e2c0' : 'rgba(168,150,120,0.9)',
      align: 'left', spacing: 0.5, maxWidth: r.w - (type === 'frame' || type === 'effect' ? 43 : 44),
    });
    let condLines = wrapText(ctx, row.conditionText || row.desc || '', r.w - (tx - r.x) - 6, 7, 500).slice(0, 2);
    // 避免第二行只剩一个字：宁可省略号截断，也不出现孤字
    if (condLines.length === 2 && Array.from(condLines[1]).length < 2) {
      condLines = [Array.from(condLines[0]).slice(0, -1).join('') + '…'];
    }
    for (let li = 0; li < condLines.length; li += 1) {
      text(ctx, condLines[li], tx, r.y + 27 + li * 9, {
        size: 7, weight: 500, color: unlocked ? 'rgba(180,160,126,0.85)' : 'rgba(129,114,90,0.8)',
        align: 'left', spacing: 0.1,
      });
    }
    let stateText;
    let stateColor;
    let stateSize = 8;
    const note = frameEquippedNote(type, equipped) || effectEquippedNote(type, equipped);
    if (equipped) {
      // v1.5-A/B：已装备头像框/特效在状态行加小字标注（不新增行、不压卡内容）
      stateText = note || '已装备';
      stateColor = C.gold;
      if (note) stateSize = 7.0;
    } else if (unlocked) { stateText = '点按装备'; stateColor = 'rgba(214,186,138,0.9)'; }
    else {
      const pr = cosmeticProgress(progress(), row.id, stats);
      stateText = pr.target > 1 ? '未解锁 ' + Math.min(pr.cur, pr.target) + '/' + pr.target : '未解锁';
      stateColor = 'rgba(137,122,95,0.9)';
    }
    text(ctx, stateText, tx, r.y + 46, {
      size: stateSize, weight: 600, color: stateColor, align: 'left',
      spacing: note ? 0 : 0.6, maxWidth: r.w - 44,
    });
    if (!unlocked) {
      drawIcon(ctx, 'lock', r.x + r.w - 13, r.y + r.h - 13, 8, 'rgba(137,122,95,0.55)');
    }
  }

  // ---- 收藏页三分类（v1.4）：分类切换 / 单分类网格 / 当前分类大样 ----

  function cosmeticNewCounts() {
    const unseen = unseenSets();
    const counts = { board: 0, pieces: 0, frame: 0, effect: 0 };
    for (const id of unseen.cosmetics) {
      const found = safe(() => cosmeticDef(id), null);
      if (found && counts[found.type] != null) counts[found.type] += 1;
    }
    return counts;
  }

  function drawCategorySwitch(ctx, intro) {
    const counts = cosmeticNewCounts();
    ctx.save();
    ctx.globalAlpha *= intro;
    fillRR(ctx, TAB_X, CAT_Y, TAB_W, CAT_H, 9, 'rgba(10,7,5,0.5)');
    strokeRR(ctx, TAB_X + 0.5, CAT_Y + 0.5, TAB_W - 1, CAT_H - 1, 8.5, 'rgba(217,164,65,0.14)', 1);
    for (let i = 0; i < CATEGORIES.length; i += 1) {
      const r = categoryRect(i);
      const meta = CATEGORIES[i];
      const active = meta.id === category;
      if (active) {
        fillRR(ctx, r.x + 1, r.y + 1, r.w - 2, r.h - 2, 7.5, 'rgba(179,53,31,0.28)');
        strokeRR(ctx, r.x + 1, r.y + 1, r.w - 2, r.h - 2, 7.5, 'rgba(232,186,105,0.4)', 1);
        goldRule(ctx, r.x + 18, r.y + r.h - 4, r.x + r.w - 18, r.y + r.h - 4, 0.4, 1);
      }
      text(ctx, meta.label, r.x + r.w / 2, r.y + r.h / 2 + 0.5, {
        size: active ? 11 : 10.5,
        weight: active ? 700 : 500,
        color: active ? '#f6e6c4' : 'rgba(178,158,124,0.82)',
        spacing: 0.8,
      });
      if (counts[meta.id] > 0) drawCountBadge(ctx, r.x + r.w - 9, r.y + 7, counts[meta.id], { r: 5.2 });
    }
    ctx.restore();
  }

  function drawCategoryGrid(ctx, intro, type, rows, titleChar) {
    const meta = categoryMeta(type);
    const stats = statsInfo();
    const unseen = unseenSets();
    const owned = rows.filter((r) => r.unlocked).length;
    ctx.save();
    ctx.globalAlpha *= intro;
    text(ctx, meta.title, 18, GRID_HEADER_Y, { size: 12, weight: 700, color: C.gold, align: 'left', spacing: 2 });
    text(ctx, owned + ' / ' + rows.length + ' 已解锁', 344, GRID_HEADER_Y, {
      size: 9, weight: 500, color: C.dim, align: 'right', spacing: 0.5,
    });
    goldRule(ctx, 18, GRID_RULE_Y, 344, GRID_RULE_Y, 0.12, 1);
    for (let i = 0; i < rows.length; i += 1) {
      const rr = {
        x: 14 + (i % 3) * (CARD_W + CARD_GAP),
        y: GRID_Y + Math.floor(i / 3) * (CARD_H + CARD_GAP),
        w: CARD_W,
        h: CARD_H,
      };
      drawSkinCard(ctx, rows[i], rr, type, stats, unseen, titleChar);
    }
    ctx.restore();
  }

  /** 当前装备的完整信息（token + cosmetics 静态描述）。 */
  function equippedFullInfo() {
    const info = equippedSkinInfo();
    const boardDef = safe(() => cosmeticDef(info.boardId), null);
    const pieceDef = safe(() => cosmeticDef(info.pieceId), null);
    const boardData = (boardDef && boardDef.def) || {};
    const pieceData = (pieceDef && pieceDef.def) || {};
    const effectData = info.effect || {};
    return Object.assign({}, info, {
      boardDesc: boardData.desc || '',
      boardCond: boardData.conditionText || '默认拥有',
      pieceDesc: pieceData.desc || '',
      pieceCond: pieceData.conditionText || '默认拥有',
      effectDesc: effectData.desc || '',
      effectCond: effectData.conditionText || '默认拥有',
    });
  }

  function drawBoardShowcase(ctx, infoY) {
    const info = equippedFullInfo();
    panel(ctx, 14, infoY, 332, 594 - infoY, 13);
    drawMiniBoard(ctx, 24, infoY + 9, 92, info.board, info.pieces);
    const bx = 132;
    text(ctx, info.board.name, bx, infoY + 26, { size: 13, weight: 700, color: '#f2e2c0', align: 'left', spacing: 1 });
    text(ctx, '当前棋盘 · 已装备', bx, infoY + 43, {
      size: 8, weight: 600, color: 'rgba(214,186,138,0.92)', align: 'left', spacing: 0.5,
    });
    let yy = infoY + 62;
    for (const line of wrapText(ctx, info.boardDesc, 186, 8, 500).slice(0, 2)) {
      text(ctx, line, bx, yy, { size: 8, weight: 500, color: C.muted, align: 'left', spacing: 0.2 });
      yy += 12;
    }
    text(ctx, '解锁条件 · ' + info.boardCond, bx, infoY + 94, {
      size: 7.8, weight: 500, color: 'rgba(150,132,102,0.9)', align: 'left', spacing: 0.2,
    });
    text(ctx, '点按其它棋盘卡片即装备 · 对局立刻生效', bx, infoY + 112, {
      size: 7.6, weight: 500, color: 'rgba(137,122,95,0.82)', align: 'left', spacing: 0.2,
    });
  }

  function drawPiecesShowcase(ctx, infoY) {
    const info = equippedFullInfo();
    panel(ctx, 14, infoY, 332, 594 - infoY, 13);
    text(ctx, '当前棋子 · ' + info.pieces.name, 180, infoY + 24, { size: 12, weight: 700, color: '#f2e2c0', spacing: 1.4 });
    const samples = [1, -1, 5, -4, 6];
    for (let i = 0; i < samples.length; i += 1) {
      drawMiniPiece(ctx, 62 + i * 60, infoY + 78, 19, info.pieces, samples[i]);
    }
    let yy = infoY + 106;
    for (const line of wrapText(ctx, info.pieceDesc, 300, 8, 500).slice(0, 1)) {
      text(ctx, line, 180, yy, { size: 8, weight: 500, color: C.muted, spacing: 0.2 });
      yy += 12;
    }
    text(ctx, '解锁条件 · ' + info.pieceCond, 180, yy + 2, {
      size: 7.8, weight: 500, color: 'rgba(150,132,102,0.9)', spacing: 0.2,
    });
  }

  function drawFrameShowcase(ctx, infoY, titleChar) {
    const info = equippedFullInfo();
    panel(ctx, 14, infoY, 332, 594 - infoY, 13);
    text(ctx, '当前头像框 · ' + info.frame.name, 180, infoY + 24, { size: 12, weight: 700, color: '#f2e2c0', spacing: 1.4 });
    // 50px / 70px 两档实拍：装备后显示在称号卡与主菜单印章外圈（只展示，不影响棋局）
    drawAvatarFrame(ctx, 112, infoY + 104, 50, info.frame, { angle: -0.045 });
    drawSeal(ctx, 112, infoY + 104, 50, titleChar, { angle: -0.045, charSize: 30 });
    drawAvatarFrame(ctx, 252, infoY + 102, 70, info.frame, { angle: -0.045 });
    drawSeal(ctx, 252, infoY + 102, 70, titleChar, { angle: -0.045, charSize: 42 });
    text(ctx, '50px / 70px 实拍 · 装备后在称号卡、主菜单印章与对局 HUD 头像生效', 180, infoY + 180, {
      size: 7.6, weight: 500, color: 'rgba(137,122,95,0.82)', spacing: 0.2,
    });
  }

  function drawEffectShowcase(ctx, infoY) {
    const info = equippedFullInfo();
    panel(ctx, 14, infoY, 332, 594 - infoY, 13);
    text(ctx, '当前战报特效 · ' + info.effect.name, 180, infoY + 24, {
      size: 12, weight: 700, color: '#f2e2c0', spacing: 1.4,
    });
    // 四款特效横排小样，已装备项高亮
    for (let i = 0; i < EFFECTS.length; i += 1) {
      const def = EFFECTS[i];
      const cx = 58 + i * 81;
      const cy = infoY + 76;
      const equipped = def.id === info.effectId;
      fillCircle(ctx, cx, cy, 21, equipped ? 'rgba(179,53,31,0.22)' : 'rgba(244,230,200,0.05)');
      ring(ctx, cx, cy, 21, equipped ? 'rgba(232,186,105,0.62)' : 'rgba(217,164,65,0.2)', 1);
      drawEffectPreview(ctx, cx, cy, 12.5, def.id, equipped);
      text(ctx, def.name, cx, cy + 32, {
        size: 8, weight: equipped ? 700 : 500,
        color: equipped ? C.gold : 'rgba(160,142,112,0.9)', spacing: 0.6,
      });
    }
    let yy = infoY + 126;
    for (const line of wrapText(ctx, info.effect.desc || '战报播报特效', 300, 8, 500).slice(0, 1)) {
      text(ctx, line, 180, yy, { size: 8, weight: 500, color: C.muted, spacing: 0.2 });
      yy += 12;
    }
    text(ctx, '解锁条件 · ' + (info.effect.conditionText || '默认拥有'), 180, yy + 4, {
      size: 7.8, weight: 500, color: 'rgba(150,132,102,0.9)', spacing: 0.2,
    });
    text(ctx, '只在对局关键手播报时出现 · 不改变棋局与信息量', 180, yy + 24, {
      size: 7.6, weight: 500, color: 'rgba(137,122,95,0.82)', spacing: 0.1,
    });
  }

  function drawSkins(ctx, intro) {
    const rows = skinRows(category);
    const titleChar = Array.from(String(titleInfo().name || '弈'))[0];
    const info = equippedSkinInfo();

    // 顶部：当前装备预览（棋盘 / 棋子 / 头像框 + 印章实拍）
    ctx.save();
    ctx.globalAlpha *= intro;
    panel(ctx, 14, CONTENT_Y, 332, 84, 13);
    drawMiniBoard(ctx, 22, CONTENT_Y + 5, 66, info.board, info.pieces);
    // 已装备三行 + 第四行「下一件外观」进度（v1.5-B 契约 §16.6：任意分类顶部都显示）
    text(ctx, '棋盘 · ' + info.board.name, 102, CONTENT_Y + 14, {
      size: 9.6, weight: 700, color: '#f2e2c0', align: 'left', spacing: 0.5, maxWidth: 162,
    });
    text(ctx, '棋子 · ' + info.pieces.name, 102, CONTENT_Y + 30, {
      size: 9.6, weight: 700, color: '#f2e2c0', align: 'left', spacing: 0.5, maxWidth: 162,
    });
    text(ctx, '头像框 · ' + info.frame.name, 102, CONTENT_Y + 46, {
      size: 9.6, weight: 700, color: '#f2e2c0', align: 'left', spacing: 0.5, maxWidth: 162,
    });
    const nextState = nextCosmeticInfo();
    if (nextState.available) {
      if (nextState.next) {
        const nx = nextState.next;
        text(ctx, '下一件外观 · ' + nx.name, 102, CONTENT_Y + 64, {
          size: 7.8, weight: 600, color: '#e8cf9e', align: 'left', spacing: 0.2, maxWidth: 168,
        });
        text(ctx, nx.have + '/' + nx.need, 330, CONTENT_Y + 64, {
          size: 7.4, weight: 600, color: 'rgba(217,164,65,0.95)', align: 'right', spacing: 0.4,
        });
        fillRR(ctx, 102, CONTENT_Y + 70, 228, 4, 2, 'rgba(0,0,0,0.5)');
        if (nx.ratio > 0.01) {
          const ng = ctx.createLinearGradient(102, 0, 330, 0);
          ng.addColorStop(0, '#8f2416');
          ng.addColorStop(0.6, '#c9782f');
          ng.addColorStop(1, '#e8bc70');
          fillRR(ctx, 102, CONTENT_Y + 70, Math.max(2, 228 * nx.ratio), 4, 2, ng);
        }
        text(ctx, '解锁条件 · ' + nx.conditionText, 102, CONTENT_Y + 79, {
          size: 6.4, weight: 500, color: 'rgba(150,132,102,0.82)', align: 'left', spacing: 0.1, maxWidth: 228,
        });
      } else {
        text(ctx, '外观全收集 · 所有皮肤与特效已入手', 102, CONTENT_Y + 64, {
          size: 8, weight: 600, color: '#e8cf9e', align: 'left', spacing: 0.2, maxWidth: 228,
        });
        goldRule(ctx, 102, CONTENT_Y + 71, 330, CONTENT_Y + 71, 0.35, 1);
      }
    }
    drawAvatarFrame(ctx, 300, CONTENT_Y + 34, 36, info.frame, { angle: -0.045 });
    drawSeal(ctx, 300, CONTENT_Y + 34, 36, titleChar, { angle: -0.045, charSize: 22 });
    ctx.restore();

    // 分类切换 + 当前分类网格
    drawCategorySwitch(ctx, intro);
    drawCategoryGrid(ctx, intro, category, rows, titleChar);

    // 底部：当前分类大样（棋盘 3 行 / 头像框 2 行，底部面板高度自适应）
    const gridRows = Math.ceil(rows.length / 3);
    const infoY = gridRows >= 3 ? 462 : 400;
    ctx.save();
    ctx.globalAlpha *= intro;
    if (category === 'board') drawBoardShowcase(ctx, infoY);
    else if (category === 'pieces') drawPiecesShowcase(ctx, infoY);
    else if (category === 'frame') drawFrameShowcase(ctx, infoY, titleChar);
    else drawEffectShowcase(ctx, infoY);
    text(ctx, '点按已解锁即装备 · 解锁条件全部可见 · 只展示不影响棋局', 180, GRID_FOOTER_Y, {
      size: 8, weight: 500, color: 'rgba(137,122,95,0.7)', spacing: 0.2,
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

  /** 收藏页分类切换（board / pieces / frame）；同时写入 app.collectionCategory 供快照/返回恢复。 */
  function setCategory(name) {
    const found = CATEGORIES.some((c) => c.id === name);
    if (!found) return false;
    category = name;
    app.collectionCategory = name;
    return true;
  }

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

  /** v1.9 背景音乐：程序化古风 BGM 开关（音效开关仍是总静音；音乐模块由 app.music 提供）。 */
  function toggleMusic() {
    const settings = app.settings;
    if (typeof settings.toggleMusic === 'function') settings.toggleMusic();
    const on = safe(() => settings.music !== false, true);
    if (app.music && typeof app.music.setEnabled === 'function') app.music.setEnabled(on);
    app.audio.play('click');
    say(on ? '背景音乐：已开启' : '背景音乐：已关闭');
  }

  /** v1.5-A 对局指引：首次进入新规则（如第 4 阶落子无悔）时弹一次说明卡。 */
  function toggleGuide() {
    const settings = app.settings;
    if (typeof settings.toggleGuide === 'function') settings.toggleGuide();
    app.audio.play('click');
    say(safe(() => settings.guide !== false, true) ? '对局指引：已开启' : '对局指引：已关闭（不再弹说明卡）');
  }

  /** v1.5-B 对局动效：关闭 = 减弱动态（战报不抖动、粒子减量、推演静态全显；只影响展示）。 */
  function toggleMotion() {
    const settings = app.settings;
    if (typeof settings.toggleMotion === 'function') settings.toggleMotion();
    app.audio.play('click');
    say(safe(() => settings.motion !== false, true)
      ? '对局动效：已开启'
      : '对局动效：已关闭（减弱动态 · 战报不抖动）');
  }

  /** v1.10 练习模式（契约 §26）：开启后无限悔棋/提示；练习局不计积分、等级与奖励。 */
  function togglePractice() {
    const settings = app.settings;
    if (typeof settings.togglePractice === 'function') settings.togglePractice();
    app.audio.play('click');
    say(safe(() => settings.practice === true, false)
      ? '练习模式：已开启（悔棋/提示不限次数 · 不计积分与奖励）'
      : '练习模式：已关闭（对局恢复计分）');
  }

  function goBack() {
    app.audio.play('click');
    if (typeof app.backToMenu === 'function') app.backToMenu();
    else if (typeof app.go === 'function') app.go('menu');
  }

  function skinCardRects() {
    const rows = skinRows(category);
    const out = [];
    for (let i = 0; i < rows.length; i += 1) {
      out.push({
        x: 14 + (i % 3) * (CARD_W + CARD_GAP),
        y: GRID_Y + Math.floor(i / 3) * (CARD_H + CARD_GAP),
        w: CARD_W,
        h: CARD_H,
        row: rows[i],
        type: category,
      });
    }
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
      if (hit(TOGGLE_MUSIC, x, y)) { press('toggle-music'); toggleMusic(); return; }
      if (hit(TOGGLE_GUIDE, x, y)) { press('toggle-guide'); toggleGuide(); return; }
      if (hit(TOGGLE_MOTION, x, y)) { press('toggle-motion'); toggleMotion(); return; }
      if (hit(TOGGLE_PRACTICE, x, y)) { press('toggle-practice'); togglePractice(); return; }
      if (hit(exportBtnRect(), x, y)) { press('export'); app.audio.play('click'); doExport(); return; }
      if (nativeBridge() && hit(UPLOAD_BTN, x, y)) { press('import'); app.audio.play('click'); doImport(); return; }
      if (uploadAvailable() && hit(UPLOAD_BTN, x, y)) { press('upload'); app.audio.play('click'); doUpload(); return; }
    } else if (tab === 'skins') {
      // 分类切换：棋盘 / 棋子 / 头像框
      for (let i = 0; i < CATEGORIES.length; i += 1) {
        if (!hit(categoryRect(i), x, y)) continue;
        press('cat-' + CATEGORIES[i].id);
        app.audio.play('click');
        setCategory(CATEGORIES[i].id);
        return;
      }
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
        app.audio.play('click');
        if (ok) {
          if (c.type === 'frame') say('已装备头像框「' + c.row.name + '」· 称号卡印章立即生效');
          else if (c.type === 'pieces') say('已装备「' + c.row.name + '」· 对局棋子立即生效');
          else if (c.type === 'effect') say('已装备特效「' + c.row.name + '」· 对局战报立即生效');
          else say('已装备「' + c.row.name + '」· 对局棋盘立即生效');
        } else say('装备失败：该外观尚未拥有');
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
      const wantedCat = app.collectionCategory;
      if (CATEGORIES.some((c) => c.id === wantedCat)) category = wantedCat;
      else if (app.collectionCategory == null) category = 'board';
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
      /** v1.8 APK 原生桥/导出包测试钩子（浏览器/无头环境 native=false，导出包正常）。 */
      hasNativeBridge() { return !!nativeBridge(); },
      exportPack() { return buildExportData(); },
      importPack(pack) {
        return typeof app.importPack === 'function' ? app.importPack(pack) : { ok: false, error: '无导入接口' };
      },
      dataButtons() {
        return { exportRect: exportBtnRect(), uploadAvailable: uploadAvailable(), native: !!nativeBridge() };
      },
      /** 收藏页分类（v1.4 快照/测试）：board / pieces / frame；顺带切到「收藏」页。 */
      setCategory(name) {
        const ok = setCategory(name);
        if (ok && tab !== 'skins') setTab('skins');
        return ok;
      },
      getCategory() { return category; },
      /** 收藏页当前分类的卡片布局（测试/快照用，不参与游戏逻辑）。 */
      cardRects() {
        return skinCardRects().map((c) => ({
          id: c.row.id, type: c.type, x: c.x, y: c.y, w: c.w, h: c.h,
          unlocked: !!c.row.unlocked, equipped: !!c.row.equipped,
          note: frameEquippedNote(c.type, !!c.row.equipped) || effectEquippedNote(c.type, !!c.row.equipped),
        }));
      },
      categoryRects() {
        return CATEGORIES.map((c, i) => Object.assign({ id: c.id, label: c.label }, categoryRect(i)));
      },
      /** v1.5-A/B 设置面板：5 个开关状态 + 每个开关的可点按 rect（qa 快照 / E2E 用）。 */
      settingsInfo() { return settingsInfo(); },
      /** v1.5-B 下一件外观进度（收藏页顶部进度条；快照/测试用）。 */
      nextInfo() {
        const st = nextCosmeticInfo();
        return {
          available: st.available,
          all: st.all,
          next: st.next ? Object.assign({}, st.next) : null,
        };
      },
      /** v1.5-B 当前装备特效（收藏页特效分类；只展示，不影响棋局）。 */
      effectInfo() {
        const info = equippedSkinInfo();
        return { equipped: info.effectId, name: info.effect.name, list: EFFECTS.map((d) => d.id) };
      },
      /** 快照工具通用读取（collection 无对局状态，返回当前页签/分类）。 */
      status() { return { scene: 'collection', tab, category }; },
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