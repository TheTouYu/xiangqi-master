// test/coach.test.js — v1.4「军师点拨」面板 + 落子无悔文案门禁（契约 §14.4/§14.2）。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCanvas } from '@napi-rs/canvas';
import {
  COACH_PANEL, COACH_DISMISS, COACH_ENTER_DURATION,
  drawCoachPanel, layoutCoachPanel, normalizeLesson, normalizeRemaining,
  truncateToWidth, coachPanelRect, coachDismissRect, hitRect, hitCoachPanel,
} from '../src/render/coach-panel.js';
import { HELP_SECTIONS, menuFrameId } from '../src/scenes/menu.js';
import { NO_UNDO_FROM_LEVEL } from '../src/config.js';
import { createHeadlessApp, registerFonts } from '../tools/lib/common.mjs';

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

/** 布局结果里所有文本都必须落在面板内，且左/右对齐不越界。 */
function assertLayoutInside(lay) {
  const p = lay.panel;
  const inner = lay.inner;
  assert.ok(p === COACH_PANEL || (p.x === COACH_PANEL.x && p.y === COACH_PANEL.y && p.w === COACH_PANEL.w && p.h === COACH_PANEL.h));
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

test('布局：关闭 × 热区 ≥32×32 且完全在面板内', () => {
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
});

test('布局：完整 lesson 的文案全部落在面板内', () => {
  const { ctx } = canvasCtx();
  const lay = layoutCoachPanel({
    lesson: FULL_LESSON,
    remaining: 2,
    measure: (str, size, weight) => {
      ctx.save();
      ctx.font = weight + ' ' + size + 'px ' + "'CJK', serif";
      const w = ctx.measureText(str).width;
      ctx.restore();
      return w;
    },
  });
  assert.ok(lay, '完整 lesson 必须能布局');
  assert.equal(lay.reasons.length, 3);
  assert.equal(lay.title.text, '军师点拨');
  assert.equal(lay.uses.text, '剩 2 次');
  assert.equal(lay.notation.text, '炮二平五');
  assert.equal(lay.verdict.text, '抢占中路，先手在握');
  assert.equal(lay.line.prefix, '预计变化');
  assert.match(lay.line.text, /马8进7 → 马二进三/);
  assert.equal(lay.tip.text, '中炮先手，贵在出子速度');
  assertLayoutInside(lay);
  // 文本垂直分布：标题 < 记谱 < 理由 < 预计 < 棋理，不互相压字。
  assert.ok(lay.title.y < lay.notation.y);
  assert.ok(lay.notation.y < lay.reasons[0].y);
  assert.ok(lay.reasons[2].y < lay.line.y);
  assert.ok(lay.line.y < lay.tip.y);
  // 剩余次数与关闭按钮不重叠。
  assert.ok(lay.uses.x - lay.uses.width >= lay.notation.x, '剩余次数不能压到记谱');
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
  const measure = (str, size, weight) => {
    ctx.save();
    ctx.font = weight + ' ' + size + 'px ' + "'CJK', serif";
    const w = ctx.measureText(str).width;
    ctx.restore();
    return w;
  };
  const lay = layoutCoachPanel({ lesson, remaining: 3, measure });
  assert.ok(lay);
  assertLayoutInside(lay);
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

test('绘制：空 lesson 返回 null；缺 ctx 不抛；partial lesson 可画', () => {
  const { ctx } = canvasCtx();
  assert.equal(drawCoachPanel(ctx, { lesson: null }), null);
  assert.equal(drawCoachPanel(ctx, { lesson: undefined }), null);
  assert.equal(drawCoachPanel(ctx, { lesson: {} }), null);
  assert.equal(drawCoachPanel(ctx, { lesson: '', remaining: 2 }), null);
  assert.equal(drawCoachPanel(null, { lesson: FULL_LESSON }), null);
  const rects = drawCoachPanel(ctx, { lesson: { notation: '马二进三', verdict: '出子' }, remaining: 0 });
  assert.ok(rects);
  assert.deepEqual(rects.panel, coachPanelRect());
  assert.deepEqual(rects.dismiss, coachDismissRect());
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

test('绘制：面板像素不压出逻辑画布、理由/棋理实际落笔', () => {
  const { canvas, ctx } = canvasCtx();
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, 360, 640);
  const lay = layoutCoachPanel({
    lesson: FULL_LESSON, remaining: 2,
    measure: (str, size, weight) => {
      ctx.save();
      ctx.font = weight + ' ' + size + 'px ' + "'CJK', serif";
      const w = ctx.measureText(str).width;
      ctx.restore();
      return w;
    },
  });
  drawCoachPanel(ctx, { lesson: FULL_LESSON, remaining: 2, enterT: 1, t: 1 });
  // 面板底色 + 左上/右上角装饰都在画布内（越界绘制会被 canvas 裁剪但不报错，这里验关键点有字）。
  assert.ok(brightnessAt(canvas, 180, 500) > 0, '面板底部区域应有内容');
  assert.ok(brightnessAt(canvas, 180, 620 - 1) > 0, '面板底边可见');
  assert.ok(brightnessAt(canvas, 34, lay.reasons[0].cy) > 0, '理由圆标应有落笔');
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
  assert.ok(rewards.includes('1-' + (NO_UNDO_FROM_LEVEL - 1) + ' 阶生效'), '悔棋之约只对低阶生效：' + rewards);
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
  // 第 4 阶行已解锁 → 行底缩进度条 + 右侧小标记的绘制路径。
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
  // 抛异常的 progress 也不应拖垮菜单。
  const hostile = { get cosmetics() { throw new Error('boom'); } };
  assert.equal(menuFrameId(hostile), 'frame.simple');
});

test('主菜单头像框：更换已装备框后印章外圈实际重绘', async () => {
  const { game } = await createHeadlessApp({ dpr: 1 });
  const app = game.app;
  app.progress.reset('all');
  for (let id = 1; id <= 6; id += 1) app.progress.recordWin(id); // 通关 6 阶 → 解锁鎏金蟠龙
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
