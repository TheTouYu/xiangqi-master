// test/pack.test.js — v1.8 存档包（导出/导入）+ 玩家回传合并工具。
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHeadlessApp } from '../tools/lib/common.mjs';
import { importFiles, normalizePack, validatePayload } from '../tools/import-player-data.mjs';

async function boot() {
  const env = await createHeadlessApp({ dpr: 1 });
  return { app: env.game.app, game: env.game };
}

test('v1.8 存档包：buildExportPack 含 feedback + save，importPack 恢复进度与设置', async () => {
  const { app } = await boot();
  app.progress.reset('all');
  app.settings.setTimeControl('fast');
  app.progress.recordWin(1);
  const pack = app.buildExportPack();
  assert.equal(pack.app, 'xiangqi-master');
  assert.equal(pack.format, 'xiangqi-pack-v1');
  assert.equal(pack.build.runtime, 'browser');
  assert.equal(pack.build.version, 'web');
  assert.ok(pack.feedback && Array.isArray(pack.feedback.matchHistory), 'feedback 快照可被 tuning-report 读取');
  assert.ok(pack.save && pack.save.progress && typeof pack.save.progress === 'object');
  assert.equal(pack.save.settings.timeControl, 'fast');
  const playsBefore = app.progress.plays;
  assert.ok(playsBefore >= 1);
  // 清空后导入应完整恢复
  app.progress.reset('all');
  app.settings.setTimeControl('standard');
  assert.equal(app.progress.plays, 0);
  const result = app.importPack(pack);
  assert.equal(result.ok, true);
  assert.equal(app.progress.plays, playsBefore, '导入后局数恢复');
  assert.equal(app.settings.timeControl, 'fast', '导入后设置恢复');
});

test('v1.8 导入包：陌生格式/旧版对局数据被拒绝且不清档', async () => {
  const { app } = await boot();
  app.progress.reset('all');
  app.progress.recordWin(1);
  const before = app.progress.plays;
  assert.equal(app.importPack({ app: 'xiangqi-master', schemaVersion: 2, matchHistory: [] }).ok, false, '旧快照没有 save 字段应拒绝');
  assert.equal(app.importPack(null).ok, false);
  assert.equal(app.importPack({ app: 'other', format: 'xiangqi-pack-v1', save: { progress: {} } }).ok, false);
  assert.equal(app.progress.plays, before, '拒绝导入不能改动存档');
});

test('v1.8 玩家回传：normalizePack 识别存档包/旧快照，importFiles 去重追加且格式与 LAN 通道一致', () => {
  const dir = mkdtempSync(join(tmpdir(), 'xiangqi-pack-'));
  try {
    const snapshot = {
      app: 'xiangqi-master', schemaVersion: 2, exportedAt: '2026-12-05T00:00:00.000Z',
      matchHistory: [{ t: 1, l: 1, k: 'win', p: 30 }],
    };
    const pack = {
      app: 'xiangqi-master', format: 'xiangqi-pack-v1', exportedAt: '2026-12-05T01:00:00.000Z',
      build: { version: '1.8.0', runtime: 'android-apk' },
      feedback: Object.assign({}, snapshot, { exportedAt: '2026-12-05T01:00:00.000Z' }),
      save: { progress: { plays: 3 }, settings: { timeControl: 'fast' } },
    };
    const f1 = join(dir, 'pack.json');
    const f2 = join(dir, 'snapshot.json');
    const f3 = join(dir, 'bad.json');
    writeFileSync(f1, JSON.stringify(pack));
    writeFileSync(f2, JSON.stringify(snapshot));
    writeFileSync(f3, '{"hello":1}');
    const out = join(dir, 'feedback.jsonl');

    const norm = normalizePack(pack);
    assert.equal(norm.format, 'xiangqi-pack-v1');
    assert.equal(norm.payload.exportedAt, '2026-12-05T01:00:00.000Z');
    assert.equal(validatePayload(norm.payload), null);

    const first = importFiles([f1, f2, f3], { out, now: '2026-12-05T02:00:00.000Z' });
    assert.equal(first.appended.length, 2, '两份有效快照');
    assert.equal(first.errors.length, 1, '坏文件报错');
    const lines = readFileSync(out, 'utf8').split('\n').filter(Boolean);
    assert.equal(lines.length, 2);
    const entry = JSON.parse(lines[0]);
    assert.equal(entry.source, 'manual-export');
    assert.equal(entry.receivedAt, '2026-12-05T02:00:00.000Z');
    assert.equal(entry.build.version, '1.8.0');
    assert.deepEqual(entry.payload, pack.feedback);

    // 重复导入同一批：按 exportedAt 去重，不重复计数
    const second = importFiles([f1, f2], { out });
    assert.equal(second.appended.length, 0);
    assert.equal(second.errors.length, 2);
    assert.equal(second.total, 2);

    // dry-run 不写文件
    const dry = importFiles([f3], { out, dryRun: true });
    assert.equal(dry.appended.length, 0);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
