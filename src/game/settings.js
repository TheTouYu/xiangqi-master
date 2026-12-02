const KEY = 'settings.v1';

/** 玩家设置：音效开关（默认开）。 */
export function createSettings(game) {
  const raw = game.save.get(KEY, null) || {};
  const state = { sound: raw.sound !== false };
  const api = {
    get sound() { return state.sound; },
    get muted() { return !state.sound; },
    setSound(on) {
      state.sound = !!on;
      game.save.set(KEY, { sound: state.sound });
      if (game.audio) game.audio.setMuted(!state.sound);
    },
    toggleSound() { api.setSound(!state.sound); return state.sound; },
  };
  // 启动时同步一次 AudioBus 静音状态。
  if (game.audio) game.audio.setMuted(!state.sound);
  return api;
}
