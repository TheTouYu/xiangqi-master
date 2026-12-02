import { Game } from 'game-forge';
import { createMenuScene } from './scenes/menu.js';
import { createLevelSelectScene } from './scenes/levels.js';
import { createPlayScene } from './scenes/play.js';
import { createProgress } from './game/progress.js';
import { createSettings } from './game/settings.js';
import { createChessAudio } from './game/audio.js';
import { createAiController } from './game/ai-controller.js';
import { VIEW } from './config.js';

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
  };

  app.progress = createProgress(game);
  app.settings = createSettings(game);
  app.audio = createChessAudio(game);
  app.ai = createAiController(game);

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
  app.exitToLevels = () => {
    app.ai.cancel();
    app.backToLevels();
  };

  game.app = app;
  game.addScene('menu', (g) => createMenuScene(g));
  game.addScene('levels', (g) => createLevelSelectScene(g));
  game.addScene('play', (g) => createPlayScene(g));
  game.setScene('menu');

  return { game, app };
}
