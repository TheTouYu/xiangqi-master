#!/usr/bin/env node
// 无头 WYSIWYG 截图套件：boot 真实 src/app.js（@napi-rs/canvas），
// 只用 play.debug 公开钩子摆局面，输出 shots/NN-name.png + contact.png + meta.json。
//
//   node tools/snapshot.mjs [--scenario all|menu,levels,...] [--dpr 2]
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createHeadlessApp, parseArgs, nowIso, gitShortHash } from './lib/common.mjs';
import { sha256File, renderInputs } from './lib/evidence.mjs';

const VERSION = 1;
const ROOT = resolve(process.cwd());
const SHOT_DIR = resolve(process.env.SHOT_DIR || join(ROOT, 'shots'));
const INITIAL_FEN = 'rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w - - 0 1';
// v1.5-A 永久场景摆拍 FEN（常量名沿用；语义按 docs/EXPERIENCE-ACCEPTANCE.md 校正）
// game-check：对方将军我方 —— 黑车 e5 将红帅 e1，红方需解将（页脚「你正被将军，请解将」）
const CHECK_FEN = '4k4/9/9/9/9/4r4/9/9/9/4K4 w - - 0 1';
// game-check-give：我方将军对方 —— 红车 a5 → e5 给将，黑将 e10 被将（「将军！」toast + 将军光环）
const CHECK_GIVE_FEN = '4k4/9/9/9/9/R8/9/9/9/3K5 w - - 0 1';
// game-capture：吃子瞬间 —— 红车 a5 吃黑马 e5（吃子粒子 + 被吃子区出现黑马；黑将 d10 在宫内且未被将）
const CAPTURE_FEN = '3k5/9/9/9/9/R3n4/9/9/9/4K4 w - - 0 1';
// game-checkmate：黑方被将死（红双车错），结算大卡应显示「将死对手，拿下本局」
const MATE_FEN = '4k4/3RR4/5R3/9/9/9/9/9/9/4K4 b - - 0 1';
// v1.7-A 战败复盘固定棋谱（8 手合法着法，ui-dev fixture）：第 1 手为败着（delta 414），第 8 手 mate
const REVIEW_MOVES = [[85, 76], [19, 82], [64, 67], [1, 20], [88, 69], [0, 1], [89, 88], [33, 42]];
function playReviewFixture(app, game) {
  app.progress.reset('all');
  const scene = freshPlay(app, game);
  scene.debug.setLevel(3);
  scene.debug.loadFen(INITIAL_FEN);
  for (const [from, to] of REVIEW_MOVES) {
    if (!scene.debug.playUserMove(from, to)) console.warn('review fixture move rejected', from, to);
  }
  scene.debug.finish('lose', true, 'checkmate');
  scene.debug.setAutoRewards(false);
  frames(game, 100);
  return scene;
}

/** v1.4 军师点拨确定性样例（与 src/ai/coach.js 的 Lesson 形状一致；v1.5-B 增加 3 步推演 steps）。 */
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
  // v1.5-B 军师推演 3 步（渲染层只消费结构化着法，不从中文反解）：
  // ① 马二进三 · ② 卒7进1 · ③ 车九平八（走子前局面依次回放）
  steps: [
    { side: 'red', from: 88, to: 69, notation: '马二进三', captured: null, capturedLabel: null, check: false, mate: false },
    { side: 'black', from: 7, to: 24, notation: '马8进7', captured: null, capturedLabel: null, check: false, mate: false },
    { side: 'red', from: 89, to: 88, notation: '车九平八', captured: null, capturedLabel: null, check: false, mate: false },
  ],
};

function frames(game, n = 6) {
  for (let i = 0; i < n; i += 1) { game.step(1 / 60); game.render(); }
}

/** 真实点击：按下 → 一步 → 抬起 → 一步（与 test/app.test.js 的 tapAt 同口径，走真实输入链路）。 */
function tapAt(game, x, y) {
  game.input.setPointer(x, y, true);
  game.step(1 / 60);
  game.input.setPointer(x, y, false);
  game.step(1 / 60);
}

function freshPlay(app, game) {
  // v1.5-B 确定性：固定匿名设备 ID 与日期 → 「今日手风」HUD 文案稳定，避免随机 deviceId
  // 让同一场景两次运行出现不同手风/像素（玩家可见文案必须可复现）。
  app.deviceId = 'shot-device';
  app.today = () => '2026-12-03';
  app.match = { levelId: 3 };
  game.setScene('play');
  frames(game, 2);
  const scene = game.scene;
  if (scene.debug) {
    scene.debug.setAutoAi(false);
    scene.debug.setAnimating(false);
    // v1.5-A：默认把「棋士之约」首见标记置为已读，避免第 4 阶起的说明卡盖住对局截图；
    // 需要拍首次说明卡的场景（no-undo-guide-card*）在 freshPlay 之后显式 setGuideSeen(false) 再 setLevel。
    if (typeof scene.debug.setGuideSeen === 'function') scene.debug.setGuideSeen(true);
  }
  return scene;
}

/** 造一个「有故事」的中段玩家存档：通关 7 阶、棋士复盘记忆、若干成就/皮肤，用于棋缘页截图。 */
function seedCollection(app) {
  app.progress.reset('all');
  const days = ['2026-11-30', '2026-12-01', '2026-12-02'];
  const levels = [1, 2, 3, 4, 5, 6, 7];
  // v1.8 确定性修复：recordMatch 不传 ts 时用 Date.now()，成长时间线按 at 排序——
  // 同一毫秒的并列会让两次运行的排序不同（collection-profile 曾因此不稳定）。这里固定时间戳。
  const TS_BASE = Date.UTC(2026, 11, 3, 0, 0, 0);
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
      ts: TS_BASE + i * 3600 * 1000,
    });
  });
  app.progress.recordMatch({ levelId: 8, kind: 'lose', reason: 'checkmate', plies: 52, seconds: 180, undo: 1, hint: 2, day: '2026-12-03', ts: TS_BASE + 9 * 3600 * 1000 });
  app.progress.recordMatch({ levelId: 7, kind: 'win', reason: 'checkmate', plies: 40, seconds: 120, undo: 0, hint: 1, day: '2026-12-03', ts: TS_BASE + 10 * 3600 * 1000 });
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
  // v1.5-B 新曲线 + 单局最多解锁 1 件外观：累计足够局数把 8 棋盘 / 8 棋子 / 6 头像框 / 4 特效全部解锁。
  // （通关 10 阶 + 累计胜 50 局 + 每日首胜连 3 天 + 五连胜 + 吃子/绝杀/被将反杀里程碑）
  const days = ['2026-12-01', '2026-12-02', '2026-12-03'];
  // v1.8 确定性修复：固定 ts，避免成长时间线按 Date.now() 并列导致排序不稳定。
  const TS_BASE = Date.UTC(2026, 11, 1, 0, 0, 0);
  for (let id = 1; id <= 10; id += 1) {
    app.progress.recordMatch({
      levelId: id, kind: 'win', reason: 'checkmate', plies: 30 + id, seconds: 90,
      undo: 0, hint: 0, captures: 2, mateDelivered: true,
      checked: id === 5 ? 11 : 0, day: days[id % 3], ts: TS_BASE + id * 3600 * 1000,
    });
  }
  for (let i = 0; i < 42; i += 1) {
    app.progress.recordMatch({
      levelId: 1 + (i % 10), kind: 'win', reason: 'checkmate', plies: 28, seconds: 80,
      undo: 0, hint: 0, captures: 1, mateDelivered: true,
      checked: 0, day: days[i % 3], ts: TS_BASE + (10 + i) * 3600 * 1000,
    });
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
    name: 'game-check', title: '对局 · 被将军（无「被将军」小胶囊；高亮红边 + 页脚解将提示 + 时钟完整）',
    setup(app, game) {
      const scene = freshPlay(app, game);
      // v1.5-A 修复后：被将提示优先于「落子无悔/悔棋之约」常驻文案，第 4 阶起也可见；
      // 场景用第 4 阶直接覆盖该优先级（存档已在 harness 里重置，无 clean5 污染）。
      scene.debug.setGuideSeen(true);
      scene.debug.setLevel(4);
      // 红方被将（黑车 e5 将红帅 e1、红方行棋）：验证第 4 阶起页脚解将提示仍优先于「落子无悔」
      scene.debug.loadFen('4k4/9/9/9/9/4r4/9/9/9/4K4 w - - 0 1');
      scene.debug.setThinking(false);
      // 推进过 3.4s 开场格言，页脚改为被将军提示（验收点：不用小胶囊也能看懂被将）
      frames(game, 210);
    },
  },
  {
    name: 'game-check-give', title: '对局 · 我方将军对方（「将军！」提示 + 被将方将帅红光/红边，不叠加被将军小胶囊）',
    setup(app, game) {
      const scene = freshPlay(app, game);
      scene.debug.setLevel(3); // 第 3 阶：页脚/提示区不被「落子无悔」文案占用，变化更易读
      scene.debug.loadFen(CHECK_GIVE_FEN);
      scene.debug.setThinking(false);
      if (!scene.debug.playUserMove(45, 49)) console.warn('check-give move rejected'); // 红车 a5 → e5 将
      frames(game, 6); // 被将方将帅红光/闪白未衰减
    },
  },
  {
    name: 'game-capture', title: '对局 · 吃子瞬间（吃子粒子 + 被吃子区出现被吃黑马）',
    setup(app, game) {
      const scene = freshPlay(app, game);
      scene.debug.setLevel(3);
      scene.debug.loadFen(CAPTURE_FEN);
      scene.debug.setThinking(false);
      if (!scene.debug.playUserMove(45, 49)) console.warn('capture move rejected'); // 红车 a5 × 黑马 e5
      frames(game, 5); // 吃子粒子在衰减窗口内
    },
  },
  {
    name: 'game-checkmate', title: '对局 · 绝杀结算（黑方被将死 → 「将死对手，拿下本局」大卡）',
    setup(app, game) {
      app.progress.reset('all');
      const scene = freshPlay(app, game);
      scene.debug.setLevel(6);
      scene.debug.loadFen(MATE_FEN);
      scene.debug.finish('win', true, 'checkmate'); // 保留被将死局面结算，原因为「将死」
      scene.debug.setAutoRewards(false);
      frames(game, 110); // 结算仪式完成、按钮可点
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
    name: 'result-draw-repetition', title: '结算 · 和棋原因「三次重复局面」+「本局棋谱」入口',
    setup(app, game) {
      app.progress.reset('all');
      const scene = freshPlay(app, game);
      scene.debug.setLevel(3);
      scene.debug.loadFen(INITIAL_FEN);
      scene.debug.playUserMove(64, 67);
      scene.debug.playUserMove(1, 20);
      scene.debug.finish('draw', true, 'repetition'); // 和棋原因大字化：三次重复局面
      scene.debug.setAutoRewards(false);
      frames(game, 110); // 结算仪式完成，「本局棋谱」按钮可见可点
    },
  },
  {
    name: 'result-draw-move50', title: '结算 · 和棋原因「自然限着已满」（60 回合未吃子）+「本局棋谱」入口',
    setup(app, game) {
      app.progress.reset('all');
      const scene = freshPlay(app, game);
      scene.debug.setLevel(3);
      scene.debug.loadFen(INITIAL_FEN);
      scene.debug.playUserMove(64, 67);
      scene.debug.playUserMove(1, 20);
      scene.debug.finish('draw', true, 'move50');
      scene.debug.setAutoRewards(false);
      frames(game, 110);
    },
  },
  {
    name: 'result-longcheck', title: '结算 · 长将判负（真实长将 9 手触发：大字「长将判负」+ 规则说明；负局无棋谱入口）',
    setup(app, game) {
      app.progress.reset('all');
      const scene = freshPlay(app, game);
      scene.debug.setLevel(3);
      scene.debug.loadFen('4k4/9/9/9/9/R8/9/9/9/3K5 w - - 0 1');
      // 红车 e/f 线连续将军 9 手（3 次重复）→ 长将判负：真实对局链路触发 finishGame('lose','longcheck')
      const seq = [[45, 49], [4, 5], [49, 50], [5, 4], [50, 49], [4, 5], [49, 50], [5, 4], [50, 49]];
      for (const [from, to] of seq) {
        if (!scene.debug.playUserMove(from, to)) console.warn('longcheck move rejected', from, to);
      }
      scene.debug.setAutoRewards(false);
      frames(game, 110);
    },
  },
  {
    name: 'record-panel', title: '对局 · 本局棋谱面板（和棋结算逐手复盘，4 列 × 16 行翻页）',
    setup(app, game) {
      app.progress.reset('all');
      const scene = freshPlay(app, game);
      scene.debug.setLevel(3);
      scene.debug.loadFen(INITIAL_FEN);
      const seq = [[70, 67], [7, 24], [88, 69], [8, 7], [89, 88], [33, 42], [88, 34], [19, 37]];
      for (const [from, to] of seq) {
        if (!scene.debug.playUserMove(from, to)) console.warn('record move rejected', from, to);
      }
      scene.debug.finish('draw', true, 'repetition');
      scene.debug.setAutoRewards(false);
      frames(game, 90);
      scene.debug.openRecord();
      frames(game, 8);
    },
  },
  {
    name: 'collection-profile', title: '棋缘 · 棋力档案',
    setup(app, game) {
      game.setScene('menu'); // 退出上一个场景：避免「离开页签清红点」把上一场景的已读状态带进截图（单场景=all）
      seedCollection(app);
      app.collectionTab = 'profile';
      app.go('collection');
      frames(game, 14);
    },
  },
  {
    name: 'collection-skins', title: '棋缘 · 收藏与皮肤',
    setup(app, game) {
      game.setScene('menu'); // 退出上一个场景：避免「离开页签清红点」把上一场景的已读状态带进截图（单场景=all）
      seedCollection(app);
      app.collectionTab = 'skins';
      app.go('collection');
      frames(game, 14);
    },
  },
  {
    name: 'collection-grove', title: '棋缘 · AI 棋士录',
    setup(app, game) {
      game.setScene('menu'); // 退出上一个场景：避免「离开页签清红点」把上一场景的已读状态带进截图（单场景=all）
      seedCollection(app);
      app.collectionTab = 'grove';
      app.go('collection');
      frames(game, 14);
    },
  },
  {
    name: 'collection-honor', title: '棋缘 · 荣誉成就墙',
    setup(app, game) {
      game.setScene('menu'); // 退出上一个场景：避免「离开页签清红点」把上一场景的已读状态带进截图（单场景=all）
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
    name: 'no-undo-guide-card', title: '对局 · 第 4 阶首次进入「棋士之约」卡（金印 + 两行正向文案 + 知道了）',
    setup(app, game) {
      app.progress.reset('all');
      for (let id = 1; id <= 3; id += 1) app.progress.recordWin(id);
      const scene = freshPlay(app, game);
      scene.debug.setGuideSeen(false); // 首见：清掉已读标记
      scene.debug.setLevel(4);
      frames(game, 20); // 淡入 0.18s 完成
    },
  },
  {
    name: 'no-undo-guide-card-close', title: '对局 · 点「知道了」后回到对局（棋盘可下、按钮为锁形「落子无悔」）',
    setup(app, game) {
      app.progress.reset('all');
      for (let id = 1; id <= 3; id += 1) app.progress.recordWin(id);
      const scene = freshPlay(app, game);
      scene.debug.setGuideSeen(false);
      scene.debug.setLevel(4);
      frames(game, 20);
      const btn = scene.debug.guideInfo().button;
      tapAt(game, btn.x + btn.w / 2, btn.y + btn.h / 2); // 点「知道了」
      frames(game, 12);
    },
  },
  {
    name: 'no-undo-guide-tap', title: '对局 · 点「落子无悔」后的完整说明面板（非 toast，不改棋局）',
    setup(app, game) {
      app.progress.reset('all');
      for (let id = 1; id <= 3; id += 1) app.progress.recordWin(id);
      const scene = freshPlay(app, game);
      scene.debug.setGuideSeen(true); // 已看过首见卡，直接测按钮说明面板
      scene.debug.setLevel(4);
      scene.debug.loadFen(INITIAL_FEN);
      scene.debug.playUserMove(70, 67);
      scene.debug.playUserMove(7, 24);
      frames(game, 4);
      tapAt(game, 57, 566); // 点锁形「落子无悔」（LAYOUT.actions 第 0 个）
      frames(game, 16); // 面板淡入完成
    },
  },
  {
    name: 'no-undo-guide-lock', title: '对局 · 第 4 阶「落子无悔」锁形图标 + 约角标（1-3 阶仍为悔棋）',
    setup(app, game) {
      app.progress.reset('all');
      for (let id = 1; id <= 3; id += 1) app.progress.recordWin(id);
      const scene = freshPlay(app, game);
      scene.debug.setGuideSeen(true);
      scene.debug.setLevel(4);
      scene.debug.loadFen(INITIAL_FEN);
      scene.debug.playUserMove(70, 67);
      scene.debug.playUserMove(7, 24);
      frames(game, 12);
    },
  },
  {
    name: 'undo-low-level', title: '对局 · 1-3 阶悔棋只回退一个回合（v1.9.1 根因：不得整局跳回开局）',
    setup(app, game) {
      app.progress.reset('all');
      app.settings.setTimeControl('standard'); // 自包含：避免 all 模式下前序场景的时间档影响 HUD（单场景=all）
      // 即使已有「一子定乾坤」成就，1-3 阶的点悔棋也只回退一个回合，不弹重开确认
      app.progress.recordMatch({ levelId: 5, kind: 'win', plies: 44, seconds: 120, undo: 0, hint: 0, day: '2026-12-03' });
      const scene = freshPlay(app, game);
      scene.debug.setGuideSeen(true);
      scene.debug.setLevel(3);
      scene.debug.loadFen(INITIAL_FEN);
      // F-20261205-08 回归摆拍：必须摆 2 个回合再悔棋——1 回合时 buggy 与正确行为都回到开局，看不出问题
      scene.debug.playUserMove(54, 45);
      scene.debug.playUserMove(0, 9);
      scene.debug.playUserMove(45, 36);
      scene.debug.playUserMove(1, 18);
      frames(game, 4);
      tapAt(game, 57, 566); // 点「悔棋」→ 只回退第 2 回合（4 手 → 2 手），不重开
      frames(game, 8);
    },
  },
  {
    name: 'time-move-countdown', title: '对局 · 每步限时倒计时（HUD「步 24s」+ 时间档每步上限）',
    setup(app, game) {
      app.progress.reset('all');
      app.settings.setTimeControl('standard');
      const scene = freshPlay(app, game);
      scene.debug.setLevel(3);
      scene.debug.loadFen(INITIAL_FEN);
      scene.debug.setMoveClock(24);
      frames(game, 8);
    },
  },
  {
    name: 'time-move-low', title: '对局 · 每步倒计时告急（≤5 秒红字呼吸 + toast 提醒）',
    setup(app, game) {
      app.progress.reset('all');
      app.settings.setTimeControl('fast');
      const scene = freshPlay(app, game);
      scene.debug.setLevel(3);
      scene.debug.loadFen(INITIAL_FEN);
      scene.debug.setMoveClock(4.2);
      frames(game, 20);
    },
  },
  {
    name: 'result-move-timeout', title: '结算 · 每步超时判负（每步限时用尽 · 本局判负）',
    setup(app, game) {
      app.progress.reset('all');
      app.settings.setTimeControl('standard'); // 自包含：HUD 时间档与单场景运行一致
      const scene = freshPlay(app, game);
      scene.debug.setLevel(3);
      scene.debug.loadFen(INITIAL_FEN);
      scene.debug.finish('lose', true, 'moveTimeout');
      scene.debug.setAutoRewards(false);
      frames(game, 110);
    },
  },
  {
    name: 'play-hud-frame', title: '对局 · 装备 frame.gold 后 HUD 玩家头像外圈金色头像框（+ 水墨棋盘/青瓷棋子）',
    setup(app, game) {
      seedAllCosmetics(app);
      try {
        app.progress.equipCosmetic('board.ink');
        app.progress.equipCosmetic('piece.porcelain');
        app.progress.equipCosmetic('frame.gold');
      } catch (err) { /* 保持默认 */ }
      const scene = freshPlay(app, game);
      scene.debug.setGuideSeen(true); // 第 6 阶不再弹「棋士之约」，避免盖住 HUD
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
      game.setScene('menu'); // 退出上一个场景：避免「离开页签清红点」把上一场景的已读状态带进截图（单场景=all）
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
      game.setScene('menu'); // 退出上一个场景：避免「离开页签清红点」把上一场景的已读状态带进截图（单场景=all）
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
      game.setScene('menu'); // 退出上一个场景：避免「离开页签清红点」把上一场景的已读状态带进截图（单场景=all）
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
  // ---------------- v1.5-B 批次 B：战报大字/特效/抖动（6 状态 + 减弱动效） ----------------
  {
    name: 'battle-check-give', title: '战报 · 我方将军「将！」大字 + 光晕 + 屏幕轻抖',
    setup(app, game) {
      const scene = freshPlay(app, game);
      scene.debug.setLevel(3);
      scene.debug.loadFen(CHECK_GIVE_FEN);
      scene.debug.setThinking(false);
      scene.debug.battleClear();
      if (!scene.debug.playUserMove(45, 49)) console.warn('battle-check-give move rejected');
      frames(game, 12); // 战报大字入场完成（0.2s）+ 抖动衰减中
    },
  },
  {
    name: 'battle-check-take', title: '战报 · 被将军「解将！」大字（冷银蓝 + 抖动）',
    setup(app, game) {
      const scene = freshPlay(app, game);
      scene.debug.setLevel(3);
      // 黑车 a2 → e2 将红帅 e1：AI 走子触达「被将军」播报
      scene.debug.loadFen('4k4/9/9/9/9/9/9/9/r8/4K4 b - - 0 1');
      scene.debug.setThinking(false);
      scene.debug.battleClear();
      if (!scene.debug.playUserMove(72, 76)) console.warn('battle-check-take move rejected');
      frames(game, 12);
    },
  },
  {
    name: 'battle-capture', title: '战报 · 吃大子「吃！」大字（得马 + 吃子特效）',
    setup(app, game) {
      const scene = freshPlay(app, game);
      scene.debug.setLevel(3);
      scene.debug.loadFen(CAPTURE_FEN);
      scene.debug.setThinking(false);
      scene.debug.battleClear();
      if (!scene.debug.playUserMove(45, 49)) console.warn('battle-capture move rejected'); // 红车吃黑马
      frames(game, 12);
    },
  },
  {
    name: 'battle-mate', title: '战报 · 绝杀「绝杀！」大字 + 结算落印',
    setup(app, game) {
      app.progress.reset('all');
      const scene = freshPlay(app, game);
      scene.debug.setLevel(3);
      scene.debug.loadFen('3k5/9/2R1R4/9/9/9/9/9/9/4K4 w - - 0 1');
      scene.debug.setThinking(false);
      scene.debug.battleClear();
      if (!scene.debug.playUserMove(20, 21)) console.warn('battle-mate move rejected'); // 双车错一步杀
      scene.debug.setAutoRewards(false);
      frames(game, 20); // 结算卡延迟 0.62s 入场：此时只见「绝杀！」大字，不叠落印
    },
  },
  {
    name: 'battle-draw', title: '战报 · 和棋「和棋」大字 + 原因小字（三次重复局面）',
    setup(app, game) {
      app.progress.reset('all');
      const scene = freshPlay(app, game);
      scene.debug.setLevel(3);
      scene.debug.loadFen(INITIAL_FEN);
      scene.debug.setThinking(false);
      scene.debug.battleClear();
      scene.debug.battleFx('draw', { reasonText: '三次重复局面', clear: true });
      frames(game, 12);
    },
  },
  {
    name: 'battle-timeout', title: '战报 · 超时「超时」大字（v1.7 真实时间档：红方 00:00 时间用尽判负）',
    setup(app, game) {
      app.progress.reset('all');
      const scene = freshPlay(app, game);
      scene.debug.setLevel(3);
      scene.debug.loadFen(INITIAL_FEN);
      scene.debug.setTimeControl('standard');
      scene.debug.setClock(0, 899);
      scene.debug.setThinking(false);
      scene.debug.battleClear();
      scene.debug.battleFx('timeout', { clear: true });
      frames(game, 12);
    },
  },
  {
    name: 'battle-mate-reduced', title: '战报 · 减弱动态效果：绝杀大字无抖动（设置关闭对局动效）',
    setup(app, game) {
      app.progress.reset('all');
      app.settings.setMotion(false);
      const scene = freshPlay(app, game);
      scene.debug.setLevel(3);
      scene.debug.loadFen('3k5/9/2R1R4/9/9/9/9/9/9/4K4 w - - 0 1');
      scene.debug.setThinking(false);
      scene.debug.battleClear();
      if (!scene.debug.playUserMove(20, 21)) console.warn('reduced mate move rejected');
      scene.debug.setAutoRewards(false);
      frames(game, 20);
      app.settings.setMotion(true);
    },
  },
  // ---------------- v1.5-B 批次 B：军师 3 步双方推演（①②③ 三个揭示态） ----------------
  {
    name: 'forecast-step1', title: '军师推演 · ① 我方着法金色实线箭头（第 1 步点亮）',
    setup(app, game) {
      const scene = freshPlay(app, game);
      scene.debug.setLevel(3);
      scene.debug.loadFen(INITIAL_FEN);
      scene.debug.playUserMove(70, 67); // 炮二平五
      scene.debug.playUserMove(7, 24);  // 马8进7
      scene.debug.setCoach(COACH_LESSON, 2);
      scene.debug.setForecastReveal(1);
      frames(game, 6);
    },
  },
  {
    name: 'forecast-step2', title: '军师推演 · ② 对方应手冷银蓝虚线（前 2 步点亮）',
    setup(app, game) {
      const scene = freshPlay(app, game);
      scene.debug.setLevel(3);
      scene.debug.loadFen(INITIAL_FEN);
      scene.debug.playUserMove(70, 67);
      scene.debug.playUserMove(7, 24);
      scene.debug.setCoach(COACH_LESSON, 2);
      scene.debug.setForecastReveal(2);
      frames(game, 6);
    },
  },
  {
    name: 'forecast-step3', title: '军师推演 · ③ 我方后续金色细虚线（3 步全亮 + 底部结论/棋理/重播）',
    setup(app, game) {
      const scene = freshPlay(app, game);
      scene.debug.setLevel(3);
      scene.debug.loadFen(INITIAL_FEN);
      scene.debug.playUserMove(70, 67);
      scene.debug.playUserMove(7, 24);
      scene.debug.setCoach(COACH_LESSON, 2);
      scene.debug.setForecastReveal(3);
      frames(game, 8);
    },
  },
  // ---------------- v1.5-B 批次 B：收藏特效分类 / 下一件外观进度 / 结算单局 1 件 ----------------
  {
    name: 'collection-effects', title: '棋缘 · 收藏「特效」分类（闪击/墨溅/金印/涟漪 4 套播报特效）',
    setup(app, game) {
      game.setScene('menu'); // 退出上一个场景：避免「离开页签清红点」把上一场景的已读状态带进截图（单场景=all）
      seedAllCosmetics(app);
      try { app.progress.equipCosmetic('fx.ink'); } catch (err) { /* 保持默认 */ }
      app.collectionTab = 'skins';
      app.go('collection');
      frames(game, 10);
      if (game.scene.debug && typeof game.scene.debug.setCategory === 'function') game.scene.debug.setCategory('effect');
      frames(game, 12);
    },
  },
  {
    name: 'collection-next-cosmetic', title: '棋缘 · 收藏「下一件外观」进度条（制造期待感）',
    setup(app, game) {
      game.setScene('menu'); // 退出上一个场景：避免「离开页签清红点」把上一场景的已读状态带进截图（单场景=all）
      app.progress.reset('all');
      app.progress.recordMatch({ levelId: 1, kind: 'win', plies: 30, seconds: 60, undo: 0, hint: 0, day: '2026-12-01' });
      app.progress.recordMatch({ levelId: 2, kind: 'win', plies: 30, seconds: 60, undo: 0, hint: 0, day: '2026-12-01' });
      app.collectionTab = 'skins';
      app.go('collection');
      frames(game, 12);
    },
  },
  {
    name: 'result-unlock-next', title: '结算 · 本局收获单局最多 1 件外观 + 「下一件外观」进度条',
    setup(app, game) {
      app.progress.reset('all');
      app.progress.recordMatch({ levelId: 1, kind: 'win', plies: 30, seconds: 60, undo: 0, hint: 0, day: '2026-12-01' });
      app.progress.recordMatch({ levelId: 2, kind: 'win', plies: 30, seconds: 60, undo: 0, hint: 0, day: '2026-12-01' });
      const scene = freshPlay(app, game);
      scene.debug.setLevel(3);
      scene.debug.loadFen(MATE_FEN);
      scene.debug.finish('win', true, 'checkmate');
      scene.debug.setAutoRewards(false);
      frames(game, 90);
      scene.debug.openRewards();
      frames(game, 26);
    },
  },
  // =========================================================================
  // v1.7-B/C/D（批次 C + 复盘）：时间档 / 段位积分 / 战败复盘
  // =========================================================================
  {
    name: 'time-fast', title: '对局 · 快棋 5 分 + 加秒 3 秒 + 每步限时 20 秒（HUD 双方独立时钟）',
    setup(app, game) {
      app.progress.reset('all');
      app.settings.setTimeControl('fast');
      const scene = freshPlay(app, game);
      scene.debug.setLevel(3);
      scene.debug.loadFen(INITIAL_FEN);
      frames(game, 8);
    },
  },
  {
    name: 'time-standard', title: '对局 · 标准 15 分 + 加秒 5 秒 + 每步限时 30 秒',
    setup(app, game) {
      app.progress.reset('all');
      app.settings.setTimeControl('standard');
      const scene = freshPlay(app, game);
      scene.debug.setLevel(3);
      scene.debug.loadFen(INITIAL_FEN);
      frames(game, 8);
    },
  },
  {
    name: 'time-long', title: '对局 · 长考 30 分 + 加秒 10 秒 + 每步限时 60 秒',
    setup(app, game) {
      app.progress.reset('all');
      app.settings.setTimeControl('long');
      const scene = freshPlay(app, game);
      scene.debug.setLevel(3);
      scene.debug.loadFen(INITIAL_FEN);
      frames(game, 8);
    },
  },
  {
    name: 'time-low', title: '对局 · 低时间告警（≤10 秒红字放大 + 呼吸）',
    setup(app, game) {
      app.progress.reset('all');
      app.settings.setTimeControl('fast');
      const scene = freshPlay(app, game);
      scene.debug.setLevel(3);
      scene.debug.loadFen(INITIAL_FEN);
      scene.debug.setClock(8, 245);
      frames(game, 20);
    },
  },
  {
    name: 'result-timeout', title: '结算 · 超时判负（时间用尽 · 本局判负）',
    setup(app, game) {
      app.progress.reset('all');
      const scene = freshPlay(app, game);
      scene.debug.setLevel(3);
      scene.debug.loadFen(INITIAL_FEN);
      scene.debug.finish('lose', true, 'timeout');
      scene.debug.setAutoRewards(false);
      frames(game, 110);
    },
  },
  {
    name: 'result-points', title: '结算 · 段位积分（左棋力/右段位进度 + 本局得分）',
    setup(app, game) {
      app.progress.reset('all');
      const scene = freshPlay(app, game);
      scene.debug.setLevel(3);
      scene.debug.loadFen(MATE_FEN);
      scene.debug.finish('win', true, 'checkmate');
      scene.debug.setAutoRewards(false);
      frames(game, 110);
    },
  },
  {
    name: 'result-clear', title: '结算 · 通关并解锁下一阶（III 段打满 300）',
    setup(app, game) {
      app.progress.reset('all');
      app.progress.recordWin(1);
      app.progress.recordWin(2);
      app.progress.recordMatch({ levelId: 3, kind: 'win', plies: 20, seconds: 60, undo: 0, hint: 0, day: '2026-12-04', timeControl: 'fast' });
      app.progress.recordMatch({ levelId: 3, kind: 'win', plies: 20, seconds: 60, undo: 0, hint: 0, day: '2026-12-04', timeControl: 'fast' });
      const scene = freshPlay(app, game);
      scene.debug.setLevel(3);
      scene.debug.loadFen(MATE_FEN);
      scene.debug.finish('win', true, 'checkmate');
      scene.debug.setAutoRewards(false);
      frames(game, 110);
    },
  },
  {
    name: 'levels-segments', title: '选关 · 每阶三段进度与时间档倍率（v1.7-C）',
    setup(app, game) {
      // ui-dev 建议 seed：1、2 阶已通关（III/300），3 阶 II/155 进行中，4 阶锁定；当前时间档=快棋
      app.progress.reset('all');
      app.progress.recordWin(1);
      app.progress.recordWin(2);
      app.progress.recordMatch({ levelId: 3, kind: 'win', reason: 'checkmate', plies: 30, seconds: 60, timeControl: 'fast', day: '2026-12-01' });
      app.settings.setTimeControl('fast');
      app.go('levels');
      frames(game, 14);
    },
  },
  {
    name: 'review-open', title: '战败复盘 · 打开复盘（初始局面 + 评估曲线 + 棋谱 + 胜负手）',
    setup(app, game) {
      const scene = playReviewFixture(app, game);
      scene.debug.openReview();
      frames(game, 8);
    },
  },
  {
    name: 'review-step', title: '战败复盘 · 逐步回放第 2 手（当前步竖线/棋谱高亮/最后一步金框）',
    setup(app, game) {
      const scene = playReviewFixture(app, game);
      scene.debug.openReview();
      scene.debug.setReviewStep(2);
      frames(game, 8);
    },
  },
  {
    name: 'review-key-moment', title: '战败复盘 · 胜负手跳转（第 1 手败着 chip 选中）',
    setup(app, game) {
      const scene = playReviewFixture(app, game);
      scene.debug.openReview();
      scene.debug.setReviewStep(1);
      frames(game, 8);
    },
  },
  {
    name: 'review-hint', title: '战败复盘 · 军师指点（金色箭头 + 建议着法）',
    setup(app, game) {
      const scene = playReviewFixture(app, game);
      scene.debug.openReview();
      scene.debug.setReviewStep(3);
      scene.debug.setReviewHint({ from: 64, to: 67, notation: '炮八平五', text: '炮镇中路，先手在握' });
      frames(game, 8);
    },
  },
  {
    // v1.8（契约 §23）：APK 原生模式 —— 棋缘页第二个按钮由「上传对局数据」换成「导入存档」，
    // 导出走原生桥保存/分享。无头环境用 stub 注入 window.XiangqiNative 复现（浏览器行为不变）。
    // 注意：本场景必须保持在 SCENARIOS 末尾（setup 注入的全局 window 不清理，避免影响后续场景）。
    name: 'collection-native', title: '棋缘 · APK 原生模式（导出对局数据 / 导入存档）',
    setup(app, game) {
      game.setScene('menu'); // 退出上一个场景：避免「离开页签清红点」把上一场景的已读状态带进截图（单场景=all）
      globalThis.window = {
        XiangqiNative: {
          getVersion: () => '1.8.0',
          saveFile: () => 'ok:/sdcard/Download/DSH-Go/弈境/xiangqi-对局数据.json',
          shareFile: () => 'ok:/sdcard/Download/DSH-Go/弈境/xiangqi-对局数据.json',
          toast: () => {},
        },
      };
      app.progress.reset('all');
      app.progress.recordWin(1);
      app.progress.recordWin(2);
      app.collectionTab = 'profile';
      app.go('collection');
      frames(game, 14);
    },
  },
];

function scenarioList(arg) {
  const wanted = (arg || 'all').split(',').map((s) => s.trim()).filter(Boolean);
  if (wanted.includes('all')) return SCENARIOS;
  return SCENARIOS.filter((s) => wanted.includes(s.name));
}

/**
 * v1.5-A（独立审计 P1）：对局/结算类场景每次开跑前重置本地存档与「已看过引导」标记，
 * 避免 --scenario all 时前序场景（如 seedGrowth 的 recordWin(5) 曲线触发 clean5）污染当前场景，
 * 保证「单场景运行」与「all 运行」产物一致、可复现。
 */
const PLAY_SCENARIO_PREFIXES = ['game-', 'result-', 'no-undo', 'undo-', 'record-', 'hint', 'ai-thinking', 'play-', 'board-skin-', 'skin-', 'battle-', 'forecast-'];
function needsDeterministicReset(name) {
  return PLAY_SCENARIO_PREFIXES.some((prefix) => name.startsWith(prefix));
}

/**
 * 每个场景的规范化起点（单场景=all 的硬前提）：进度/引导/时间档/动效/收藏页签/场景入口全部回到默认，
 * 再让 setup 自己 seed。实测缺口：只在部分前缀重置会让 settings（时间档/动效）和上一场景的
 * 「离开页签标记已读」带进截图——game-forge snapshot-check 在 69 场景上抓到 9 个单跑≠all。
 */
function resetScenarioState(app, game) {
  try { app.progress.reset('all'); } catch (error) { /* 旧档 */ }
  try { game.save.delete('guide.noUndo.v1'); } catch (error) { /* 无存档 */ }
  try { app.settings.setTimeControl('standard'); } catch (error) { /* 旧档 */ }
  try { app.settings.setMotion(true); } catch (error) { /* 旧档 */ }
  app.collectionTab = 'profile';
  app.collectionCategory = null; // 收藏分类（board/pieces/frame/effect）会跨场景记忆，必须清掉
  try { game.setScene('menu'); } catch (error) { /* 场景切换失败时保留当前 */ }
  frames(game, 2);
}

const CACHE_VERSION = 1;
const CACHE_FILE = '.snapshot-cache.json';

function readJson(file) {
  try { return JSON.parse(readFileSync(file, 'utf8')); } catch (error) { return null; }
}

function sameList(a, b) {
  return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v, i) => v === b[i]);
}

/** 联系表：2 列网格 + 中文标签；只在 --contact 时生成（35MB 级人眼产物，默认不付）。 */
async function writeContactSheet(outDir, shots, dpr, log = () => {}) {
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
  log('  ✓ contact → ' + contactPath);
  return contactPath;
}

function cacheUsable(cache, fingerprint, dpr, names, outDir) {
  if (!cache || cache.schemaVersion !== CACHE_VERSION || cache.tool !== 'snapshot') return false;
  if (cache.fingerprint !== fingerprint || cache.dpr !== dpr) return false;
  if (!sameList(cache.scenarios, names)) return false;
  const meta = cache.meta;
  if (!meta || !Array.isArray(meta.scenarios) || meta.scenarios.length !== names.length) return false;
  for (const scenario of meta.scenarios) {
    if (!scenario || scenario.error || !scenario.sha256) return false;
    const file = join(outDir, scenario.name + '.png');
    try {
      if (!existsSync(file) || sha256File(file) !== scenario.sha256) return false;
    } catch (error) {
      return false;
    }
  }
  return true;
}

async function main() {
  const args = parseArgs(process.argv.slice(2), {
    scenario: { type: 'string', default: 'all' },
    dpr: { type: 'number', default: 2 },
    out: { type: 'string', default: '' },
    contact: { type: 'boolean', default: false },
    force: { type: 'boolean', default: false },
    json: { type: 'boolean', default: false },
    help: { type: 'boolean', default: false },
  }, 'node tools/snapshot.mjs [--scenario all] [--dpr 2] [--contact] [--force] [--json]');
  const log = args.json ? () => {} : (...items) => console.log(...items);
  if (args.help) {
    console.log('用法: node tools/snapshot.mjs [--scenario all|menu,levels,...] [--dpr 1|2] [--contact] [--force] [--json]');
    console.log('  --contact  额外生成 shots/contact.png 联系表（人眼查看用，大文件；默认不生成）');
    console.log('  --force    忽略构建指纹缓存，强制全量渲染');
    console.log('  --json     输出机器可读摘要（cached/rendered/scenarios/contact/ms）');
    return;
  }
  const realNow = Date.now; // 计时用真实时钟：Date.now 稍后会被冻结以保证截图确定性
  const started = realNow();
  // 确定性：冻结 Date.now（app.today 已固定 2026-12-03）。recordWin/成就/外观用 Date.now 打时间戳，
  // 相邻两次调用是否落在同一毫秒会改变时间线顺序——单跑冷/全跑热时不同，造成单场景≠all。
  const FIXED_NOW = Date.UTC(2026, 11, 3, 12, 0, 0);
  Date.now = () => FIXED_NOW;
  const outDir = args.out ? resolve(args.out) : SHOT_DIR;
  mkdirSync(outDir, { recursive: true });
  const dpr = Math.max(1, Math.min(3, Math.round(args.dpr || 2)));
  const list = scenarioList(args.scenario);
  if (!list.length) { console.error('未知场景:', args.scenario); process.exit(1); }
  const names = list.map((scenario) => scenario.name);
  const inputs = renderInputs(ROOT);
  const metaPath = join(outDir, 'meta.json');
  const cachePath = join(outDir, CACHE_FILE);
  const cache = readJson(cachePath);

  let meta;
  let rendered = 0;
  const cached = !args.force && cacheUsable(cache, inputs.hash, dpr, names, outDir);

  if (cached) {
    meta = {
      ...cache.meta,
      now: nowIso(),
      git: gitShortHash(),
      inputsFingerprint: inputs.hash,
      cached: true,
    };
    meta.scenarios = meta.scenarios.map((scenario) => ({ ...scenario, file: join(outDir, scenario.name + '.png') }));
    delete meta.contact;
    let contactHash = cache.contactHash || null;
    if (args.contact) {
      const shots = meta.scenarios.map((scenario) => ({ file: scenario.file, title: scenario.title, name: scenario.name }));
      const contactPath = join(outDir, 'contact.png');
      if (contactHash && existsSync(contactPath) && sha256File(contactPath) === contactHash) {
        meta.contact = contactPath;
        log('  ✓ contact 复用 → ' + contactPath);
      } else {
        meta.contact = await writeContactSheet(outDir, shots, dpr, log);
        contactHash = sha256File(meta.contact);
      }
    }
    writeFileSync(metaPath, JSON.stringify(meta, null, 2));
    writeFileSync(cachePath, JSON.stringify({ ...cache, contactHash, meta }, null, 2) + '\n');
    log('  ✓ 缓存命中：' + names.length + ' 场景 0 渲染（输入指纹 ' + inputs.hash.slice(0, 12) + '；--force 全量）');
  } else {
    const boot = await createHeadlessApp({ dpr });
    const { game } = boot;
    const app = game.app;
    // v1.5-B 确定性：默认固定设备/日期（seed* 函数会再设一次），保证 HUD「今日手风」等随机字段可复现。
    app.deviceId = 'shot-device';
    app.today = () => '2026-12-03';
    meta = {
      version: VERSION,
      dpr,
      now: nowIso(),
      git: gitShortHash(),
      width: 360,
      height: 640,
      inputsFingerprint: inputs.hash,
      cached: false,
      scenarios: [],
    };
    const shots = [];

    for (const scenario of list) {
      try {
        // v1.5-B 确定性：每个场景从 time=0 开始，避免 --scenario all 累积的 game.time 影响
        // 场景内脉动/入场动画像素（单场景与 all 产物必须逐字节一致）。
        game.time = 0;
        resetScenarioState(app, game);
        game.time = 0;
        scenario.setup(app, game);
        const canvas = game.canvas;
        const png = await canvas.encode('png');
        const file = join(outDir, scenario.name + '.png');
        writeFileSync(file, png);
        const debugApi = game.scene && game.scene.debug;
        const status = debugApi && typeof debugApi.status === 'function' ? debugApi.status() : null;
        shots.push({ file, title: scenario.title, name: scenario.name });
        meta.scenarios.push({ name: scenario.name, title: scenario.title, file, sha256: sha256File(file), status });
        rendered += 1;
        log('  ✓ ' + scenario.name + ' → ' + file);
      } catch (error) {
        console.error('  ✗ ' + scenario.name + ': ' + (error && error.stack || error));
        meta.scenarios.push({ name: scenario.name, error: String(error && error.message || error) });
      }
    }

    if (args.contact && shots.length) {
      try {
        meta.contact = await writeContactSheet(outDir, shots, dpr, log);
      } catch (error) {
        console.warn('contact sheet failed:', error && error.message);
      }
    }
    writeFileSync(metaPath, JSON.stringify(meta, null, 2));
    writeFileSync(cachePath, JSON.stringify({
      schemaVersion: CACHE_VERSION,
      tool: 'snapshot',
      fingerprint: inputs.hash,
      dpr,
      scenarios: names,
      contactHash: meta.contact && existsSync(meta.contact) ? sha256File(meta.contact) : null,
      meta,
    }, null, 2) + '\n');
    log('完成：' + names.length + ' 场景 · meta → ' + metaPath);
  }

  const failed = meta.scenarios.filter((scenario) => scenario.error);
  const summary = {
    ok: failed.length === 0,
    cached,
    rendered,
    scenarios: meta.scenarios.length,
    dpr,
    contact: meta.contact || null,
    meta: metaPath,
    fingerprint: inputs.hash,
    ms: realNow() - started,
  };
  if (args.json) console.log(JSON.stringify(summary, null, 2));
  if (failed.length) {
    console.error('存在失败场景：' + failed.map((scenario) => scenario.name).join(', '));
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});