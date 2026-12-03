// src/game/settings.js — 本地设置：音效 / AI 复盘成长开关 / 今日手风显示。
// 默认：音效开、AI 成长开（L4 起生效，L1-L3 不学习）、今日手风显示开。全部可关，纯本地。
const KEY = 'settings.v2';
const LEGACY = 'settings.v1';

function sanitize(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  return {
    sound: src.sound !== false,
    aiLearn: src.aiLearn !== false,
    mood: src.mood !== false,
  };
}

export function createSettings(game) {
  const stored = game.save.get(KEY, null);
  const legacy = stored == null ? game.save.get(LEGACY, null) : null;
  const state = sanitize(stored == null ? legacy : stored);
  if (stored == null) game.save.set(KEY, state);

  function flush() { game.save.set(KEY, state); }

  const api = {
    get sound() { return state.sound; },
    get muted() { return !state.sound; },
    get aiLearn() { return state.aiLearn; },
    get mood() { return state.mood; },
    setSound(on) {
      state.sound = !!on;
      flush();
      if (game.audio) game.audio.setMuted(!state.sound);
    },
    toggleSound() { api.setSound(!state.sound); return state.sound; },
    setAiLearn(on) { state.aiLearn = !!on; flush(); return state.aiLearn; },
    toggleAiLearn() { api.setAiLearn(!state.aiLearn); return state.aiLearn; },
    setMood(on) { state.mood = !!on; flush(); return state.mood; },
    toggleMood() { api.setMood(!state.mood); return state.mood; },
    flush,
  };
  if (game.audio) game.audio.setMuted(!state.sound);
  return api;
}
