// test/growth-view.test.js — v1.3 棋士成长可视化纯函数 view-model 门禁（契约 §13）。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildGrowthView, growthStage, summarizeGrowth } from '../src/game/ai-growth-view.js';
import { LEVELS } from '../src/ai/levels.js';
import { buildProfile } from '../src/ai/persona.js';

const DAY = '2026-12-03';
const DEV = 'test-device';

function memoryOf(levelId, reviews) {
  return {
    reviews,
    lines: [{ key: 'line-1', opening: [{ from: 70, to: 67 }], motif: { key: 'mengong', label: '闷宫' }, ply: 40, ts: 1, lastMove: null }],
    badMoves: [{ key: 'abc', from: 1, to: 20 }],
    motif: { key: 'mengong', label: '闷宫' },
    lastActive: 1,
    lastReviewAt: 1,
  };
}

test('成长视图：L1-L3 新手期不施压，不展示虚假成长', () => {
  for (const id of [1, 2, 3]) {
    const v = buildGrowthView({ levelId: id, day: DAY, deviceId: DEV });
    assert.equal(v.learnable, false, 'L' + id + ' 不应可学习');
    assert.equal(v.enabled, false);
    assert.equal(v.growth.reviews, 0);
    assert.equal(v.growth.ratingOffset, 0);
    assert.equal(v.growth.stage.key, 'rookie');
    assert.match(v.growth.label, /不施压/);
    assert.match(v.hint, /不会复盘|练手/);
    assert.equal(v.rating.current, v.rating.base, '无成长时评级应等于基准');
    assert.ok(v.chips.some((c) => c.text.includes('新手期')));
  }
});

test('成长视图：L6 复盘记忆 → 成长偏移/阶段/杀型/换谱可见', () => {
  const memory = memoryOf(6, 3);
  const v = buildGrowthView({ levelId: 6, day: DAY, deviceId: DEV, memory, learningEnabled: true, record: { wins: 2, losses: 1, cleared: true, bestMoves: 38 } });
  assert.equal(v.learnable, true);
  assert.equal(v.enabled, true);
  assert.equal(v.growth.reviews, 3);
  assert.ok(v.growth.ratingOffset > 0, '3 次复盘应有成长偏移');
  assert.ok(v.rating.current >= v.rating.base, '当前评级应含成长');
  assert.ok(v.growth.stage && ['observe', 'grow', 'sharp', 'peak'].includes(v.growth.stage.key), v.growth.stage.key);
  assert.ok(v.growth.stage.progress >= 0 && v.growth.stage.progress <= 1);
  assert.equal(v.growth.motif.label, '闷宫');
  assert.equal(v.growth.hasLine, true);
  assert.match(v.growth.bookLabel, /会换谱/);
  assert.ok(v.growth.badMoves >= 1);
  const chipKeys = v.chips.map((c) => c.key);
  assert.ok(chipKeys.includes('rating'));
  assert.ok(chipKeys.includes('motif'));
  assert.ok(chipKeys.includes('form'));
  assert.ok(v.chips.length <= 5, '行内 chips 不超过 5 条');
  const detailLabels = v.detailRows.map((r) => r.label);
  for (const label of ['当前评级', '成长阶段', '复盘次数', '学会的杀型', '开局换谱', '今日手风', '成长边界', '交手战绩']) {
    assert.ok(detailLabels.includes(label), '详情应含 ' + label);
  }
  assert.ok(v.record.cleared && v.record.bestMoves === 38);
});

test('成长视图：硬边界——任何 L4-L10 满成长都不得越过下一阶下界', () => {
  for (const level of LEVELS) {
    if (!level.learn) continue;
    const v = buildGrowthView({ levelId: level.id, day: DAY, deviceId: DEV, memory: memoryOf(level.id, 99), learningEnabled: true });
    assert.ok(v.rating.current >= v.rating.band[0], 'L' + level.id + ' 不低于本阶下界');
    assert.ok(v.rating.current <= v.rating.ceiling, 'L' + level.id + ' 不高于本阶成长上限');
    if (v.rating.nextBandMin != null) {
      assert.ok(v.rating.current < v.rating.nextBandMin, 'L' + level.id + ' 必须严格低于下一阶下界');
    } else {
      assert.equal(level.id, 10);
    }
    assert.ok(v.growth.ratingOffset <= level.learn.cap, 'L' + level.id + ' 偏移不超过 cap');
    assert.ok(v.growth.progress <= 1);
  }
});

test('成长视图：关闭成长后进入 off 态，保留记忆但不生效', () => {
  const memory = memoryOf(7, 4);
  const v = buildGrowthView({ levelId: 7, day: DAY, deviceId: DEV, memory, learningEnabled: false });
  assert.equal(v.enabled, false);
  assert.equal(v.growth.reviews, 0, '关闭后有效复盘次数归零');
  assert.equal(v.growth.stage.key, 'off');
  assert.match(v.growth.label, /已关闭/);
  assert.match(v.growth.bookLabel, /关闭/);
  assert.ok(v.growth.memoryReviews > 0, '原始记忆数仍可展示');
  assert.match(v.hint, /设置/);
});

test('成长视图：脏输入/未知阶降级不抛异常且结果确定', () => {
  for (const input of [undefined, null, {}, { levelId: 99 }, { levelId: 'x', memory: 'bad' }, { levelId: 6, memory: { reviews: -5, lines: 'no', motif: 42 } }]) {
    const v = buildGrowthView(input);
    assert.ok(v && typeof v === 'object');
    assert.ok(v.levelId >= 1 && v.levelId <= 10);
    assert.ok(Number.isFinite(v.rating.current));
    assert.ok(v.detailRows.length >= 6);
  }
  const a = buildGrowthView({ levelId: 6, day: DAY, deviceId: DEV, memory: memoryOf(6, 2) });
  const b = buildGrowthView({ levelId: 6, day: DAY, deviceId: DEV, memory: memoryOf(6, 2) });
  assert.deepEqual(a, b, '同输入应完全确定');
});

test('成长视图：今日手风跨天/跨设备确定性变化，且文案非空', () => {
  const keys = new Set();
  for (const day of ['2026-12-01', '2026-12-02', '2026-12-03']) {
    for (const dev of ['a', 'b']) {
      const v = buildGrowthView({ levelId: 8, day, deviceId: dev });
      assert.ok(['good', 'normal', 'low'].includes(v.form.key));
      assert.ok(v.form.label.length > 0 && v.form.quote.length > 0);
      keys.add(day + '|' + dev + '|' + v.form.key);
    }
  }
  assert.ok(keys.size >= 2, '不同日期/设备的手风应有变化');
});

test('成长阶段纯函数：门槛随进度分档且封顶', () => {
  const level = LEVELS[5];
  const cap = level.learn.cap;
  assert.equal(growthStage(level, { reviews: 0, ratingOffset: 0 }).key, 'meet');
  assert.equal(growthStage(level, { reviews: 5, ratingOffset: Math.round(cap * 0.1) }).key, 'observe');
  assert.equal(growthStage(level, { reviews: 5, ratingOffset: Math.round(cap * 0.5) }).key, 'grow');
  assert.equal(growthStage(level, { reviews: 5, ratingOffset: Math.round(cap * 0.8) }).key, 'sharp');
  const peak = growthStage(level, { reviews: 9, ratingOffset: cap });
  assert.equal(peak.key, 'peak');
  assert.equal(peak.capped, true);
  assert.equal(peak.progress, 1);
  assert.equal(growthStage(level, { reviews: 3, ratingOffset: 5, learningEnabled: false }).key, 'off');
});

test('成长总览：聚合复盘次数/杀型/成长棋士数，零成长时给披露文案', () => {
  const empty = summarizeGrowth(LEVELS.map((l) => buildGrowthView({ levelId: l.id, day: DAY, deviceId: DEV })));
  assert.equal(empty.totalReviews, 0);
  assert.equal(empty.masters, 7, 'L4-L10 共 7 位可成长棋士');
  assert.match(empty.headline, /尚未复盘/);
  const views = [
    buildGrowthView({ levelId: 5, day: DAY, deviceId: DEV, memory: memoryOf(5, 2) }),
    buildGrowthView({ levelId: 6, day: DAY, deviceId: DEV, memory: memoryOf(6, 3) }),
    buildGrowthView({ levelId: 1, day: DAY, deviceId: DEV }),
  ];
  const sum = summarizeGrowth(views);
  assert.equal(sum.totalReviews, 5);
  assert.equal(sum.reviewedMasters, 2);
  assert.equal(sum.masters, 2, 'L1 不计入可成长棋士');
  assert.ok(sum.motifs.length >= 1);
  assert.match(sum.headline, /复盘 5 次/);
  assert.match(sum.subline, /评分带/);
});

test('成长视图与 persona 一致：growth.reviews 与 buildProfile 相同', () => {
  for (const level of LEVELS) {
    const memory = level.learn ? memoryOf(level.id, 2) : null;
    const profile = buildProfile(level, { day: DAY, deviceId: DEV, memory, learningEnabled: true });
    const view = buildGrowthView({ levelId: level.id, day: DAY, deviceId: DEV, memory, learningEnabled: true });
    assert.equal(view.growth.reviews, profile.growth.reviews, 'L' + level.id + ' 复盘次数应与 persona 一致');
    assert.equal(view.rating.current, profile.rating, 'L' + level.id + ' 当前评级应与 persona 一致');
  }
});
