import { LEVEL_UNLOCK_DEFAULT } from '../config.js';

const KEY = 'progress.v1';
const TOTAL = 10;

function sanitize(raw) {
  const out = { unlocked: LEVEL_UNLOCK_DEFAULT, wins: {}, losses: {}, bestMoves: {}, plays: 0 };
  if (!raw || typeof raw !== 'object') return out;
  const u = Math.floor(Number(raw.unlocked));
  if (Number.isFinite(u)) out.unlocked = Math.min(TOTAL, Math.max(1, u));
  for (const map of ['wins', 'losses', 'bestMoves']) {
    const src = raw[map];
    if (!src || typeof src !== 'object') continue;
    for (let id = 1; id <= TOTAL; id += 1) {
      const v = Math.floor(Number(src[id]));
      if (Number.isFinite(v) && v > 0) out[map][id] = v;
    }
  }
  out.plays = Math.max(0, Math.floor(Number(raw.plays) || 0));
  return out;
}

/** 进度与解锁：默认解锁 1..3；战胜 N 级后解锁 N+1，全部持久化在 game.save。 */
export function createProgress(game) {
  const state = sanitize(game.save.get(KEY, null));
  let dirty = false;

  function flush() {
    if (!dirty) return;
    game.save.set(KEY, state);
    dirty = false;
  }

  const api = {
    TOTAL,
    get unlocked() { return state.unlocked; },
    get maxUnlocked() { return state.unlocked; },
    get wins() { return state.wins; },
    get losses() { return state.losses; },
    get plays() { return state.plays; },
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
    recordWin(id) {
      state.wins[id] = (state.wins[id] || 0) + 1;
      state.plays += 1;
      let unlockedLevel = null;
      const next = id + 1;
      if (next <= TOTAL && next > state.unlocked) {
        state.unlocked = next;
        unlockedLevel = next;
      }
      dirty = true;
      flush();
      return { unlockNew: unlockedLevel != null, unlockedLevel };
    },
    recordLoss(id) {
      state.losses[id] = (state.losses[id] || 0) + 1;
      state.plays += 1;
      dirty = true;
      flush();
      return { unlockedLevel: null, unlockNew: false };
    },
    recordDraw(id) {
      state.plays += 1;
      dirty = true;
      flush();
      return { unlockedLevel: null, unlockNew: false };
    },
    recordBestMoves(id, moves) {
      if (!moves) return;
      const prev = state.bestMoves[id] || 0;
      if (!prev || moves < prev) { state.bestMoves[id] = moves; dirty = true; flush(); }
    },
    reset() {
      state.unlocked = LEVEL_UNLOCK_DEFAULT;
      state.wins = {};
      state.losses = {};
      state.bestMoves = {};
      state.plays = 0;
      dirty = true;
      flush();
    },
    flush,
  };
  return api;
}
