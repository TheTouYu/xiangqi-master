#!/usr/bin/env node
// 无头 WYSIWYG 截图套件：boot 真实 src/app.js（@napi-rs/canvas），
// 只用 play.debug 公开钩子摆局面，输出 shots/NN-name.png + contact.png + meta.json。
//
//   node tools/snapshot.mjs [--scenario all|menu,levels,...] [--dpr 2]
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createHeadlessApp, parseArgs, nowIso, gitShortHash } from './lib/common.mjs';

const VERSION = 1;
const ROOT = resolve(process.cwd());
const SHOT_DIR = resolve(process.env.SHOT_DIR || join(ROOT, 'shots'));
const INITIAL_FEN = 'rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w - - 0 1';
const CHECK_FEN = '4k4/9/9/9/9/4R4/9/9/9/4K4 b - - 0 1';
const MATE_FEN = '4k4/3RR4/5R3/9/9/9/9/9/9/4K4 b - - 0 1';

/** v1.4 军师点拨确定性样例（与 src/ai/coach.js 的 Lesson 形状一致）。 */
const COACH_LESSON = {
  from: 88, to: 69, notation: '马二进三', verdict: '出子争先，马活车通',
  tags: ['先手', '活子'],
  reasons: [
    { icon: '攻', text: '马落要道，随时策应中炮' },
    { icon: '变', text: '黑若马8进7，车九平八抢先' },
    { icon: '理', text: '开局先出大子，速度就是先手' },
  ],
  line: [{ side: 'black', notation: '马8进7' }, { side: 'red', notation: '车九平八' }],
  tip: '开局：马要活、车要通、炮占中',
  phase: 'opening', mate: null, score: 46,
};

function frames(game, n = 6) {
  for (let i = 0; i < n; i += 1) { game.step(1 / 60); game.render(); }
}

function freshPlay(app, game) {
  app.match = { levelId: 3 };
  game.setScene('play');
  frames(game, 2);
  const scene = game.scene;
  if (scene.debug) {
    scene.debug.setAutoAi(false);
    scene.debug.setAnimating(false);
  }
  return scene;
}

/** 造一个「有故事」的中段玩家存档：通关 7 阶、棋士复盘记忆、若干成就/皮肤，用于棋缘页截图。 */
function seedCollection(app) {
  app.progress.reset('all');
  const days = ['2026-11-30', '2026-12-01', '2026-12-02'];
  const levels = [1, 2, 3, 4, 5, 6, 7];
  levels.forEach((id, i) => {
    app.progress.recordMatch({
      levelId: id,
      kind: 'win',
      reason: 'checkmate',
      plies: 30 + i * 3,
      seconds: 80 + i * 12,
      undo: 0,
      hint: i % 4 === 0 ? 1 : 0,
      day: days[i % days.length],
    });
  });
  app.progress.recordMatch({ levelId: 8, kind: 'lose', reason: 'checkmate', plies: 52, seconds: 180, undo: 1, hint: 2, day: '2026-12-03' });
  app.progress.recordMatch({ levelId: 7, kind: 'win', reason: 'checkmate', plies: 40, seconds: 120, undo: 0, hint: 1, day: '2026-12-03' });
  app.progress.setAiMemory(8, {
    reviews: 3,
    lines: [{ key: 'line-1', opening: [{ from: 70, to: 67 }], motif: { key: 'mabao', label: '马后炮' }, ts: 1 }],
    badMoves: [],
    motif: { key: 'mabao', label: '马后炮' },
    lastActive: 1,
  });
  app.progress.setAiMemory(7, { reviews: 1, lines: [], badMoves: [], motif: { key: 'shuangche', label: '双车错' }, lastActive: 1 });
  try {
    app.progress.equipCosmetic('board.ink');
    app.progress.equipCosmetic('piece.jade');
  } catch (err) { /* 未解锁时保持默认 */ }
  app.collectionTab = 'profile';
  return app.progress;
}

/** v1.3 成长可视化：造一个「棋士在长大」的选关存档（通关到 6 阶 + 两位棋士复盘记忆）。 */
function seedGrowth(app, game) {
  app.progress.reset('all');
  for (const id of [1, 2, 3, 4, 5]) app.progress.recordWin(id); // 解锁到第 6 阶
  app.progress.setAiMemory(5, {
    reviews: 4,
    lines: [
      { key: 'line-a', opening: [{ from: 70, to: 67 }, { from: 19, to: 22 }], motif: { key: 'mahoupao', label: '马后炮' }, ply: 46, ts: 1, lastMove: null },
      { key: 'line-b', opening: [{ from: 88, to: 69 }], motif: { key: 'shuangchecuo', label: '双车错' }, ply: 40, ts: 2, lastMove: null },
    ],
    badMoves: [{ key: 'k1', from: 1, to: 20 }],
    motif: { key: 'mahoupao', label: '马后炮' },
    lastActive: 1,
    lastReviewAt: 1,
  });
  app.progress.setAiMemory(6, {
    reviews: 2,
    lines: [{ key: 'line-c', opening: [{ from: 70, to: 67 }], motif: { key: 'mengong', label: '闷宫' }, ply: 44, ts: 3, lastMove: null }],
    badMoves: [],
    motif: { key: 'mengong', label: '闷宫' },
    lastActive: 2,
    lastReviewAt: 2,
  });
  // 固定设备/日期 → 今日手风在截图里确定可复现
  app.deviceId = 'shot-device';
  app.today = () => '2026-12-03';
}

/** v1.4 外观：造一个「全外观已解锁」的存档，用于皮肤实拍/收藏页截图。 */
function seedAllCosmetics(app) {
  app.progress.reset('all');
  // 通关 10 阶 + 累计胜 22 局 + 每日首胜连 3 天 + 五连胜（解锁全部新外观/头像框）
  const days = ['2026-12-01', '2026-12-02', '2026-12-03'];
  for (let id = 1; id <= 10; id += 1) {
    app.progress.recordMatch({ levelId: id, kind: 'win', reason: 'checkmate', plies: 30 + id, seconds: 90, undo: 0, hint: 0, day: days[id % 3] });
  }
  for (let i = 0; i < 12; i += 1) {
    app.progress.recordMatch({ levelId: 3, kind: 'win', reason: 'checkmate', plies: 28, seconds: 80, undo: 0, hint: 0, day: days[i % 3] });
  }
  app.deviceId = 'shot-device';
  app.today = () => '2026-12-03';
}

/** 在真实对局里摆一段中局，用于「皮肤可读性」实拍。 */
function playMidgame(app, game, levelId = 6) {
  const scene = freshPlay(app, game);
  scene.debug.setLevel(levelId);
  scene.debug.loadFen(INITIAL_FEN);
  const seq = [
    [70, 67], [7, 24], [88, 69], [8, 7],
    [89, 88], [33, 42], [88, 34], [19, 37],
    [58, 49], [3, 13],
  ];
  for (const [from, to] of seq) {
    if (!scene.debug.playUserMove(from, to)) console.warn('skin midgame move rejected', from, to);
  }
  scene.debug.setCaptured([-7, -7, -4], [7, 6]);
  frames(game, 14);
  return scene;
}

const SCENARIOS = [
  {
    name: 'menu', title: '主菜单',
    setup(app, game) {
      app.progress.reset('all');
      app.progress.recordWin(1);
      app.progress.recordWin(2);
      game.setScene('menu');
      frames(game, 8);
    },
  },
  {
    name: 'levels', title: '选关 · 十阶棋力（含棋士成长状态）',
    setup(app, game) {
      seedGrowth(app);
      game.setScene('levels');
      frames(game, 10);
    },
  },
  {
    name: 'levels-growth', title: '选关 · 棋士成长详情（第 6 阶）',
    setup(app, game) {
      seedGrowth(app);
      game.setScene('levels');
      frames(game, 10);
      if (game.scene.debug && typeof game.scene.debug.openGrowth === 'function') {
        game.scene.debug.openGrowth(6);
      }
      frames(game, 16);
    },
  },
  {
    name: 'game-start', title: '对局 · 开局四步',
    setup(app, game) {
      const scene = freshPlay(app, game);
      scene.debug.setLevel(3);
      scene.debug.loadFen(INITIAL_FEN);
      scene.debug.playUserMove(70, 67);  // 炮二平五（红炮在红二路）
      scene.debug.playUserMove(7, 24);   // 马8进7
      scene.debug.playUserMove(88, 69);  // 马二进三
      scene.debug.playUserMove(8, 7);    // 车9平8
      frames(game, 10);
    },
  },
  {
    name: 'game-check', title: '对局 · 将军提示',
    setup(app, game) {
      const scene = freshPlay(app, game);
      scene.debug.setLevel(6);
      scene.debug.loadFen(CHECK_FEN);
      scene.debug.setThinking(false);
      frames(game, 10);
    },
  },
  {
    name: 'ai-thinking', title: '对局 · AI 思考中',
    setup(app, game) {
      const scene = freshPlay(app, game);
      scene.debug.setLevel(7);
      scene.debug.loadFen(INITIAL_FEN);
      scene.debug.playUserMove(70, 67); // 炮二平五
      scene.debug.setThinking(true);
      frames(game, 10);
    },
  },
  {
    name: 'hint', title: '对局 · 提示妙手',
    setup(app, game) {
      const scene = freshPlay(app, game);
      scene.debug.setLevel(5);
      scene.debug.loadFen(INITIAL_FEN);
      scene.debug.playUserMove(70, 67); // 炮二平五
      scene.debug.playUserMove(7, 24);  // 马8进7
      scene.debug.setHint(88, 69);      // 马二进三
      frames(game, 10);
    },
  },
  {
    name: 'result-win', title: '结算 · 落印加冕',
    setup(app, game) {
      app.progress.reset('all');
      const scene = freshPlay(app, game);
      scene.debug.setLevel(5);
      scene.debug.loadFen(MATE_FEN);
      scene.debug.finish('win', true);
      scene.debug.setAutoRewards(false);
      frames(game, 100);
    },
  },
  {
    name: 'result-rewards', title: '结算 · 本局收获（可一键装备）',
    setup(app, game) {
      app.progress.reset('all');
      const scene = freshPlay(app, game);
      scene.debug.setLevel(3);
      scene.debug.loadFen(MATE_FEN);
      scene.debug.finish('win', true);
      scene.debug.setAutoRewards(false);
      frames(game, 100);
      scene.debug.openRewards();
      frames(game, 26);
    },
  },
  {
    name: 'result-rewards-equip', title: '收获 · 已装备新皮肤预览',
    setup(app, game) {
      app.progress.reset('all');
      const scene = freshPlay(app, game);
      scene.debug.setLevel(5);
      scene.debug.loadFen(MATE_FEN);
      scene.debug.finish('win', true);
      scene.debug.setAutoRewards(false);
      frames(game, 100);
      scene.debug.openRewards();
      const info = scene.debug.rewardInfo();
      const cos = info.items.find((it) => it.type === 'cosmetic');
      if (cos) scene.debug.equipReward(cos.id);
      frames(game, 26);
    },
  },
  {
    name: 'result-lose', title: '结算 · 惜败与复盘',
    setup(app, game) {
      const scene = freshPlay(app, game);
      scene.debug.setLevel(8);
      scene.debug.loadFen(INITIAL_FEN);
      scene.debug.finish('lose');
      scene.debug.setAutoRewards(false);
      frames(game, 100);
    },
  },
  {
    name: 'result-seal', title: '结算 · 落印瞬间',
    setup(app, game) {
      app.progress.reset('all');
      const scene = freshPlay(app, game);
      scene.debug.setLevel(5);
      scene.debug.loadFen(MATE_FEN);
      scene.debug.finish('win', true);
      scene.debug.setAutoRewards(false);
      frames(game, 16);
    },
  },
  {
    name: 'collection-profile', title: '棋缘 · 棋力档案',
    setup(app, game) {
      seedCollection(app);
      app.collectionTab = 'profile';
      app.go('collection');
      frames(game, 14);
    },
  },
  {
    name: 'collection-skins', title: '棋缘 · 收藏与皮肤',
    setup(app, game) {
      seedCollection(app);
      app.collectionTab = 'skins';
      app.go('collection');
      frames(game, 14);
    },
  },
  {
    name: 'collection-grove', title: '棋缘 · AI 棋士录',
    setup(app, game) {
      seedCollection(app);
      app.collectionTab = 'grove';
      app.go('collection');
      frames(game, 14);
    },
  },
  {
    name: 'collection-honor', title: '棋缘 · 荣誉成就墙',
    setup(app, game) {
      seedCollection(app);
      app.collectionTab = 'honor';
      app.go('collection');
      frames(game, 14);
    },
  },
  {
    name: 'board-skin-ink', title: '对局 · 水墨棋盘 + 青玉棋子',
    setup(app, game) {
      seedCollection(app);
      // 补齐 8/9/10 阶胜场，解锁青玉/琉璃棋子与全部棋盘，再装备青玉 + 水墨
      app.progress.recordMatch({ levelId: 8, kind: 'win', reason: 'checkmate', plies: 46, seconds: 150, day: '2026-12-03' });
      app.progress.recordMatch({ levelId: 9, kind: 'win', reason: 'checkmate', plies: 50, seconds: 160, day: '2026-12-03' });
      app.progress.recordMatch({ levelId: 10, kind: 'win', reason: 'checkmate', plies: 54, seconds: 170, day: '2026-12-03' });
      app.progress.equipCosmetic('board.ink');
      app.progress.equipCosmetic('piece.jade');
      const scene = freshPlay(app, game);
      scene.debug.setLevel(6);
      scene.debug.loadFen(INITIAL_FEN);
      scene.debug.playUserMove(70, 67);
      scene.debug.playUserMove(7, 24);
      scene.debug.playUserMove(88, 69);
      scene.debug.playUserMove(8, 7);
      frames(game, 14);
    },
  },
  {
    name: 'game-midgame', title: '对局 · 中局与吃子',
    setup(app, game) {
      const scene = freshPlay(app, game);
      scene.debug.setLevel(6);
      scene.debug.loadFen(INITIAL_FEN);
      const seq = [
        [70, 67], [7, 24], [88, 69], [8, 7],
        [89, 88], [33, 42], [88, 34], [19, 37],
        [58, 49], [3, 13], [34, 33], [1, 20],
        [82, 65], [2, 18], [33, 42],
      ];
      for (const [from, to] of seq) {
        if (!scene.debug.playUserMove(from, to)) console.warn('midgame move rejected', from, to);
      }
      scene.debug.setCaptured([-7, -7, -4, -5], [7, 6, 5]);
      scene.debug.setHint(65, 46); // 马七进六（合法）
      frames(game, 12);
    },
  },
  {
    name: 'no-undo-guide', title: '对局 · 第 4 阶起落子无悔（开局引导 toast 实测）',
    setup(app, game) {
      app.progress.reset('all');
      for (let id = 1; id <= 3; id += 1) app.progress.recordWin(id);
      const scene = freshPlay(app, game);
      scene.debug.setLevel(4);
      scene.debug.loadFen(INITIAL_FEN);
      frames(game, 8);
    },
  },
  {
    name: 'no-undo-guide-tap', title: '对局 · 点「落子无悔」后的引导（实测）',
    setup(app, game) {
      app.progress.reset('all');
      for (let id = 1; id <= 3; id += 1) app.progress.recordWin(id);
      const scene = freshPlay(app, game);
      scene.debug.setLevel(4);
      scene.debug.loadFen(INITIAL_FEN);
      scene.debug.playUserMove(70, 67);
      scene.debug.playUserMove(7, 24);
      frames(game, 4);
      scene.undo();
      frames(game, 8);
    },
  },
  {
    name: 'play-hud-frame', title: '对局 · 已装备头像框时的对局 HUD（头像框缺失证据）',
    setup(app, game) {
      seedAllCosmetics(app);
      try {
        app.progress.equipCosmetic('board.ink');
        app.progress.equipCosmetic('piece.porcelain');
        app.progress.equipCosmetic('frame.gold');
      } catch (err) { /* 保持默认 */ }
      const scene = freshPlay(app, game);
      scene.debug.setLevel(6);
      scene.debug.loadFen(INITIAL_FEN);
      scene.debug.playUserMove(70, 67);
      scene.debug.playUserMove(7, 24);
      frames(game, 10);
    },
  },
  {
    name: 'hint-coach', title: '对局 · 军师点拨（最强棋力 + 为什么这样落子）',
    setup(app, game) {
      app.progress.reset('all');
      const scene = freshPlay(app, game);
      scene.debug.setLevel(3);
      scene.debug.loadFen(INITIAL_FEN);
      scene.debug.playUserMove(70, 67); // 炮二平五
      scene.debug.playUserMove(7, 24);  // 马8进7
      if (typeof scene.debug.setCoach === 'function') scene.debug.setCoach(COACH_LESSON, 2);
      frames(game, 16);
    },
  },
  {
    name: 'skin-iron-night', title: '皮肤 · 玄铁银钩 × 夜弈星河（深色可读性）',
    setup(app, game) {
      seedAllCosmetics(app);
      app.progress.equipCosmetic('board.night');
      app.progress.equipCosmetic('piece.iron');
      playMidgame(app, game);
    },
  },
  {
    name: 'skin-porcelain-snow', title: '皮肤 · 月白青瓷 × 雪梅寒局（浅色可读性）',
    setup(app, game) {
      seedAllCosmetics(app);
      app.progress.equipCosmetic('board.snow');
      app.progress.equipCosmetic('piece.porcelain');
      playMidgame(app, game);
    },
  },
  {
    name: 'skin-amber-ink', title: '皮肤 · 琥珀鎏金 × 水墨宣纸',
    setup(app, game) {
      seedAllCosmetics(app);
      app.progress.equipCosmetic('board.ink');
      app.progress.equipCosmetic('piece.amber');
      playMidgame(app, game);
    },
  },
  {
    name: 'collection-skins-pieces', title: '棋缘 · 收藏（8 套棋子皮肤）',
    setup(app, game) {
      seedAllCosmetics(app);
      app.collectionTab = 'skins';
      app.go('collection');
      frames(game, 10);
      if (game.scene.debug && typeof game.scene.debug.setCategory === 'function') game.scene.debug.setCategory('pieces');
      frames(game, 10);
    },
  },
  {
    name: 'collection-skins-frames', title: '棋缘 · 收藏（6 个头像框 · 已装备）',
    setup(app, game) {
      seedAllCosmetics(app);
      try {
        app.progress.equipCosmetic('frame.gold');
        app.progress.equipCosmetic('piece.porcelain');
      } catch (err) { /* 未解锁时保持默认 */ }
      app.collectionTab = 'skins';
      app.go('collection');
      frames(game, 10);
      if (game.scene.debug && typeof game.scene.debug.setCategory === 'function') game.scene.debug.setCategory('frame');
      frames(game, 12);
    },
  },
  {
    name: 'collection-profile-frame', title: '棋缘 · 棋力档案（称号印章 + 头像框）',
    setup(app, game) {
      seedAllCosmetics(app);
      try { app.progress.equipCosmetic('frame.star'); } catch (err) { /* 保持默认 */ }
      app.collectionTab = 'profile';
      app.go('collection');
      frames(game, 12);
    },
  },
  {
    name: 'menu-frame', title: '主菜单 · 已装备头像框',
    setup(app, game) {
      seedAllCosmetics(app);
      try { app.progress.equipCosmetic('frame.crane'); } catch (err) { /* 保持默认 */ }
      app.progress.equipCosmetic('board.ink');
      app.progress.equipCosmetic('piece.porcelain');
      game.setScene('menu');
      frames(game, 10);
    },
  },
];

function scenarioList(arg) {
  const wanted = (arg || 'all').split(',').map((s) => s.trim()).filter(Boolean);
  if (wanted.includes('all')) return SCENARIOS;
  return SCENARIOS.filter((s) => wanted.includes(s.name));
}

async function main() {
  const args = parseArgs(process.argv.slice(2), {
    scenario: { type: 'string', default: 'all' },
    dpr: { type: 'number', default: 2 },
    out: { type: 'string', default: '' },
    help: { type: 'boolean', default: false },
  }, 'node tools/snapshot.mjs [--scenario all] [--dpr 2]');
  if (args.help) { console.log('用法: node tools/snapshot.mjs [--scenario all|menu,levels,...] [--dpr 1|2]'); return; }
  const outDir = args.out ? resolve(args.out) : SHOT_DIR;
  mkdirSync(outDir, { recursive: true });
  const dpr = Math.max(1, Math.min(3, Math.round(args.dpr || 2)));
  const list = scenarioList(args.scenario);
  if (!list.length) { console.error('未知场景:', args.scenario); process.exit(1); }

  const boot = await createHeadlessApp({ dpr });
  const { game } = boot;
  const app = game.app;
  const meta = { version: VERSION, dpr, now: nowIso(), git: gitShortHash(), width: 360, height: 640, scenarios: [] };
  const shots = [];

  for (const scenario of list) {
    try {
      scenario.setup(app, game);
      const canvas = game.canvas;
      const png = await canvas.encode('png');
      const file = join(outDir, scenario.name + '.png');
      writeFileSync(file, png);
      const debugApi = game.scene && game.scene.debug;
      const status = debugApi && typeof debugApi.status === 'function' ? debugApi.status() : null;
      shots.push({ file, title: scenario.title, name: scenario.name });
      meta.scenarios.push({ name: scenario.name, title: scenario.title, file, status });
      console.log('  ✓ ' + scenario.name + ' → ' + file);
    } catch (error) {
      console.error('  ✗ ' + scenario.name + ': ' + (error && error.stack || error));
      meta.scenarios.push({ name: scenario.name, error: String(error && error.message || error) });
    }
  }

  // 联系表：2 列网格 + 中文标签
  if (shots.length) {
    try {
      const cols = 2;
      const rows = Math.ceil(shots.length / cols);
      const cw = 360 * dpr;
      const ch = 640 * dpr;
      const gap = 16;
      const labelH = 34;
      const sheet = createCanvas(cols * cw + gap * (cols + 1), rows * (ch + labelH) + gap * (rows + 1));
      const sctx = sheet.getContext('2d');
      sctx.fillStyle = '#0c0a08';
      sctx.fillRect(0, 0, sheet.width, sheet.height);
      for (let i = 0; i < shots.length; i += 1) {
        const col = i % cols;
        const row = Math.floor(i / cols);
        const x = gap + col * (cw + gap);
        const y = gap + row * (ch + labelH + gap);
        const img = await loadImage(shots[i].file);
        sctx.drawImage(img, x, y, cw, ch);
        sctx.fillStyle = '#e6d4b0';
        sctx.font = '16px "CJK", serif';
        sctx.textAlign = 'left';
        sctx.fillText((i + 1) + '. ' + shots[i].title + '  (' + shots[i].name + ')', x + 4, y + ch + 24);
        sctx.strokeStyle = 'rgba(217,164,65,0.3)';
        sctx.strokeRect(x + 0.5, y + 0.5, cw - 1, ch - 1);
      }
      const contactPath = join(outDir, 'contact.png');
      writeFileSync(contactPath, await sheet.encode('png'));
      meta.contact = contactPath;
      console.log('  ✓ contact → ' + contactPath);
    } catch (error) {
      console.warn('contact sheet failed:', error && error.message);
    }
  }
  writeFileSync(join(outDir, 'meta.json'), JSON.stringify(meta, null, 2));
  console.log('完成：' + list.length + ' 场景 · meta → ' + join(outDir, 'meta.json'));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});