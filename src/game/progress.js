// src/game/progress.js — v2 存档：关卡进度 + 对局历史 + 成就 + 收藏 + 棋力评估 + AI 棋士记忆。
// 向后兼容 v1（progress.v1）：迁移后保留解锁/胜场/负场/最佳手数；新字段给默认值。
// 纯本地（game.save），不上传个人信息；所有解锁条件见 cosmetics.js，确定性可复现。
import { LEVEL_UNLOCK_DEFAULT } from '../config.js';
import {
  ACHIEVEMENTS, titleFor, evaluateAchievements, evaluateCosmetics, cosmeticDefs, cosmeticDef,
} from './cosmetics.js';
import {
  defaultPlayer, applyResult, playerLabel, recommendLevel, formText, opponentRating,
} from './player-model.js';

const KEY = 'progress.v2';
const LEGACY = 'progress.v1';
const TOTAL = 10;
const HISTORY_MAX = 100;
const SCHEMA = 2;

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

function sanitizeHistory(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const item of raw.slice(-HISTORY_MAX)) {
    if (!item || typeof item !== 'object') continue;
    const kind = item.k === 'win' || item.k === 'lose' || item.k === 'draw' ? item.k : null;
    if (!kind) continue;
    out.push({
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
    });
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
  const eq = plainObject(src.equipped);
  const boardDef = cosmeticDef(eq.board);
  const pieceDef = cosmeticDef(eq.pieces);
  return {
    owned: Array.from(owned),
    equipped: {
      board: boardDef && boardDef.type === 'board' && owned.has(eq.board) ? eq.board : 'board.wood',
      pieces: pieceDef && pieceDef.type === 'pieces' && owned.has(eq.pieces) ? eq.pieces : 'piece.ivory',
    },
  };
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
  };
}

function sanitize(raw) {
  const src = plainObject(raw);
  const stats = defaultStats();
  const s = plainObject(src.stats);
  for (const key of ['winStreak', 'maxWinStreak', 'noHintWins', 'noUndoWins', 'quickMateWins', 'totalUndo', 'totalHint', 'draws']) {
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
  return {
    schemaVersion: SCHEMA,
    unlocked: clampInt(src.unlocked, 1, TOTAL, LEVEL_UNLOCK_DEFAULT),
    wins: sanitizeCountMap(src.wins),
    losses: sanitizeCountMap(src.losses),
    bestMoves: sanitizeCountMap(src.bestMoves),
    plays: Math.max(0, int(src.plays, 0)),
    matchHistory: sanitizeHistory(src.matchHistory),
    achievements: sanitizeAchievements(src.achievements),
    cosmetics: sanitizeCosmetics(src.cosmetics),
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
  const state = sanitize(stored == null ? legacy : stored);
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
        form: formText(state.matchHistory.slice(-5).reverse().map((m) => m.k)),
      };
    },
    get stats() {
      return JSON.parse(JSON.stringify(state.stats));
    },
    get feedbackStats() { return { ...state.feedbackStats }; },
    get cosmetics() {
      return { owned: state.cosmetics.owned.slice(), equipped: { ...state.cosmetics.equipped } };
    },

    isUnlocked(id) { return id >= 1 && id <= state.unlocked; },
    winCount(id) { return state.wins[id] || 0; },
    lossCount(id) { return state.losses[id] || 0; },
    bestMoves(id) { return state.bestMoves[id] || 0; },
    isCleared(id) { return (state.wins[id] || 0) > 0; },
    clearedCount() {
      let n = 0;
      for (let id = 1; id <= TOTAL; id += 1) if (state.wins[id]) n += 1;
      return n;
    },

    /** 记录一局：返回本局触发的成就/称号晋升/外观解锁/棋力变化/每日首胜。 */
    recordMatch(record = {}) {
      const levelId = clampInt(record.levelId, 1, TOTAL, 1);
      const kind = record.kind === 'win' || record.kind === 'draw' ? record.kind : 'lose';
      const ts = Number(record.ts) || Date.now();
      const undo = Math.max(0, int(record.undo, 0));
      const hint = Math.max(0, int(record.hint, 0));
      const plies = Math.max(0, int(record.plies, 0));
      const seconds = Math.max(0, Number(record.seconds) || 0);
      const prevTitle = titleFor(api.clearedCount());
      const prevUnlocked = state.unlocked;

      if (kind === 'win') {
        state.wins[levelId] = (state.wins[levelId] || 0) + 1;
        const next = Math.min(TOTAL, levelId + 1);
        if (next > state.unlocked) state.unlocked = next;
        if (plies > 0) {
          const best = state.bestMoves[levelId];
          if (!best || plies < best) state.bestMoves[levelId] = plies;
        }
      } else if (kind === 'lose') {
        state.losses[levelId] = (state.losses[levelId] || 0) + 1;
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
      } else {
        st.winStreak = 0;
        if (kind === 'draw') st.draws = (st.draws || 0) + 1;
      }
      st.totalUndo = (st.totalUndo || 0) + undo;
      st.totalHint = (st.totalHint || 0) + hint;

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
      for (const c of newCosmetics) if (state.cosmetics.owned.indexOf(c.id) < 0) state.cosmetics.owned.push(c.id);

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
      state.matchHistory.push(entry);
      if (state.matchHistory.length > HISTORY_MAX) state.matchHistory.splice(0, state.matchHistory.length - HISTORY_MAX);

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
        entry,
      };
    },

    recordWin(id) {
      return api.recordMatch({ levelId: id, kind: 'win', reason: 'checkmate', plies: 0, seconds: 0 });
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
        equipped: type === 'board' ? equipped.board === d.id : equipped.pieces === d.id,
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
        state.cosmetics = sanitizeCosmetics(null);
      }
      dirty = true;
      flush();
      return { mode: mode === 'all' ? 'all' : 'progress', title: api.title };
    },
    flush,
  };

  // 首次载入 v1 旧档或旧字段时，立刻写回 v2
  if (stored == null) { dirty = true; flush(); }
  if (legacy != null) { try { game.save.delete(LEGACY); } catch (err) {} }

  return api;
}

export default createProgress;
