import { Game } from 'game-forge';
import { createMenuScene } from './scenes/menu.js';
import { createLevelSelectScene } from './scenes/levels.js';
import { createPlayScene } from './scenes/play.js';
import { createCollectionScene } from './scenes/collection.js';
import { createProgress } from './game/progress.js';
import { createSettings } from './game/settings.js';
import { createChessAudio } from './game/audio.js';
import { createAiController } from './game/ai-controller.js';
import { getLevel } from './ai/index.js';
import { buildProfile } from './ai/persona.js';
import { learnFromLoss, mergeInsight, summary } from './ai/growth.js';
import { VIEW } from './config.js';

function todayKey(now = new Date()) {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return y + '-' + m + '-' + d;
}

/**
 * 应用总装：引擎、存档、音效、AI、场景与导航。
 * 场景只通过 game.app 访问应用级能力（契约 §4）。
 */
export async function createApp({
  canvas = null,
  assetsBase = '/forge/assets/dist/',
  loaders = null,
  headless = false,
  seed = 20241205,
  width = VIEW.width,
  height = VIEW.height,
  dpr = null,
  font = null,
} = {}) {
  const game = new Game({
    canvas,
    width,
    height,
    background: '#14100c',
    seed,
    dpr: dpr == null ? (headless ? 1 : null) : dpr,
    audio: !headless,
    font,
    saveNamespace: 'xiangqi',
  });

  const app = {
    view: { width, height },
    headless,
    game,
    progress: null,
    settings: null,
    audio: null,
    ai: null,
    match: null,
    collectionTab: null,
  };

  app.progress = createProgress(game);
  app.settings = createSettings(game);
  app.audio = createChessAudio(game);
  app.ai = createAiController(game);

  // 匿名本地设备 id：只用于「同一天同一棋士手风一致」的种子，不联网、不上传。
  let deviceId = game.save.get('device.id', null);
  if (!deviceId || typeof deviceId !== 'string') {
    deviceId = 'd' + Date.now().toString(36) + Math.floor(Math.random() * 1679616).toString(36);
    game.save.set('device.id', deviceId);
  }
  app.deviceId = deviceId;
  app.today = () => todayKey();

  // AI 棋士档案：把「本阶人格 × 今日手风 × 复盘记忆」合成给对局 / 棋士录 / 收藏使用。
  app.aiProfile = (levelId) => {
    const level = getLevel(levelId) || getLevel(1);
    if (!level) return null;
    let memory = null;
    try { memory = app.progress.aiMemory(level.id); } catch (err) { memory = null; }
    try {
      return buildProfile(level, {
        day: app.today(),
        deviceId: app.deviceId,
        memory,
        learningEnabled: app.settings.aiLearn,
      });
    } catch (err) {
      console.warn('[app] aiProfile failed', err);
      return null;
    }
  };

  // 局后复盘：玩家赢下「允许学习」的棋阶时，把本局赢法并入棋士记忆（纯本地、同步）。
  app.reviewLoss = ({ levelId, level, moves, finalPos, playerWon, memory } = {}) => {
    try {
      const lvl = level || getLevel(levelId);
      if (!lvl || !lvl.learn || !app.settings.aiLearn) return null;
      const insight = learnFromLoss({
        level: lvl,
        moves: Array.isArray(moves) ? moves : [],
        finalPos,
        playerWon: !!playerWon,
        now: Date.now(),
      });
      if (!insight) return null;
      const merged = mergeInsight(memory, insight, lvl);
      return { insight, memory: merged, summary: summary(merged) };
    } catch (err) {
      console.warn('[app] reviewLoss failed', err);
      return null;
    }
  };

  app.go = (name) => {
    if (headless) { game.setScene(name); return game; }
    return game.fadeTo(name, { duration: 0.16, inDuration: 0.2 });
  };
  app.startMatch = (levelId) => {
    if (!app.progress.isUnlocked(levelId)) return false;
    app.match = { levelId };
    app.go('play');
    return true;
  };
  app.rematch = () => (app.match ? app.startMatch(app.match.levelId) : false);
  app.backToLevels = () => app.go('levels');
  app.backToMenu = () => app.go('menu');
  app.openCollection = (tab = 'profile') => {
    app.collectionTab = tab;
    app.go('collection');
  };
  app.exitToLevels = () => {
    app.ai.cancel();
    app.backToLevels();
  };

  game.app = app;
  game.addScene('menu', (g) => createMenuScene(g));
  game.addScene('levels', (g) => createLevelSelectScene(g));
  game.addScene('play', (g) => createPlayScene(g));
  game.addScene('collection', (g) => createCollectionScene(g));
  game.setScene('menu');

  return { game, app };
}
