// test/coach.test.js — v1.5-B「军师点拨」面板改造：只保留 结论（记谱 + verdict）+ 棋理 tip + 重播/收起 按钮；
// 双方 3 步推演改由棋盘层 forecast-layer 承担（契约 §16.5/§16.6），面板热区返回 { panel, dismiss, replay }。
// 另含 v1.4/v1.5-A 的落子无悔文案、菜单/选关渲染、军师 phase 选词与 ply 透传门禁。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCanvas } from '@napi-rs/canvas';
import {
  COACH_PANEL, COACH_DISMISS, COACH_REPLAY, COACH_COLLAPSE, COACH_ENTER_DURATION,
  drawCoachPanel, layoutCoachPanel, normalizeLesson, normalizeRemaining,
  truncateToWidth, coachPanelRect, coachDismissRect, coachReplayRect, coachCollapseRect,
  hitRect, hitCoachPanel,
} from '../src/render/coach-panel.js';
import { HELP_SECTIONS, menuFrameId } from '../src/scenes/menu.js';
import { NO_UNDO_FROM_LEVEL } from '../src/config.js';
import { createHeadlessApp, registerFonts } from '../tools/lib/common.mjs';
import { analyzeHint, buildHintLesson } from '../src/ai/coach.js';
import { handleWorkerMessage } from '../src/ai/worker.js';
import { createAiController } from '../src/game/ai-controller.js';
import { parseFen, toFen, generateMoves } from '../src/rules/index.js';

const FULL_LESSON = {
  from: 64,
  to: 67,
  notation: '炮二平五',
  verdict: '抢占中路，先手在握',
  tags: ['先手', '制中'],
  reasons: [
    { icon: '攻', text: '炮镇中路，黑方中卒受制' },
    { icon: '守', text: '双马有根，右翼暂无破绽' },
    { icon: '理', text: '先手中炮，后续出车更快' },
  ],
  line: [
    { side: 'black', notation: '马8进7' },
    { side: 'red', notation: '马二进三' },
  ],
  tip: '中炮先手，贵在出子速度',
  phase: 'opening',
  mate: null,
  score: 35,
};

function canvasCtx() {
  registerFonts({ quiet: true });
  const canvas = createCanvas(360, 640);
  return { canvas, ctx: canvas.getContext('2d') };
}

function measureOf(ctx) {
  return (str, size, weight) => {
    ctx.save();
    ctx.font = weight + ' ' + size + 'px ' + "'CJK', serif";
    const w = ctx.measureText(str).width;
    ctx.restore();
    return w;
  };
}

/** 布局结果里所有文本都必须落在面板内，且左/右对齐不越界。 */
function assertLayoutInside(lay) {
  const p = lay.panel;
  const inner = lay.inner;
  assert.ok(p === COACH_PANEL || (p.x === COACH_PANEL.x && p.y === COACH_PANEL.y && p.w === COACH_PANEL.w && p.h === COACH_PANEL.h));
  assert.ok(Array.isArray(lay.texts) && lay.texts.length > 0, '面板必须有文本');
  for (const el of lay.texts) {
    assert.ok(el && Number.isFinite(el.x) && Number.isFinite(el.y), '文字坐标必须是有限数：' + JSON.stringify(el));
    assert.ok(Number.isFinite(el.width) && el.width >= 0, '文字宽度必须是有限非负数：' + JSON.stringify(el));
    assert.ok(el.x >= p.x - 0.02 && el.x <= p.x + p.w + 0.02, el.kind + ' x 越界: ' + el.x);
    assert.ok(el.y >= p.y - 0.02 && el.y <= p.y + p.h + 0.02, el.kind + ' y 越界: ' + el.y);
    if (el.align === 'left') {
      assert.ok(el.x + el.width <= inner.right + 0.51, el.kind + ' 右侧溢出: ' + (el.x + el.width) + ' > ' + inner.right);
    } else if (el.align === 'right') {
      assert.ok(el.x <= inner.right + 0.51, el.kind + ' 右边界溢出: ' + el.x);
      assert.ok(el.x - el.width >= inner.left - 0.51, el.kind + ' 左侧溢出: ' + (el.x - el.width));
    } else {
      assert.ok(el.x - el.width / 2 >= p.x - 0.02 && el.x + el.width / 2 <= p.x + p.w + 0.02, el.kind + ' 居中越界');
    }
  }
}

function assertButtonsInside(lay) {
  for (const key of ['replay', 'collapse']) {
    const r = lay[key];
    assert.ok(r && Number.isFinite(r.x) && Number.isFinite(r.y), key + ' 热区缺失');
    assert.ok(r.w >= 32 && r.h >= 32, key + ' 热区必须 ≥32×32，实际 ' + r.w + '×' + r.h);
    assert.ok(r.x >= lay.panel.x && r.x + r.w <= lay.panel.x + lay.panel.w, key + ' 横向越界');
    assert.ok(r.y >= lay.panel.y && r.y + r.h <= lay.panel.y + lay.panel.h, key + ' 纵向越界');
  }
  // 按钮不得压标题/记谱/棋理等文字（都在按钮上方）
  for (const el of lay.texts) {
    assert.ok(el.y + 8 <= lay.replay.y && el.y + 8 <= lay.collapse.y,
      el.kind + ' 压到重播/收起按钮：y=' + el.y);
  }
}

function brightnessAt(canvas, x, y) {
  const d = canvas.getContext('2d').getImageData(x, y, 1, 1).data;
  return d[0] + d[1] + d[2];
}

test('布局：面板固定 at 底部信息区，不遮棋盘、不超逻辑画布', () => {
  assert.deepEqual(coachPanelRect(), { x: 10, y: 446, w: 340, h: 174 });
  assert.equal(COACH_PANEL.y + COACH_PANEL.h, 620);
  assert.ok(COACH_PANEL.y >= 444, '面板不能遮棋盘（棋盘底 y=444）');
  assert.ok(COACH_PANEL.y + COACH_PANEL.h <= 640);
  assert.ok(COACH_PANEL.x >= 0 && COACH_PANEL.x + COACH_PANEL.w <= 360);
});

test('布局：关闭 × / 重播 / 收起 热区 ≥32×32 且完全在面板内', () => {
  const p = coachPanelRect();
  const d = coachDismissRect();
  assert.ok(d.w >= 32 && d.h >= 32, 'dismiss 热区必须 ≥32×32，实际 ' + d.w + '×' + d.h);
  assert.ok(d.x >= p.x && d.x + d.w <= p.x + p.w);
  assert.ok(d.y >= p.y && d.y + d.h <= p.y + p.h);
  assert.equal(hitCoachPanel({ panel: p, dismiss: d }, d.x + d.w / 2, d.y + d.h / 2), 'dismiss');
  assert.equal(hitCoachPanel({ panel: p, dismiss: d }, 180, 560), 'panel');
  assert.equal(hitCoachPanel({ panel: p, dismiss: d }, 180, 100), null);
  assert.equal(hitCoachPanel({ panel: p, dismiss: d }, NaN, 560), null);
  assert.equal(hitRect(d, d.x, d.y), true, '含边界命中');
  // v1.5-B 重播热区：固定布局、≥32×32、在面板内、不压关闭 ×
  const replay = coachReplayRect();
  assert.deepEqual(replay, { x: COACH_REPLAY.x, y: COACH_REPLAY.y, w: COACH_REPLAY.w, h: COACH_REPLAY.h });
  assert.ok(replay.w >= 32 && replay.h >= 32, '重播热区必须 ≥32×32');
  assert.ok(replay.x >= p.x && replay.x + replay.w <= p.x + p.w);
  assert.ok(replay.y >= p.y && replay.y + replay.h <= p.y + p.h);
  assert.equal(hitRect(replay, replay.x + replay.w / 2, replay.y + replay.h / 2), true);
  assert.equal(hitRect(replay, NaN, replay.y), false);
  assert.equal(hitRect(null, 1, 1), false);
  const collapse = coachCollapseRect();
  assert.ok(hitRect(collapse, collapse.x, collapse.y));
  assert.ok(replay.x + replay.w <= collapse.x, '重播与收起按钮不重叠');
  // 面板命中不把按钮算成关闭（play.js 单独用 coachReplayRect 判定重播，其余点击收起）
  assert.equal(hitCoachPanel({ panel: p, dismiss: d }, replay.x + 5, replay.y + 5), 'panel');
});

test('布局：完整 lesson 只保留 结论（记谱 + verdict）+ 棋理 tip，不再画理由/预计变化', () => {
  const { ctx } = canvasCtx();
  const lay = layoutCoachPanel({ lesson: FULL_LESSON, remaining: 2, measure: measureOf(ctx) });
  assert.ok(lay, '完整 lesson 必须能布局');
  assert.equal(lay.title.text, '军师点拨');
  assert.equal(lay.uses.text, '剩 2 次');
  assert.equal(lay.notation.text, '炮二平五');
  assert.equal(lay.verdict.text, '抢占中路，先手在握');
  assert.equal(lay.tip.text, '中炮先手，贵在出子速度');
  assert.equal(lay.reasons, undefined, 'v1.5-B 面板不再渲染理由列表（改由推演层承担）');
  assert.equal(lay.line, undefined, 'v1.5-B 面板不再渲染预计变化（改由推演层承担）');
  assert.deepEqual(lay.texts.map((el) => el.kind).sort(), ['notation', 'tip', 'title', 'uses', 'verdict']);
  assertLayoutInside(lay);
  assertButtonsInside(lay);
  // 垂直次序：标题 < 结论 < 棋理 < 按钮，互不压字
  assert.ok(lay.title.y < lay.notation.y);
  assert.ok(lay.notation.y < lay.tip.y);
  assert.ok(lay.tip.y < lay.replay.y);
  // 剩余次数与记谱不重叠（行不同）
  assert.ok(lay.uses.y < lay.notation.y - 10);
  // 重播/收起两个按钮不重叠
  assert.ok(lay.replay.x + lay.replay.w <= lay.collapse.x);
});

test('布局：严重超长文案截断不溢出（脏数据防御）', () => {
  const { ctx } = canvasCtx();
  const long = (ch, n) => ch.repeat(n);
  const lesson = {
    from: 64,
    to: 67,
    notation: long('炮', 120),
    verdict: long('胜', 180),
    reasons: [
      { icon: '攻', text: long('攻', 200) },
      { icon: '守', text: long('守', 160) },
      { icon: '理', text: long('理', 140) },
    ],
    line: [
      { side: 'red', notation: long('车', 80) },
      { side: 'black', notation: long('马', 80) },
    ],
    tip: long('棋', 220),
  };
  const measure = measureOf(ctx);
  const lay = layoutCoachPanel({ lesson, remaining: 3, measure });
  assert.ok(lay);
  assertLayoutInside(lay);
  assertButtonsInside(lay);
  for (const el of lay.texts) {
    if (el.kind === 'title' || el.kind === 'uses') continue;
    if (el.text.length > 1) assert.ok(el.text.endsWith('…'), el.kind + ' 超长文案必须补省略号：' + el.text.length);
  }
  // 输入不能被原地修改（纯函数）。
  assert.equal(lesson.notation.length, 120);
});

test('normalize：空/非法 lesson 返回 null；字段与数量被裁剪', () => {
  assert.equal(normalizeLesson(null), null);
  assert.equal(normalizeLesson(undefined), null);
  assert.equal(normalizeLesson(''), null);
  assert.equal(normalizeLesson(0), null);
  assert.equal(normalizeLesson({}), null);
  assert.equal(normalizeLesson({ reasons: [] }), null);
  const n = normalizeLesson({
    from: 64, to: 67, notation: '炮二平五', verdict: '先手',
    reasons: [
      { icon: '攻', text: 'a' }, { icon: '守', text: 'b' },
      { icon: '变', text: 'c' }, { icon: '理', text: 'd' },
    ],
    line: [1, 2, 3, 4, 5].map((i) => ({ side: i % 2 ? 'red' : 'black', notation: '步' + i })),
    tip: '理',
  });
  assert.ok(n);
  assert.equal(n.reasons.length, 3, 'reasons 最多 3 条');
  assert.equal(n.line.length, 4, 'line 最多 4 步');
  assert.equal(normalizeLesson({ reasons: [{ icon: '未知', text: '有内容' }] }).reasons[0].icon, '理', '未知 icon 兜底为「理」');
  assert.equal(normalizeRemaining(2), 2);
  assert.equal(normalizeRemaining(2.9), 2);
  assert.equal(normalizeRemaining(0), 0);
  assert.equal(normalizeRemaining(-3), 0);
  assert.equal(normalizeRemaining(undefined), null);
  assert.equal(normalizeRemaining('x'), null);
  // 缺字段的部分 lesson 仍然可渲染（只写已有字段）。
  const partial = normalizeLesson({ notation: '马二进三' });
  assert.ok(partial);
  assert.equal(partial.reasons.length, 0);
});

test('truncateToWidth：超宽截断且宽度不超限', () => {
  const measure = (str, size) => Array.from(str).length * size;
  assert.equal(truncateToWidth('炮二平五', measure, 100, 10, 500), '炮二平五');
  const out = truncateToWidth('炮二平五炮二平五炮二平五', measure, 50, 10, 500);
  assert.ok(out.endsWith('…'));
  assert.ok(measure(out, 10, 500) <= 50, '截断后宽度必须 ≤ maxWidth');
  assert.equal(truncateToWidth('任何', measure, 0, 10, 500), '');
});

test('绘制：空 lesson 返回 null；缺 ctx 不抛；partial lesson 可画并返回三个热区', () => {
  const { ctx } = canvasCtx();
  assert.equal(drawCoachPanel(ctx, { lesson: null }), null);
  assert.equal(drawCoachPanel(ctx, { lesson: undefined }), null);
  assert.equal(drawCoachPanel(ctx, { lesson: {} }), null);
  assert.equal(drawCoachPanel(ctx, { lesson: '', remaining: 2 }), null);
  assert.equal(drawCoachPanel(null, { lesson: FULL_LESSON }), null);
  assert.equal(drawCoachPanel({}, { lesson: FULL_LESSON }), null);
  const rects = drawCoachPanel(ctx, { lesson: { notation: '马二进三', verdict: '出子' }, remaining: 0 });
  assert.ok(rects);
  assert.deepEqual(rects.panel, coachPanelRect());
  assert.deepEqual(rects.dismiss, coachDismissRect());
  assert.deepEqual(rects.replay, coachReplayRect(), 'drawCoachPanel 必须返回 replay 热区');
  assert.deepEqual(rects.replay, coachReplayRect());
});

test('绘制：0.18s 入场淡入（enterT 越小越淡，0 时不可见）', () => {
  assert.ok(COACH_ENTER_DURATION > 0 && COACH_ENTER_DURATION <= 0.2);
  const spot = { x: 180, y: 560 };
  const drawOnBlack = (enterT) => {
    const { canvas, ctx } = canvasCtx();
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, 360, 640);
    const r = drawCoachPanel(ctx, { lesson: FULL_LESSON, remaining: 2, enterT, t: 0 });
    assert.ok(r, 'enterT=' + enterT + ' 时仍需返回热区');
    return brightnessAt(canvas, spot.x, spot.y);
  };
  const zero = drawOnBlack(0);
  const mid = drawOnBlack(COACH_ENTER_DURATION / 2);
  const full = drawOnBlack(COACH_ENTER_DURATION);
  assert.equal(zero, 0, '入场 0s 时面板完全透明');
  assert.ok(mid > zero, '入场中间应可见');
  assert.ok(full > mid, '入场完成应最亮');
});

test('绘制：面板像素不压出逻辑画布、结论/棋理/重播按钮实际落笔', () => {
  const { canvas, ctx } = canvasCtx();
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, 360, 640);
  const lay = layoutCoachPanel({ lesson: FULL_LESSON, remaining: 2, measure: measureOf(ctx) });
  drawCoachPanel(ctx, { lesson: FULL_LESSON, remaining: 2, enterT: 1, t: 1 });
  // 面板底色 / 底边 / 棋理金标 / 重播按钮都要有落笔
  assert.ok(brightnessAt(canvas, 180, 500) > 0, '结论区域应有内容');
  assert.ok(brightnessAt(canvas, 180, 620 - 1) > 0, '面板底边可见');
  assert.ok(brightnessAt(canvas, 34, lay.tip.y) > 0, '棋理小金标应有落笔');
  const replayCx = lay.replay.x + lay.replay.w / 2;
  const replayCy = lay.replay.y + lay.replay.h / 2;
  assert.ok(brightnessAt(canvas, replayCx, replayCy) > 0, '重播按钮应有落笔');
  // 面板本体不越出 y∈[446,620] 的逻辑区域（y<444 只允许很弱的柔光晕）
  assert.ok(brightnessAt(canvas, 180, 430) < 120, '面板本体不得画到棋盘区域（y<444）');
});

// ---------------------------------------------------------------------------
// 菜单 / 选关：文案披露 + 场景可渲染（不抛）
// ---------------------------------------------------------------------------

test('文案：NO_UNDO_FROM_LEVEL=4，菜单玩法说明正向披露军师点拨与落子无悔', () => {
  assert.equal(NO_UNDO_FROM_LEVEL, 4);
  assert.ok(Array.isArray(HELP_SECTIONS) && HELP_SECTIONS.length >= 6, '玩法说明需含提示条目');
  const byTitle = new Map(HELP_SECTIONS.map((s) => [s.title, s.body]));
  const hint = byTitle.get('提示');
  assert.ok(hint, '玩法说明需要「提示」小节');
  assert.match(hint, /军师点拨/);
  assert.match(hint, /第 10 阶最强棋力/);
  assert.match(hint, /讲清为什么这样落子/);
  assert.match(hint, /每局 3 次/);
  const levels = byTitle.get('十阶 · 棋士');
  assert.ok(levels.includes('第 ' + NO_UNDO_FROM_LEVEL + ' 阶起落子无悔'), '十阶条目需披露落子无悔：' + levels);
  assert.match(levels, /不超过本阶水平/, '公平披露保留');
  const rewards = byTitle.get('本局收获');
  assert.ok(rewards.includes('一键装备'), '本局收获条目保留一键装备说明：' + rewards);
  assert.ok(!rewards.includes('悔棋之约'), '悔棋之约已下线（v1.9），玩法说明不得再提：' + rewards);
  const timing = byTitle.get('时间');
  assert.ok(timing, '玩法说明需要「时间」小节（总时间 + 每步倒计时）');
  assert.match(timing, /每步/);
  assert.match(timing, /倒计时/);
  assert.match(timing, /判负/);
});

test('菜单：渲染 + 打开玩法说明不抛（含 6 小节的压缩排版）', async () => {
  const { game } = await createHeadlessApp({ dpr: 1 });
  game.step(1 / 60);
  game.render();
  const tapAt = (x, y) => {
    game.input.setPointer(x, y, true);
    game.step(1 / 60);
    game.input.setPointer(x, y, false);
    game.step(1 / 60);
  };
  // 「玩法说明」按钮 L.help = {x:184,y:406,w:126,h:44}
  tapAt(247, 428);
  for (let i = 0; i < 8; i += 1) {
    game.step(1 / 60);
    game.render();
  }
  assert.equal(game.sceneName, 'menu');
});

test('选关：渲染 + 成长面板打开不抛；rulesInfo 披露第 4 阶起落子无悔', async () => {
  const { game } = await createHeadlessApp({ dpr: 1 });
  const app = game.app;
  app.progress.reset('all');
  for (const id of [1, 2, 3, 4, 5]) app.progress.recordWin(id);
  game.setScene('levels');
  for (let i = 0; i < 6; i += 1) {
    game.step(1 / 60);
    game.render();
  }
  const scene = game.scene;
  assert.ok(scene.debug && typeof scene.debug.rulesInfo === 'function');
  assert.deepEqual(scene.debug.rulesInfo().noUndoFromLevel, NO_UNDO_FROM_LEVEL);
  assert.equal(scene.debug.rulesInfo().tag, '落子无悔');
  scene.debug.openGrowth(4);
  for (let i = 0; i < 6; i += 1) {
    game.step(1 / 60);
    game.render();
  }
  scene.debug.closeGrowth();
  game.step(1 / 60);
  game.render();
});

// ---------------------------------------------------------------------------
// 主菜单印章外圈：已装备头像框（契约 §14.4 / 任务第 5 步）
// ---------------------------------------------------------------------------

test('主菜单头像框：读取已装备 frame，缺字段/脏数据兜底素心环', () => {
  assert.equal(menuFrameId(null), 'frame.simple');
  assert.equal(menuFrameId(undefined), 'frame.simple');
  assert.equal(menuFrameId({}), 'frame.simple');
  assert.equal(menuFrameId({ cosmetics: {} }), 'frame.simple');
  assert.equal(menuFrameId({ cosmetics: { equipped: {} } }), 'frame.simple');
  assert.equal(menuFrameId({ cosmetics: { equipped: { frame: '' } } }), 'frame.simple');
  assert.equal(menuFrameId({ cosmetics: { equipped: { frame: 'frame.bogus' } } }), 'frame.simple');
  assert.equal(menuFrameId({ cosmetics: { equipped: { frame: 'frame.gold' } } }), 'frame.gold');
  const hostile = { get cosmetics() { throw new Error('boom'); } };
  assert.equal(menuFrameId(hostile), 'frame.simple');
});

test('主菜单头像框：更换已装备框后印章外圈实际重绘', async () => {
  const { game } = await createHeadlessApp({ dpr: 1 });
  const app = game.app;
  app.progress.reset('all');
  for (let id = 1; id <= 6; id += 1) app.progress.recordWin(id);
  // v1.5-B：单局最多解锁 1 件，前面还有更稀有的候选，需要多赢几局才能拿到鎏金蟠龙
  for (let i = 0; i < 30 && !app.progress.cosmetics.owned.includes('frame.gold'); i += 1) {
    app.progress.recordWin(6);
  }
  assert.ok(app.progress.cosmetics.owned.includes('frame.gold'), '通关 6 阶后应最终拥有鎏金蟠龙');
  assert.equal(app.progress.cosmetics.equipped.frame, 'frame.simple');
  for (let i = 0; i < 24; i += 1) {
    game.step(1 / 60);
    game.render();
  }
  const ctx = game.renderer.canvas.getContext('2d');
  const dpr = game.renderer.dpr || 1;
  const region = () => Array.from(ctx.getImageData(
    Math.round(100 * dpr), Math.round(25 * dpr), Math.round(160 * Math.min(2, dpr)), Math.round(150 * Math.min(2, dpr)),
  ).data);
  const before = region();
  assert.equal(app.progress.equipCosmetic('frame.gold'), true, '通关 6 阶后应拥有鎏金蟠龙');
  for (let i = 0; i < 2; i += 1) {
    game.step(1 / 60);
    game.render();
  }
  const after = region();
  let diff = 0;
  for (let i = 0; i < before.length; i += 1) if (before[i] !== after[i]) diff += 1;
  assert.ok(diff > 200, '更换头像框后主菜单印章外圈应可见变化，diff=' + diff);
});

// ---------------------------------------------------------------------------
// v1.5-A 军师文案：按 phase 选词 + ply 透传（玩家反馈 §2.6 / 契约 §14.1）
// ---------------------------------------------------------------------------

const PHASE_FEN = 'k8/9/9/9/9/9/9/3p1p3/4B4/3AKA2N w - - 0 1';
const COACH_MATE_FEN = '3k5/9/2R1R4/9/9/9/9/9/9/4K4 w - - 0 1';
const COACH_START_FEN = 'rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w - - 0 1';
const HIGHER_PRIORITY_TAGS = ['成杀', '得子', '解围', '护子', '先手', '制中'];

function lessonText(lesson) {
  return JSON.stringify(lesson);
}

function syntheticAnalysis(move) {
  return {
    best: { from: move.from, to: move.to, score: 0, mate: null },
    topMoves: [],
    forecast: [],
    depth: 6,
    nodes: 1000,
    timeMs: 12,
    inCheck: false,
  };
}

test('文案：ply=4 判开局，活子棋理保留「开局」选词', () => {
  const r = analyzeHint(parseFen(PHASE_FEN), { keys: [], ply: 4 });
  assert.ok(r.move && r.lesson, '军师必须给出着法 + lesson');
  assert.equal(r.lesson.phase, 'opening');
  assert.ok(r.lesson.tags.includes('活子'), '受控局面应命中活子，tags=' + r.lesson.tags.join(','));
  assert.match(r.lesson.tip, /开局/, 'opening 的活子棋理应保留「开局」词：' + r.lesson.tip);
});

test('文案：ply=20 判中局，活子棋理用中局选词且 lesson 全文无「开局」', () => {
  const r = analyzeHint(parseFen(PHASE_FEN), { keys: [], ply: 20 });
  assert.ok(r.lesson);
  assert.equal(r.lesson.phase, 'midgame');
  assert.ok(r.lesson.tags.includes('活子'));
  assert.match(r.lesson.tip, /中局/, 'midgame 的活子棋理应使用中局选词：' + r.lesson.tip);
  assert.ok(!lessonText(r.lesson).includes('开局'), 'midgame lesson 全文不得出现「开局」：' + lessonText(r.lesson));
});

test('文案：ply=70 判残局，活子棋理用残局选词且 lesson 全文无「开局」', () => {
  const r = analyzeHint(parseFen(PHASE_FEN), { keys: [], ply: 70 });
  assert.ok(r.lesson);
  assert.equal(r.lesson.phase, 'endgame');
  assert.ok(r.lesson.tags.includes('活子'));
  assert.match(r.lesson.tip, /残局/, 'endgame 的活子棋理应使用残局选词：' + r.lesson.tip);
  assert.ok(!lessonText(r.lesson).includes('开局'), 'endgame lesson 全文不得出现「开局」：' + lessonText(r.lesson));
});

test('文案：开局局面全着法扫描——中局/残局 lesson 无「开局」，开局活子 tip 保留「开局」', () => {
  const pos = parseFen(COACH_START_FEN);
  const moves = generateMoves(pos);
  assert.ok(moves.length > 0, '开局局面应有合法着法');
  let openingTips = 0;
  for (const mv of moves) {
    const analysis = syntheticAnalysis(mv);
    for (const ply of [20, 70]) {
      const lesson = buildHintLesson(pos, analysis, { ply });
      assert.ok(
        !lessonText(lesson).includes('开局'),
        'phase=' + lesson.phase + ' 的 lesson 全文不得出现「开局」：' + lessonText(lesson),
      );
    }
    const opening = buildHintLesson(pos, analysis, { ply: 4 });
    assert.equal(opening.phase, 'opening');
    if (opening.tags.includes('活子') && !HIGHER_PRIORITY_TAGS.some((t) => opening.tags.includes(t))) {
      assert.match(opening.tip, /开局/, 'opening 的活子棋理应保留「开局」词：' + opening.tip);
      openingTips += 1;
    }
  }
  assert.ok(openingTips > 0, '开局局面应至少有 1 手命中活子棋理');
});

test('透传：worker coach 消息把 ply 交给 analyzeHint 判阶段', () => {
  const pos = parseFen(COACH_MATE_FEN);
  const withPly = handleWorkerMessage({ id: 901, type: 'coach', fen: toFen(pos), keys: [], ply: 4 });
  assert.equal(withPly.type, 'result');
  assert.equal(withPly.coach, true);
  assert.ok(withPly.lesson, 'worker coach 必须回 lesson');
  assert.equal(withPly.lesson.phase, 'opening', 'ply 必须透传：同一局面按子力兜底会判 endgame');
  const noPly = handleWorkerMessage({ id: 902, type: 'coach', fen: toFen(pos), keys: [] });
  assert.equal(noPly.lesson.phase, 'endgame', '无 ply 时按子力兜底判残局');
  for (const bad of [-1, 'x', NaN]) {
    const reply = handleWorkerMessage({ id: 903, type: 'coach', fen: toFen(pos), keys: [], ply: bad });
    assert.equal(reply.lesson.phase, 'endgame', '非法 ply=' + String(bad) + ' 应被忽略');
  }
});

test('透传：ai-controller Node 兜底 coach 把 ply 交给 analyzeHint 判阶段', async () => {
  const ai = createAiController(null);
  const pos = parseFen(COACH_MATE_FEN);
  const endgame = await ai.coach(pos, { keys: [], ply: 70 });
  assert.ok(endgame.lesson && !endgame.error, '兜底必须返回 lesson');
  assert.equal(endgame.lesson.phase, 'endgame');
  const opening = await ai.coach(pos, { keys: [], ply: 4 });
  assert.equal(opening.lesson.phase, 'opening', 'ai-controller 必须把 ply 透传给 analyzeHint');
  const bogus = await ai.coach(pos, { keys: [], ply: -10 });
  assert.equal(bogus.lesson.phase, 'endgame', '非法 ply 不应影响阶段兜底');
});
