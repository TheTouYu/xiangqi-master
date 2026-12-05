// src/game/settings.js — 本地设置：音效 / AI 复盘成长开关 / 今日手风显示 / 悔棋之约 / 对局指引 / 对局动效。
// 默认：音效开、AI 成长开（L4 起生效，L1-L3 不学习）、今日手风显示开、悔棋之约开、对局指引开、对局动效开。
// 全部可关，纯本地。v3 增量：honor（悔棋之约：低阶悔棋化为重开）、guide（首次规则说明卡）、
// motion（v1.5-B 对局动效：关闭 = 减弱动态效果：战报不抖动、粒子减量、推演静态展示）。
// v4 增量（v1.7-B）：timeControl（默认 5+3/15+5/30+10 中的标准档）；迁移链 v3→v2→v1 全部保留。
const KEY = 'settings.v4';
const LEGACY = 'settings.v3';
const LEGACY2 = 'settings.v2';
const LEGACY3 = 'settings.v1';

function sanitize(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  return {
    sound: src.sound !== false,
    aiLearn: src.aiLearn !== false,
    mood: src.mood !== false,
    honor: src.honor !== false,
    guide: src.guide !== false,
    motion: src.motion !== false,
    // v1.7-B（契约 §18.2）：默认时间档（fast/standard/long），非法值回退标准档
    timeControl: src.timeControl === 'fast' || src.timeControl === 'long' ? src.timeControl : 'standard',
  };
}

export function createSettings(game) {
  const stored = game.save.get(KEY, null);
  const legacy = stored == null ? game.save.get(LEGACY, null) : null;
  const legacy2 = stored == null && legacy == null ? game.save.get(LEGACY2, null) : null;
  const legacy3 = stored == null && legacy == null && legacy2 == null ? game.save.get(LEGACY3, null) : null;
  const state = sanitize(stored == null ? (legacy == null ? (legacy2 == null ? legacy3 : legacy2) : legacy) : stored);
  if (stored == null) {
    game.save.set(KEY, state);
    try {
      if (legacy != null) game.save.delete(LEGACY);
      if (legacy2 != null) game.save.delete(LEGACY2);
      if (legacy3 != null) game.save.delete(LEGACY3);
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
    get motion() { return state.motion; },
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
    /** v1.5-B 对局动效：关闭 = 减弱动态效果（战报无抖动、粒子减量、推演直接静态全显）。 */
    setMotion(on) { state.motion = !!on; flush(); return state.motion; },
    toggleMotion() { api.setMotion(!state.motion); return state.motion; },
    /** v1.7-B 时间档：快棋/标准/长考（非法值回退标准档）。 */
    get timeControl() { return state.timeControl; },
    setTimeControl(id) {
      state.timeControl = id === 'fast' || id === 'long' ? id : 'standard';
      flush();
      return state.timeControl;
    },
    /** v1.8 存档迁移：导出设置（纯 JSON）。 */
    exportState() { return Object.assign({}, state); },
    /** v1.8 存档迁移：导入设置（sanitize 后覆盖）；非法返回 false。 */
    importState(raw) {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
      Object.assign(state, sanitize(raw));
      flush();
      if (game.audio) game.audio.setMuted(!state.sound);
      return true;
    },
    flush,
  };
  if (game.audio) game.audio.setMuted(!state.sound);
  return api;
}