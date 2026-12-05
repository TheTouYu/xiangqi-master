// test/progress.test.js — v1.7-C 段位积分 / 时间档倍率 / 迁移（契约 §19.1/§19.4）。
import test from 'node:test';
import assert from 'node:assert/strict';
import { createProgress } from '../src/game/progress.js';

function fakeSaveGame(initial) {
  const map = new Map();
  for (const [key, value] of Object.entries(initial || {})) map.set(key, JSON.stringify(value));
  return {
    save: {
      get(key, fallback = null) {
        if (!map.has(key)) return fallback;
        try { return JSON.parse(map.get(key)); } catch (err) { return fallback; }
      },
      set(key, value) { map.set(key, JSON.stringify(value)); return true; },
      delete(key) { map.delete(key); return true; },
      _map: map,
    },
  };
}

function fresh() {
  const game = fakeSaveGame();
  const progress = createProgress(game);
  progress.reset('all');
  return progress;
}

test('v1.8 存档导出/导入：exportSave 可恢复进度与对局历史，非法输入返回 false', () => {
  const a = fresh();
  winAt(a, 3, 'fast');
  winAt(a, 3, 'fast');
  const saved = a.exportSave();
  assert.ok(saved && typeof saved === 'object');
  assert.ok(Array.isArray(saved.matchHistory) || saved.matchHistory === undefined);
  const b = fresh();
  assert.equal(b.importSave(saved), true);
  assert.equal(b.plays, a.plays);
  assert.deepEqual(b.exportData().levelPoints, a.exportData().levelPoints);
  assert.equal(b.exportData().matchHistory.length, a.exportData().matchHistory.length);
  assert.equal(b.importSave(null), false);
  assert.equal(b.importSave('oops'), false);
  assert.equal(b.plays, a.plays, '非法导入不能改动存档');
});

function winAt(progress, levelId, timeControl, extra) {
  return progress.recordMatch(Object.assign({
    levelId, kind: 'win', reason: 'checkmate', plies: 20, seconds: 60,
    undo: 0, hint: 0, day: '2026-12-01', timeControl,
  }, extra || {}));
}

test('v1.7-C 时间档倍率：快棋 > 标准 > 长考（单局得分）', () => {
  const fast = winAt(fresh(), 3, 'fast');
  const standard = winAt(fresh(), 3, 'standard');
  const long = winAt(fresh(), 3, 'long');
  assert.ok(fast.points.gained > standard.points.gained, '快棋分应最高: ' + fast.points.gained + ' vs ' + standard.points.gained);
  assert.ok(standard.points.gained > long.points.gained, '长考分应最低: ' + standard.points.gained + ' vs ' + long.points.gained);
  assert.ok(fast.points.gained >= 130, '快棋基础倍率 1.3');
  assert.ok(long.points.gained <= Math.round(100 * 0.75 * 1.2), '长考倍率 0.75');
});

test('v1.7-C 快棋路径：III 段打满 300 才通关并解锁下一阶', () => {
  const progress = fresh();
  const a = winAt(progress, 3, 'fast');
  assert.equal(a.points.segmentBefore, 1);
  assert.equal(a.points.segmentAfter, 2);
  assert.equal(a.levelCleared, false);
  assert.equal(progress.unlocked, 3);
  const b = winAt(progress, 3, 'fast');
  assert.equal(b.points.segmentAfter, 3);
  assert.equal(b.levelCleared, false);
  assert.equal(progress.unlocked, 3, 'II 段跨 III 段不解锁');
  const c = winAt(progress, 3, 'fast');
  assert.equal(c.points.segmentBefore, 3);
  assert.equal(c.points.clearedNow, true, '第三胜（III 段）通关');
  assert.equal(c.levelCleared, true);
  assert.equal(progress.levelPoints(3), 300);
  assert.equal(progress.unlocked, 4);
  assert.equal(progress.isCleared(3), true);
});

test('v1.7-C 长考路径：4 胜才通关（倍率 0.75）', () => {
  const progress = fresh();
  let clears = 0;
  for (let i = 0; i < 3; i += 1) {
    const r = winAt(progress, 3, 'long');
    if (r.levelCleared) clears += 1;
  }
  assert.equal(clears, 0, '长考 3 胜未通关');
  assert.equal(progress.isCleared(3), false);
  assert.equal(progress.segment(3), 3);
  const last = winAt(progress, 3, 'long');
  assert.equal(last.levelCleared, true, '第 4 胜通关');
  assert.equal(progress.unlocked, 4);
});

test('v1.7-C 失败扣 20 分进度但不降段；和棋不变', () => {
  const progress = fresh();
  const first = winAt(progress, 3, 'fast');
  const seg2Points = progress.levelPoints(3);
  assert.equal(progress.segment(3), 2);
  for (let i = 0; i < 6; i += 1) {
    progress.recordMatch({ levelId: 3, kind: 'lose', reason: 'checkmate', plies: 30, seconds: 60, day: '2026-12-01' });
  }
  assert.equal(progress.segment(3), 2, '失败不降段');
  assert.equal(progress.levelPoints(3), 100, '扣到本段起点 100 为止');
  const before = progress.levelPoints(3);
  progress.recordMatch({ levelId: 3, kind: 'draw', reason: 'repetition', plies: 30, seconds: 60, day: '2026-12-01' });
  assert.equal(progress.levelPoints(3), before, '和棋不改变积分');
  assert.ok(first.points.gained > 0);
  assert.ok(seg2Points >= 100);
});

test('v1.7-C 解锁下一阶 = 本阶通关；未通关不解锁', () => {
  const progress = fresh();
  progress.recordWin(1);
  progress.recordWin(2);
  progress.recordWin(3);
  assert.equal(progress.unlocked, 4);
  assert.equal(progress.isUnlocked(4), true);
  winAt(progress, 4, 'fast');
  assert.equal(progress.isUnlocked(5), false, '第 4 阶未通关不解锁第 5 阶');
  progress.recordWin(4);
  assert.equal(progress.isUnlocked(5), true);
});

test('v1.7-C 旧档 v2 迁移：赢过即通关 300，解锁保留', () => {
  const game = fakeSaveGame({
    'progress.v2': {
      schemaVersion: 2, unlocked: 6,
      wins: { 1: 2, 2: 1, 3: 1 }, losses: { 4: 2 }, bestMoves: { 2: 20 }, plays: 5,
      matchHistory: [{ t: 1, l: 2, k: 'win', reason: 'checkmate', p: 20, s: 60, u: 0, h: 0, fb: null, rt: 10 }],
      cosmetics: { owned: ['board.wood', 'board.ink'], equipped: { board: 'board.ink' } },
    },
  });
  const progress = createProgress(game);
  assert.equal(progress.unlocked, 6, '旧档解锁保留');
  assert.equal(progress.clearedCount(), 3);
  for (const id of [1, 2, 3]) {
    assert.equal(progress.levelPoints(id), 300, '第 ' + id + ' 阶旧档视为打满');
    assert.equal(progress.segment(id), 3);
    assert.equal(progress.isCleared(id), true);
  }
  assert.equal(progress.isCleared(4), false);
  assert.equal(progress.levelPoints(4), 0);
  assert.equal(progress.matchHistory[0].l, 2);
  assert.ok(game.save.get('progress.v3'), '迁移后写回 v3');
  assert.equal(game.save.get('progress.v2'), null, '旧档删除');
});

test('v1.7-C segmentInfo / 导出 / matchHistory 积分字段', () => {
  const progress = fresh();
  const r = winAt(progress, 3, 'fast');
  const info = progress.segmentInfo(3);
  assert.equal(info.points, progress.levelPoints(3));
  assert.equal(info.segment, 2);
  assert.equal(info.segPoints, info.points - 100);
  assert.equal(info.cleared, false);
  assert.equal(info.nextAt, 200);
  const entry = progress.matchHistory[progress.matchHistory.length - 1];
  assert.equal(entry.tc, 'fast');
  assert.equal(entry.pts, r.points.gained);
  const exported = progress.exportData();
  assert.equal(exported.levelPoints[3], progress.levelPoints(3));
  assert.equal(exported.levelCleared[3], undefined);
  assert.equal(progress.levelPointsMap()[3], progress.levelPoints(3));
});
