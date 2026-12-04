// src/game/settings.js — 本地设置：音效 / AI 复盘成长开关 / 今日手风显示 / 悔棋之约 / 对局指引。
// 默认：音效开、AI 成长开（L4 起生效，L1-L3 不学习）、今日手风显示开、悔棋之约开、对局指引开。
// 全部可关，纯本地。v3 增量：honor（悔棋之约：低阶悔棋化为重开）与 guide（首次规则说明卡）。
const KEY = 'settings.v3';
const LEGACY = 'settings.v2';
const LEGACY2 = 'settings.v1';

function sanitize(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  return {
    sound: src.sound !== false,
    aiLearn: src.aiLearn !== false,
    mood: src.mood !== false,
    honor: src.honor !== false,
    guide: src.guide !== false,
  };
}

export function createSettings(game) {
  const stored = game.save.get(KEY, null);
  const legacy = stored == null ? game.save.get(LEGACY, null) : null;
  const legacy2 = stored == null && legacy == null ? game.save.get(LEGACY2, null) : null;
  const state = sanitize(stored == null ? (legacy == null ? legacy2 : legacy) : stored);
  if (stored == null) {
    game.save.set(KEY, state);
    try {
      if (legacy != null) game.save.delete(LEGACY);
      if (legacy2 != null) game.save.delete(LEGACY2);
    } catch (err) { /* 旧键清理失败不影响使用 */ }
  }

  function flush() { game.save.set(KEY, state); }

  const api = {
    get sound() { return state.sound; },
    get muted() { return !state.sound; },
    get aiLearn() { return state.aiLearn; },
    get mood() { return state.mood; },
    get honor() { return state.honor; },
    get guide() { return state.guide; },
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
    /** v1.5 悔棋之约：开启时，达成「一子定乾坤」后 1-3 阶悔棋化为「重开本局」（需二次确认）。 */
    setHonor(on) { state.honor = !!on; flush(); return state.honor; },
    toggleHonor() { api.setHonor(!state.honor); return state.honor; },
    /** v1.5 对局指引：首次进入新规则（第 4 阶落子无悔）时弹一张说明卡。 */
    setGuide(on) { state.guide = !!on; flush(); return state.guide; },
    toggleGuide() { api.setGuide(!state.guide); return state.guide; },
    flush,
  };
  if (game.audio) game.audio.setMuted(!state.sound);
  return api;
}
