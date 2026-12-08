// src/game/settings.js — 本地设置：音效 / 背景音乐 / AI 复盘成长 / 今日手风 / 对局指引 / 对局动效 / 时间档 / 练习模式。
// 默认全开：音效、背景音乐、AI 成长（L4 起生效）、今日手风、对局指引、对局动效；时间档默认标准；练习模式默认关闭。
// v6 增量（v1.10，契约 §26）：practice（练习模式：无限悔棋/提示，练习局不计积分与奖励，默认关闭）。
// v5 增量（v1.9）：music（程序化古风 BGM 开关）；下线 honor（悔棋之约已移除，旧档字段忽略）。
// 迁移链 v5→v4→v3→v2→v1 全部保留，老玩家设置不丢。
const KEY = 'settings.v6';
const LEGACY_V5 = 'settings.v5';
const LEGACY_V4 = 'settings.v4';
const LEGACY_V3 = 'settings.v3';
const LEGACY_V2 = 'settings.v2';
const LEGACY_V1 = 'settings.v1';
const LEGACY_KEYS = [LEGACY_V5, LEGACY_V4, LEGACY_V3, LEGACY_V2, LEGACY_V1];

function sanitize(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  return {
    sound: src.sound !== false,
    music: src.music !== false,
    aiLearn: src.aiLearn !== false,
    mood: src.mood !== false,
    guide: src.guide !== false,
    motion: src.motion !== false,
    // v1.7-B（契约 §18.2）：默认时间档（fast/standard/long），非法值回退标准档
    timeControl: src.timeControl === 'fast' || src.timeControl === 'long' ? src.timeControl : 'standard',
    // v1.10（契约 §26）：练习模式默认关闭；开启后悔棋/提示不限次数，练习局不计积分与奖励。
    practice: src.practice === true,
  };
}

export function createSettings(game) {
  const stored = game.save.get(KEY, null);
  let source = stored;
  // 旧键只在当前键缺失时读取（首次升级迁移），取第一个非空旧档。
  if (source == null) {
    for (const key of LEGACY_KEYS) {
      const value = game.save.get(key, null);
      if (value != null) { source = value; break; }
    }
  }
  const state = sanitize(source);
  if (stored == null) {
    game.save.set(KEY, state);
    try {
      for (const key of LEGACY_KEYS) {
        if (game.save.get(key, null) != null) game.save.delete(key);
      }
    } catch (err) { /* 旧键清理失败不影响使用 */ }
  }

  function flush() { game.save.set(KEY, state); }

  const api = {
    get sound() { return state.sound; },
    get muted() { return !state.sound; },
    /** v1.9：背景音乐开关（与音效总线分开：音效开关仍是总静音）。 */
    get music() { return state.music; },
    get aiLearn() { return state.aiLearn; },
    get mood() { return state.mood; },
    get guide() { return state.guide; },
    get motion() { return state.motion; },
    setSound(on) {
      state.sound = !!on;
      flush();
      if (game.audio) game.audio.setMuted(!state.sound);
    },
    toggleSound() { api.setSound(!state.sound); return state.sound; },
    setMusic(on) { state.music = !!on; flush(); return state.music; },
    toggleMusic() { api.setMusic(!state.music); return state.music; },
    setAiLearn(on) { state.aiLearn = !!on; flush(); return state.aiLearn; },
    toggleAiLearn() { api.setAiLearn(!state.aiLearn); return state.aiLearn; },
    setMood(on) { state.mood = !!on; flush(); return state.mood; },
    toggleMood() { api.setMood(!state.mood); return state.mood; },
    /** v1.5 对局指引：首次进入新规则（第 4 阶落子无悔）时弹一张说明卡。 */
    setGuide(on) { state.guide = !!on; flush(); return state.guide; },
    toggleGuide() { api.setGuide(!state.guide); return state.guide; },
    /** v1.5-B 对局动效：关闭 = 减弱动态效果（战报无抖动、粒子减量、推演直接静态全显）。 */
    setMotion(on) { state.motion = !!on; flush(); return state.motion; },
    toggleMotion() { api.setMotion(!state.motion); return state.motion; },
    /** v1.10（契约 §26）：练习模式——无限悔棋/提示，练习局不计任何积分与奖励；默认关闭。 */
    get practice() { return state.practice; },
    setPractice(on) { state.practice = !!on; flush(); return state.practice; },
    togglePractice() { api.setPractice(!state.practice); return state.practice; },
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
