// src/game/progress.js — v3 存档：关卡进度 + 段位积分 + 对局历史 + 成就 + 收藏 + 棋力评估 + AI 棋士记忆。
// v3（契约 §19.1）：每阶 3 段（I/II/III，每段 100 分）+ 时间档倍率积分；失败扣进度不降段；
// 解锁下一阶 = 本阶 III 段打满（300）并在 III 段击败。旧档迁移：赢过即视为已通关（points=300）。
// 向后兼容 v2/v1（progress.v2 / progress.v1）：迁移后保留解锁/胜场/负场/最佳手数；新字段给默认值。
// 纯本地（game.save），不上传个人信息；所有解锁条件见 cosmetics.js，确定性可复现。
import { LEVEL_UNLOCK_DEFAULT } from '../config.js';
import {
  ACHIEVEMENTS, titleFor, evaluateAchievements, evaluateCosmetics, cosmeticDefs, cosmeticDef,
  nextCosmetic,
} from './cosmetics.js';
import {
  defaultPlayer, applyResult, playerLabel, recommendLevel, formText, opponentRating,
} from './player-model.js';

const KEY = 'progress.v3';
const LEGACY = 'progress.v2';
const LEGACY2 = 'progress.v1';
const TOTAL = 10;
const HISTORY_MAX = 100;
const SCHEMA = 3;
// v1.7-C（契约 §19.1）：每阶 3 段 × 100 分；时间档胜利倍率。
const POINT_SEG = 100;
const POINT_MAX = 300;
const TIME_POINT_MULT = { fast: 1.3, standard: 1.0, long: 0.75 };
const POINT_LOSS = 20;
// v1.5-A：逐手棋谱只随对局历史存最近若干局，控制 localStorage 体积（导出/复核够用）。
const MOVES_MAX = 200;
const MOVES_KEEP_GAMES = 20;

function int(v, fallback = 0) {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) ? n : fallback;
}

function clampInt(v, min, max, fallback = min) {
  const n = int(v, fallback);
  return Math.max(min, Math.min(max, n));
}

function plainObject(v) {
  return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
}

function dateKey(ts) {
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return y + '-' + m + '-' + day;
}

function dayDiff(later, earlier) {
  try {
    const a = new Date(later + 'T00:00:00');
    const b = new Date(earlier + 'T00:00:00');
    return Math.round((a.getTime() - b.getTime()) / 86400000);
  } catch (err) {
    return 999;
  }
}

function sanitizeCountMap(raw) {
  const out = {};
  const src = plainObject(raw);
  for (let id = 1; id <= TOTAL; id += 1) {
    const v = int(src[id], 0);
    if (v > 0) out[id] = v;
  }
  return out;
}

/** v1.5-A：逐手中文记谱（可选，无个人信息）。只保留字符串，单局最多 MOVES_MAX 手。 */
function sanitizeMoves(raw) {
  if (!Array.isArray(raw)) return null;
  const out = [];
  for (const value of raw) {
    if (typeof value !== 'string') continue;
    const text = value.trim().slice(0, 16);
    if (!text) continue;
    out.push(text);
    if (out.length >= MOVES_MAX) break;
  }
  return out.length ? out : null;
}

function sanitizeHistory(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const item of raw.slice(-HISTORY_MAX)) {
    if (!item || typeof item !== 'object') continue;
    const kind = item.k === 'win' || item.k === 'lose' || item.k === 'draw' ? item.k : null;
    if (!kind) continue;
    const entry = {
      t: int(item.t, 0),
      l: clampInt(item.l, 1, TOTAL, 1),
      k: kind,
      reason: typeof item.reason === 'string' ? item.reason.slice(0, 32) : '',
      p: Math.max(0, int(item.p, 0)),
      s: Math.max(0, int(item.s, 0)),
      u: Math.max(0, int(item.u, 0)),
      h: Math.max(0, int(item.h, 0)),
      fb: item.fb === 'tooHard' || item.fb === 'justRight' || item.fb === 'tooEasy' ? item.fb : null,
      rt: int(item.rt, 0),
    };
    const moves = sanitizeMoves(item.moves);
    if (moves) entry.moves = moves;
    // v1.7-B（契约 §18.3）：对局时间档（fast/standard/long），旧档缺省不写。
    if (item.tc === 'fast' || item.tc === 'standard' || item.tc === 'long') entry.tc = item.tc;
    out.push(entry);
  }
  return out;
}

function sanitizeAchievements(raw) {
  const out = {};
  const src = plainObject(raw);
  for (const id of Object.keys(src)) out[id] = int(src[id], 0) || 1;
  return out;
}

function sanitizeCosmetics(raw) {
  const src = plainObject(raw);
  const owned = new Set(Array.isArray(src.owned) ? src.owned.filter((id) => typeof id === 'string') : []);
  owned.add('board.wood');
  owned.add('piece.ivory');
  owned.add('frame.simple');
  owned.add('fx.flash');
  const eq = plainObject(src.equipped);
  const boardDef = cosmeticDef(eq.board);
  const pieceDef = cosmeticDef(eq.pieces);
  const frameDef = cosmeticDef(eq.frame);
  const effectDef = cosmeticDef(eq.effect);
  return {
    owned: Array.from(owned),
    equipped: {
      board: boardDef && boardDef.type === 'board' && owned.has(eq.board) ? eq.board : 'board.wood',
      pieces: pieceDef && pieceDef.type === 'pieces' && owned.has(eq.pieces) ? eq.pieces : 'piece.ivory',
      frame: frameDef && frameDef.type === 'frame' && owned.has(eq.frame) ? eq.frame : 'frame.simple',
      effect: effectDef && effectDef.type === 'effect' && owned.has(eq.effect) ? eq.effect : 'fx.flash',
    },
  };
}

function sanitizeStampMap(raw) {
  const out = {};
  const src = plainObject(raw);
  for (const id of Object.keys(src)) {
    const v = int(src[id], 0);
    if (v > 0) out[id] = v;
  }
  return out;
}

function sanitizeSeenMap(raw) {
  const out = {};
  const src = plainObject(raw);
  for (const id of Object.keys(src)) out[id] = Math.max(0, int(src[id], 0)) || 1;
  return out;
}

function sanitizeAiMemory(raw) {
  const out = {};
  const src = plainObject(raw);
  for (let id = 1; id <= TOTAL; id += 1) {
    const m = src[id];
    if (m && typeof m === 'object') out[id] = m;
  }
  return out;
}

function defaultStats() {
  return {
    winStreak: 0,
    maxWinStreak: 0,
    noHintWins: 0,
    noUndoWins: 0,
    quickMateWins: 0,
    clean5: false,
    totalUndo: 0,
    totalHint: 0,
    draws: 0,
    daily: { lastWinDay: '', streak: 0, totalFirstWins: 0 },
    restarts: 0,
    // v1.5-B（契约 §16.4）：战报/特效里程碑统计（外观解锁条件用；只展示，不影响棋局）
    capturesTotal: 0,
    matesTotal: 0,
    cleanWins: 0,
    checkComebackWins: 0,
  };
}

function sanitize(raw) {
  const src = plainObject(raw);
  const stats = defaultStats();
  const s = plainObject(src.stats);
  for (const key of ['winStreak', 'maxWinStreak', 'noHintWins', 'noUndoWins', 'quickMateWins', 'totalUndo', 'totalHint', 'draws', 'restarts', 'capturesTotal', 'matesTotal', 'cleanWins', 'checkComebackWins']) {
    stats[key] = Math.max(0, int(s[key], 0));
  }
  stats.clean5 = !!s.clean5;
  const dailyRaw = plainObject(s.daily);
  stats.daily = {
    lastWinDay: typeof dailyRaw.lastWinDay === 'string' ? dailyRaw.lastWinDay : '',
    streak: Math.max(0, int(dailyRaw.streak, 0)),
    totalFirstWins: Math.max(0, int(dailyRaw.totalFirstWins, 0)),
  };
  const playerRaw = plainObject(src.player);
  const player = defaultPlayer();
  player.rating = clampInt(playerRaw.rating, 400, 3000, 1200);
  player.rd = clampInt(playerRaw.rd, 60, 400, 350);
  player.games = Math.max(0, int(playerRaw.games, 0));
  player.delta = int(playerRaw.delta, 0);
  const feedback = { tooHard: 0, justRight: 0, tooEasy: 0 };
  const fbRaw = plainObject(src.feedbackStats);
  for (const key of Object.keys(feedback)) feedback[key] = Math.max(0, int(fbRaw[key], 0));

  const wins = sanitizeCountMap(src.wins);
  // v1.7-C 迁移：schema<3 的旧档「赢过即通关」（points=300）；schema>=3 严格按存档字段。
  const srcSchema = Math.max(0, int(src.schemaVersion, 0));
  const levelPoints = new Array(TOTAL + 1).fill(0);
  const levelCleared = {};
  const srcPoints = Array.isArray(src.levelPoints) ? src.levelPoints : null;
  const srcCleared = plainObject(src.levelCleared);
  for (let id = 1; id <= TOTAL; id += 1) {
    if (srcSchema >= 3 && srcPoints) levelPoints[id] = clampInt(srcPoints[id], 0, POINT_MAX, 0);
    else levelPoints[id] = wins[id] ? POINT_MAX : 0;
    if (srcSchema >= 3) { if (srcCleared[id]) levelCleared[id] = true; }
    else if (wins[id]) levelCleared[id] = true;
  }
  const achievements = sanitizeAchievements(src.achievements);
  const cosmetics = sanitizeCosmetics(src.cosmetics);
  const cosmeticAt = sanitizeStampMap(src.cosmeticAt);
  const masterAt = sanitizeStampMap(src.masterAt);
  // v1.1 旧档没有 seen：把当时已解锁的内容视为「已看过」，避免升级后整屏红点；
  // 之后新解锁的成就/外观/棋士画像才进入未读。
  const seen = { achievements: {}, cosmetics: {}, masters: {} };
  if (src.seen && typeof src.seen === 'object') {
    const sr = plainObject(src.seen);
    seen.achievements = sanitizeSeenMap(sr.achievements);
    seen.cosmetics = sanitizeSeenMap(sr.cosmetics);
    seen.masters = sanitizeSeenMap(sr.masters);
  } else {
    for (const id of Object.keys(achievements)) seen.achievements[id] = 1;
    for (const id of cosmetics.owned) seen.cosmetics[id] = 1;
    for (let id = 1; id <= TOTAL; id += 1) if (wins[id]) seen.masters['master.' + id] = 1;
  }
  // 默认外观不是「奖励」，永远不算未读
  seen.cosmetics['board.wood'] = seen.cosmetics['board.wood'] || 1;
  seen.cosmetics['piece.ivory'] = seen.cosmetics['piece.ivory'] || 1;
  seen.cosmetics['frame.simple'] = seen.cosmetics['frame.simple'] || 1;
  seen.cosmetics['fx.flash'] = seen.cosmetics['fx.flash'] || 1;
  return {
    schemaVersion: SCHEMA,
    unlocked: clampInt(src.unlocked, 1, TOTAL, LEVEL_UNLOCK_DEFAULT),
    wins,
    levelPoints,
    levelCleared,
    losses: sanitizeCountMap(src.losses),
    bestMoves: sanitizeCountMap(src.bestMoves),
    plays: Math.max(0, int(src.plays, 0)),
    matchHistory: sanitizeHistory(src.matchHistory),
    achievements,
    cosmeticAt,
    masterAt,
    seen,
    cosmetics,
    aiMemory: sanitizeAiMemory(src.aiMemory),
    player,
    stats,
    feedbackStats: feedback,
  };
}

/** 进度 / 存档 v2：关卡解锁、对局历史、成就、收藏、棋力评估与 AI 棋士记忆。 */
export function createProgress(game) {
  const stored = game.save.get(KEY, null);
  const legacy = stored == null ? game.save.get(LEGACY, null) : null;
  const legacy2 = stored == null && legacy == null ? game.save.get(LEGACY2, null) : null;
  const state = sanitize(stored == null ? (legacy == null ? legacy2 : legacy) : stored);
  let dirty = false;

  function flush() {
    if (!dirty) return;
    game.save.set(KEY, state);
    dirty = false;
  }

  function winsTotal() {
    let n = 0;
    for (const id of Object.keys(state.wins)) n += state.wins[id] || 0;
    return n;
  }

  function totalAiReviews() {
    let n = 0;
    for (const id of Object.keys(state.aiMemory)) {
      const m = state.aiMemory[id];
      if (m && typeof m.reviews === 'number') n += m.reviews;
    }
    return n;
  }

  function masterId(levelId) { return 'master.' + levelId; }

  function clearedMasterLevels() {
    const out = [];
    for (let id = 1; id <= TOTAL; id += 1) if (state.levelCleared[id]) out.push(id);
    return out;
  }
  // v1.7-C：棋士画像解锁条件是「首次击败该阶」= 赢过（不是通关），与 cleared 区分。
  function masterLevels() {
    const out = [];
    for (let id = 1; id <= TOTAL; id += 1) if (state.wins[id]) out.push(id);
    return out;
  }
  function segmentFromPoints(points) {
    const n = Math.max(0, Math.min(POINT_MAX, Math.floor(Number(points) || 0)));
    return Math.max(1, Math.min(3, Math.floor(n / POINT_SEG) + 1));
  }

  function firstWinAt(levelId) {
    for (const e of state.matchHistory) if (e.l === levelId && e.k === 'win') return e.t;
    return 0;
  }

  function unseenSnapshot() {
    const achievements = ACHIEVEMENTS
      .filter((a) => state.achievements[a.id] && !state.seen.achievements[a.id])
      .map((a) => ({ id: a.id, name: a.name, icon: a.icon, desc: a.desc, at: state.achievements[a.id] || 0 }));
    const cosmetics = state.cosmetics.owned
      .filter((id) => !state.seen.cosmetics[id])
      .map((id) => {
        const found = cosmeticDef(id);
        return {
          id,
          name: found ? found.def.name : id,
          type: found ? found.type : 'board',
          desc: found ? found.def.desc : '',
          at: state.cosmeticAt[id] || 0,
        };
      });
    const masters = masterLevels()
      .filter((levelId) => !state.seen.masters[masterId(levelId)])
      .map((levelId) => ({
        id: masterId(levelId),
        levelId,
        name: '第 ' + levelId + ' 阶棋士画像',
        at: state.masterAt[levelId] || firstWinAt(levelId) || 0,
      }));
    return {
      achievements,
      cosmetics,
      masters,
      total: achievements.length + cosmetics.length + masters.length,
    };
  }

  function buildSnapshot(extra) {
    return Object.assign({
      clearedCount: api.clearedCount(),
      winsTotal: winsTotal(),
      plays: state.plays,
      draws: state.stats.draws || 0,
      winsByLevel: state.wins,
      maxWinStreak: state.stats.maxWinStreak || 0,
      winStreak: state.stats.winStreak || 0,
      noHintWins: state.stats.noHintWins || 0,
      noUndoWins: state.stats.noUndoWins || 0,
      quickMateWins: state.stats.quickMateWins || 0,
      clean5: !!state.stats.clean5,
      aiReviews: totalAiReviews(),
      dailyStreak: (state.stats.daily && state.stats.daily.streak) || 0,
      dailyWins: (state.stats.daily && state.stats.daily.totalFirstWins) || 0,
      dailyFirstWin: false,
      achievements: { ...state.achievements },
      // v1.5-B：特效/外观里程碑条件（见 cosmetics.js conditionMet 的 stat 分支）
      capturesTotal: state.stats.capturesTotal || 0,
      matesTotal: state.stats.matesTotal || 0,
      cleanWins: state.stats.cleanWins || 0,
      checkComebackWins: state.stats.checkComebackWins || 0,
    }, extra || {});
  }

  function applyDaily(kind, day) {
    const d = state.stats.daily;
    if (kind !== 'win') return { firstWin: false, streak: d.streak || 0 };
    if (d.lastWinDay === day) return { firstWin: false, streak: d.streak || 0 };
    if (d.lastWinDay && dayDiff(day, d.lastWinDay) === 1) d.streak = (d.streak || 0) + 1;
    else d.streak = 1;
    d.lastWinDay = day;
    d.totalFirstWins = (d.totalFirstWins || 0) + 1;
    return { firstWin: true, streak: d.streak };
  }

  const api = {
    TOTAL,
    SCHEMA,
    get unlocked() { return state.unlocked; },
    get maxUnlocked() { return state.unlocked; },
    get wins() { return state.wins; },
    get losses() { return state.losses; },
    get plays() { return state.plays; },
    get title() { return titleFor(api.clearedCount()); },
    get matchHistory() { return state.matchHistory; },
    get player() {
      const p = state.player;
      return {
        rating: p.rating,
        rd: p.rd,
        games: p.games,
        delta: p.delta || 0,
        label: playerLabel(p.rating),
        recommendLevel: Math.min(
          state.unlocked,
          Math.max(recommendLevel(p.rating), Math.min(TOTAL, api.clearedCount() + 1))
        ),
        form: formText(state.matchHistory.filter((m) => m.reason !== 'restart').slice(-5).reverse().map((m) => m.k)),
      };
    },
    get stats() {
      return JSON.parse(JSON.stringify(state.stats));
    },
    get feedbackStats() { return { ...state.feedbackStats }; },
    get cosmetics() {
      return { owned: state.cosmetics.owned.slice(), equipped: { ...state.cosmetics.equipped } };
    },

    get unseen() { return unseenSnapshot(); },
    hasHonor() { return !!(state.achievements.clean5 || state.stats.clean5); },
    markSeen(type, id) {
      if (id == null) return unseenSnapshot().total;
      const key = String(id);
      if (type === 'achievement') state.seen.achievements[key] = Date.now();
      else if (type === 'cosmetic') state.seen.cosmetics[key] = Date.now();
      else if (type === 'master') state.seen.masters[/^\d+$/.test(key) ? masterId(Number(key)) : key] = Date.now();
      else return unseenSnapshot().total;
      dirty = true;
      flush();
      return unseenSnapshot().total;
    },
    markAllSeen() {
      for (const id of Object.keys(state.achievements)) state.seen.achievements[id] = Date.now();
      for (const id of state.cosmetics.owned) state.seen.cosmetics[id] = Date.now();
      for (const levelId of masterLevels()) state.seen.masters[masterId(levelId)] = Date.now();
      dirty = true;
      flush();
      return 0;
    },
    recentMatches(n = 8) {
      const count = Math.max(1, Math.min(50, Math.floor(Number(n) || 8)));
      return state.matchHistory.filter((e) => e.reason !== 'restart').slice(-count).reverse().map((e) => ({ ...e }));
    },
    /** 成长时间线：最近解锁（成就/外观/棋士画像）+ 最近对局，按时间倒序。 */
    timeline(limit = 10) {
      const max = Math.max(1, Math.min(30, Math.floor(Number(limit) || 10)));
      const items = [];
      for (const a of ACHIEVEMENTS) {
        if (state.achievements[a.id]) {
          items.push({ kind: 'achievement', id: a.id, name: a.name, desc: a.desc, icon: a.icon, at: state.achievements[a.id] || 0 });
        }
      }
      for (const id of state.cosmetics.owned) {
        const found = cosmeticDef(id);
        items.push({
          kind: 'cosmetic', id,
          name: found ? found.def.name : id,
          desc: found ? found.def.desc : '',
          type: found ? found.type : 'board',
          at: state.cosmeticAt[id] || 0,
        });
      }
      for (const levelId of masterLevels()) {
        items.push({
          kind: 'master', id: masterId(levelId), levelId,
          name: '第 ' + levelId + ' 阶棋士画像',
          desc: '首次击败解锁',
          at: state.masterAt[levelId] || firstWinAt(levelId) || 0,
        });
      }
      for (const m of state.matchHistory) {
        if (m.reason === 'restart') continue;
        const result = m.k === 'win' ? '胜' : m.k === 'lose' ? '负' : '和';
        items.push({
          kind: 'match', id: 'match-' + m.t, levelId: m.l, result: m.k, at: m.t,
          name: '第 ' + m.l + ' 阶 · ' + result,
          desc: m.p + ' 手' + (m.fb === 'tooHard' ? ' · 太难了' : m.fb === 'justRight' ? ' · 刚好' : m.fb === 'tooEasy' ? ' · 太简单' : ''),
          plies: m.p, feedback: m.fb, seconds: m.s,
        });
      }
      items.sort((a, b) => (b.at || 0) - (a.at || 0));
      return items.slice(0, max);
    },
    /** 本地导出（无个人信息），给玩家自己备份/给开发者做离线分析。 */
    exportData() {
      const unlockedAch = ACHIEVEMENTS
        .filter((a) => state.achievements[a.id])
        .map((a) => ({ id: a.id, name: a.name, at: state.achievements[a.id] || 0 }));
      return {
        app: 'xiangqi-master',
        schemaVersion: SCHEMA,
        exportedAt: new Date().toISOString(),
        title: api.title,
        player: api.player,
        stats: api.stats,
        feedbackStats: api.feedbackStats,
        plays: state.plays,
        clearedLevels: clearedMasterLevels(),
        wins: { ...state.wins },
        losses: { ...state.losses },
        bestMoves: { ...state.bestMoves },
        // v1.7-C：段位积分（10 阶，索引 0 为空位；旧工具/旧档读取可忽略）
        levelPoints: state.levelPoints.slice(),
        levelCleared: Object.assign({}, state.levelCleared),
        matchHistory: state.matchHistory.map((e) => ({ ...e })),
        achievements: unlockedAch,
        cosmetics: {
          owned: state.cosmetics.owned.slice(),
          equipped: { ...state.cosmetics.equipped },
          unlockedAt: { ...state.cosmeticAt },
        },
        aiMemory: api.aiMemoryMap(),
        configVersion: 2,
      };
    },
    /** v1.8 存档迁移：导出内部存档（纯 JSON，供 APK/浏览器导入）。 */
    exportSave() {
      return JSON.parse(JSON.stringify(sanitize(state)));
    },
    /** v1.8 存档迁移：导入外部存档（v1/v2/v3 均可，sanitize 后覆盖）；非法返回 false。 */
    importSave(raw) {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
      const next = sanitize(raw);
      for (const key of Object.keys(state)) delete state[key];
      Object.assign(state, next);
      dirty = true;
      flush();
      return true;
    },
    /** 悔棋/重开计数（v1.2 起「悔棋之约」重开也记录，供后续校准）。 */
    recordRestart(levelId) {
      state.stats.restarts = (state.stats.restarts || 0) + 1;
      const lv = clampInt(levelId, 1, TOTAL, 1);
      state.matchHistory.push({ t: Date.now(), l: lv, k: 'draw', reason: 'restart', p: 0, s: 0, u: 0, h: 0, fb: null, rt: 0 });
      if (state.matchHistory.length > HISTORY_MAX) state.matchHistory.splice(0, state.matchHistory.length - HISTORY_MAX);
      dirty = true;
      flush();
      return state.stats.restarts;
    },
    isUnlocked(id) { return id >= 1 && id <= state.unlocked; },
    winCount(id) { return state.wins[id] || 0; },
    lossCount(id) { return state.losses[id] || 0; },
    bestMoves(id) { return state.bestMoves[id] || 0; },
    isCleared(id) { return !!state.levelCleared[clampInt(id, 1, TOTAL, 1)]; },
    clearedCount() {
      let n = 0;
      for (let id = 1; id <= TOTAL; id += 1) if (state.levelCleared[id]) n += 1;
      return n;
    },
    /** v1.7-C（契约 §19.1）：本阶段位积分（0..300）。 */
    levelPoints(id) { return state.levelPoints[clampInt(id, 1, TOTAL, 1)] || 0; },
    /** 当前段位：1=I / 2=II / 3=III（points 300 仍为 III）。 */
    segment(id) { return segmentFromPoints(api.levelPoints(id)); },
    /** 选关页/结算展示用：{ points, segment, segPoints, cleared, nextAt, max }。 */
    segmentInfo(id) {
      const levelId = clampInt(id, 1, TOTAL, 1);
      const points = api.levelPoints(levelId);
      const segment = segmentFromPoints(points);
      return {
        points,
        segment,
        segPoints: points - (segment - 1) * POINT_SEG,
        cleared: !!state.levelCleared[levelId],
        nextAt: segment * POINT_SEG,
        max: POINT_MAX,
      };
    },
    levelPointsMap() {
      const out = {};
      for (let id = 1; id <= TOTAL; id += 1) out[id] = state.levelPoints[id] || 0;
      return out;
    },
    levelClearedMap() { return Object.assign({}, state.levelCleared); },

    /** 记录一局：返回本局触发的成就/称号晋升/外观解锁/棋力变化/每日首胜。 */
    recordMatch(record = {}) {
      const levelId = clampInt(record.levelId, 1, TOTAL, 1);
      const kind = record.kind === 'win' || record.kind === 'draw' ? record.kind : 'lose';
      const ts = Number(record.ts) || Date.now();
      const undo = Math.max(0, int(record.undo, 0));
      const hint = Math.max(0, int(record.hint, 0));
      const plies = Math.max(0, int(record.plies, 0));
      const seconds = Math.max(0, Number(record.seconds) || 0);
      const moves = sanitizeMoves(record.moves);
      // v1.5-B（契约 §16.4）：本局战报里程碑（仅用于外观解锁；缺省按 0/false）
      const captures = Math.max(0, int(record.captures, 0));
      const mateDelivered = !!record.mateDelivered;
      const checked = Math.max(0, int(record.checked, 0));
      const prevTitle = titleFor(api.clearedCount());
      const prevUnlocked = state.unlocked;
      const firstClear = kind === 'win' && !state.wins[levelId];
      // v1.7-C：段位积分（契约 §19.1）
      const tcId = record.timeControl === 'fast' || record.timeControl === 'long' ? record.timeControl : 'standard';
      const playerRatingBefore = state.player.rating;
      const pointsBefore = state.levelPoints[levelId] || 0;
      const segmentBefore = segmentFromPoints(pointsBefore);
      let pointsAfter = pointsBefore;
      let clearedNow = false;

      if (kind === 'win') {
        state.wins[levelId] = (state.wins[levelId] || 0) + 1;
        if (firstClear) state.masterAt[levelId] = ts;
        // 胜利得分 = 100 × 时间档倍率 × 对手强度系数（至少 1 分，溢出保留在 300 内）。
        const mult = TIME_POINT_MULT[tcId] || 1;
        const strengthFactor = Math.max(0.8, Math.min(1.2, 1 + (opponentRating(levelId) - playerRatingBefore) / 1000));
        const gain = Math.max(1, Math.round(POINT_SEG * mult * strengthFactor));
        pointsAfter = Math.min(POINT_MAX, pointsBefore + gain);
        state.levelPoints[levelId] = pointsAfter;
        // 解锁下一阶 = 本阶 III 段打满（300）且这一胜发生在 III 段。
        if (!state.levelCleared[levelId] && segmentBefore === 3 && pointsAfter >= POINT_MAX) {
          state.levelCleared[levelId] = true;
          clearedNow = true;
        }
        if (clearedNow) {
          const next = Math.min(TOTAL, levelId + 1);
          if (next > state.unlocked) state.unlocked = next;
        }
        if (plies > 0) {
          const best = state.bestMoves[levelId];
          if (!best || plies < best) state.bestMoves[levelId] = plies;
        }
      } else if (kind === 'lose') {
        state.losses[levelId] = (state.losses[levelId] || 0) + 1;
        // v1.7-C：失败扣 20 分进度，但不低于当前段起点（不降段）。
        const segStart = (segmentBefore - 1) * POINT_SEG;
        pointsAfter = Math.max(segStart, pointsBefore - POINT_LOSS);
        state.levelPoints[levelId] = pointsAfter;
      }
      state.plays += 1;

      const st = state.stats;
      if (kind === 'win') {
        st.winStreak = (st.winStreak || 0) + 1;
        if (st.winStreak > (st.maxWinStreak || 0)) st.maxWinStreak = st.winStreak;
        if (hint === 0) st.noHintWins = (st.noHintWins || 0) + 1;
        if (undo === 0) st.noUndoWins = (st.noUndoWins || 0) + 1;
        if (plies > 0 && plies <= 20) st.quickMateWins = (st.quickMateWins || 0) + 1;
        if (levelId === 5 && hint === 0 && undo === 0) st.clean5 = true;
        // v1.5-B：无提示且无悔棋的胜局（夜弈星河/特效里程碑条件）
        if (hint === 0 && undo === 0) st.cleanWins = (st.cleanWins || 0) + 1;
        // v1.5-B：将死/困毙对手（金印条件）
        if (mateDelivered) st.matesTotal = (st.matesTotal || 0) + 1;
        // v1.5-B：单局被将军 ≥10 次后反杀（涟漪条件）
        if (checked >= 10) st.checkComebackWins = (st.checkComebackWins || 0) + 1;
      } else {
        st.winStreak = 0;
        if (kind === 'draw') st.draws = (st.draws || 0) + 1;
      }
      st.totalUndo = (st.totalUndo || 0) + undo;
      st.totalHint = (st.totalHint || 0) + hint;
      // v1.5-B：累计吃子（墨溅条件；胜/负/和都累计）
      st.capturesTotal = (st.capturesTotal || 0) + captures;

      const day = typeof record.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(record.day) ? record.day : dateKey(ts);
      const daily = applyDaily(kind, day);

      const ratingRes = applyResult(state.player, {
        opponentRating: opponentRating(levelId),
        score: kind === 'win' ? 1 : kind === 'draw' ? 0.5 : 0,
      });
      state.player = ratingRes.player;

      const snap = buildSnapshot({ dailyFirstWin: daily.firstWin });
      const newAchievements = evaluateAchievements(snap);
      for (const a of newAchievements) state.achievements[a.id] = ts;
      snap.achievements = { ...state.achievements };
      const newCosmetics = evaluateCosmetics(snap, state.cosmetics.owned);
      for (const c of newCosmetics) {
        if (state.cosmetics.owned.indexOf(c.id) < 0) state.cosmetics.owned.push(c.id);
        if (!state.cosmeticAt[c.id]) state.cosmeticAt[c.id] = ts;
      }

      const titleAfter = titleFor(api.clearedCount());
      const titleUp = titleAfter.id !== prevTitle.id ? { from: prevTitle, to: titleAfter } : null;

      const entry = {
        t: ts,
        l: levelId,
        k: kind,
        reason: typeof record.reason === 'string' ? record.reason.slice(0, 32) : '',
        p: plies,
        s: Math.round(seconds),
        u: undo,
        h: hint,
        fb: null,
        rt: ratingRes.delta,
      };
      // v1.7-B（契约 §18.3）：记录对局时间档（fast/standard/long）。
      if (record.timeControl === 'fast' || record.timeControl === 'standard' || record.timeControl === 'long') entry.tc = record.timeControl;
      // v1.7-C：本局段位积分变化（和棋为 0）。
      entry.pts = pointsAfter - pointsBefore;
      if (moves) entry.moves = moves;
      state.matchHistory.push(entry);
      if (state.matchHistory.length > HISTORY_MAX) state.matchHistory.splice(0, state.matchHistory.length - HISTORY_MAX);
      // 只保留最近 MOVES_KEEP_GAMES 局的逐手棋谱，旧局删除 moves 字段（其它统计不受影响）。
      for (let i = 0; i < state.matchHistory.length - MOVES_KEEP_GAMES; i += 1) {
        const old = state.matchHistory[i];
        if (old && old.moves) delete old.moves;
      }

      dirty = true;
      flush();
      return {
        levelId,
        kind,
        unlockNew: state.unlocked > prevUnlocked,
        unlockedLevel: state.unlocked > prevUnlocked ? state.unlocked : null,
        achievements: newAchievements,
        cosmetics: newCosmetics,
        titleUp,
        title: titleAfter,
        ratingDelta: ratingRes.delta,
        player: api.player,
        dailyFirstWin: daily.firstWin,
        firstClear,
        masters: firstClear ? [{ id: masterId(levelId), levelId, at: ts }] : [],
        // v1.7-C：结算展示用段位积分变化
        points: {
          before: pointsBefore,
          after: pointsAfter,
          gained: pointsAfter - pointsBefore,
          segmentBefore,
          segmentAfter: segmentFromPoints(pointsAfter),
          cleared: !!state.levelCleared[levelId],
          clearedNow,
          nextAt: segmentFromPoints(pointsAfter) * POINT_SEG,
          max: POINT_MAX,
        },
        levelCleared: !!state.levelCleared[levelId],
        entry,
      };
    },

    /** 测试/造档便捷：直接记为「通关该阶」（III 段打满 300 + cleared + 解锁下一阶）。 */
    recordWin(id) {
      const lv = clampInt(id, 1, TOTAL, 1);
      const res = api.recordMatch({ levelId: lv, kind: 'win', reason: 'checkmate', plies: 0, seconds: 0, timeControl: 'fast' });
      state.levelPoints[lv] = POINT_MAX;
      state.levelCleared[lv] = true;
      if (lv + 1 <= TOTAL && lv + 1 > state.unlocked) state.unlocked = lv + 1;
      // 强制通关发生在 recordMatch 的解锁评估之后：这里补一次成就/外观评估，保证「通关 N 阶」条件即时生效。
      const ts = Date.now();
      const snap = buildSnapshot();
      for (const a of evaluateAchievements(snap)) {
        if (!state.achievements[a.id]) state.achievements[a.id] = ts;
      }
      snap.achievements = { ...state.achievements };
      for (const c of evaluateCosmetics(snap, state.cosmetics.owned)) {
        if (state.cosmetics.owned.indexOf(c.id) < 0) state.cosmetics.owned.push(c.id);
        if (!state.cosmeticAt[c.id]) state.cosmeticAt[c.id] = ts;
      }
      dirty = true;
      flush();
      return res;
    },
    recordLoss(id) {
      return api.recordMatch({ levelId: id, kind: 'lose', reason: 'checkmate', plies: 0, seconds: 0 });
    },
    recordDraw(id) {
      return api.recordMatch({ levelId: id, kind: 'draw', reason: 'repetition', plies: 0, seconds: 0 });
    },
    recordBestMoves(id, moves) {
      if (!moves || moves <= 0) return;
      const prev = state.bestMoves[id] || 0;
      if (!prev || moves < prev) { state.bestMoves[id] = moves; dirty = true; flush(); }
    },

    /** 结算难度反馈：只进本地历史与统计，供后续校准工具汇总。 */
    recordFeedback(kind) {
      const key = kind === 'tooHard' || kind === 'justRight' || kind === 'tooEasy' ? kind : null;
      if (!key) return null;
      state.feedbackStats[key] = (state.feedbackStats[key] || 0) + 1;
      for (let i = state.matchHistory.length - 1; i >= 0; i -= 1) {
        if (!state.matchHistory[i].fb) { state.matchHistory[i].fb = key; break; }
      }
      dirty = true;
      flush();
      return { ...state.feedbackStats };
    },

    // ---- 收藏 ----
    cosmeticList(type) {
      const defs = cosmeticDefs(type);
      const equipped = state.cosmetics.equipped;
      return defs.map((d) => ({
        id: d.id,
        name: d.name,
        desc: d.desc,
        conditionText: d.conditionText,
        unlocked: state.cosmetics.owned.indexOf(d.id) >= 0,
        equipped: equipped[type] === d.id,
      }));
    },
    equipCosmetic(id) {
      const found = cosmeticDef(id);
      if (!found || !state.cosmetics.owned.includes(id)) return false;
      state.cosmetics.equipped[found.type] = id;
      dirty = true;
      flush();
      return true;
    },
    isCosmeticOwned(id) { return state.cosmetics.owned.indexOf(id) >= 0; },
    /** v1.5-B：下一件未拥有外观 + 达标进度（收藏页/结算「下一件外观」进度条）；全收集返回 null。 */
    nextCosmetic() {
      return nextCosmetic(buildSnapshot(), state.cosmetics.owned);
    },
    /** v1.5-B：当前已达标但尚未发放的外观件数（单局最多 1 件，其余留待后续对局）。只展示用。 */
    cosmeticBacklog() {
      return evaluateCosmetics(buildSnapshot(), state.cosmetics.owned, { max: 99 }).length;
    },

    // ---- 成就 ----
    achievementState() { return api.achievementList(); },
    hasAchievement(id) { return !!state.achievements[id]; },
    achievementList() {
      return ACHIEVEMENTS.map((a) => ({
        id: a.id,
        name: a.name,
        desc: a.desc,
        icon: a.icon,
        unlocked: !!state.achievements[a.id],
        at: state.achievements[a.id] || null,
      }));
    },

    // ---- AI 棋士记忆（形状由 src/ai/growth.js 定义，这里只做持久化） ----
    aiMemory(levelId) {
      const m = state.aiMemory[clampInt(levelId, 1, TOTAL, 1)];
      return m ? JSON.parse(JSON.stringify(m)) : null;
    },
    setAiMemory(levelId, memory) {
      const id = clampInt(levelId, 1, TOTAL, 1);
      if (memory && typeof memory === 'object') state.aiMemory[id] = memory;
      else delete state.aiMemory[id];
      dirty = true;
      flush();
      return api.aiMemory(id);
    },
    totalAiReviews() { return totalAiReviews(); },
    aiMemoryMap() { return JSON.parse(JSON.stringify(state.aiMemory)); },

    /** mode='progress' 只清对局进度（保留收藏/成就）；mode='all' 全部清空。 */
    reset(mode = 'progress') {
      state.unlocked = LEVEL_UNLOCK_DEFAULT;
      state.wins = {};
      state.levelPoints = new Array(TOTAL + 1).fill(0);
      state.levelCleared = {};
      state.losses = {};
      state.bestMoves = {};
      state.plays = 0;
      state.matchHistory = [];
      state.aiMemory = {};
      state.player = defaultPlayer();
      state.stats = defaultStats();
      state.feedbackStats = { tooHard: 0, justRight: 0, tooEasy: 0 };
      if (mode === 'all') {
        state.achievements = {};
        state.cosmeticAt = {};
        state.masterAt = {};
        state.seen = { achievements: {}, cosmetics: { 'board.wood': 1, 'piece.ivory': 1, 'frame.simple': 1, 'fx.flash': 1 }, masters: {} };
        state.cosmetics = sanitizeCosmetics(null);
      }
      dirty = true;
      flush();
      return { mode: mode === 'all' ? 'all' : 'progress', title: api.title };
    },
    flush,
  };

  // 首次载入旧档（v2/v1）时，立刻写回 v3 并清理旧键。
  if (stored == null) { dirty = true; flush(); }
  if (legacy != null) { try { game.save.delete(LEGACY); } catch (err) {} }
  if (legacy2 != null) { try { game.save.delete(LEGACY2); } catch (err) {} }

  return api;
}

export default createProgress;