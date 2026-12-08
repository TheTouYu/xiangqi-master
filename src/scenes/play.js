// 对局场景：棋盘交互、AI 回合、计时、记谱、悔棋/提示/认输、结算与解锁。
// 契约 docs/CONTRACT.md §7/§8；棋盘渲染委托 src/render/frame.js。
import {
  VIEW, BOARD, LAYOUT, squarePoint, pointSquare, actionRect, actionLabel, ACTION_IDS,
  NO_UNDO_FROM_LEVEL, TIME_CONTROLS, DEFAULT_TIME_CONTROL, timeControlById,
} from '../config.js';
import {
  INITIAL_FEN, createPosition, parseFen, toFen, clonePosition,
  generateMoves, isLegalMove, applyMove, getGameStatus, detectDraw,
  positionKey, moveToChinese, pieceLabel, sideOf, opposite, isInCheck, findKing,
} from '../rules/index.js';
import { getLevel, LEVELS } from '../ai/index.js';
import { HINT_LEVEL_ID } from '../ai/levels.js';
import { createFrameRenderer } from '../render/frame.js';
import { boardSkinById, pieceSkinById } from '../render/skins.js';
import { drawCoachPanel, coachReplayRect } from '../render/coach-panel.js';
import { drawAvatarFrameMini } from '../render/avatar-frames.js';
import {
  createBattleFx, setBattleReduced, setBattleEffect, pushBattleFx, updateBattleFx,
  battleShakeOffset, drawBattleFx, battleFxInfo,
} from '../render/battle-fx.js';
import { drawForecastLayer, revealStepCount, normalizeForecastSteps } from '../render/forecast-layer.js';
// v1.7-A 战败复盘（契约 §17）：纯函数 buildReview + 渲染 review-panel（UI 写域），play 只做状态/交互。
import { buildReview } from '../game/review.js';
import { drawReviewPanel, reviewButtonRects, REVIEW_PANEL } from '../render/review-panel.js';

// v1.9.2（契约 §25）：双方独立总时间池；clock[side] = { main 剩余秒, initial 初始, used 已用 }。
// 旧版每步加秒（inc）已下线：总时间照常扣除，单步思考另由「开局上限 / 档位上限 / 保底」约束。
function makeClock(tc) {
  return { main: tc.main, initial: tc.main, used: 0 };
}
// v1.5-A：第 4 阶「落子无悔」首次说明卡只弹一次（持久化，可在设置关闭）。
const GUIDE_KEY = 'guide.noUndo.v1';
// v1.5-A：和棋/长将的明确原因文案（结算大卡 + 本局棋谱入口）。
const RESULT_REASONS = {
  repetition: { title: '三次重复局面', text: '同一局面第 3 次出现 · 按中国象棋规则判和', prominent: true },
  move50: { title: '自然限着已满', text: '连续 60 回合未吃子 · 按规则判和', prominent: true },
  longcheck: { title: '长将判负', text: '一方长将不变 · 按规则判负', prominent: true },
  checkmate: { title: '将死', text: '', prominent: false },
  stalemate: { title: '困毙', text: '无子可动 · 按规则判负', prominent: false },
  timeout: { title: '超时判负', text: '时间用尽 · 本局判负', prominent: true },
  moveTimeout: { title: '每步超时', text: '每步限时用尽 · 本局判负', prominent: true },
  resign: { title: '认输', text: '', prominent: false },
  debug: { title: '调试结算', text: '', prominent: false },
};

// v1.5-B（契约 §16.5）：可播报的「吃大子」类型：马/车/炮（吃士相兵不播报，避免刷屏）
const BIG_CAPTURE_TYPES = [4, 5, 6];
// 和棋播报小字（与结算原因文案同源语义，但战报只播大方向）
const BATTLE_DRAW_TEXT = {
  repetition: '三次重复局面',
  move50: '自然限着已满',
  longcheck: '长将判负',
};

function fmtClock(seconds) {
  const total = Math.max(0, Math.floor(seconds));
  const mm = String(Math.floor(total / 60)).padStart(2, '0');
  const ss = String(total % 60).padStart(2, '0');
  return mm + ':' + ss;
}

function hit(rect, x, y) {
  return x >= rect.x && x <= rect.x + rect.w && y >= rect.y && y <= rect.y + rect.h;
}

function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

export function createPlayScene(game) {
  const app = game.app;
  const frame = createFrameRenderer(game);

  let levelId = 1;
  let level = getLevel(1);
  let pos = createPosition();
  let selected = -1;
  let targets = [];
  let lastMove = null;
  let anim = null;
  let animEnabled = true;
  let mode = 'idle'; // idle | thinking | confirm | over
  let confirm = null; // { type:'resign'|'exit' }
  let result = null; // { kind, reason, unlockedLevel, ply, seconds }
  let outcome = { status: 'playing', winner: null };
  let snapshots = [];
  let moveLog = [];
  let capturedByRed = [];
  let capturedByBlack = [];
  let historyKeys = [];
  let historyChecks = [];
  let timeControl = timeControlById(DEFAULT_TIME_CONTROL);
  let clock = { red: makeClock(timeControl), black: makeClock(timeControl) };
  // v1.9.2（契约 §25）：每步上限倒计时——开局 3 步 30 秒 / 档位 1-3 分钟 / 总时间用尽后保底 30 秒。
  let moveLimit = timeControl.openingMoveLimit || 0;
  let moveLeft = moveLimit;
  let moveWarnLevel = 0;
  let aiToken = 0;
  let aiThinkStart = 0;
  let hint = null; // { from, to, ttl, uses }
  let hintUses = 3;
  // v1.4 军师点拨：hinting=推演中；coach=结构化教学 lesson（渲染委托 render/coach-panel.js）
  let hinting = false;
  let coach = null;
  let coachT = 0;
  // v1.5-B：战报大字/特效/抖动状态机（render/battle-fx.js）+ 军师推演层状态
  let battleFx = createBattleFx();
  let resultAnnounceDelay = 0; // 终局战报（绝杀/和棋）先播报，结算卡延迟入场
  let checkedCount = 0; // 本局玩家被将军次数（涟漪皮肤/数据里程碑用，只统计）
  let forecastForced = null; // 推演层固定揭示步数（快照/测试确定性；null=时间驱动）
  let toast = '';
  let toastTtl = 0;
  let overlayT = 0;
  let dotsT = 0;
  let aiStats = null;
  let exited = false;
  let aiAuto = true;
  let resumeAiOnClose = false;
  // v1.1：棋士人格 / 复盘记忆 / 结算仪式 / 难度票
  let profile = null;
  let memory = null;
  let introT = 0;
  let undoCount = 0;
  let resultExt = null;
  let feedback = null;
  let ceremonyT = 0;
  let ceremonySfx = {};
  // v1.2：本局收获弹层 / 一键装备 / 悔棋之约
  let rewardsOpen = false;
  let rewardT = 0;
  let rewardAutoT = 0;
  let rewardsAutoShown = false;
  let rewardPreview = null;
  // v1.5-A：首次规则说明卡 / 落子无悔说明面板 / 本局棋谱 / 对局头像框
  let guideOpen = false;
  let guideT = 0;
  let helpOpen = false;
  let helpT = 0;
  let recordOpen = false;
  let recordPage = 0;
  let equippedFrame = 'frame.simple';
  // v1.7-A 战败复盘状态（只读本局已产生的着法，不改变对局/进度/存档）
  const REVIEW_ENTRY = { x: 236, y: 116, w: 92, h: 28 };
  let reviewOpen = false;
  let reviewStep = 0;
  let reviewModel = null;
  let reviewMoves = null;
  let reviewHint = null;
  let reviewHintLoading = false;
  let reviewHintCache = {};
  let reviewToken = 0;
  const REWARD_PANEL = { x: 24, y: 56, w: 312, h: 536 };
  // 棋士之约（落子无悔）首次说明卡：半屏、金印 + 两行正向文案 + 「知道了」
  const GUIDE_CARD = { x: 28, y: 248, w: 304, h: 284 };
  const GUIDE_BTN = { x: 106, y: 466, w: 148, h: 40 };
  // 落子无悔完整说明面板（点第 4 阶+ 的「落子无悔」按钮打开，替代 2 行 toast）
  const HELP_CARD = { x: 28, y: 290, w: 304, h: 252 };
  const HELP_BTN = { x: 106, y: 466, w: 148, h: 38 };
  // 本局棋谱面板（和棋结算/复盘入口）：4 列 × 16 行，翻页查看
  const RECORD_PANEL = { x: 24, y: 96, w: 312, h: 500 };
  const RECORD_ROWS = 16;
  const RECORD_COLS = 4;
  const RECORD_PAGE = RECORD_ROWS * RECORD_COLS;
  const RECORD_PREV = { x: 34, y: 490, w: 74, h: 30 };
  const RECORD_NEXT = { x: 252, y: 490, w: 74, h: 30 };
  const RECORD_CLOSE = { x: 110, y: 534, w: 140, h: 36 };

  function levelStars(n) {
    let s = '';
    for (let i = 1; i <= 10; i += 1) s += i <= n ? '●' : '○';
    return s;
  }

  /** 读取本阶棋士档案（app.aiProfile 由 app.js 结合 persona/growth 生成；缺失时优雅降级）。 */
  function loadProfile() {
    let p = null;
    try {
      if (typeof app.aiProfile === 'function') {
        // v1.7-C（契约 §19.2）：当前段位决定 AI 子段强度（本阶硬评分带内）。
        let segment = 1;
        try { segment = app.progress.segment(levelId); } catch (err) { segment = 1; }
        p = app.aiProfile(levelId, { segment });
      }
    } catch (err) {
      p = null;
    }
    if (!p) {
      p = {
        levelId,
        levelName: level ? level.name : '棋士',
        master: (level && level.master) || (level ? level.name : '棋士'),
        style: (level && level.style) || 'solid',
        styleLabel: (level && level.styleLabel) || '',
        motto: (level && level.motto) || '',
        disclosure: (level && level.disclosure) || '',
        rating: (level && level.rating) || 1200,
        band: (level && level.band) || [1200, 1300],
        mood: { key: 'normal', label: '', qi: 50, quote: '' },
        growth: { reviews: 0, hasLine: false, motif: null, label: '', learned: false },
        params: {
          timeMs: level ? level.timeMs : 900,
          depth: level ? level.depth : 4,
          blunder: level ? level.blunder : 0.1,
          noise: level ? level.noise : 20,
        },
        avoidBook: false,
        badMoves: [],
        motifKey: null,
      };
    }
    return p;
  }

  function say(msg, ttl = 1.8) { toast = msg; toastTtl = ttl; }

  /** v1.10（契约 §26）：练习模式——设置里开启后，悔棋/提示不限次数，练习局不计积分与奖励。 */
  function practiceOn() { return !!(app.settings && app.settings.practice === true); }

  /** v1.4 落子无悔：第 NO_UNDO_FROM_LEVEL 阶起不再提供悔棋（练习模式下不生效）；点击打开完整说明面板而非回退。 */
  function noUndoActive() { return !practiceOn() && levelId >= NO_UNDO_FROM_LEVEL; }

  /** v1.5-A：已装备头像框 id（对局 HUD 用；旧档/异常时回退默认素心环）。 */
  function equippedFrameId() {
    try {
      const eq = app.progress && app.progress.cosmetics && app.progress.cosmetics.equipped;
      if (eq && typeof eq.frame === 'string' && eq.frame) return eq.frame;
    } catch (err) { /* 回退默认 */ }
    return 'frame.simple';
  }

  /** v1.5-B：对局动效开关（设置 motion=false 时减弱动态效果：无抖动、粒子减量、推演静态）。 */
  function motionOn() {
    return !(app.settings && app.settings.motion === false);
  }

  /** v1.5-B：已装备特效皮肤 id（战报播报样式；旧档/异常回退默认「闪击」）。 */
  function equippedEffectId() {
    try {
      const eq = app.progress && app.progress.cosmetics && app.progress.cosmetics.equipped;
      if (eq && typeof eq.effect === 'string' && eq.effect) return eq.effect;
    } catch (err) { /* 回退默认 */ }
    return 'fx.flash';
  }

  /** 把「设置动效 + 已装备特效」同步给战报状态机（每帧调用成本极低，换设置/换皮肤立即生效）。 */
  function syncBattleFxSettings() {
    setBattleReduced(battleFx, !motionOn());
    setBattleEffect(battleFx, equippedEffectId());
  }

  /** v1.5-B：战报播报（只加视觉，不改变对局逻辑；终局/将/吃大子三档优先级）。 */
  function announceMove(info) {
    const { captured, givesCheck, status, draw, moverSide } = info;
    syncBattleFxSettings();
    if (status && (status.status === 'checkmate' || status.status === 'stalemate')) {
      resultAnnounceDelay = 0.62; // 先让「绝杀！」播报 0.62s，结算大卡再入场
      pushBattleFx(battleFx, { kind: 'mate' });
      return;
    }
    if (draw) {
      if (!draw.winner) {
        resultAnnounceDelay = 0.62;
        pushBattleFx(battleFx, { kind: 'draw', reasonText: BATTLE_DRAW_TEXT[draw.reason] || '' });
      }
      return;
    }
    if (givesCheck) {
      pushBattleFx(battleFx, { kind: pos.turn === 'red' ? 'check-take' : 'check-give' });
      return;
    }
    if (captured && BIG_CAPTURE_TYPES.indexOf(Math.abs(captured)) >= 0) {
      let label = '';
      try { label = pieceLabel(captured) || ''; } catch (err) { label = ''; }
      pushBattleFx(battleFx, moverSide === 'red'
        ? { kind: 'capture', label }
        : { kind: 'capture-taken', label });
    }
  }

  /** v1.5-A：首次进入第 4 阶+ 是否弹「棋士之约」说明卡（一次为止，设置可关）。 */
  function shouldShowGuide() {
    if (!noUndoActive()) return false;
    if (app.settings && app.settings.guide === false) return false;
    try { return !game.save.get(GUIDE_KEY, false); } catch (err) { return false; }
  }

  function dismissGuide() {
    guideOpen = false;
    try { game.save.set(GUIDE_KEY, true); } catch (err) { /* 本地存档失败不影响对局 */ }
    app.audio.play('click');
  }

  function openUndoHelp() {
    if (mode === 'over') return;
    guideOpen = false;
    helpOpen = true;
    helpT = 0;
    app.audio.play('click');
  }

  function closeUndoHelp() {
    helpOpen = false;
    helpT = 0;
    app.audio.play('click');
  }

  function recordPages() {
    return Math.max(1, Math.ceil(moveLog.length / RECORD_PAGE));
  }

  function openRecord() {
    if (mode !== 'over' || !result) return false;
    recordOpen = true;
    recordPage = 0;
    app.audio.play('chime');
    return true;
  }

  function closeRecord() {
    recordOpen = false;
    recordPage = 0;
    app.audio.play('click');
  }

  /** HUD 副标题片段（纯函数，单一来源；避免「手风手风正顺」这类重复拼接）。 */
  function hudSubParts() {
    const parts = [];
    if (level) parts.push(level.name);
    // v1.9.2：当前时间档（如「快棋 5分 · 每步60s」），让玩家一眼看到本局时限。
    if (timeControl) {
      parts.push(timeControl.name + ' ' + Math.round(timeControl.main / 60) + '分'
        + ' · 每步' + (timeControl.moveLimit || 0) + 's');
    }
    if (profile && profile.styleLabel) parts.push(profile.styleLabel);
    if (noUndoActive()) parts.push('落子无悔');
    if (profile && app.settings.mood && profile.mood && profile.mood.label) parts.push(profile.mood.label);
    if (profile && profile.growth && profile.growth.reviews > 0) parts.push('已复盘 ' + profile.growth.reviews + ' 次');
    if (!profile) parts.push('AI 棋力 ' + levelStars(levelId));
    return parts;
  }

  function resetGame(nextLevelId) {
    if (nextLevelId != null) levelId = nextLevelId;
    level = getLevel(levelId) || getLevel(1);
    aiToken += 1;
    app.ai.cancel();
    pos = createPosition();
    selected = -1;
    targets = [];
    lastMove = null;
    anim = null;
    mode = 'idle';
    confirm = null;
    result = null;
    outcome = { status: 'playing', winner: null };
    snapshots = [];
    moveLog = [];
    capturedByRed = [];
    capturedByBlack = [];
    historyKeys = [positionKey(pos)];
    historyChecks = [false];
    const requestedTc = (app.match && app.match.timeControl) || (app.settings && app.settings.timeControl) || DEFAULT_TIME_CONTROL;
    timeControl = timeControlById(requestedTc);
    clock = { red: makeClock(timeControl), black: makeClock(timeControl) };
    hint = null;
    hintUses = 3;
    hinting = false;
    coach = null;
    coachT = 0;
    toast = '';
    toastTtl = 0;
    overlayT = 0;
    aiStats = null;
    profile = loadProfile();
    memory = app.progress.aiMemory ? app.progress.aiMemory(levelId) : null;
    introT = 3.4;
    undoCount = 0;
    resultExt = null;
    feedback = null;
    ceremonyT = 0;
    ceremonySfx = {};
    rewardsOpen = false;
    rewardT = 0;
    rewardAutoT = 0;
    rewardsAutoShown = false;
    rewardPreview = null;
    resetMoveClock();
    guideOpen = false;
    guideT = 0;
    helpOpen = false;
    helpT = 0;
    recordOpen = false;
    recordPage = 0;
    reviewOpen = false;
    reviewStep = 0;
    reviewModel = null;
    reviewMoves = null;
    reviewHint = null;
    reviewHintLoading = false;
    reviewHintCache = {};
    reviewToken += 1;
    equippedFrame = equippedFrameId();
    battleFx = createBattleFx();
    resultAnnounceDelay = 0;
    checkedCount = 0;
    forecastForced = null;
    syncBattleFxSettings();
    frame.reset();
    if (noUndoActive()) {
      if (shouldShowGuide()) {
        guideOpen = true;
        guideT = 0;
      } else {
        say('第 ' + levelId + ' 阶起落子无悔 · 落子前先看对方最凶的一手', 3.2);
      }
    }
  }

  function finishGame(kind, reason) {
    if (mode === 'over') return;
    mode = 'over';
    overlayT = 0;
    // v1.9.2：时间类判负播报「超时」大字（现主要为每步超时；timeout 仅旧记录/调试兼容）。
    if (reason === 'timeout' || reason === 'moveTimeout') pushBattleFx(battleFx, { kind: 'timeout' });
    // v1.5-B：终局战报（绝杀/和棋）先播 0.62s，结算仪式延迟入场，避免大字与落印重叠
    ceremonyT = -(resultAnnounceDelay || 0);
    ceremonySfx = {};
    app.ai.cancel();
    aiToken += 1;
    hinting = false;
    coach = null;
    coachT = 0;
    const plies = moveLog.length;
    // v1.7-B：记录双方实际思考用时（主时间消耗，不含加秒）。
    const seconds = Math.max(0, Math.round(((clock.red && clock.red.used) || 0) + ((clock.black && clock.black.used) || 0)));
    const hintUsed = Math.max(0, 3 - hintUses);
    // v1.10（契约 §26）：练习局只用于练习，不写档案、不计积分/等级/奖励。
    const practice = practiceOn();
    result = {
      kind,
      reason,
      ply: plies,
      seconds,
      unlockedLevel: null,
      isRecord: false,
      practice,
    };

    // 棋士复盘：玩家赢下会「学一手」的棋阶时，把本局赢法写进棋士记忆（纯本地、同步、有上限）。
    let review = null;
    if (!practice && kind === 'win' && level && level.learn && app.settings.aiLearn && typeof app.reviewLoss === 'function') {
      try {
        const rev = app.reviewLoss({ levelId, level, moves: moveLog, finalPos: pos, playerWon: true, memory });
        if (rev && rev.memory) {
          memory = rev.memory;
          app.progress.setAiMemory(levelId, memory);
          review = rev.summary || null;
        }
      } catch (err) {
        console.warn('[play] AI review failed', err);
      }
    }

    let rec = null;
    if (!practice) rec = app.progress.recordMatch({
      levelId,
      kind,
      reason,
      plies,
      seconds,
      undo: undoCount,
      hint: hintUsed,
      day: typeof app.today === 'function' ? app.today() : undefined,
      // v1.7-B：对局时间档（fast/standard/long），用于记录与 v1.7-C 段位积分倍率。
      timeControl: timeControl.id,
      // v1.5-A 数据通道：逐手中文记谱（无个人信息），供结算复盘/导出/上传复核。
      moves: moveLog.map((m) => m.notation),
      // v1.5-B（契约 §16.4/§16.5）：战报里程碑数据（只用于外观解锁，不影响棋局）
      captures: capturedByRed.length,
      mateDelivered: kind === 'win' && (reason === 'checkmate' || reason === 'stalemate'),
      checked: checkedCount,
    });
    result.unlockedLevel = rec ? rec.unlockedLevel || null : null;
    resultExt = practice ? {
      // 练习局：结算卡只显示「练习局」说明，不带任何积分/成就/外观/成长数据。
      practice: true,
      achievements: [],
      cosmetics: [],
      titleUp: null,
      title: app.progress.title,
      ratingDelta: 0,
      player: null,
      dailyFirstWin: false,
      review: null,
      insight: null,
      stats: app.progress.stats,
      points: null,
      timeControl: timeControl.id,
    } : {
      achievements: rec.achievements || [],
      cosmetics: rec.cosmetics || [],
      titleUp: rec.titleUp || null,
      title: rec.title || app.progress.title,
      ratingDelta: rec.ratingDelta || 0,
      player: rec.player || app.progress.player,
      dailyFirstWin: !!rec.dailyFirstWin,
      review,
      insight: review && review.insight ? review.insight : null,
      stats: app.progress.stats,
      // v1.7-C（契约 §19.3）：本局段位积分变化（结算加分行/升段提示用）。
      points: rec.points || null,
      timeControl: timeControl.id,
    };

    // 本局收获（新外观/成就/棋士画像/称号）→ 结算后自动弹出，可一键装备
    const rewards = practice ? [] : buildRewards(rec);
    resultExt.rewards = rewards;
    resultExt.rewardsSeen = false;
    // v1.5-B：单局最多解锁 1 件外观；其余达标件留待后续对局。结算展示「下一件外观」进度。
    if (!practice) {
      try { resultExt.nextCosmetic = app.progress.nextCosmetic(); } catch (err) { resultExt.nextCosmetic = null; }
      try { resultExt.cosmeticsQueued = app.progress.cosmeticBacklog ? app.progress.cosmeticBacklog() : 0; } catch (err) { resultExt.cosmeticsQueued = 0; }
    } else {
      resultExt.nextCosmetic = null;
      resultExt.cosmeticsQueued = 0;
    }
    rewardsOpen = false;
    rewardT = 0;
    rewardPreview = null;
    rewardsAutoShown = false;
    rewardAutoT = rewards.length ? 2.2 : 0;

    // v1.7-A（契约 §17.3）：冻结本局着法并清空复盘状态（复盘只读；后续结算状态变化不影响）。
    reviewMoves = moveLog.map((m) => ({
      side: m.side, from: m.from, to: m.to, notation: m.notation,
      captured: m.captured | 0, check: !!m.check,
    }));
    reviewModel = null;
    reviewOpen = false;
    reviewStep = 0;
    reviewHint = null;
    reviewHintLoading = false;
    reviewHintCache = {};
    reviewToken += 1;

    // 仪式音效（按时间点触发，避免堆在一起）
    if (kind === 'win') app.audio.play('win');
    else app.audio.play('lose');
  }

  function pushSnapshot() {
    snapshots.push({
      pos: clonePosition(pos),
      selected,
      lastMove: lastMove ? { from: lastMove.from, to: lastMove.to } : null,
      capturedByRed: capturedByRed.slice(),
      capturedByBlack: capturedByBlack.slice(),
      keyLen: historyKeys.length,
      logLen: moveLog.length,
    });
  }

  /** 执行一步棋：更新局面/历史/动画/音效/胜负判定，返回是否终局。 */
  function commitMove(from, to, moverSide) {
    if (!isLegalMove(pos, { from, to })) return false;
    pushSnapshot();
    const movingPiece = pos.board[from];
    const captured = pos.board[to];
    const prev = pos;
    const notation = moveToChinese(prev, { from, to });
    pos = applyMove(prev, { from, to });
    lastMove = { from, to };
    selected = -1;
    targets = [];
    historyKeys.push(positionKey(pos));
    // v1.5-A 修复：applyMove 后 pos.turn 已是「被将方」，原来的 opposite(pos.turn) 指向走子方，
    // 合法着法下恒为 false —— 导致将军 toast/音效/棋谱「!」/长将判负（historyChecks）全链路失效。
    const givesCheck = isInCheck(pos, pos.turn);
    if (givesCheck && pos.turn === 'red') checkedCount += 1; // v1.5-B：本局被将军次数（涟漪条件）
    historyChecks.push(givesCheck);
    moveLog.push({ side: moverSide, notation, check: givesCheck, from, to, captured });
    // v1.9.2：每步加秒已下线（总时间照常扣除），走子不再回补时间。
    coach = null;
    coachT = 0;
    forecastForced = null;
    hint = null;

    if (captured) {
      if (moverSide === 'red') capturedByRed.push(captured);
      else capturedByBlack.push(captured);
    }
    if (animEnabled) {
      anim = { from, to, piece: movingPiece, captured, elapsed: 0, duration: captured ? 0.24 : 0.19 };
    } else {
      anim = null;
    }
    frame.notify(captured ? 'capture' : 'move', { from, to, sq: to, piece: captured || movingPiece });
    app.audio.play(captured ? 'capture' : 'move');
    if (givesCheck) {
      frame.notify('check', { side: pos.turn });
      app.audio.play('check');
      // v1.5-A：区分「我方被将」与「我方将士对方」，玩家一眼知道该谁解将
      if (pos.turn === 'red') say('你被将军，请解将', 1.9);
      else say('将军！', 1.4);
    }

    const status = getGameStatus(pos);
    const draw = detectDraw(pos, historyKeys, historyChecks);
    outcome = { status: status.status, winner: status.winner, draw };
    // v1.5-B：战报播报（绝杀/和棋/将军/吃大子；在结算状态落定后按优先级只播一条）
    announceMove({ captured, givesCheck, status, draw, moverSide });
    if (status.status === 'checkmate') {
      finishGame(status.winner === 'red' ? 'win' : 'lose', 'checkmate');
      return true;
    }
    if (status.status === 'stalemate') {
      // 中国象棋：困毙判负
      finishGame(status.winner === 'red' ? 'win' : 'lose', 'stalemate');
      return true;
    }
    if (draw) {
      if (draw.winner) finishGame(draw.winner === 'red' ? 'win' : 'lose', draw.reason);
      else finishGame('draw', draw.reason);
      return true;
    }
    // v1.5-A：局面第二次出现时明确提示，避免玩家把后面的「判和」当成 bug。
    const currentKey = historyKeys[historyKeys.length - 1];
    let occurrences = 0;
    for (const key of historyKeys) if (key === currentKey) occurrences += 1;
    if (occurrences === 2) say('局面第二次出现 · 再重复一次将判和', 2.8);
    if (pos.turn === 'black') {
      if (aiAuto) requestAiMove();
      else mode = 'idle';
    } else {
      mode = 'idle';
      // v1.9：轮到玩家新的一步 → 每步倒计时重置为完整上限（AI 落子后）。
      resetMoveClock();
    }
    return false;
  }

  /** v1.9.2（契约 §25）：当前这一步的玩家上限——总时间用尽后保底 30s；
   *  玩家前 3 步（自己的回合）30s；之后按档位 1/2/3 分钟。 */
  function currentMoveLimit() {
    const tc = timeControl || {};
    const floor = tc.floorLimit || 30;
    if (clock.red.main <= 0) return floor;
    const redMoves = moveLog.reduce((n, m) => n + (m.side === 'red' ? 1 : 0), 0);
    if (redMoves < (tc.openingMoves || 0)) return tc.openingMoveLimit || floor;
    return tc.moveLimit || floor;
  }

  /** v1.9.2：重置玩家本步倒计时（开局 / AI 落子后 / 悔棋后）。 */
  function resetMoveClock() {
    moveLimit = currentMoveLimit();
    moveLeft = moveLimit;
    moveWarnLevel = 0;
  }

  /** 每步倒计时是否正在走（确认弹层 / 结算 / 引导卡期间暂停）。 */
  function moveClockActive() {
    return !result && mode !== 'over' && mode !== 'confirm' && pos.turn === 'red' && moveLimit > 0;
  }

  /** v1.9：扣玩家每步倒计时；到 0 → 每步超时判负（与总时间池超时区分原因）。 */
  function tickMoveClock(dt) {
    if (!moveClockActive()) return;
    moveLeft = Math.max(0, moveLeft - dt);
    if (moveLeft <= 10 && moveWarnLevel < 1) {
      moveWarnLevel = 1;
      say('每步限时还剩 10 秒', 2);
    }
    if (moveLeft <= 5 && moveWarnLevel < 2) {
      moveWarnLevel = 2;
      say('每步限时还剩 5 秒，抓紧落子', 2.4);
    }
    if (moveLeft <= 0) finishGame('lose', 'moveTimeout');
  }

  /** v1.7-B：扣当前行棋方总时间；v1.9.2：耗尽不再判负，改进入「每步保底」模式（§18.3 timeout 作废）。 */
  function tickClock(side, dt) {
    const c = clock[side];
    if (!c || result) return;
    c.used += dt;
    if (c.main <= 0) return;
    c.main = Math.max(0, c.main - dt);
    if (c.main <= 0) onPoolEmpty(side);
  }

  /** v1.9.2：总时间用尽 → 本步立即获得完整保底时长，之后每步保底；不判负。 */
  function onPoolEmpty(side) {
    const floor = (timeControl && timeControl.floorLimit) || 30;
    if (side === 'red') {
      moveLimit = floor;
      moveLeft = floor;
      moveWarnLevel = 0;
      say('总时间用尽 · 每步保底 ' + floor + ' 秒', 3.2);
    }
  }

  function requestAiMove() {
    if (mode === 'over' || exited) return;
    mode = 'thinking';
    aiThinkStart = game.time;
    dotsT = 0;
    const token = ++aiToken;
    const startedAt = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
    const persona = profile ? {
      timeMs: profile.params.timeMs,
      depth: profile.params.depth,
      blunder: profile.params.blunder,
      noise: profile.params.noise,
      seed: (levelId * 7919 + historyKeys.length * 104729 + ((profile.mood && profile.mood.qi) || 50)) >>> 0,
      avoidBook: !!profile.avoidBook,
      badMoves: profile.badMoves || [],
      motifKey: profile.motifKey || null,
    } : null;
    app.ai.think(pos, levelId, { keys: historyKeys.slice(), level, persona })
      .then((res) => {
        if (token !== aiToken || mode === 'over' || exited) return;
        const elapsedMs = ((typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now()) - startedAt;
        const wait = Math.max(0, 420 - elapsedMs);
        const apply = () => {
          if (token !== aiToken || mode === 'over' || exited) return;
          let move = res && res.move;
          const legal = generateMoves(pos);
          if (!move || !legal.some((m) => m.from === move.from && m.to === move.to)) {
            if (res && res.move) console.warn('[play] AI returned illegal move, fallback', res.move);
            move = legal.length ? { from: legal[0].from, to: legal[0].to } : null;
          }
          if (!move) { mode = 'idle'; return; }
          aiStats = res && res.stats ? res.stats : null;
          const terminal = commitMove(move.from, move.to, 'black');
          if (!terminal) mode = 'idle';
        };
        if (wait > 0) setTimeout(apply, wait);
        else apply();
      })
      .catch((err) => {
        console.error('[play] AI failed', err);
        if (token !== aiToken || mode === 'over') return;
        const legal = generateMoves(pos);
        if (legal.length) { commitMove(legal[0].from, legal[0].to, 'black'); }
        mode = 'idle';
        say('电脑思考超时，已自动落子', 2);
      });
  }

  function undo() {
    if (mode === 'over') return;
    // v1.4 落子无悔：第 4 阶起悔棋关闭（点击打开完整说明面板，不改变棋局）
    // v1.9：悔棋在 1-3 阶就是悔棋——不再因「悔棋之约」变成重开（玩家反复反馈的真实缺陷）。
    if (noUndoActive()) { openUndoHelp(); return; }
    if (mode === 'thinking') {
      aiToken += 1;
      app.ai.cancel();
    }
    if (!snapshots.length) { say('还没走棋，无法悔棋'); return; }
    // 悔棋语义（契约 §14.2 / F-20261205-08）：只回退一个回合 = 玩家自己的一手 + AI 的回应，
    // 回到「上一回合自己行棋前」；连续点悔棋才逐回合回退，绝不一次跳回开局。
    // 根因：旧实现条件写成 pos.turn，而循环里只更新 snap 不更新 pos —— 条件恒为真，
    // 一路 pop 到空数组，于是「点一次悔棋直接回到开局」，且旧测试只摆 1 个回合（buggy 与正确行为重合）没抓到。
    let snap = snapshots.pop();
    while (snap.pos.turn !== 'red' && snapshots.length) snap = snapshots.pop();
    pos = snap.pos;
    selected = -1;
    targets = [];
    anim = null;
    mode = 'idle';
    confirm = null;
    lastMove = snap.lastMove;
    capturedByRed = snap.capturedByRed.slice();
    capturedByBlack = snap.capturedByBlack.slice();
    historyKeys.length = snap.keyLen;
    historyChecks.length = snap.keyLen;
    moveLog.length = snap.logLen;
    outcome = { status: 'playing', winner: null };
    hint = null;
    forecastForced = null;
    undoCount += 1;
    resetMoveClock();
    app.audio.play('click');
    say('已悔棋', 1.2);
    if (pos.turn === 'black' && aiAuto) requestAiMove();
  }

  function requestHint() {
    if (hinting) { say('军师正在推演…', 1.2); return; }
    if (mode !== 'idle' || pos.turn !== 'red') return;
    // v1.10（契约 §26）：练习模式不消耗次数，提示不限次。
    if (!practiceOn()) {
      if (hintUses <= 0) { say('本局提示次数已用完'); return; }
      hintUses -= 1;
    }
    hinting = true;
    coach = null;
    coachT = 0;
    forecastForced = null;
    hint = null;
    say('军师推演中…', 3.2);
    app.audio.play('click');
    const token = ++aiToken;
    // v1.4 军师点拨：最强棋力（第 10 阶）算一手，并把「为什么」讲给玩家听。
    let pending = null;
    try {
      pending = app.ai.coach(pos, { keys: historyKeys.slice(), ply: moveLog.length });
    } catch (err) {
      pending = null;
    }
    if (!pending || typeof pending.then !== 'function') {
      hinting = false;
      say('提示暂不可用，这一手靠你自己判断', 2);
      return;
    }
    pending.then((res) => {
      if (token !== aiToken) return;
      hinting = false;
      if (mode === 'over' || !res || res.cancelled) return;
      if (res.move && res.lesson) {
        let notation = res.lesson.notation || '';
        if (!notation) { try { notation = moveToChinese(pos, res.move); } catch (err) { notation = ''; } }
        hint = { from: res.move.from, to: res.move.to, ttl: 14, uses: hintUses, notation };
        coach = res.lesson;
        coachT = 0;
        app.audio.play('select');
      } else {
        say('军师也无解，这一手要靠你自己判断', 2.2);
      }
    }).catch(() => {
      hinting = false;
      say('提示失败，稍后再试', 1.6);
    });
  }

  function openConfirm(type) {
    if (mode === 'over') return;
    if (mode === 'thinking') {
      aiToken += 1;
      app.ai.cancel();
      resumeAiOnClose = true;
    } else {
      resumeAiOnClose = false;
    }
    confirm = { type };
    mode = 'confirm';
  }

  function closeConfirm() {
    confirm = null;
    mode = 'idle';
    if (resumeAiOnClose && pos.turn === 'black' && !result && aiAuto) {
      resumeAiOnClose = false;
      requestAiMove();
    }
  }

  const FEEDBACK_LABELS = { tooHard: '太难了', justRight: '刚好', tooEasy: '太简单' };

  function feedbackChips() {
    const kinds = ['tooHard', 'justRight', 'tooEasy'];
    const list = [];
    for (let i = 0; i < kinds.length; i += 1) {
      list.push({
        id: kinds[i],
        label: FEEDBACK_LABELS[kinds[i]],
        rect: { x: 38 + i * 94, y: 444, w: 88, h: 24 },
      });
    }
    return list;
  }

  function chooseFeedback(kind) {
    if (feedback === kind || !FEEDBACK_LABELS[kind]) return;
    feedback = kind;
    try { app.progress.recordFeedback(kind); } catch (err) {}
    app.audio.play('chime');
  }

  function tickCeremonySfx() {
    const ext = resultExt || {};
    const ach = ext.achievements || [];
    const cos = ext.cosmetics || [];
    if (!ceremonySfx.stamp && ceremonyT >= 0.3) { ceremonySfx.stamp = true; app.audio.play('stamp'); }
    if (!ceremonySfx.gong && result && result.kind === 'win' && levelId === 10 && ceremonyT >= 0.18) {
      ceremonySfx.gong = true;
      app.audio.play('gong');
    }
    if (!ceremonySfx.chime && ceremonyT >= 0.62 && (ach.length || ext.titleUp || ext.dailyFirstWin)) {
      ceremonySfx.chime = true;
      app.audio.play('chime');
    }
    if (!ceremonySfx.paper && ceremonyT >= 0.86 && cos.length) {
      ceremonySfx.paper = true;
      app.audio.play('paper');
    }
    if (!ceremonySfx.learn && ceremonyT >= 1.0 && ext.review) {
      ceremonySfx.learn = true;
      app.audio.play('learn');
    }
  }

  function afterOverlayTap(x, y) {
    if (!result) return;
    // v1.5-B：终局战报延迟入场期间，结算按钮尚未可见，不接受点击（防误触）
    if (ceremonyT < 0.12) return;
    // v1.7-A：结算面板「复盘本局」入口（有棋谱才可点）
    if (ceremonyT >= 0.55 && reviewMoves && reviewMoves.length > 0 && hit(REVIEW_ENTRY, x, y)) {
      openReview();
      return;
    }
    for (const chip of feedbackChips()) {
      if (hit(chip.rect, x, y)) {
        chooseFeedback(chip.id);
        return;
      }
    }
    const rewards = (resultExt && resultExt.rewards) || [];
    if (rewards.length && hit({ x: 48, y: 472, w: 264, h: 24 }, x, y)) { openRewards(); return; }
    const btns = resultButtons();
    for (const b of btns) {
      if (!hit(b.rect, x, y)) continue;
      app.audio.play('click');
      if (b.id === 'rematch') { app.startMatch(levelId); return; }
      if (b.id === 'levels') { app.exitToLevels(); return; }
      if (b.id === 'collection') { app.openCollection('honor'); return; }
      if (b.id === 'next') { app.startMatch(levelId + 1); return; }
      if (b.id === 'record') { openRecord(); return; }
    }
  }

  /** 本局棋谱面板：翻页 / 关闭 / 点面板外收起。 */
  function afterRecordTap(x, y) {
    if (hit(RECORD_CLOSE, x, y)) { closeRecord(); return; }
    if (hit(RECORD_PREV, x, y)) {
      if (recordPage > 0) { recordPage -= 1; app.audio.play('click'); }
      return;
    }
    if (hit(RECORD_NEXT, x, y)) {
      if (recordPage < recordPages() - 1) { recordPage += 1; app.audio.play('click'); }
      return;
    }
    if (!hit(RECORD_PANEL, x, y)) closeRecord();
  }

  /** v1.3 换低一阶建议：同一阶连败 >=2 局且非前两阶时，结算面板提示可先打上一阶找手感（只是建议，不影响解锁）。 */
  function lossSuggestion() {
    if (!result || result.kind !== 'lose') return null;
    const current = Math.max(1, Math.min(LEVELS.length, Math.floor(Number(levelId) || 1)));
    if (current <= 2) return null;
    let losses = 0;
    try { losses = app.progress.lossCount(current) || 0; } catch (err) { losses = 0; }
    if (losses < 2) return null;
    const target = getLevel(current - 1);
    return { levelId: current - 1, name: target ? target.name : '上一阶' };
  }

  function resultButtons() {
    const list = [];
    // v1.5-A：和棋结算明确给「本局棋谱」入口（三次重复/自然限着可逐手复盘）
    if (result && result.kind === 'draw') {
      list.push({ id: 'rematch', label: '再战一局', rect: { x: 60, y: 504, w: 240, h: 40 }, primary: true });
      list.push({ id: 'levels', label: '返回选关', rect: { x: 60, y: 552, w: 116, h: 34 } });
      list.push({ id: 'record', label: '本局棋谱', rect: { x: 184, y: 552, w: 116, h: 34 } });
      return list;
    }
    const reachable = result && result.unlockedLevel && result.unlockedLevel <= LEVELS.length;
    if (reachable) {
      list.push({ id: 'next', label: '挑战第 ' + result.unlockedLevel + ' 阶 ›', rect: { x: 60, y: 504, w: 240, h: 40 }, primary: true });
      list.push({ id: 'rematch', label: '再来一局', rect: { x: 60, y: 552, w: 116, h: 34 } });
      list.push({ id: 'levels', label: '返回选关', rect: { x: 184, y: 552, w: 116, h: 34 } });
    } else {
      list.push({ id: 'rematch', label: '再战一局', rect: { x: 60, y: 504, w: 240, h: 40 }, primary: true });
      list.push({ id: 'levels', label: '返回选关', rect: { x: 60, y: 552, w: 116, h: 34 } });
      list.push({ id: 'collection', label: '棋缘 · 荣誉', rect: { x: 184, y: 552, w: 116, h: 34 } });
    }
    return list;
  }

  // ---------------- v1.2 本局收获（弹层 / 一键装备 / 悔棋之约） ----------------

  /** 把 recordMatch 的解锁结果整理成展示卡片：外观优先（可立即装备），其次棋士画像、成就、称号。 */
  function buildRewards(rec) {
    const list = [];
    const rewards = rec || {};
    for (const c of (rewards.cosmetics || [])) {
      list.push({ type: 'cosmetic', id: c.id, name: c.name, desc: c.desc || '', cosmeticKind: c.type || 'board', equipped: false });
    }
    for (const m of (rewards.masters || [])) {
      const lv = getLevel(m.levelId) || {};
      list.push({
        type: 'master', id: m.id, levelId: m.levelId,
        name: '棋士画像 · ' + (lv.master || ('第 ' + m.levelId + ' 阶')),
        desc: (lv.styleLabel ? lv.styleLabel + ' · ' : '') + '首次击败解锁',
        equipped: false,
      });
    }
    for (const a of (rewards.achievements || [])) {
      list.push({ type: 'achievement', id: a.id, name: a.name, icon: a.icon || '成', desc: a.desc || '' });
    }
    if (rewards.titleUp) list.push({ type: 'title', id: rewards.titleUp.to.id, name: rewards.titleUp.to.name, desc: '称号晋升' });
    return list;
  }

  function rewardCardRects() {
    const items = (resultExt && resultExt.rewards) || [];
    const shown = Math.min(3, items.length);
    const list = [];
    for (let i = 0; i < shown; i += 1) list.push({ index: i, rect: { x: 40, y: 122 + i * 80, w: 280, h: 72 } });
    return list;
  }

  function equipButtonRect(cardRect) {
    return { x: cardRect.x + cardRect.w - 84, y: cardRect.y + 22, w: 74, h: 28 };
  }

  const REWARD_PRIMARY = { x: 76, y: 480, w: 208, h: 40 };
  const REWARD_SECONDARY = { x: 116, y: 526, w: 128, h: 30 };

  function collectionTabForRewards() {
    const items = (resultExt && resultExt.rewards) || [];
    if (items.some((r) => r.type === 'cosmetic')) return 'skins';
    if (items.some((r) => r.type === 'master')) return 'grove';
    return 'honor';
  }

  function openRewards() {
    const items = (resultExt && resultExt.rewards) || [];
    if (mode !== 'over' || !items.length) return false;
    rewardsOpen = true;
    rewardsAutoShown = true;
    rewardT = 0;
    app.audio.play('chime');
    if (items.some((r) => r.type === 'cosmetic')) {
      setTimeout(() => { if (!exited && rewardsOpen) app.audio.play('paper'); }, 220);
    }
    return true;
  }

  function markRewardsSeen() {
    const items = (resultExt && resultExt.rewards) || [];
    for (const r of items) {
      try {
        if (r.type === 'achievement') app.progress.markSeen('achievement', r.id);
        else if (r.type === 'cosmetic') app.progress.markSeen('cosmetic', r.id);
        else if (r.type === 'master') app.progress.markSeen('master', r.id);
      } catch (err) { /* 未读标记失败不影响对局 */ }
    }
    if (resultExt) resultExt.rewardsSeen = true;
  }

  function closeRewards() {
    if (!rewardsOpen) return;
    rewardsOpen = false;
    rewardT = 0;
    markRewardsSeen();
    app.audio.play('click');
  }

  function equipReward(id) {
    const items = (resultExt && resultExt.rewards) || [];
    const item = items.find((r) => r.type === 'cosmetic' && r.id === id);
    if (!item) return false;
    let ok = false;
    try { ok = app.progress.equipCosmetic(id); } catch (err) { ok = false; }
    if (!ok) return false;
    item.equipped = true;
    rewardPreview = { kind: item.cosmeticKind, id, name: item.name };
    app.audio.play('paper');
    return true;
  }

  function afterRewardTap(x, y) {
    for (const it of rewardCardRects()) {
      const item = ((resultExt && resultExt.rewards) || [])[it.index];
      if (!item) continue;
      if (item.type === 'cosmetic' && hit(equipButtonRect(it.rect), x, y)) { equipReward(item.id); return; }
      if (item.type === 'master' && hit(equipButtonRect(it.rect), x, y)) {
        const tab = 'grove';
        closeRewards();
        app.openCollection(tab);
        return;
      }
    }
    if (hit(REWARD_PRIMARY, x, y)) { closeRewards(); return; }
    if (hit(REWARD_SECONDARY, x, y)) {
      const tab = collectionTabForRewards();
      closeRewards();
      app.openCollection(tab);
    }
  }

  /** 装备后的小样预览：直接画新棋盘底色/棋子材质，让玩家立刻看到区别。 */
  function drawMiniPreview(ctx, x, y, w, h) {
    if (!rewardPreview) return;
    ctx.save();
    if (rewardPreview.kind === 'board') {
      const token = boardSkinById(rewardPreview.id);
      const grad = (token.surface && token.surface.grad) || ['#f4e5c0', '#ecd6a9', '#d3b27c'];
      const g = ctx.createLinearGradient(x, y, x + w, y + h);
      const stops = Math.max(2, Math.min(4, grad.length));
      for (let i = 0; i < stops; i += 1) g.addColorStop(i / (stops - 1), grad[i]);
      roundRect(ctx, x, y, w, h, 6);
      ctx.fillStyle = g;
      ctx.fill();
      ctx.strokeStyle = (token.grid && token.grid.line) || 'rgba(88,55,24,0.82)';
      ctx.lineWidth = 1;
      for (let i = 1; i < 4; i += 1) {
        ctx.beginPath();
        ctx.moveTo(x + (w / 4) * i, y + 3);
        ctx.lineTo(x + (w / 4) * i, y + h - 3);
        ctx.stroke();
      }
      for (let j = 1; j < 3; j += 1) {
        ctx.beginPath();
        ctx.moveTo(x + 3, y + (h / 3) * j);
        ctx.lineTo(x + w - 3, y + (h / 3) * j);
        ctx.stroke();
      }
      const face = (pieceSkinById('piece.ivory').faces || {}).red;
      const faceB = (pieceSkinById('piece.ivory').faces || {}).black;
      drawMiniPiece(ctx, x + w * 0.32, y + h * 0.45, 9, face ? face[1] : '#f6e5bd', '帅', '#a3281a', (token.grid && token.grid.outer) || 'rgba(84,52,22,0.9)');
      drawMiniPiece(ctx, x + w * 0.68, y + h * 0.6, 9, faceB ? faceB[1] : '#f1e4c6', '将', '#272118', (token.grid && token.grid.outer) || 'rgba(84,52,22,0.9)');
    } else {
      const token = pieceSkinById(rewardPreview.id);
      const ring = token.preview ? token.preview.ring : '#7d5226';
      const textColor = token.preview ? token.preview.text : '#a3281a';
      const face = (token.faces || {}).red ? token.faces.red[1] : '#f6e5bd';
      const faceB = (token.faces || {}).black ? token.faces.black[1] : '#f1e4c6';
      drawMiniPiece(ctx, x + 26, y + h / 2, 12, face, '帅', textColor, ring);
      drawMiniPiece(ctx, x + 56, y + h / 2, 12, faceB, '车', textColor, ring);
      roundRect(ctx, x + 84, y + 8, 30, 16, 4);
      ctx.fillStyle = 'rgba(244,230,200,0.10)';
      ctx.fill();
      ctx.fillStyle = 'rgba(139,122,94,0.9)';
      ctx.font = '8px "CJK", serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('材质', x + 99, y + 16.5);
    }
    ctx.restore();
  }

  function drawMiniPiece(ctx, cx, cy, r, face, label, textColor, ring) {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = face;
    ctx.fill();
    ctx.strokeStyle = ring;
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.fillStyle = textColor;
    ctx.font = '700 ' + Math.round(r * 1.05) + 'px "CJK", "Noto Serif CJK SC", serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, cx, cy + 0.5);
  }

  function drawRewardCardIcon(ctx, item, r) {
    const cx = r.x + 34;
    const cy = r.y + r.h / 2;
    if (item.type === 'cosmetic') {
      if (item.cosmeticKind === 'board') {
        const token = boardSkinById(item.id);
        const grad = (token.surface && token.surface.grad) || ['#e8d2a4', '#c6a267'];
        roundRect(ctx, cx - 13, cy - 13, 26, 26, 5);
        ctx.fillStyle = grad[0];
        ctx.fill();
        ctx.strokeStyle = (token.preview && token.preview.ring) || 'rgba(84,52,22,0.9)';
        ctx.lineWidth = 1.4;
        roundRect(ctx, cx - 13, cy - 13, 26, 26, 5);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(cx - 8, cy + 5);
        ctx.lineTo(cx + 8, cy - 5);
        ctx.moveTo(cx - 8, cy - 5);
        ctx.lineTo(cx + 8, cy + 5);
        ctx.stroke();
      } else {
        const token = pieceSkinById(item.id);
        const ring = token.preview ? token.preview.ring : '#7d5226';
        const textColor = token.preview ? token.preview.text : '#a3281a';
        const face = (token.faces || {}).red ? token.faces.red[1] : '#f6e5bd';
        drawMiniPiece(ctx, cx, cy, 13, face, '帅', textColor, ring);
      }
      return;
    }
    const isAchievement = item.type === 'achievement';
    const isMaster = item.type === 'master';
    ctx.fillStyle = isAchievement ? 'rgba(179,39,27,0.9)' : isMaster ? 'rgba(150,120,60,0.9)' : 'rgba(217,164,65,0.9)';
    roundRect(ctx, cx - 13, cy - 13, 26, 26, 5);
    ctx.fill();
    ctx.strokeStyle = 'rgba(248,236,210,0.55)';
    ctx.lineWidth = 1;
    roundRect(ctx, cx - 13, cy - 13, 26, 26, 5);
    ctx.stroke();
    ctx.fillStyle = '#f8ecd2';
    ctx.font = '700 13px "CJK", "Noto Serif CJK SC", serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(isAchievement ? (item.icon || '成') : isMaster ? '像' : '号', cx, cy + 0.5);
  }

  function drawRewardOverlay(ctx) {
    const items = (resultExt && resultExt.rewards) || [];
    if (!items.length) return;
    const fade = Math.min(1, rewardT / 0.16);
    ctx.save();
    ctx.globalAlpha = fade;
    ctx.fillStyle = 'rgba(6,4,2,0.74)';
    ctx.fillRect(0, 0, VIEW.width, VIEW.height);
    const p = REWARD_PANEL;
    const g = ctx.createLinearGradient(p.x, p.y, p.x, p.y + p.h);
    g.addColorStop(0, '#2c2114');
    g.addColorStop(0.5, '#1e160d');
    g.addColorStop(1, '#120c08');
    ctx.fillStyle = g;
    ctx.strokeStyle = 'rgba(217,164,65,0.55)';
    ctx.lineWidth = 1.4;
    ctx.shadowColor = 'rgba(0,0,0,0.75)';
    ctx.shadowBlur = 26;
    ctx.shadowOffsetY = 10;
    roundRect(ctx, p.x, p.y, p.w, p.h, 16);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(217,164,65,0.16)';
    ctx.lineWidth = 1;
    roundRect(ctx, p.x + 5, p.y + 5, p.w - 10, p.h - 10, 13);
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#f3d28c';
    ctx.font = '700 20px "CJK", "Noto Serif CJK SC", serif';
    ctx.fillText('本 局 收 获', 180, p.y + 32);
    ctx.fillStyle = 'rgba(185,166,132,0.9)';
    ctx.font = '9px "CJK", serif';
    ctx.fillText('已记入棋缘 · 点「装备」立即生效', 180, p.y + 50);

    const rects = rewardCardRects();
    for (let i = 0; i < rects.length; i += 1) {
      const it = rects[i];
      const item = items[it.index];
      if (!item) continue;
      const cardA = Math.max(0, Math.min(1, (rewardT - 0.06 - i * 0.05) / 0.18));
      if (cardA <= 0.01) continue;
      ctx.save();
      ctx.globalAlpha = fade * cardA;
      const r = it.rect;
      ctx.fillStyle = 'rgba(244,230,200,0.055)';
      roundRect(ctx, r.x, r.y, r.w, r.h, 10);
      ctx.fill();
      ctx.strokeStyle = 'rgba(217,164,65,0.24)';
      ctx.lineWidth = 1;
      roundRect(ctx, r.x, r.y, r.w, r.h, 10);
      ctx.stroke();
      drawRewardCardIcon(ctx, item, r);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
      ctx.fillStyle = '#f0e2c4';
      ctx.font = '700 12.5px "CJK", "Noto Serif CJK SC", serif';
      ctx.fillText(item.name, r.x + 58, r.y + 26);
      ctx.fillStyle = 'rgba(185,166,132,0.9)';
      ctx.font = '9px "CJK", serif';
      const desc = (item.desc || '').length > 24 ? item.desc.slice(0, 24) + '…' : (item.desc || '');
      ctx.fillText(desc, r.x + 58, r.y + 46);
      ctx.fillStyle = 'rgba(139,122,94,0.9)';
      ctx.font = '8px "CJK", serif';
      const typeLabel = item.type === 'achievement' ? '成就' : item.type === 'cosmetic' ? '外观' : item.type === 'master' ? '棋士画像' : '称号';
      ctx.fillText(typeLabel, r.x + 58, r.y + 61);
      if (item.type === 'cosmetic' || item.type === 'master') {
        const b = equipButtonRect(r);
        const equipped = !!item.equipped;
        ctx.fillStyle = equipped ? 'rgba(217,164,65,0.16)' : 'rgba(168,72,36,0.92)';
        roundRect(ctx, b.x, b.y, b.w, b.h, 8);
        ctx.fill();
        ctx.strokeStyle = equipped ? 'rgba(217,164,65,0.55)' : 'rgba(240,186,110,0.7)';
        ctx.lineWidth = 1;
        roundRect(ctx, b.x, b.y, b.w, b.h, 8);
        ctx.stroke();
        ctx.fillStyle = equipped ? '#e8bc70' : '#fdf1d6';
        ctx.font = '700 11px "CJK", "Noto Serif CJK SC", serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(equipped ? '已装备' : (item.type === 'master' ? '看看' : '装备'), b.x + b.w / 2, b.y + b.h / 2 + 0.5);
      }
      ctx.restore();
    }

    if (items.length > rects.length) {
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      ctx.fillStyle = 'rgba(185,166,132,0.85)';
      ctx.font = '9px "CJK", serif';
      ctx.fillText('另 ' + (items.length - rects.length) + ' 项已收入棋缘', 180, 358);
    }

    // v1.5-B（契约 §16.4/§16.5）：单局最多解锁 1 件外观 → 展示「下一件外观」进度条。
    // 布局：卡片区 122..354（3 张）→ 另 +N 项 358 → 预览区 378..424 → 进度条放 440 → 主按钮 480。
    const nextCos = resultExt ? resultExt.nextCosmetic : null;
    if (nextCos) {
      const textY = 440;
      const barY = textY + 6;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      ctx.fillStyle = 'rgba(200,180,140,0.92)';
      ctx.font = '9px "CJK", serif';
      const ratioText = nextCos.need > 0 ? '  ' + nextCos.have + '/' + nextCos.need : '';
      ctx.fillText('下一件外观 · ' + nextCos.name + ratioText, 180, textY);
      const barX = 60;
      const barW = 240;
      ctx.fillStyle = 'rgba(217,164,65,0.16)';
      roundRect(ctx, barX, barY, barW, 4, 2);
      ctx.fill();
      const fillW = Math.max(3, barW * Math.max(0, Math.min(1, Number(nextCos.ratio) || 0)));
      ctx.fillStyle = '#e8bc70';
      roundRect(ctx, barX, barY, fillW, 4, 2);
      ctx.fill();
    }

    if (rewardPreview) {
      ctx.fillStyle = 'rgba(217,164,65,0.06)';
      roundRect(ctx, 48, 378, 264, 46, 8);
      ctx.fill();
      drawMiniPreview(ctx, 56, 383, 116, 36);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#e8bc70';
      ctx.font = '600 10.5px "CJK", "Noto Serif CJK SC", serif';
      ctx.fillText('已换上 · ' + (rewardPreview.name || ''), 182, 396);
      ctx.fillStyle = 'rgba(139,122,94,0.9)';
      ctx.font = '8.5px "CJK", serif';
      ctx.fillText('下一局立刻可见', 182, 412);
    }

    if (!rewardPreview) {
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      ctx.fillStyle = 'rgba(139,122,94,0.85)';
      ctx.font = '9px "CJK", serif';
      ctx.fillText('点「装备」立即换上 · 其余收获已记入棋缘', 180, 400);
    }

    // 收下
    ctx.fillStyle = 'rgba(168,72,36,0.94)';
    roundRect(ctx, REWARD_PRIMARY.x, REWARD_PRIMARY.y, REWARD_PRIMARY.w, REWARD_PRIMARY.h, 10);
    ctx.fill();
    ctx.strokeStyle = 'rgba(240,186,110,0.75)';
    ctx.lineWidth = 1.4;
    roundRect(ctx, REWARD_PRIMARY.x, REWARD_PRIMARY.y, REWARD_PRIMARY.w, REWARD_PRIMARY.h, 10);
    ctx.stroke();
    ctx.fillStyle = '#fdf1d6';
    ctx.font = '700 14px "CJK", "Noto Serif CJK SC", serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('收下', REWARD_PRIMARY.x + REWARD_PRIMARY.w / 2, REWARD_PRIMARY.y + REWARD_PRIMARY.h / 2 + 0.5);

    // 去棋缘
    ctx.fillStyle = 'rgba(244,230,200,0.07)';
    roundRect(ctx, REWARD_SECONDARY.x, REWARD_SECONDARY.y, REWARD_SECONDARY.w, REWARD_SECONDARY.h, 8);
    ctx.fill();
    ctx.strokeStyle = 'rgba(217,164,65,0.28)';
    ctx.lineWidth = 1;
    roundRect(ctx, REWARD_SECONDARY.x, REWARD_SECONDARY.y, REWARD_SECONDARY.w, REWARD_SECONDARY.h, 8);
    ctx.stroke();
    ctx.fillStyle = '#d9c9a6';
    ctx.font = '600 11px "CJK", "Noto Serif CJK SC", serif';
    ctx.fillText('去棋缘看看', REWARD_SECONDARY.x + REWARD_SECONDARY.w / 2, REWARD_SECONDARY.y + REWARD_SECONDARY.h / 2 + 0.5);

    ctx.restore();
  }

  function afterConfirmTap(x, y) {
    const yes = { x: 62, y: 400, w: 104, h: 40 };
    const no = { x: 194, y: 400, w: 104, h: 40 };
    if (hit(no, x, y)) { app.audio.play('click'); closeConfirm(); return; }
    if (!hit(yes, x, y)) return;
    app.audio.play('click');
    if (confirm && confirm.type === 'resign') {
      confirm = null;
      mode = 'idle';
      finishGame('lose', 'resign');
    } else {
      confirm = null;
      app.exitToLevels();
    }
  }

  function tapActions(x, y) {
    const ids = ACTION_IDS;
    for (let i = 0; i < ids.length; i += 1) {
      if (!hit(actionRect(i), x, y)) continue;
      const id = ids[i];
      app.audio.play('click');
      if (id === 'undo') { undo(); return; }
      if (id === 'hint') { requestHint(); return; }
      if (id === 'resign') { openConfirm('resign'); return; }
      if (id === 'exit') { openConfirm('exit'); return; }
    }
  }

  function handleBoardTap(x, y) {
    if (mode !== 'idle' || pos.turn !== 'red' || result) return;
    const sq = pointSquare(x, y);
    if (sq == null) { selected = -1; targets = []; return; }
    if (selected >= 0 && targets.includes(sq)) {
      const terminal = commitMove(selected, sq, 'red');
      if (!terminal) mode = pos.turn === 'black' ? 'thinking' : 'idle';
      return;
    }
    const piece = pos.board[sq];
    if (piece && sideOf(piece) === 'red') {
      if (selected === sq) { selected = -1; targets = []; return; }
      selected = sq;
      const legal = generateMoves(pos);
      targets = legal.filter((m) => m.from === sq).map((m) => m.to);
      app.audio.play('select');
      frame.notify('select', { sq });
      return;
    }
    selected = -1;
    targets = [];
  }

  /** v1.5-B：重播军师推演（①→②→③ 重新依次点亮；关闭动效时静态全显）。 */
  function replayForecast() {
    if (!coach) return false;
    coachT = 0;
    forecastForced = null;
    return true;
  }

  // ---------------- v1.7-A 战败复盘（契约 §17.3） ----------------
  /** 复盘第 step 手之后的局面（step=0 为初始局面）；着法已由 buildReview 校验，异常返回初始局面。 */
  function reviewPosAt(step) {
    const target = Math.max(0, Math.min(reviewMoves ? reviewMoves.length : 0, Math.floor(Number(step) || 0)));
    let p = createPosition();
    try {
      for (let i = 0; i < target; i += 1) {
        const raw = reviewMoves[i];
        const legal = generateMoves(p);
        let found = null;
        for (let k = 0; k < legal.length; k += 1) {
          if (legal[k].from === raw.from && legal[k].to === raw.to) { found = legal[k]; break; }
        }
        if (!found) break;
        p = applyMove(p, found);
      }
    } catch (err) { /* 极端脏数据：返回已重放局面 */ }
    return p;
  }

  function ensureReviewModel() {
    if (reviewModel) return reviewModel;
    if (!reviewMoves) return null;
    const meta = {
      moves: reviewMoves,
      result: result ? { kind: result.kind, reason: result.reason } : null,
      levelId,
      levelName: level ? level.name : '',
      timeControl: timeControl.id,
    };
    reviewModel = buildReview(meta);
    return reviewModel;
  }

  function reviewModelNow() {
    const model = ensureReviewModel();
    if (!model) return null;
    const total = model.plies.length;
    const step = Math.max(0, Math.min(total, Math.floor(Number(reviewStep) || 0)));
    const last = step >= 1 ? model.plies[step - 1] : null;
    const master = profile ? profile.master : (level ? level.name : '棋士');
    return {
      review: model,
      step,
      pos: reviewPosAt(step),
      lastMove: last ? { from: last.from, to: last.to } : null,
      hint: reviewHint,
      hintLoading: reviewHintLoading,
      reduced: !motionOn(),
      title: '复盘 · 第 ' + levelId + ' 阶 · ' + master,
      // 增量：传 game 让复盘棋盘读取已装备外观（缺省用默认外观，不影响信息量）
      game,
    };
  }

  function openReview() {
    if (!result || reviewOpen) return false;
    const model = ensureReviewModel();
    if (!model || !model.plies.length) { say('本局暂无可复盘数据', 2.2); return false; }
    reviewOpen = true;
    reviewStep = 0;
    reviewHint = null;
    reviewHintLoading = false;
    app.audio.play('click');
    return true;
  }

  function closeReview() {
    reviewOpen = false;
    reviewHintLoading = false;
    reviewToken += 1;
    app.audio.play('click');
    return true;
  }

  function setReviewStep(step) {
    const model = ensureReviewModel();
    if (!model) return reviewStep;
    const total = model.plies.length;
    const target = Math.max(0, Math.min(total, Math.floor(Number(step) || 0)));
    reviewStep = target;
    reviewHint = reviewHintCache[target] || null;
    reviewHintLoading = false;
    return reviewStep;
  }

  function requestReviewHint() {
    const model = ensureReviewModel();
    if (!model || !reviewOpen) return false;
    const step = reviewStep;
    if (step < 1 || step > model.plies.length) return false;
    if (model.plies[step - 1].side !== 'red') return false;
    if (reviewHintCache[step]) { reviewHint = reviewHintCache[step]; return true; }
    if (reviewHintLoading) return false;
    reviewHintLoading = true;
    reviewHint = null;
    const token = ++reviewToken;
    const posBefore = reviewPosAt(step - 1);
    let keys = [];
    try { keys = historyKeys.slice(0, step); } catch (err) { keys = []; }
    const fail = () => {
      if (token !== reviewToken) return;
      reviewHintLoading = false;
      say('军师暂未看透这手', 2.2);
    };
    try {
      app.ai.coach(posBefore, { keys, ply: step - 1 }).then((res) => {
        if (token !== reviewToken || !reviewOpen) return;
        reviewHintLoading = false;
        const lesson = res && res.lesson ? res.lesson : null;
        if (lesson && Number.isFinite(Number(lesson.from)) && Number.isFinite(Number(lesson.to))) {
          const hint = {
            from: Number(lesson.from),
            to: Number(lesson.to),
            notation: typeof lesson.notation === 'string' ? lesson.notation : '',
            text: String(lesson.verdict || lesson.tip || '').slice(0, 40),
          };
          reviewHintCache[step] = hint;
          reviewHint = hint;
        } else {
          fail();
        }
      }).catch(fail);
    } catch (err) {
      fail();
    }
    return true;
  }

  function afterReviewTap(x, y) {
    const model = reviewModelNow();
    if (!model) { reviewOpen = false; return; }
    const rects = reviewButtonRects(model);
    if (rects.close && hit(rects.close, x, y)) { closeReview(); return; }
    if (rects.prev && hit(rects.prev, x, y)) {
      setReviewStep(reviewStep - 1);
      app.audio.play('click');
      return;
    }
    if (rects.next && hit(rects.next, x, y)) {
      setReviewStep(reviewStep + 1);
      app.audio.play('click');
      return;
    }
    if (rects.hint && hit(rects.hint, x, y)) {
      if (!requestReviewHint()) app.audio.play('click');
      return;
    }
    const chips = rects.chips || [];
    for (let i = 0; i < chips.length; i += 1) {
      const c = chips[i];
      if (hit({ x: c.x, y: c.y, w: c.w, h: c.h }, x, y)) {
        setReviewStep(c.ply);
        app.audio.play('click');
        return;
      }
    }
    if (!hit(REVIEW_PANEL, x, y)) closeReview();
  }

  function drawReviewEntry(ctx) {
    // 无棋谱（调试结算/空局）不显示复盘入口，避免死按钮。
    if (!reviewMoves || reviewMoves.length === 0) return;
    const alpha = smooth((ceremonyT - 0.55) / 0.2);
    if (alpha <= 0.01) return;
    const b = REVIEW_ENTRY;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = 'rgba(244,230,200,0.08)';
    roundRect(ctx, b.x, b.y, b.w, b.h, 8);
    ctx.fill();
    ctx.strokeStyle = 'rgba(240,196,110,0.62)';
    ctx.lineWidth = 1.1;
    roundRect(ctx, b.x, b.y, b.w, b.h, 8);
    ctx.stroke();
    ctx.fillStyle = '#f0d9a8';
    ctx.font = '600 11px "CJK", "Noto Serif CJK SC", serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('复盘本局', b.x + b.w / 2, b.y + b.h / 2 + 0.5);
    ctx.restore();
  }

  function drawReviewOverlay(ctx) {
    const model = reviewModelNow();
    if (!model) return;
    ctx.save();
    ctx.fillStyle = 'rgba(8,5,3,0.72)';
    ctx.fillRect(0, 0, VIEW.width, VIEW.height);
    drawReviewPanel(ctx, model);
    ctx.restore();
  }

  function handleTap(x, y) {
    // v1.5-A：首次规则说明卡 / 落子无悔说明面板：任意点击关闭（点「知道了」也走这里）
    if (guideOpen) { dismissGuide(); return; }
    if (helpOpen) { closeUndoHelp(); return; }
    if (mode === 'over') {
      // v1.7-A：复盘面板打开时拦截全部点击
      if (reviewOpen) { afterReviewTap(x, y); return; }
      if (recordOpen) { afterRecordTap(x, y); return; }
      if (rewardsOpen) afterRewardTap(x, y);
      else afterOverlayTap(x, y);
      return;
    }
    if (mode === 'confirm') { afterConfirmTap(x, y); return; }
    // 军师点拨面板：点「重播」重放推演；点面板收起；点棋盘正常落子
    if (coach) {
      let replay = null;
      try { replay = coachReplayRect ? coachReplayRect() : null; } catch (err) { replay = null; }
      if (replay && hit(replay, x, y) && replayForecast()) { app.audio.play('click'); return; }
      const inPanel = y >= 442;
      coach = null;
      coachT = 0;
      forecastForced = null;
      if (hint) hint.ttl = Math.min(hint.ttl, 4);
      if (inPanel) { app.audio.play('click'); return; }
    }
    // 顶栏：返回 & 音效
    if (x <= 52 && y <= 46) { openConfirm('exit'); return; }
    if (x >= 306 && y <= 46) { const on = app.settings.toggleSound(); say(on ? '音效已开启' : '音效已关闭'); return; }
    tapActions(x, y);
    if (y > LAYOUT.board.y && y < LAYOUT.board.y + LAYOUT.board.h) handleBoardTap(x, y);
  }

  const api = {
    enter() {
      exited = false;
      aiAuto = true;
      levelId = app.match ? app.match.levelId : levelId || 1;
      resetGame(levelId);
    },
    exit() {
      exited = true;
      aiToken += 1;
      app.ai.cancel();
    },
    update(dt) {
      dotsT += dt;
      if (guideOpen) guideT += dt;
      if (helpOpen) helpT += dt;
      if (toastTtl > 0) toastTtl = Math.max(0, toastTtl - dt);
      if (introT > 0) introT = Math.max(0, introT - dt);
      if (hint) { hint.ttl -= dt; if (hint.ttl <= 0) hint = null; }
      if (coach) coachT += dt;
      if (mode === 'over') {
        overlayT += dt;
        ceremonyT += dt;
        tickCeremonySfx();
        if (rewardsOpen) {
          rewardT += dt;
        } else if (rewardAutoT > 0 && !recordOpen) {
          // 看棋谱期间不弹「本局收获」，避免面板叠面板；收起棋谱后继续计时
          rewardAutoT = Math.max(0, rewardAutoT - dt);
          if (rewardAutoT === 0) openRewards();
        }
      }
      // v1.7-B：只在对局进行中扣当前行棋方时间（确认弹层/结算暂停）。
      if (!result && mode !== 'confirm') {
        if (mode === 'thinking') tickClock('black', dt);
        else if (mode === 'idle' && pos.turn === 'red') {
          tickClock('red', dt);
          // v1.9：每步倒计时（引导卡/说明面板打开时暂停，避免读说明就被判超时）。
          if (!guideOpen && !helpOpen) tickMoveClock(dt);
        }
      }
      if (anim) {
        anim.elapsed += dt;
        if (anim.elapsed >= anim.duration + 0.02) anim = null;
      }
      updateBattleFx(battleFx, dt);
      syncBattleFxSettings();
      frame.update(dt, api._model());
      if (game.input.wasPressed('Escape')) {
        if (reviewOpen) closeReview();
        else if (mode === 'confirm') closeConfirm();
        else if (mode === 'idle' || mode === 'thinking') openConfirm('exit');
      }
      for (const tapPoint of game.input.taps) handleTap(tapPoint.x, tapPoint.y);
    },
    _model() {
      return {
        pos,
        selected: selected >= 0 ? selected : null,
        targets,
        lastMove,
        checkSide: outcome && outcome.status === 'playing' && isInCheck(pos, pos.turn) ? pos.turn : null,
        anim,
        capturedByRed,
        capturedByBlack,
      };
    },
    draw(r) {
      const ctx = r.ctx;
      if (!ctx) return;
      syncBattleFxSettings();
      // v1.5-B：战报抖动只作用于「世界层」（背景/HUD/棋盘/信息区），弹层与战报大字保持稳定可读。
      const shake = battleShakeOffset(battleFx);
      const shaking = !!(shake && (shake.x || shake.y || shake.rot));
      if (shaking) {
        ctx.save();
        ctx.translate(shake.x, shake.y);
        if (shake.rot) {
          ctx.translate(VIEW.width / 2, VIEW.height / 2);
          ctx.rotate(shake.rot);
          ctx.translate(-VIEW.width / 2, -VIEW.height / 2);
        }
      }
      drawBackground(ctx);
      drawHud(ctx);
      frame.draw(r, api._model());
      // v1.5-B 军师推演：lesson.steps 存在时画 ①②③ 双方推演层（含第 1 步箭头），替代旧单箭头
      const coachSteps = coach ? normalizeForecastSteps(coach.steps) : [];
      if (coachSteps.length) {
        drawForecastLayer(ctx, {
          steps: coachSteps,
          revealT: coachT,
          reduced: !motionOn(),
          forced: forecastForced,
          alpha: hint && hint.ttl > 0 ? Math.min(1, hint.ttl * 1.5) : 1,
        });
      } else {
        drawHintOverlay(ctx);
      }
      // v1.4 军师点拨：面板展开时占据底部信息区（不遮棋盘），点任意处收起。
      const coachOpen = !!coach && mode !== 'over' && !rewardsOpen;
      if (coachOpen) drawCoachPanel(ctx, { lesson: coach, remaining: practiceOn() ? null : hintUses, t: game.time, enterT: coachT });
      else {
        drawInfo(ctx);
        drawActions(ctx);
        drawFooter(ctx);
      }
      if (toastTtl > 0 && !coachOpen) drawToast(ctx);
      if (shaking) ctx.restore();
      // 弹层不参与抖动，保持稳定可读
      if (mode === 'confirm' && confirm) drawConfirm(ctx);
      if (mode === 'over' && result) drawResult(ctx);
      if (mode === 'over' && result) drawReviewEntry(ctx);
      if (reviewOpen) drawReviewOverlay(ctx);
      if (rewardsOpen) drawRewardOverlay(ctx);
      if (recordOpen) drawRecordPanel(ctx);
      if (guideOpen) drawGuideCard(ctx);
      if (helpOpen) drawHelpPanel(ctx);
      // v1.5-B：战报大字/特效永远最上层（高于结算/收获弹层），1.15s 后自动消失
      drawBattleFx(ctx, battleFx);
    },
  };

  function drawHintOverlay(ctx) {
    if (!hint || mode === 'over') return;
    const a = squarePoint(hint.from);
    const b = squarePoint(hint.to);
    const pulse = 0.65 + 0.35 * Math.sin(game.time * 6);
    ctx.save();
    ctx.globalAlpha = Math.min(1, hint.ttl * 1.5) * pulse;
    ctx.strokeStyle = '#f0c264';
    ctx.lineWidth = 2.6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(a.x, a.y, BOARD.pieceRadius + 4, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(b.x, b.y, BOARD.cell * 0.4, 0, Math.PI * 2);
    ctx.stroke();
    const ang = Math.atan2(b.y - a.y, b.x - a.x);
    const sx = a.x + Math.cos(ang) * (BOARD.pieceRadius + 6);
    const sy = a.y + Math.sin(ang) * (BOARD.pieceRadius + 6);
    const ex = b.x - Math.cos(ang) * (BOARD.cell * 0.42);
    const ey = b.y - Math.sin(ang) * (BOARD.cell * 0.42);
    ctx.setLineDash([7, 6]);
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(ex, ey);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.moveTo(ex, ey);
    ctx.lineTo(ex - Math.cos(ang - 0.5) * 10, ey - Math.sin(ang - 0.5) * 10);
    ctx.moveTo(ex, ey);
    ctx.lineTo(ex - Math.cos(ang + 0.5) * 10, ey - Math.sin(ang + 0.5) * 10);
    ctx.stroke();
    ctx.restore();
  }

  // ---------------- HUD / overlays ----------------

  function drawBackground(ctx) {
    const g = ctx.createLinearGradient(0, 0, 0, VIEW.height);
    g.addColorStop(0, '#241a12');
    g.addColorStop(0.5, '#17110c');
    g.addColorStop(1, '#0d0a08');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, VIEW.width, VIEW.height);
    // 顶部柔光
    const rg = ctx.createRadialGradient(180, 40, 10, 180, 40, 300);
    rg.addColorStop(0, 'rgba(217,164,65,0.10)');
    rg.addColorStop(1, 'rgba(217,164,65,0)');
    ctx.fillStyle = rg;
    ctx.fillRect(0, 0, VIEW.width, 260);
  }

  function drawHud(ctx) {
    // 返回
    ctx.save();
    ctx.fillStyle = 'rgba(244,230,200,0.06)';
    roundRect(ctx, 14, 12, 36, 30, 8);
    ctx.fill();
    ctx.fillStyle = '#cbb995';
    ctx.font = '17px "CJK", "Noto Serif CJK SC", serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('‹', 32, 28);

    // 音效
    ctx.fillStyle = 'rgba(244,230,200,0.06)';
    roundRect(ctx, 310, 12, 36, 30, 8);
    ctx.fill();
    ctx.fillStyle = app.settings.sound ? '#d9b26a' : '#6b5b44';
    ctx.font = '14px "CJK", serif';
    ctx.fillText(app.settings.sound ? '♪' : '×', 328, 28);
    ctx.restore();

    // 标题
    ctx.textAlign = 'center';
    ctx.fillStyle = '#f0e2c4';
    ctx.font = '700 15px "CJK", "Noto Serif CJK SC", serif';
    const master = profile ? profile.master : (level ? level.name : '棋士');
    ctx.fillText('第 ' + levelId + ' 阶 · ' + master, 180, 25);
    ctx.fillStyle = '#9a8768';
    ctx.font = '9px "CJK", serif';
    ctx.fillText(hudSubParts().join(' · '), 180, 41);

    // 玩家卡片
    drawPlayerCard(ctx, 'red', 12, 50, 164, {
      name: '你',
      title: '执红',
      clock: fmtClock(clock.red.main),
      active: pos.turn === 'red' && mode !== 'over',
      check: isInCheck(pos, 'red'),
      low: clock.red.main > 0 && clock.red.main <= 30,
      critical: clock.red.main > 0 && clock.red.main <= 10,
      floor: clock.red.main <= 0,
      floorLimit: timeControl.floorLimit,
      // v1.9.2：每步上限倒计时（只在玩家回合走，≤10s 橙 / ≤5s 红字呼吸）
      move: { left: moveLeft, limit: moveLimit, active: moveClockActive(), floor: clock.red.main <= 0 },
    });
    drawPlayerCard(ctx, 'black', 184, 50, 164, {
      name: profile ? profile.master : '电脑',
      title: (level ? level.name : '棋士') + (profile && profile.styleLabel ? ' · ' + profile.styleLabel : ''),
      clock: fmtClock(clock.black.main),
      active: pos.turn === 'black' && mode !== 'over',
      check: isInCheck(pos, 'black'),
      low: clock.black.main > 0 && clock.black.main <= 30,
      critical: clock.black.main > 0 && clock.black.main <= 10,
      floor: clock.black.main <= 0,
      floorLimit: timeControl.floorLimit,
      thinking: mode === 'thinking',
    });

  }

  function drawPlayerCard(ctx, side, x, y, w, opts) {
    const isRed = side === 'red';
    ctx.save();
    const active = opts.active;
    ctx.fillStyle = active ? (isRed ? 'rgba(150,40,26,0.28)' : 'rgba(60,52,42,0.5)') : 'rgba(244,230,200,0.045)';
    roundRect(ctx, x, y, w, 30, 9);
    ctx.fill();
    ctx.strokeStyle = active ? (isRed ? 'rgba(214,86,58,0.85)' : 'rgba(214,86,58,0.6)') : 'rgba(217,164,65,0.14)';
    ctx.lineWidth = active ? 1.6 : 1;
    roundRect(ctx, x, y, w, 30, 9);
    ctx.stroke();

    // v1.5-A：对局 HUD 头像框（玩家=已装备 frame 的 28px 简化版；AI=默认素心环），不遮字不加信息量。
    drawAvatarFrameMini(ctx, x + 16, y + 15, 28, isRed ? equippedFrame : 'frame.simple', { alpha: active ? 1 : 0.85 });

    // 棋子小字
    const label = isRed ? '帅' : '将';
    ctx.beginPath();
    ctx.arc(x + 16, y + 15, 10.5, 0, Math.PI * 2);
    ctx.fillStyle = isRed ? '#b3271b' : '#2a241c';
    ctx.fill();
    ctx.strokeStyle = 'rgba(244,230,200,0.35)';
    ctx.lineWidth = 0.8;
    ctx.stroke();
    ctx.fillStyle = '#f7ebd2';
    ctx.font = '700 11px "CJK", serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, x + 16, y + 15.5);

    ctx.textAlign = 'left';
    ctx.fillStyle = active ? '#f5e7c8' : '#bcab8b';
    ctx.font = '600 12px "CJK", "Noto Serif CJK SC", serif';
    ctx.fillText(opts.name, x + 32, y + 12);
    ctx.fillStyle = '#8b7a5e';
    ctx.font = '9px "CJK", serif';
    ctx.fillText(opts.title, x + 32, y + 24);

    // v1.5-A：移除遮挡时钟的「被将军」小胶囊；改为整卡红边强调（大气播报由 v1.5-B 战报系统接管）。
    // 独立审计反馈：与「当前行棋方」红边几乎同色，被将时用更亮更粗的双层边区分。
    if (opts.check) {
      ctx.strokeStyle = 'rgba(255,96,64,1)';
      ctx.lineWidth = 2.4;
      roundRect(ctx, x + 0.6, y + 0.6, w - 1.2, 28.8, 8.8);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,186,140,0.55)';
      ctx.lineWidth = 1;
      roundRect(ctx, x + 3, y + 3, w - 6, 24, 7);
      ctx.stroke();
    }

    ctx.textAlign = 'right';
    // v1.7-B：低时间红字呼吸（≤30s）/ 放大（≤10s），超时前给足可读警示。
    const low = !!opts.low;
    const critical = !!opts.critical;
    const pulse = low ? 0.72 + 0.28 * (0.5 + 0.5 * Math.sin(game.time * (critical ? 7.2 : 4.6))) : 1;
    ctx.globalAlpha = pulse;
    ctx.fillStyle = critical ? '#ff5a3c' : (low ? '#ff9a62' : (active ? '#f0d9a8' : '#9f8d6e'));
    ctx.font = (critical ? '700 15px' : '600 13px') + ' "CJK", monospace';
    const dots = mode === 'thinking' && side === 'black' ? '···'.slice(0, 1 + (Math.floor(dotsT * 3) % 3)) : '';
    ctx.fillText(opts.clock + (dots ? ' ' : ''), x + w - 10, y + 15);
    ctx.globalAlpha = 1;
    if (opts.move && opts.move.limit > 0) {
      const left = Math.max(0, opts.move.left);
      const criticalMove = left <= 5;
      const lowMove = left <= 10;
      const movePulse = lowMove ? 0.72 + 0.28 * (0.5 + 0.5 * Math.sin(game.time * (criticalMove ? 8 : 5))) : 1;
      ctx.globalAlpha = movePulse;
      ctx.fillStyle = criticalMove ? '#ff5a3c' : (lowMove ? '#ff9a62' : 'rgba(175,156,124,0.72)');
      ctx.font = '8px "CJK", serif';
      ctx.textAlign = 'right';
      ctx.fillText((opts.move.floor ? '保底 ' : '步 ') + Math.ceil(left) + 's', x + w - 10, y + 26);
      ctx.globalAlpha = 1;
    } else if (opts.floor) {
      ctx.fillStyle = 'rgba(255,154,98,0.75)';
      ctx.font = '8px "CJK", serif';
      ctx.fillText('保底 ' + (opts.floorLimit || 30) + 's', x + w - 10, y + 26);
    }
    if (dots) {
      ctx.fillStyle = '#d9a441';
      ctx.font = '10px "CJK", serif';
      ctx.fillText(dots, x + w - 10, y + 26);
    }
    ctx.restore();
  }

  function drawInfo(ctx) {
    ctx.save();
    // 分隔线
    ctx.strokeStyle = 'rgba(217,164,65,0.14)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(20, 444);
    ctx.lineTo(340, 444);
    ctx.stroke();

    // 被吃子
    drawCaptures(ctx, capturedByRed, 20, 454, 'left');
    drawCaptures(ctx, capturedByBlack, 340, 454, 'right');

    // 棋谱标题 + 回合数
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(200,180,140,0.5)';
    ctx.font = '9px "CJK", serif';
    ctx.fillText('棋 谱', 180, 476);
    ctx.textAlign = 'right';
    ctx.fillStyle = 'rgba(200,180,140,0.55)';
    ctx.fillText('第 ' + (Math.floor(moveLog.length / 2) + 1) + ' 回合 · 第 ' + (moveLog.length + 1) + ' 手', 340, 476);
    if (moveLog.length === 0) {
      // v1.5-A：开局信息区空态（此前 20 手内棋盘下方是一大块空白，视觉重心塌陷）
      drawOpeningHints(ctx);
    } else {
      const recent = moveLog.slice(-6);
      const startNo = moveLog.length - recent.length + 1;
      for (let i = 0; i < recent.length; i += 1) {
        const entry = recent[i];
        const col = i % 3;
        const row = Math.floor(i / 3);
        const cx = 68 + col * 112;
        const cy = 500 + row * 19;
        ctx.textAlign = 'right';
        ctx.fillStyle = 'rgba(160,140,110,0.55)';
        ctx.font = '9px "CJK", serif';
        ctx.fillText(String(startNo + i) + '.', cx - 40, cy);
        ctx.textAlign = 'left';
        ctx.fillStyle = entry.side === 'red' ? '#e8a98d' : '#c9bda6';
        ctx.font = '11px "CJK", "Noto Serif CJK SC", serif';
        ctx.fillText(entry.notation + (entry.check ? '!' : ''), cx - 34, cy);
      }
    }
    // 提示：开局空态卡片占位时，这一行下移 6px 避免压到卡片底边
    const hintY = moveLog.length === 0 ? 542 : 536;
    if (hint) {
      ctx.textAlign = 'center';
      ctx.fillStyle = '#e0a93c';
      ctx.font = '10px "CJK", serif';
      const hintText = hint.notation ? '提示：' + hint.notation : '提示：已标记走法';
      const leftText = practiceOn() ? '不限次数' : '剩 ' + hintUses + ' 次';
      ctx.fillText(hintText + '（' + leftText + '）', 180, hintY);
    } else {
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(160,140,110,0.5)';
      ctx.font = '9px "CJK", serif';
      ctx.fillText('点击棋子选中，再点落点落子', 180, hintY);
    }
    ctx.restore();
  }

  function drawCaptures(ctx, list, x, y, align) {
    const n = Math.min(list.length, 15);
    for (let i = 0; i < n; i += 1) {
      const piece = list[list.length - n + i];
      const row = Math.floor(i / 8);
      const col = i % 8;
      const cx = align === 'left' ? x + 8 + col * 16 : x - 8 - col * 16;
      const cy = y + 6 + row * 16;
      ctx.beginPath();
      ctx.arc(cx, cy, 7.2, 0, Math.PI * 2);
      ctx.fillStyle = '#e2c891';
      ctx.fill();
      ctx.strokeStyle = sideOf(piece) === 'red' ? 'rgba(150,40,26,0.7)' : 'rgba(45,35,22,0.8)';
      ctx.lineWidth = 0.9;
      ctx.stroke();
      ctx.fillStyle = sideOf(piece) === 'red' ? '#a52a1c' : '#2b241a';
      ctx.font = '700 8px "CJK", serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(pieceLabel(piece), cx, cy + 0.5);
    }
  }

  /** 开局空态小卡片：把空白信息区变成有用的上手指引（不放任何影响对局的信息）。 */
  function drawOpeningHints(ctx) {
    ctx.save();
    ctx.fillStyle = 'rgba(244,230,200,0.045)';
    roundRect(ctx, 36, 470, 288, 62, 10);
    ctx.fill();
    ctx.strokeStyle = 'rgba(217,164,65,0.18)';
    ctx.lineWidth = 1;
    roundRect(ctx, 36, 470, 288, 62, 10);
    ctx.stroke();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = 'rgba(217,164,65,0.78)';
    ctx.font = '700 8.5px "CJK", "Noto Serif CJK SC", serif';
    ctx.fillText('开局提示', 50, 484);
    ctx.fillStyle = 'rgba(200,180,140,0.78)';
    ctx.font = '9px "CJK", serif';
    openingHintLines().forEach((line, i) => ctx.fillText(line, 50, 499 + i * 15));
    ctx.restore();
  }

  /** 开局提示卡文案单一来源（含悔棋之约状态分支；测试/审计用）。 */
  function openingHintLines() {
    if (practiceOn()) {
      return ['· 点击棋子选中，再点落点落子', '· 练习模式：悔棋与提示不限次数', '· 练习局不计积分、等级与奖励'];
    }
    const undoLine = noUndoActive()
      ? '· 第 4 阶起落子无悔，落子前先看对方最凶的一手'
      : '· 1-3 阶可悔棋，走错一步还能重来';
    return ['· 点击棋子选中，再点落点落子', '· 每局 3 次军师点拨 · 第 10 阶棋力讲解', undoLine];
  }

  function drawActions(ctx) {
    for (let i = 0; i < ACTION_IDS.length; i += 1) {
      const id = ACTION_IDS[i];
      const r = actionRect(i);
      let enabled = true;
      if (id === 'undo') {
        if (noUndoActive()) enabled = mode !== 'over';
        else enabled = snapshots.length > 0 && mode !== 'over';
      }
      if (id === 'hint') enabled = !hinting && hintUses > 0 && mode === 'idle' && pos.turn === 'red';
      ctx.save();
      ctx.globalAlpha = enabled ? 1 : 0.38;
      ctx.fillStyle = 'rgba(244,230,200,0.06)';
      roundRect(ctx, r.x, r.y, r.w, r.h, 9);
      ctx.fill();
      ctx.strokeStyle = 'rgba(217,164,65,0.22)';
      ctx.lineWidth = 1;
      roundRect(ctx, r.x, r.y, r.w, r.h, 9);
      ctx.stroke();
      ctx.fillStyle = '#d9c9a6';
      ctx.font = '13px "CJK", "Noto Serif CJK SC", serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      let label = actionLabel(id);
      if (id === 'hint') label = hinting ? '推演中' : (practiceOn() ? '提示 ∞' : '提示 ' + hintUses);
      if (id === 'undo') label = noUndoActive() ? '落子无悔' : '悔棋';
      const undoTone = id === 'undo' && noUndoActive();
      if (undoTone) ctx.fillStyle = 'rgba(201,164,94,0.95)';
      ctx.fillText(label, undoTone ? r.x + r.w / 2 + 8 : r.x + r.w / 2, r.y + r.h / 2 + 0.5);
      if (undoTone) {
        // v1.5-A：锁形小图标 + 角标「约」：让「不可悔」的语义一眼可见（图标与首字留白）
        drawLockGlyph(ctx, r.x + 9.5, r.y + r.h / 2, 0.78);
        ctx.beginPath();
        ctx.arc(r.x + r.w - 9, r.y + 9, 6.6, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(179,39,27,0.95)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(240,201,126,0.8)';
        ctx.lineWidth = 0.8;
        ctx.stroke();
        ctx.fillStyle = '#f8ecd2';
        ctx.font = '700 7.5px "CJK", serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('约', r.x + r.w - 9, r.y + 9.4);
      }
      ctx.restore();
    }
  }

  /** 小锁图标：提示按钮语义已是「落子无悔 / 约定」，视觉上一眼可辨。 */
  function drawLockGlyph(ctx, cx, cy, scale) {
    const s = scale || 1;
    ctx.save();
    ctx.strokeStyle = 'rgba(240,201,126,0.95)';
    ctx.fillStyle = 'rgba(240,201,126,0.22)';
    ctx.lineWidth = 1.2 * s;
    ctx.beginPath();
    ctx.arc(cx, cy - 3.4 * s, 3 * s, Math.PI, 0);
    ctx.stroke();
    roundRect(ctx, cx - 4.4 * s, cy - 1.4 * s, 8.8 * s, 6.6 * s, 1.6 * s);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy + 1.2 * s, 0.9 * s, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(30,20,10,0.9)';
    ctx.fill();
    ctx.restore();
  }

  /** 页脚文案单一来源（也供 debug.footerInfo 测试）：将军应优先于「落子无悔/悔棋之约」等常驻文案。 */
  function footerText() {
    if (hinting) return { text: '军师推演中' + '···'.slice(0, 1 + (Math.floor(dotsT * 3) % 3)), color: 'rgba(217,164,65,0.9)' };
    if (introT > 0.15 && profile && profile.motto) return { text: '「' + profile.motto + '」— ' + (profile.master || ''), color: 'rgba(217,164,65,0.8)' };
    // v1.5-A 修复（独立审计 P1）：被将/将军提示必须能覆盖第 4 阶起的常驻「落子无悔」与「悔棋之约」文案。
    if (outcome && outcome.status === 'playing' && isInCheck(pos, pos.turn)) {
      return pos.turn === 'red'
        ? { text: '你正被将军，请解将', color: 'rgba(238,126,92,0.95)' }
        : { text: '对方被将军，正在解将', color: 'rgba(217,164,65,0.9)' };
    }
    if (practiceOn()) return { text: '练习模式 · 悔棋/提示不限次数 · 不计积分奖励', color: 'rgba(159,196,124,0.9)' };
    if (noUndoActive()) return { text: '本局落子无悔 · 想清楚再落子', color: 'rgba(217,164,65,0.72)' };
    if (mode === 'thinking') return { text: '电脑正在思考…', color: 'rgba(150,132,102,0.6)' };
    return { text: '点击棋子选中，再点落点落子', color: 'rgba(150,132,102,0.6)' };
  }

  function drawFooter(ctx) {
    ctx.save();
    ctx.textAlign = 'center';
    const info = footerText();
    ctx.fillStyle = info.color;
    ctx.font = '9px "CJK", serif';
    // v1.5-A：页脚上移画到底边安全区，避免被短提示 toast 压住（原 612 与 toast 586..616 重叠）
    ctx.fillText(info.text, 180, 628);
    ctx.restore();
  }

  function drawToast(ctx) {
    ctx.save();
    ctx.globalAlpha = Math.min(1, toastTtl * 2);
    const w = Math.max(120, ctx.measureText(toast).width + 40);
    ctx.fillStyle = 'rgba(18,13,9,0.94)';
    ctx.strokeStyle = 'rgba(217,164,65,0.4)';
    ctx.lineWidth = 1;
    roundRect(ctx, 180 - w / 2, 586, w, 30, 9);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ecd9b4';
    ctx.font = '12px "CJK", "Noto Serif CJK SC", serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(toast, 180, 601);
    ctx.restore();
  }

  function drawModalBase(ctx, x, y, w, h) {
    ctx.save();
    ctx.fillStyle = 'rgba(8,5,3,0.72)';
    ctx.fillRect(0, 0, VIEW.width, VIEW.height);
    const g = ctx.createLinearGradient(x, y, x, y + h);
    g.addColorStop(0, '#2a2016');
    g.addColorStop(1, '#17110c');
    ctx.fillStyle = g;
    ctx.strokeStyle = 'rgba(217,164,65,0.5)';
    ctx.lineWidth = 1.4;
    ctx.shadowColor = 'rgba(0,0,0,0.7)';
    ctx.shadowBlur = 24;
    ctx.shadowOffsetY = 8;
    roundRect(ctx, x, y, w, h, 14);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.stroke();
    ctx.restore();
  }

  function drawConfirm(ctx) {
    const type = confirm.type;
    drawModalBase(ctx, 44, 300, 272, 168);
    ctx.save();
    ctx.textAlign = 'center';
    ctx.fillStyle = '#f0e2c4';
    ctx.font = '700 17px "CJK", "Noto Serif CJK SC", serif';
    ctx.fillText(type === 'resign' ? '认输' : '退出对局', 180, 340);
    ctx.fillStyle = '#a89574';
    ctx.font = '11px "CJK", serif';
    const lines = type === 'resign'
      ? ['认输后本局判负，确定吗？']
      : ['当前对局进度不会保存，', '确定退出对局吗？'];
    lines.forEach((line, i) => ctx.fillText(line, 180, 366 + i * 17));

    const labels = { yes: type === 'resign' ? '认输' : '退出', no: '继续对局' };
    for (const b of [{ id: 'yes', label: labels.yes, x: 62 }, { id: 'no', label: labels.no, x: 194 }]) {
      ctx.fillStyle = b.id === 'yes' ? 'rgba(150,40,26,0.85)' : 'rgba(244,230,200,0.08)';
      roundRect(ctx, b.x, 400, 104, 40, 10);
      ctx.fill();
      ctx.strokeStyle = 'rgba(217,164,65,0.28)';
      ctx.lineWidth = 1;
      roundRect(ctx, b.x, 400, 104, 40, 10);
      ctx.stroke();
      ctx.fillStyle = '#f2e4c6';
      ctx.font = '600 13px "CJK", serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(b.label, b.x + 52, 420);
    }
    ctx.restore();
  }

  // ---------------- v1.5-A 首次规则说明卡 / 落子无悔说明 / 本局棋谱 ----------------

  /** 「棋士之约」首次进入第 4 阶+ 的说明卡（半屏；一次为止，设置可关）。 */
  function drawGuideCard(ctx) {
    const fade = clamp01(guideT / 0.18);
    ctx.save();
    ctx.globalAlpha = fade;
    ctx.fillStyle = 'rgba(8,5,3,0.74)';
    ctx.fillRect(0, 0, VIEW.width, VIEW.height);
    const p = GUIDE_CARD;
    const g = ctx.createLinearGradient(p.x, p.y, p.x, p.y + p.h);
    g.addColorStop(0, '#2c2114');
    g.addColorStop(0.55, '#1d150d');
    g.addColorStop(1, '#120c08');
    ctx.fillStyle = g;
    ctx.strokeStyle = 'rgba(217,164,65,0.55)';
    ctx.lineWidth = 1.4;
    ctx.shadowColor = 'rgba(0,0,0,0.75)';
    ctx.shadowBlur = 26;
    ctx.shadowOffsetY = 10;
    roundRect(ctx, p.x, p.y, p.w, p.h, 16);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    ctx.stroke();
    // 金印
    const sealY = p.y + 58;
    const sg = ctx.createLinearGradient(150, sealY - 30, 210, sealY + 30);
    sg.addColorStop(0, '#c23a20');
    sg.addColorStop(0.6, '#a52c18');
    sg.addColorStop(1, '#7d1c10');
    ctx.beginPath();
    ctx.arc(180, sealY, 30, 0, Math.PI * 2);
    ctx.fillStyle = sg;
    ctx.fill();
    ctx.strokeStyle = 'rgba(240,201,126,0.8)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(180, sealY, 33.5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#f8ecd2';
    ctx.font = '700 30px "CJK", "Noto Serif CJK SC", serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('约', 180, sealY + 1);
    // 标题 + 两句正向文案
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#f3d28c';
    ctx.font = '700 20px "CJK", "Noto Serif CJK SC", serif';
    ctx.fillText('棋士之约 · 落子无悔', 180, p.y + 108);
    ctx.fillStyle = 'rgba(200,180,140,0.95)';
    ctx.font = '11px "CJK", "Noto Serif CJK SC", serif';
    ctx.fillText('第 4 阶起不再提供悔棋', 180, p.y + 138);
    ctx.fillText('落子前，先看对方最凶的一手', 180, p.y + 160);
    ctx.fillText('想清三步再出手，就是变强的开始', 180, p.y + 182);
    ctx.fillStyle = 'rgba(139,122,94,0.9)';
    ctx.font = '8.5px "CJK", serif';
    ctx.fillText('可在 棋缘 · 棋力档案 → 设置 关闭对局指引', 180, p.y + 208);
    // 知道了
    const b = GUIDE_BTN;
    ctx.fillStyle = 'rgba(168,72,36,0.94)';
    roundRect(ctx, b.x, b.y, b.w, b.h, 10);
    ctx.fill();
    ctx.strokeStyle = 'rgba(240,186,110,0.75)';
    ctx.lineWidth = 1.4;
    roundRect(ctx, b.x, b.y, b.w, b.h, 10);
    ctx.stroke();
    ctx.fillStyle = '#fdf1d6';
    ctx.font = '700 14px "CJK", "Noto Serif CJK SC", serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('知道了', b.x + b.w / 2, b.y + b.h / 2 + 0.5);
    ctx.restore();
  }

  /** 点「落子无悔」后的完整说明面板（替代原先 2 行 toast，信息层级更高）。 */
  function drawHelpPanel(ctx) {
    const fade = clamp01(helpT / 0.16);
    ctx.save();
    ctx.globalAlpha = fade;
    ctx.fillStyle = 'rgba(8,5,3,0.72)';
    ctx.fillRect(0, 0, VIEW.width, VIEW.height);
    const p = HELP_CARD;
    const g = ctx.createLinearGradient(p.x, p.y, p.x, p.y + p.h);
    g.addColorStop(0, '#2c2114');
    g.addColorStop(0.55, '#1d150d');
    g.addColorStop(1, '#120c08');
    ctx.fillStyle = g;
    ctx.strokeStyle = 'rgba(217,164,65,0.55)';
    ctx.lineWidth = 1.4;
    ctx.shadowColor = 'rgba(0,0,0,0.75)';
    ctx.shadowBlur = 26;
    ctx.shadowOffsetY = 10;
    roundRect(ctx, p.x, p.y, p.w, p.h, 16);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#f3d28c';
    ctx.font = '700 18px "CJK", "Noto Serif CJK SC", serif';
    ctx.fillText('落 子 无 悔', 180, p.y + 40);
    ctx.fillStyle = 'rgba(200,180,140,0.95)';
    ctx.font = '9.5px "CJK", "Noto Serif CJK SC", serif';
    ctx.fillText('第 ' + NO_UNDO_FROM_LEVEL + ' 阶起不再提供悔棋（1-3 阶仍可悔棋）', 180, p.y + 66);
    const lines = [
      '· 落子前，先看对方最凶的一手',
      '· 想清三步再出手，就是变强的开始',
      '· 真正的棋士，先算后落',
    ];
    ctx.fillStyle = 'rgba(216,196,158,0.92)';
    ctx.font = '11px "CJK", "Noto Serif CJK SC", serif';
    lines.forEach((line, i) => ctx.fillText(line, 180, p.y + 100 + i * 22));
    if (moveLimit > 0) {
      ctx.fillStyle = 'rgba(217,164,65,0.85)';
      ctx.font = '9px "CJK", serif';
      ctx.fillText('每步限时 ' + moveLimit + ' 秒 · 倒计时结束判负', 180, p.y + 172);
    }
    const b = HELP_BTN;
    ctx.fillStyle = 'rgba(168,72,36,0.94)';
    roundRect(ctx, b.x, b.y, b.w, b.h, 10);
    ctx.fill();
    ctx.strokeStyle = 'rgba(240,186,110,0.75)';
    ctx.lineWidth = 1.4;
    roundRect(ctx, b.x, b.y, b.w, b.h, 10);
    ctx.stroke();
    ctx.fillStyle = '#fdf1d6';
    ctx.font = '700 14px "CJK", "Noto Serif CJK SC", serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('知道了', b.x + b.w / 2, b.y + b.h / 2 + 0.5);
    ctx.restore();
  }

  /** 本局棋谱面板：和棋结算可逐手复盘；4 列 × 16 行翻页。 */
  function drawRecordPanel(ctx) {
    ctx.save();
    ctx.fillStyle = 'rgba(8,5,3,0.8)';
    ctx.fillRect(0, 0, VIEW.width, VIEW.height);
    const p = RECORD_PANEL;
    const g = ctx.createLinearGradient(p.x, p.y, p.x, p.y + p.h);
    g.addColorStop(0, '#2b2115');
    g.addColorStop(0.5, '#1d150d');
    g.addColorStop(1, '#120c08');
    ctx.fillStyle = g;
    ctx.strokeStyle = 'rgba(217,164,65,0.55)';
    ctx.lineWidth = 1.4;
    ctx.shadowColor = 'rgba(0,0,0,0.75)';
    ctx.shadowBlur = 26;
    ctx.shadowOffsetY = 10;
    roundRect(ctx, p.x, p.y, p.w, p.h, 16);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    ctx.stroke();
    const reason = result && RESULT_REASONS[result.reason] ? RESULT_REASONS[result.reason] : null;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#f3d28c';
    ctx.font = '700 17px "CJK", "Noto Serif CJK SC", serif';
    ctx.fillText('本 局 棋 谱', 180, p.y + 32);
    ctx.fillStyle = 'rgba(185,166,132,0.9)';
    ctx.font = '9px "CJK", serif';
    const header = (reason ? reason.title + ' · ' : '') + '共 ' + moveLog.length + ' 手 · 用时 ' + (result ? fmtClock(result.seconds) : '00:00');
    ctx.fillText(header, 180, p.y + 50);
    const page = recordPage;
    const start = page * RECORD_PAGE;
    for (let i = 0; i < RECORD_PAGE; i += 1) {
      const idx = start + i;
      if (idx >= moveLog.length) break;
      const col = i % RECORD_COLS;
      const row = Math.floor(i / RECORD_COLS);
      const x = 42 + col * 78;
      const y = 164 + row * 20;
      const entry = moveLog[idx];
      ctx.textAlign = 'right';
      ctx.fillStyle = 'rgba(160,140,110,0.6)';
      ctx.font = '8.5px "CJK", serif';
      ctx.fillText(String(idx + 1) + '.', x - 2, y);
      ctx.textAlign = 'left';
      ctx.fillStyle = entry.side === 'red' ? '#e8a98d' : '#c9bda6';
      ctx.font = '10.5px "CJK", "Noto Serif CJK SC", serif';
      ctx.fillText(entry.notation + (entry.check ? '!' : ''), x + 3, y);
    }
    const pages = recordPages();
    const drawNav = (rect, label, enabled) => {
      ctx.fillStyle = 'rgba(244,230,200,0.07)';
      roundRect(ctx, rect.x, rect.y, rect.w, rect.h, 8);
      ctx.fill();
      ctx.strokeStyle = 'rgba(217,164,65,0.26)';
      ctx.lineWidth = 1;
      roundRect(ctx, rect.x, rect.y, rect.w, rect.h, 8);
      ctx.stroke();
      ctx.fillStyle = enabled ? '#d9c9a6' : 'rgba(139,122,94,0.5)';
      ctx.font = '600 10px "CJK", serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, rect.x + rect.w / 2, rect.y + rect.h / 2 + 0.5);
    };
    drawNav(RECORD_PREV, '‹ 上一页', page > 0);
    drawNav(RECORD_NEXT, '下一页 ›', page < pages - 1);
    ctx.fillStyle = 'rgba(185,166,132,0.9)';
    ctx.font = '9px "CJK", serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText((page + 1) + ' / ' + pages, 180, RECORD_PREV.y + RECORD_PREV.h / 2);
    const b = RECORD_CLOSE;
    ctx.fillStyle = 'rgba(168,72,36,0.94)';
    roundRect(ctx, b.x, b.y, b.w, b.h, 10);
    ctx.fill();
    ctx.strokeStyle = 'rgba(240,186,110,0.75)';
    ctx.lineWidth = 1.4;
    roundRect(ctx, b.x, b.y, b.w, b.h, 10);
    ctx.stroke();
    ctx.fillStyle = '#fdf1d6';
    ctx.font = '700 13px "CJK", "Noto Serif CJK SC", serif';
    ctx.fillText('收起棋谱', b.x + b.w / 2, b.y + b.h / 2 + 0.5);
    ctx.fillStyle = 'rgba(139,122,94,0.8)';
    ctx.font = '8px "CJK", serif';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText('逐手棋谱已随「导出对局数据」一起保存，可本地复盘', 180, 584);
    ctx.restore();
  }

  // ---------------- v1.1 结算仪式（落印 + 称号 + 成就 + 复盘 + 难度票） ----------------

  const RESULT_PANEL = { x: 30, y: 96, w: 300, h: 504 };
  const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
  const smooth = (v) => { const x = clamp01(v); return x * x * (3 - 2 * x); };
  const easeOutCubic = (v) => 1 - Math.pow(1 - clamp01(v), 3);

  function drawResultPanel(ctx) {
    const p = RESULT_PANEL;
    ctx.save();
    ctx.fillStyle = 'rgba(8,5,3,0.78)';
    ctx.fillRect(0, 0, VIEW.width, VIEW.height);
    const g = ctx.createLinearGradient(p.x, p.y, p.x, p.y + p.h);
    g.addColorStop(0, '#2b2115');
    g.addColorStop(0.5, '#1d150d');
    g.addColorStop(1, '#120c08');
    ctx.fillStyle = g;
    ctx.strokeStyle = 'rgba(217,164,65,0.55)';
    ctx.lineWidth = 1.4;
    ctx.shadowColor = 'rgba(0,0,0,0.75)';
    ctx.shadowBlur = 26;
    ctx.shadowOffsetY = 10;
    roundRect(ctx, p.x, p.y, p.w, p.h, 16);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(217,164,65,0.16)';
    ctx.lineWidth = 1;
    roundRect(ctx, p.x + 5, p.y + 5, p.w - 10, p.h - 10, 13);
    ctx.stroke();
    const master = profile ? profile.master : (level ? level.name : '棋士');
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = 'rgba(217,164,65,0.82)';
    ctx.font = '600 10.5px "CJK", "Noto Serif CJK SC", serif';
    ctx.fillText('第 ' + levelId + ' 阶 · ' + master, 180, p.y + 24);
    ctx.strokeStyle = 'rgba(217,164,65,0.22)';
    ctx.beginPath();
    ctx.moveTo(p.x + 60, p.y + 33);
    ctx.lineTo(170, p.y + 33);
    ctx.moveTo(190, p.y + 33);
    ctx.lineTo(p.x + p.w - 60, p.y + 33);
    ctx.stroke();
    ctx.restore();
  }

  function drawResultSeal(ctx) {
    const isWin = result.kind === 'win';
    const isDraw = result.kind === 'draw';
    const cx = 180;
    const cy = 190;
    const tt = clamp01((ceremonyT - 0.02) / 0.3);
    const scale = 2.5 - 1.5 * easeOutCubic(tt);
    const rot = -0.16 + 0.12 * tt;
    const alpha = clamp01(tt * 4);
    let shake = 0;
    if (ceremonyT > 0.3) {
      const dt = ceremonyT - 0.3;
      shake = Math.sin(dt * 80) * 2.6 * Math.exp(-dt * 10);
    }
    if (ceremonyT >= 0.3) {
      const k = clamp01((ceremonyT - 0.3) / 0.7);
      for (let i = 0; i < 3; i += 1) {
        ctx.beginPath();
        ctx.arc(cx, cy, 34 + i * 9 + k * (16 + i * 8), 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(179,39,27,' + (0.24 * (1 - k) * (1 - i * 0.25)).toFixed(3) + ')';
        ctx.lineWidth = 2 - i * 0.4;
        ctx.stroke();
      }
    }
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(cx + shake, cy);
    ctx.rotate(rot);
    ctx.scale(scale, scale);
    ctx.strokeStyle = 'rgba(240,201,126,0.75)';
    ctx.lineWidth = 2;
    roundRect(ctx, -46, -46, 92, 92, 12);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(240,201,126,0.3)';
    ctx.lineWidth = 1;
    roundRect(ctx, -41, -41, 82, 82, 9);
    ctx.stroke();
    const g = ctx.createLinearGradient(-44, -44, 44, 44);
    if (isWin) { g.addColorStop(0, '#c23a20'); g.addColorStop(0.55, '#a52c18'); g.addColorStop(1, '#7d1c10'); }
    else if (isDraw) { g.addColorStop(0, '#6b5a3c'); g.addColorStop(1, '#463a26'); }
    else { g.addColorStop(0, '#5a4030'); g.addColorStop(0.6, '#402b1e'); g.addColorStop(1, '#2a1a12'); }
    ctx.fillStyle = g;
    roundRect(ctx, -44, -44, 88, 88, 10);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,220,190,0.06)';
    for (let i = 0; i < 7; i += 1) {
      const a = i * 2.1;
      ctx.beginPath();
      ctx.arc(Math.cos(a) * 28, Math.sin(a * 1.3) * 28, 3 + (i % 3), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#f8ecd2';
    ctx.font = '700 46px "CJK", "Noto Serif CJK SC", serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(isWin ? '胜' : isDraw ? '和' : '负', 0, 3);
    ctx.restore();
  }

  function drawCrownStreaks(ctx) {
    const k = clamp01((ceremonyT - 0.2) / 2.2);
    if (k >= 1) return;
    ctx.save();
    for (let i = 0; i < 26; i += 1) {
      const seed = (i * 2654435761) >>> 0;
      const x = 40 + (seed % 280);
      const y = 120 + ((seed >>> 9) % 380) + k * 220;
      const a = Math.sin(Math.PI * k) * (0.25 + (i % 5) * 0.08);
      ctx.strokeStyle = 'rgba(240,201,126,' + a.toFixed(3) + ')';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x - 4 - (i % 6), y + 14 + (i % 9));
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawFeedbackRow(ctx) {
    const alpha = smooth((ceremonyT - 0.82) / 0.2);
    if (alpha <= 0.01) return;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = 'rgba(185,166,132,0.8)';
    ctx.font = '9px "CJK", serif';
    ctx.fillText(feedback ? '感谢反馈 · 已记入本地对局记录' : '这局难度如何？', 180, 438);
    for (const chip of feedbackChips()) {
      const on = feedback === chip.id;
      ctx.fillStyle = on ? 'rgba(168,72,36,0.85)' : 'rgba(244,230,200,0.06)';
      roundRect(ctx, chip.rect.x, chip.rect.y, chip.rect.w, chip.rect.h, 8);
      ctx.fill();
      ctx.strokeStyle = on ? 'rgba(240,201,126,0.8)' : 'rgba(217,164,65,0.22)';
      ctx.lineWidth = on ? 1.3 : 1;
      roundRect(ctx, chip.rect.x, chip.rect.y, chip.rect.w, chip.rect.h, 8);
      ctx.stroke();
      ctx.fillStyle = on ? '#fdf1d6' : '#c8b898';
      ctx.font = (on ? '700 ' : '500 ') + '11px "CJK", "Noto Serif CJK SC", serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(chip.label, chip.rect.x + chip.rect.w / 2, chip.rect.y + chip.rect.h / 2 + 0.5);
      ctx.textBaseline = 'alphabetic';
    }
    ctx.restore();
  }

  function drawResultButtons(ctx) {
    const alpha = smooth((ceremonyT - 0.9) / 0.22);
    if (alpha <= 0.01) return;
    ctx.save();
    ctx.globalAlpha = alpha;
    for (const b of resultButtons()) {
      ctx.fillStyle = b.primary ? 'rgba(168,72,36,0.94)' : 'rgba(244,230,200,0.07)';
      roundRect(ctx, b.rect.x, b.rect.y, b.rect.w, b.rect.h, 10);
      ctx.fill();
      ctx.strokeStyle = b.primary ? 'rgba(240,186,110,0.75)' : 'rgba(217,164,65,0.24)';
      ctx.lineWidth = b.primary ? 1.4 : 1;
      roundRect(ctx, b.rect.x, b.rect.y, b.rect.w, b.rect.h, 10);
      ctx.stroke();
      ctx.fillStyle = b.primary ? '#fdf1d6' : '#d9c9a6';
      ctx.font = (b.primary ? '700 14px ' : '600 12px ') + '"CJK", "Noto Serif CJK SC", serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(b.label, b.rect.x + b.rect.w / 2, b.rect.y + b.rect.h / 2 + 0.5);
    }
    ctx.restore();
  }

  function drawResult(ctx) {
    if (!result) return;
    const fade = clamp01(ceremonyT / 0.16);
    const isWin = result.kind === 'win';
    const isDraw = result.kind === 'draw';
    const champion = isWin && levelId === 10;
    const ext = resultExt || {};
    const ach = ext.achievements || [];
    const cos = ext.cosmetics || [];
    // v1.5-A：和棋/长将的原因大字化（三次重复/自然限着/长将判负一眼可见）
    const reasonInfo = RESULT_REASONS[result.reason] || null;
    const prominent = !!(reasonInfo && reasonInfo.prominent);
    const infoShift = prominent ? 16 : 0;
    ctx.save();
    ctx.globalAlpha = fade;
    drawResultPanel(ctx);
    if (champion) drawCrownStreaks(ctx);
    drawResultSeal(ctx);

    const headA = smooth((ceremonyT - 0.42) / 0.2);
    if (headA > 0.01) {
      ctx.save();
      ctx.globalAlpha = headA;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      ctx.fillStyle = isWin ? '#e8bc70' : isDraw ? '#b9a684' : '#d8a07e';
      ctx.font = '700 22px "CJK", "Noto Serif CJK SC", serif';
      const heading = champion ? '棋圣加冕' : isWin ? '旗开得胜' : isDraw ? '势均力敌' : '惜败一局';
      ctx.fillText(heading, 180, 268);
      if (prominent) {
        // v1.5-A：和棋/长将原因大字化，玩家不会再「莫名和棋」
        ctx.fillStyle = '#f3d28c';
        ctx.font = '700 14px "CJK", "Noto Serif CJK SC", serif';
        ctx.fillText(reasonInfo.title, 180, 291);
        ctx.fillStyle = 'rgba(200,180,140,0.95)';
        ctx.font = '9.5px "CJK", "Noto Serif CJK SC", serif';
        ctx.fillText(reasonInfo.text, 180, 308);
      } else {
        const reasonText = {
          checkmate: champion ? '十阶尽破，天下无敌' : isWin ? '将死对手，拿下本局' : '被对手将死',
          stalemate: isWin ? '对手困毙，无子可动' : '无子可动，困毙判负',
          resign: '你认输了本局',
          debug: '（调试结算）',
        }[result.reason] || '对局结束';
        ctx.fillStyle = 'rgba(185,166,132,0.9)';
        ctx.font = '10.5px "CJK", "Noto Serif CJK SC", serif';
        ctx.fillText(reasonText, 180, 288);
      }
      ctx.fillStyle = 'rgba(139,122,94,0.95)';
      ctx.font = '9px "CJK", serif';
      ctx.fillText('共 ' + result.ply + ' 手 · 用时 ' + fmtClock(result.seconds), 180, prominent ? 325 : 305);
      ctx.restore();
    }

    const infoA = smooth((ceremonyT - 0.5) / 0.22);
    if (infoA > 0.01) {
      ctx.save();
      ctx.globalAlpha = infoA;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      const titleName = ext.title ? ext.title.name : (app.progress.title ? app.progress.title.name : '初入弈境');
      const titleUp = ext.titleUp;
      ctx.fillStyle = titleUp ? '#f3d28c' : 'rgba(200,180,140,0.9)';
      ctx.font = (titleUp ? '700 ' : '500 ') + '10.5px "CJK", "Noto Serif CJK SC", serif';
      ctx.fillText((titleUp ? '称号晋升 · ' : '称号 · ') + titleName, 180, 326 + infoShift);
      const player = ext.player || (app.progress.player || null);
      const pts = ext.points || null;
      if (player && player.games > 0) {
        const delta = ext.ratingDelta || 0;
        const sign = delta > 0 ? '+' : '';
        ctx.fillStyle = delta > 0 ? 'rgba(232,188,112,0.95)' : delta < 0 ? 'rgba(160,140,110,0.85)' : 'rgba(139,122,94,0.9)';
        ctx.font = '9px "CJK", serif';
        // v1.7-C：左「棋力」、右「段位/本局积分」，避免行内过长挤压结算卡。
        ctx.textAlign = 'left';
        ctx.fillText('棋力 ' + player.rating + ' ± ' + player.rd + ' · 本局 ' + sign + delta, 44, 343 + infoShift);
        if (pts) {
          const segAfter = Math.max(1, Math.min(3, pts.segmentAfter || 1));
          const segLabel = segAfter === 3 ? 'III' : segAfter === 2 ? 'II' : 'I';
          const segPts = Math.max(0, Math.min(100, (pts.after || 0) - (segAfter - 1) * 100));
          const jump = (pts.gained || 0) > 0
            ? '+' + pts.gained
            : ((pts.clearedNow || pts.cleared) && (pts.after || 0) >= 300 ? '满' : String(pts.gained || 0));
          ctx.textAlign = 'right';
          ctx.fillStyle = (pts.cleared || pts.clearedNow) ? '#f0cb7e' : 'rgba(217,178,106,0.92)';
          ctx.fillText('段位 ' + segLabel + ' ' + segPts + '/100 · ' + jump, 316, 343 + infoShift);
        }
      }
      ctx.restore();
    }

    const rewardA = smooth((ceremonyT - 0.58) / 0.25);
    if (rewardA > 0.01) {
      ctx.save();
      ctx.globalAlpha = rewardA;
      let rowY = 362 + infoShift;
      if (ach.length) {
        ctx.textAlign = 'left';
        ctx.fillStyle = 'rgba(139,122,94,0.95)';
        ctx.font = '8.5px "CJK", serif';
        ctx.fillText('成就', 42, rowY - 2);
        for (let i = 0; i < Math.min(2, ach.length); i += 1) {
          const y = rowY + 8 + i * 19;
          ctx.fillStyle = 'rgba(179,39,27,0.85)';
          roundRect(ctx, 62, y - 9, 15, 15, 3.5);
          ctx.fill();
          ctx.fillStyle = '#f8ecd2';
          ctx.font = '700 9px "CJK", serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(ach[i].icon || '成', 69.5, y - 1);
          ctx.textAlign = 'left';
          ctx.textBaseline = 'alphabetic';
          ctx.fillStyle = '#e8d6ae';
          ctx.font = '600 10.5px "CJK", "Noto Serif CJK SC", serif';
          ctx.fillText(ach[i].name, 84, y + 2);
          ctx.fillStyle = 'rgba(139,122,94,0.8)';
          ctx.font = '8.5px "CJK", serif';
          ctx.fillText((ach[i].desc || '').slice(0, 14), 200, y + 2);
        }
        if (ach.length > 2) {
          ctx.fillStyle = 'rgba(139,122,94,0.9)';
          ctx.font = '8.5px "CJK", serif';
          ctx.textAlign = 'right';
          ctx.fillText('另 +' + (ach.length - 2) + ' 项', 318, rowY - 2);
        }
        rowY += 8 + Math.min(2, ach.length) * 19 + 4;
      }
      if (cos.length) {
        ctx.textAlign = 'center';
        ctx.fillStyle = '#e8bc70';
        ctx.font = '600 10px "CJK", "Noto Serif CJK SC", serif';
        const names = cos.slice(0, 2).map((c) => c.name).join(' / ');
        ctx.fillText('新外观 · ' + names + (cos.length > 2 ? ' 等' + cos.length + '件' : ''), 180, 408 + infoShift);
      }
      // v1.5-A：prominent 原因（和棋/长将）把上方内容下移后，尾行不能跟着 infoShift 下移，
      // 否则会与「这局难度如何？」(y=438) 重叠（长将判负负局暴露）。没有成就行时尾行放在 410，
      // 有成就行时放在成就块下方 424；非 prominent 保持原 424。
      const tailY = prominent ? (ach.length ? 424 : 410) : 424;
      if (ext.practice) {
        ctx.textAlign = 'center';
        ctx.fillStyle = 'rgba(159,196,124,0.92)';
        ctx.font = '600 9.5px "CJK", "Noto Serif CJK SC", serif';
        ctx.fillText('练习局 · 不计积分、等级与奖励', 180, tailY);
      } else if (ext.review) {
        const r = ext.review;
        ctx.textAlign = 'center';
        ctx.fillStyle = '#d9b26a';
        ctx.font = '600 9.5px "CJK", "Noto Serif CJK SC", serif';
        const motif = r.motif && r.motif.label ? r.motif.label : null;
        const line = motif
          ? '他复盘了本局 · 记住了你的「' + motif + '」'
          : '他复盘了本局 · 下一局会换一条谱';
        ctx.fillText(line, 180, tailY);
      } else if (profile && profile.growth && profile.growth.reviews > 0) {
        ctx.textAlign = 'center';
        ctx.fillStyle = 'rgba(139,122,94,0.85)';
        ctx.font = '9px "CJK", serif';
        ctx.fillText('这位棋士已复盘 ' + profile.growth.reviews + ' 次你的赢法', 180, tailY);
      } else if (!ach.length && !cos.length) {
        ctx.textAlign = 'center';
        ctx.fillStyle = 'rgba(139,122,94,0.8)';
        ctx.font = '9px "CJK", serif';
        ctx.fillText('本局已记入棋力档案与对局历史', 180, tailY);
      }
      ctx.restore();
    }

    drawFeedbackRow(ctx);

    const bannerA = smooth((ceremonyT - 0.66) / 0.22);
    if (bannerA > 0.01) {
      ctx.save();
      ctx.globalAlpha = bannerA;
      ctx.fillStyle = 'rgba(217,164,65,0.12)';
      roundRect(ctx, 48, 472, 264, 24, 8);
      ctx.fill();
      ctx.strokeStyle = 'rgba(217,164,65,0.5)';
      ctx.lineWidth = 1;
      roundRect(ctx, 48, 472, 264, 24, 8);
      ctx.stroke();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#f0cb7e';
      ctx.font = '600 11px "CJK", "Noto Serif CJK SC", serif';
      let banner;
      const rewardCount = (ext.rewards || []).length;
      const ptsInfo = ext.points || null;
      if (ext.practice) banner = '练习局 · 仅供练习，不计积分与奖励';
      else if (ptsInfo && ptsInfo.clearedNow && result.unlockedLevel) {
        // v1.7-C：通关并解锁下一阶优先展示（段位目标达成是本局最大收获）
        const lv = getLevel(result.unlockedLevel);
        banner = '通关 · 解锁第 ' + result.unlockedLevel + ' 阶 · ' + (lv ? lv.name : '');
      } else if (rewardCount > 0) banner = '本局收获 ' + rewardCount + ' 项 · 点此查看并装备';
      else if (champion) banner = '十阶通关 · 棋圣之名';
      else if (result.unlockedLevel) {
        const lv = getLevel(result.unlockedLevel);
        banner = '解锁第 ' + result.unlockedLevel + ' 阶 · ' + (lv ? lv.name : '');
      } else if (ptsInfo && ptsInfo.gained > 0 && ptsInfo.segmentAfter > ptsInfo.segmentBefore) {
        const seg = ptsInfo.segmentAfter === 3 ? 'III' : 'II';
        banner = '升至 ' + seg + ' 段 · 再赢一局推进';
      } else if (ptsInfo && ptsInfo.gained < 0) {
        banner = '段位 ' + ptsInfo.gained + ' · 失败不降段';
      } else if (ext.dailyFirstWin) banner = '今日首胜 · 连续第 ' + ((ext.stats && ext.stats.daily && ext.stats.daily.streak) || 1) + ' 日';
      else if (isWin) banner = '第 ' + levelId + ' 阶 · 段位 +' + (ptsInfo ? ptsInfo.gained : 1);
      else if (isDraw) banner = '和棋 · 点「本局棋谱」逐手复盘';
      else {
        const suggest = lossSuggestion();
        banner = suggest
          ? '胜败兵家常事 · 先打第 ' + suggest.levelId + ' 阶「' + suggest.name + '」找手感'
          : '胜败乃兵家常事 · 再战一局';
      }
      ctx.fillText(banner, 180, 484.5);
      ctx.restore();
    }

    drawResultButtons(ctx);
    ctx.restore();
  }

  // ---------------- 调试钩子（docs/CONTRACT.md §8） ----------------
  const debug = {
    status() {
      const st = getGameStatus(pos);
      return {
        levelId,
        turn: pos.turn,
        fen: toFen(pos),
        status: st.status,
        winner: st.winner,
        inCheck: isInCheck(pos, pos.turn),
        mode,
        selected: selected >= 0 ? selected : null,
        targets: targets.slice(),
        moveCount: moveLog.length,
        result: result ? { kind: result.kind, reason: result.reason } : null,
        fenKey: historyKeys[historyKeys.length - 1] || null,
      };
    },
    setLevel(id) {
      const target = Math.max(1, Math.min(LEVELS.length, Math.floor(Number(id) || 1)));
      app.match = { levelId: target };
      resetGame(target);
      return target;
    },
    loadFen(fen) {
      const next = parseFen(fen);
      pos = next;
      selected = -1;
      targets = [];
      lastMove = null;
      anim = null;
      mode = 'idle';
      result = null;
      confirm = null;
      outcome = { status: 'playing', winner: null };
      snapshots = [];
      moveLog = [];
      capturedByRed = [];
      capturedByBlack = [];
      historyKeys = [positionKey(next)];
      historyChecks = [false];
      overlayT = 0;
      return toFen(pos);
    },
    playUserMove(from, to) {
      if (!isLegalMove(pos, { from, to })) return false;
      const terminal = commitMove(from, to, pos.turn === 'red' ? 'red' : 'black');
      if (!terminal) mode = pos.turn === 'red' ? 'idle' : mode;
      return true;
    },
    setThinking(on) {
      mode = on ? 'thinking' : 'idle';
      if (on) aiThinkStart = game.time;
    },
    setAutoAi(on) { aiAuto = !!on; },
    setAnimating(on) { animEnabled = !!on; },
    /** finish(kind, keepPosition?)：keepPosition=true 时用当前局面结算（用于快照/复盘测试）。 */
    finish(kind, keepPosition, reason) {
      if (!keepPosition) resetGame(levelId);
      mode = 'idle';
      undoCount = 0;
      finishGame(kind, reason || 'debug');
      overlayT = 1;
      ceremonyT = 1.6;
      return result;
    },
    resultInfo() {
      const ext = resultExt || {};
      const reasonInfo = result && RESULT_REASONS[result.reason] ? RESULT_REASONS[result.reason] : null;
      return {
        kind: result ? result.kind : null,
        practice: !!(resultExt && resultExt.practice),
        reason: result ? result.reason : null,
        reasonTitle: reasonInfo ? reasonInfo.title : null,
        reasonText: reasonInfo ? reasonInfo.text : null,
        movesCount: moveLog.length,
        recordButton: result && result.kind === 'draw' ? Object.assign({}, { x: 184, y: 552, w: 116, h: 34 }) : null,
        levelId,
        timeControl: timeControl.id,
        timeControlName: timeControl.name,
        clockRed: Math.round(clock.red.main),
        clockBlack: Math.round(clock.black.main),
        unlockedLevel: result ? result.unlockedLevel : null,
        achievements: (ext.achievements || []).map((a) => a.id),
        cosmetics: (ext.cosmetics || []).map((c) => c.id),
        titleUp: ext.titleUp ? ext.titleUp.to.name : null,
        title: ext.title ? ext.title.name : null,
        ratingDelta: ext.ratingDelta || 0,
        // v1.7-C：段位积分（结算展示）
        points: ext.points || null,
        segment: (() => { try { return app.progress.segment(levelId); } catch (err) { return 1; } })(),
        review: ext.review || null,
        // v1.7-A：战败复盘入口（有棋谱即可复盘）
        reviewAvailable: !!(reviewMoves && reviewMoves.length > 0),
        reviewEntry: Object.assign({}, REVIEW_ENTRY),
        feedback,
        buttons: resultButtons().map((b) => ({ id: b.id, rect: Object.assign({}, b.rect) })),
        feedbackChips: feedbackChips().map((c) => ({ id: c.id, rect: Object.assign({}, c.rect) })),
        profile: profile ? { master: profile.master, mood: profile.mood, growth: profile.growth } : null,
        ceremonyT,
        rewards: (ext.rewards || []).map((r) => ({ type: r.type, id: r.id, name: r.name, equipped: !!r.equipped })),
        rewardsOpen,
        nextCosmetic: ext.nextCosmetic || null,
        cosmeticsQueued: ext.cosmeticsQueued || 0,
        suggestLevel: (function () { const s = lossSuggestion(); return s ? s.levelId : null; })(),
        suggestName: (function () { const s = lossSuggestion(); return s ? s.name : null; })(),
      };
    },
    rewardInfo() {
      const items = (resultExt && resultExt.rewards) || [];
      return {
        open: rewardsOpen,
        autoT: rewardAutoT,
        seen: !!(resultExt && resultExt.rewardsSeen),
        preview: rewardPreview ? Object.assign({}, rewardPreview) : null,
        items: rewardCardRects().map((it) => {
          const item = items[it.index];
          if (!item) return null;
          const btn = item.type === 'cosmetic' || item.type === 'master' ? equipButtonRect(it.rect) : null;
          return {
            index: it.index, type: item.type, id: item.id, name: item.name,
            equipped: !!item.equipped,
            rect: Object.assign({}, it.rect),
            button: btn ? Object.assign({}, btn) : null,
          };
        }).filter(Boolean),
        primary: Object.assign({}, REWARD_PRIMARY),
        secondary: Object.assign({}, REWARD_SECONDARY),
        collectionTab: collectionTabForRewards(),
        // v1.5-B：单局最多解锁 1 件外观；nextCosmetic 为「下一件外观」进度（全收集为 null）
        nextCosmetic: resultExt ? resultExt.nextCosmetic : null,
        cosmeticsQueued: resultExt ? resultExt.cosmeticsQueued || 0 : 0,
      };
    },
    openRewards() { return openRewards(); },
    closeRewards() { closeRewards(); },
    equipReward(id) { return equipReward(id); },
    setAutoRewards(on) {
      rewardAutoT = on ? 2.2 : 0;
      if (!on) rewardsAutoShown = true;
    },
    setFeedback(kind) { chooseFeedback(kind); return feedback; },
    setProfile(patch) { if (patch && profile) profile = Object.assign({}, profile, patch); },
    fullOverlay() { ceremonyT = 2.5; overlayT = 2.5; },
    openConfirm(type) { openConfirm(type); },
    closeOverlay() { mode = 'idle'; result = null; resultExt = null; confirm = null; },
    setCaptured(redList, blackList) {
      capturedByRed = (redList || []).slice();
      capturedByBlack = (blackList || []).slice();
    },
    setHint(from, to) {
      let notation = '';
      try { notation = moveToChinese(pos, { from, to }); } catch (err) {}
      hint = { from, to, ttl: 3, uses: hintUses, notation };
    },
    /** 军师点拨确定性摆拍：快照/测试用 lesson 直接渲染面板（不触发 AI）。 */
    setCoach(lesson, remaining) {
      if (lesson && typeof lesson === 'object') {
        coach = lesson;
        coachT = 1;
        if (remaining != null) hintUses = Math.max(0, Math.floor(Number(remaining) || 0));
        if (Number.isFinite(Number(lesson.from)) && Number.isFinite(Number(lesson.to))) {
          hint = { from: lesson.from, to: lesson.to, ttl: 14, uses: hintUses, notation: lesson.notation || '' };
        }
      } else {
        coach = null;
        coachT = 0;
      }
      return coach;
    },
    rulesInfo() {
      return {
        noUndo: noUndoActive(),
        noUndoFromLevel: NO_UNDO_FROM_LEVEL,
        hintLevel: HINT_LEVEL_ID,
        hintUses,
        hinting,
        coachOpen: !!coach,
        // v1.10（契约 §26）：练习模式（悔棋/提示不限次数；练习局不计积分与奖励）。
        practice: practiceOn(),
        hintUnlimited: practiceOn(),
      };
    },
    /** v1.9：悔棋状态（替代已下线的「悔棋之约」；测试与快照用）。 */
    undoInfo() {
      return {
        available: !noUndoActive() && snapshots.length > 0 && mode !== 'over',
        noUndo: noUndoActive(),
        label: noUndoActive() ? '落子无悔' : '悔棋',
        confirmType: confirm ? confirm.type : null,
        mode,
        snapshots: snapshots.length,
      };
    },
    /** v1.9：每步限时倒计时状态（测试/快照/E2E 用）。 */
    moveClockInfo() {
      return {
        limit: moveLimit,
        left: Math.max(0, moveLeft),
        active: moveClockActive(),
        floor: clock.red.main <= 0,
        warnLevel: moveWarnLevel,
      };
    },
    /** 快照/测试：把玩家每步剩余秒数设为指定值（不改变真实时间档）。 */
    setMoveClock(seconds) {
      const v = Number(seconds);
      moveLeft = Number.isFinite(v) ? Math.max(0, v) : moveLimit;
      if (moveLimit <= 0) moveLimit = Math.max(1, Math.round(moveLeft));
      return moveLeft;
    },
    /** v1.5-A：对局 HUD 状态（头像框/手风文案/时钟/无遮挡将军提示）。 */
    hudInfo() {
      return {
        subParts: hudSubParts(),
        playerFrame: equippedFrame,
        aiFrame: 'frame.simple',
        moodLabel: profile && profile.mood ? profile.mood.label : null,
        noUndo: noUndoActive(),
        checkChip: false,
        motion: motionOn(),
        // v1.5-B：战报特效皮肤（只展示）
        effect: equippedEffectId(),
        clockRed: fmtClock(clock.red.main),
        clockBlack: fmtClock(clock.black.main),
        clockRedMain: Math.round(clock.red.main),
        clockBlackMain: Math.round(clock.black.main),
        clockLow: (() => {
          const m = pos.turn === 'red' ? clock.red.main : clock.black.main;
          return m > 0 && m <= 30;
        })(),
        timeControl: timeControl.id,
        timeControlName: timeControl.name,
        timeMain: timeControl.main,
        timeMoveLimit: timeControl.moveLimit,
        timeOpeningLimit: timeControl.openingMoveLimit,
        timeFloorLimit: timeControl.floorLimit,
        timeFloor: clock.red.main <= 0,
        moveLimit,
        moveLeft: Math.max(0, moveLeft),
        moveActive: moveClockActive(),
      };
    },
    /** v1.7-B（契约 §18.3）：时间控制状态（快照/E2E 用）。 */
    timeInfo() {
      return {
        control: {
          id: timeControl.id,
          name: timeControl.name,
          main: timeControl.main,
          moveLimit: timeControl.moveLimit,
          openingMoves: timeControl.openingMoves,
          openingMoveLimit: timeControl.openingMoveLimit,
          floorLimit: timeControl.floorLimit,
          pointMult: timeControl.pointMult,
        },
        move: { limit: moveLimit, left: Math.max(0, moveLeft), active: moveClockActive(), floor: clock.red.main <= 0 },
        red: { main: Math.round(clock.red.main), initial: clock.red.initial, used: Math.round(clock.red.used), floor: clock.red.main <= 0 },
        black: { main: Math.round(clock.black.main), initial: clock.black.initial, used: Math.round(clock.black.used), floor: clock.black.main <= 0 },
        active: result ? null : (pos.turn === 'red' ? 'red' : 'black'),
        lowSide: (() => {
          if (result) return null;
          if (clock.red.main > 0 && clock.red.main <= 30 && pos.turn === 'red') return 'red';
          if (clock.black.main > 0 && clock.black.main <= 30 && pos.turn === 'black') return 'black';
          return null;
        })(),
      };
    },
    /** 快照/E2E：直接设定双方剩余时间（秒）；随后按当前阶段重置每步上限（含保底模式）。 */
    setClock(redMain, blackMain) {
      const r = Number(redMain);
      const b = Number(blackMain);
      if (Number.isFinite(r)) clock.red.main = Math.max(0, Math.min(timeControl.main * 4, r));
      if (Number.isFinite(b)) clock.black.main = Math.max(0, Math.min(timeControl.main * 4, b));
      resetMoveClock();
      return debug.timeInfo();
    },
    /** 快照/E2E：切换时间档并重置时间池（不重开棋局）。 */
    setTimeControl(id) {
      timeControl = timeControlById(id);
      clock = { red: makeClock(timeControl), black: makeClock(timeControl) };
      resetMoveClock();
      return debug.timeInfo();
    },
    /** v1.7-C（契约 §19.3）：结算段位积分/升段信息（快照/E2E 用）。 */
    pointsInfo() {
      const ext = resultExt || {};
      const info = ext.points || null;
      let current = null;
      try { current = app.progress.segmentInfo(levelId); } catch (err) { current = null; }
      return {
        levelId,
        timeControl: timeControl.id,
        before: info ? info.before : (current ? current.points : 0),
        after: info ? info.after : (current ? current.points : 0),
        gained: info ? info.gained : 0,
        segmentBefore: info ? info.segmentBefore : (current ? current.segment : 1),
        segmentAfter: info ? info.segmentAfter : (current ? current.segment : 1),
        cleared: info ? !!info.cleared : !!(current && current.cleared),
        clearedNow: info ? !!info.clearedNow : false,
        nextAt: info ? info.nextAt : (current ? current.nextAt : 100),
        current,
      };
    },
    /** v1.5-B：战报状态（大字/队列/抖动/动效/特效皮肤），快照与 E2E 用。 */
    battleInfo() {
      syncBattleFxSettings();
      const info = battleFxInfo(battleFx);
      return {
        active: info.active ? { kind: info.active.kind, big: info.active.big, small: info.active.small, ttl: info.active.ttl } : null,
        queue: info.queue,
        reduced: info.reduced,
        effect: info.effect,
        shake: battleShakeOffset(battleFx),
      };
    },
    /** v1.5-B：确定性注入一条战报（快照用；不依赖真实对局时序）。 */
    battleFx(kind, opts) {
      const options = opts && typeof opts === 'object' ? opts : {};
      syncBattleFxSettings();
      if (options.clear) battleFx = createBattleFx();
      syncBattleFxSettings();
      return pushBattleFx(battleFx, {
        kind,
        label: options.label,
        reasonText: options.reasonText,
        effect: options.effect,
      });
    },
    battleClear() { battleFx = createBattleFx(); syncBattleFxSettings(); return true; },
    /** v1.5-B：军师推演层状态（③ 步数/揭示进度/重播与收起热区）。 */
    forecastInfo() {
      const steps = coach ? normalizeForecastSteps(coach.steps) : [];
      let replay = null;
      try { replay = coachReplayRect ? Object.assign({}, coachReplayRect()) : null; } catch (err) { replay = null; }
      const reveal = forecastForced != null
        ? forecastForced
        : revealStepCount(coachT, { reduced: !motionOn() });
      return {
        steps: steps.length,
        reveal,
        forced: forecastForced,
        reduced: !motionOn(),
        title: coach ? '军师推演 · 3 步' : null,
        replay,
        dismiss: coach ? Object.assign({}, { x: 306, y: 452, w: 34, h: 34 }) : null,
        stepsData: steps.map((s) => ({ side: s.side, from: s.from, to: s.to, notation: s.notation, captured: s.captured, capturedLabel: s.capturedLabel, check: s.check, mate: s.mate })),
      };
    },
    /** v1.5-B：固定推演揭示步数（0-3；null=恢复时间驱动）。快照用。 */
    setForecastReveal(n) {
      if (n === null || n === undefined) { forecastForced = null; return null; }
      const v = Math.floor(Number(n));
      forecastForced = Number.isFinite(v) ? Math.max(0, Math.min(3, v)) : null;
      return forecastForced;
    },
    replayForecast() { return replayForecast(); },
    /** v1.5-B：特效皮肤状态（已装备 vs 战报当前实际使用）。 */
    effectInfo() {
      syncBattleFxSettings();
      return { equipped: equippedEffectId(), applied: battleFxInfo(battleFx).effect, motion: motionOn() };
    },
    /** v1.5-A：首次说明卡/落子无悔说明面板/棋谱入口状态。 */
    guideInfo() {
      let seen = false;
      try { seen = !!game.save.get(GUIDE_KEY, false); } catch (err) { seen = false; }
      return {
        open: guideOpen,
        helpOpen,
        seen,
        enabled: !(app.settings && app.settings.guide === false),
        card: Object.assign({}, GUIDE_CARD),
        button: Object.assign({}, GUIDE_BTN),
        helpCard: Object.assign({}, HELP_CARD),
        helpButton: Object.assign({}, HELP_BTN),
        lock: noUndoActive(),
      };
    },
    recordInfo() {
      return {
        open: recordOpen,
        page: recordPage,
        pages: recordPages(),
        total: moveLog.length,
        front: moveLog.slice(recordPage * RECORD_PAGE, (recordPage + 1) * RECORD_PAGE).map((m) => m.notation),
        close: Object.assign({}, RECORD_CLOSE),
        prev: Object.assign({}, RECORD_PREV),
        next: Object.assign({}, RECORD_NEXT),
      };
    },
    /** v1.7-A（契约 §17.3）：战败复盘状态（快照/E2E 用；只读）。 */
    reviewInfo() {
      const model = ensureReviewModel();
      const current = model ? reviewModelNow() : null;
      return {
        open: reviewOpen,
        step: reviewStep,
        total: model ? model.plies.length : 0,
        modelValid: !!model,
        keyMoments: model ? model.keyMoments.map((m) => ({ ply: m.ply, side: m.side, kind: m.kind, label: m.label, delta: m.delta })) : [],
        curve: model ? model.curve.slice() : [],
        notation: model && reviewStep >= 1 ? model.plies[reviewStep - 1].notation : '',
        lastMove: model && reviewStep >= 1 ? { from: model.plies[reviewStep - 1].from, to: model.plies[reviewStep - 1].to } : null,
        hint: reviewHint ? { from: reviewHint.from, to: reviewHint.to, notation: reviewHint.notation, text: reviewHint.text } : null,
        hintLoading: reviewHintLoading,
        entryRect: Object.assign({}, REVIEW_ENTRY),
        panel: Object.assign({}, REVIEW_PANEL),
        buttons: current ? reviewButtonRects(current) : null,
      };
    },
    openReview() { return openReview(); },
    closeReview() { return closeReview(); },
    setReviewStep(n) { return setReviewStep(n); },
    reviewJump(ply) { return setReviewStep(ply); },
    /** 快照/E2E 摆拍：直接注入军师指点（绕过 worker，确定性）。 */
    setReviewHint(hint) {
      if (hint && typeof hint === 'object') {
        const from = Number(hint.from);
        const to = Number(hint.to);
        reviewHint = Number.isInteger(from) && Number.isInteger(to) && from !== to
          ? { from, to, notation: String(hint.notation || ''), text: String(hint.text || '').slice(0, 40) }
          : null;
      } else {
        reviewHint = null;
      }
      reviewHintLoading = false;
      return reviewHint;
    },
    setGuideSeen(seen) {
      try {
        if (seen) game.save.set(GUIDE_KEY, true);
        else game.save.delete(GUIDE_KEY);
      } catch (err) { /* 本地存档失败时忽略 */ }
      guideOpen = false;
      return !!seen;
    },
    openGuide() {
      if (!noUndoActive()) return false;
      guideOpen = true;
      guideT = 0;
      return true;
    },
    closeGuide() { guideOpen = false; return true; },
    openUndoHelp() { openUndoHelp(); return helpOpen; },
    closeUndoHelp() { closeUndoHelp(); return helpOpen; },
    openRecord() { return openRecord(); },
    closeRecord() { closeRecord(); return recordOpen; },
    setRecordPage(page) {
      const target = Number(page);
      if (!Number.isFinite(target)) return recordPage;
      recordPage = Math.max(0, Math.min(recordPages() - 1, Math.floor(target)));
      return recordPage;
    },
    toastInfo() { return { text: toast, ttl: toastTtl }; },
    /** v1.5-A：页脚文案（被将提示优先级高于常驻文案；测试/审计用）。 */
    footerInfo() { return footerText(); },
    openingHintInfo() { return { lines: openingHintLines() }; },
    model() { return api._model(); },
  };
  api.debug = debug;
  api.undo = undo;
  api.requestHint = requestHint;
  return api;
}
