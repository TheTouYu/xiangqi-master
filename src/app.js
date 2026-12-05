import { Game } from 'game-forge';
import { createMenuScene } from './scenes/menu.js';
import { createLevelSelectScene } from './scenes/levels.js';
import { createPlayScene } from './scenes/play.js';
import { createCollectionScene } from './scenes/collection.js';
import { createProgress } from './game/progress.js';
import { createSettings } from './game/settings.js';
import { createChessAudio } from './game/audio.js';
import { createChessMusic } from './game/music.js';
import { createAiController } from './game/ai-controller.js';
import { getLevel, LEVELS } from './ai/index.js';
import { buildProfile } from './ai/persona.js';
import { buildGrowthView, summarizeGrowth } from './game/ai-growth-view.js';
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
    // v1.9（F-20261205-06）：程序化古风背景音乐（settings.music 开关；无浏览器环境自动 no-op）
    music: null,
    ai: null,
    match: null,
    collectionTab: null,
  };

  app.progress = createProgress(game);
  app.settings = createSettings(game);
  app.audio = createChessAudio(game);
  app.music = createChessMusic(game);
  app.music.setEnabled(app.settings.music !== false);
  app.music.setScene('menu');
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
  app.aiProfile = (levelId, options = {}) => {
    const level = getLevel(levelId) || getLevel(1);
    if (!level) return null;
    let memory = null;
    try { memory = app.progress.aiMemory(level.id); } catch (err) { memory = null; }
    const opts = options && typeof options === 'object' ? options : {};
    let segment = 1;
    try { segment = opts.segment != null ? Number(opts.segment) : app.progress.segment(level.id); } catch (err) { segment = 1; }
    try {
      return buildProfile(level, {
        day: app.today(),
        deviceId: app.deviceId,
        memory,
        learningEnabled: app.settings.aiLearn,
        segment,
      });
    } catch (err) {
      console.warn('[app] aiProfile failed', err);
      return null;
    }
  };

  // 棋士成长可视化视图（契约 §13）：只展示，不参与棋局判定、不改变 AI 参数。
  app.growthView = (levelId) => {
    try {
      const level = getLevel(levelId) || getLevel(1);
      if (!level) return null;
      let memory = null;
      try { memory = app.progress.aiMemory(level.id); } catch (err) { memory = null; }
      return buildGrowthView({
        levelId: level.id,
        day: app.today(),
        deviceId: app.deviceId,
        memory,
        learningEnabled: app.settings.aiLearn,
        record: {
          wins: app.progress.winCount(level.id),
          losses: app.progress.lossCount(level.id),
          cleared: app.progress.isCleared(level.id),
          bestMoves: app.progress.bestMoves(level.id),
        },
      });
    } catch (err) {
      console.warn('[app] growthView failed', err);
      return null;
    }
  };
  // 选关页顶部成长总览：把十阶棋士的成长聚合成一句「AI 会长大」的叙事。
  app.growthOverview = () => {
    try { return summarizeGrowth(LEVELS.map((lvl) => app.growthView(lvl.id))); }
    catch (err) { console.warn('[app] growthOverview failed', err); return null; }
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

  // 数据通道（v1.3）：把匿名本地对局快照上传到本机局域网服务器（POST /api/feedback）。
  // 只在页面由 tools/lan-server.mjs 提供服务时可用（同源）；开发服务器/离线时优雅失败、不重试。
  // 红线：只上传 progress.exportData() 的匿名统计（无个人信息、无身份标识），仅局域网。
  app.uploadFeedback = async () => {
    try {
      if (typeof fetch !== 'function') return { ok: false, error: '当前环境不支持 fetch' };
      const data = app.progress.exportData();
      const res = await fetch('/api/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      });
      if (!res.ok) return { ok: false, status: res.status, error: 'HTTP ' + res.status };
      let body = null;
      try { body = await res.json(); } catch (err) { body = null; }
      return { ok: true, count: body && body.count, exportedAt: data.exportedAt };
    } catch (err) {
      return { ok: false, error: String(err && err.message || err) };
    }
  };

  // v1.8 存档迁移 / 反馈包：浏览器与 APK 共用。
  // APK 没有局域网通道，玩家把「导出包」分享给开发者即可回收匿名对局数据；包里同时带完整存档用于换机迁移。
  app.nativeBridge = () => {
    if (typeof window === 'undefined') return null;
    const bridge = window.XiangqiNative;
    return bridge && typeof bridge === 'object' ? bridge : null;
  };

  app.buildExportPack = () => {
    const bridge = app.nativeBridge();
    let version = 'web';
    let runtime = 'browser';
    if (bridge) {
      runtime = 'android-apk';
      try {
        if (typeof bridge.getVersion === 'function') version = String(bridge.getVersion() || 'apk');
      } catch (err) { version = 'apk'; }
    }
    const feedback = app.progress.exportData();
    return {
      app: 'xiangqi-master',
      format: 'xiangqi-pack-v1',
      schemaVersion: Number(feedback && feedback.schemaVersion) || 3,
      exportedAt: new Date().toISOString(),
      build: { version, runtime },
      feedback,
      save: {
        progress: app.progress.exportSave(),
        settings: app.settings.exportState(),
      },
    };
  };

  // 导入存档包：只认本应用格式；旧版「对局数据」没有 save 字段，会明确报错而不是静默清档。
  app.importPack = (pack) => {
    try {
      if (!pack || typeof pack !== 'object' || Array.isArray(pack)) return { ok: false, error: '不是有效的存档文件' };
      if (pack.app !== 'xiangqi-master' || pack.format !== 'xiangqi-pack-v1') {
        return { ok: false, error: '不是弈境存档包（旧版对局数据不含存档）' };
      }
      const save = pack.save && typeof pack.save === 'object' ? pack.save : null;
      if (!save || !save.progress || typeof save.progress !== 'object') return { ok: false, error: '存档包缺少进度数据' };
      if (!app.progress.importSave(save.progress)) return { ok: false, error: '进度数据格式不正确' };
      if (save.settings && typeof save.settings === 'object' && typeof app.settings.importState === 'function') {
        app.settings.importState(save.settings);
        // v1.9：导入存档后同步背景音乐开关（旧存档无 music 字段时默认开启）
        if (app.music) app.music.setEnabled(app.settings.music !== false);
      }
      return { ok: true, importedAt: pack.exportedAt || null };
    } catch (err) {
      return { ok: false, error: String(err && err.message || err) };
    }
  };

  app.go = (name) => {
    // v1.9：背景音乐跟随场景调整音量（对局更安静；无浏览器环境 no-op）
    if (app.music) app.music.setScene(name);
    if (headless) { game.setScene(name); return game; }
    return game.fadeTo(name, { duration: 0.16, inDuration: 0.2 });
  };
  app.startMatch = (levelId, options = {}) => {
    if (!app.progress.isUnlocked(levelId)) return false;
    const opts = options && typeof options === 'object' ? options : {};
    // v1.7-B（契约 §18.3）：对局时间档；缺省用设置里的当前档（快棋/标准/长考）。
    const requested = opts.timeControl || (app.settings ? app.settings.timeControl : null);
    const timeControl = requested === 'fast' || requested === 'long' ? requested : 'standard';
    app.match = { levelId, timeControl };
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