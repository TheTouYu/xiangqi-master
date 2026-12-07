// 迭代环路迁移（RFC-20261205-02）回归：证据指纹 / 证据校验 / 快照缓存 / 联系表按需。
// 运行：node --test test/loop-speedup.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { copyTree } from '../tools/lib/copy.mjs';
import { fingerprintFiles } from '../tools/lib/evidence.mjs';
import { validateSnapshotEvidence, validateTestEvidence } from '../tools/lib/evidence-check.mjs';

const ROOT = resolve(import.meta.dirname, '..');

function sha256(buffer) {
  return createHash('sha256').update(buffer).digest('hex');
}

function runSnapshot(args) {
  const result = spawnSync(process.execPath, ['tools/snapshot.mjs', ...args, '--json'], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 120000,
  });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  return JSON.parse(result.stdout);
}

test('证据指纹：内容不变稳定，路径或内容变化即变化', () => {
  const dir = mkdtempSync(join(tmpdir(), 'xq-fp-'));
  try {
    writeFileSync(join(dir, 'a.js'), 'export const a = 1;');
    writeFileSync(join(dir, 'b.js'), 'export const b = 2;');
    const one = fingerprintFiles(dir, ['a.js', 'b.js']);
    const two = fingerprintFiles(dir, ['b.js', 'a.js']);
    assert.equal(one.hash, two.hash, '顺序无关');
    writeFileSync(join(dir, 'a.js'), 'export const a = 3;');
    const changed = fingerprintFiles(dir, ['a.js', 'b.js']);
    assert.notEqual(one.hash, changed.hash, '内容变化必须换指纹');
    const missing = fingerprintFiles(dir, ['a.js', 'nope.js']);
    assert.notEqual(changed.hash, missing.hash, '路径集合变化也算变化');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('测试证据校验：新鲜/过期/失败/数量不足', () => {
  const good = { fingerprint: 'fp-1', tests: 213, pass: 213, fail: 0 };
  assert.ok(validateTestEvidence(good, 'fp-1').every((item) => item.ok), '新鲜报告应全绿');
  const stale = validateTestEvidence(good, 'fp-2');
  assert.equal(stale[0].ok, false);
  assert.match(stale[0].detail, /重跑 npm run test:report/);
  assert.equal(validateTestEvidence({ ...good, fail: 1 }, 'fp-1')[1].ok, false);
  assert.equal(validateTestEvidence({ ...good, tests: 212, pass: 212 }, 'fp-1')[2].ok, false);
  const missing = validateTestEvidence(null, 'fp-1');
  assert.equal(missing.length, 1);
  assert.match(missing[0].detail, /test:report/);
});

test('快照证据校验：sha256/缺失/dpr/失败场景', () => {
  const dir = mkdtempSync(join(tmpdir(), 'xq-ev-'));
  try {
    const a = Buffer.from('png-a');
    const b = Buffer.from('png-b');
    writeFileSync(join(dir, 'a.png'), a);
    writeFileSync(join(dir, 'b.png'), b);
    const meta = {
      inputsFingerprint: 'fp-render',
      dpr: 2,
      scenarios: [
        { name: 'a', sha256: sha256(a) },
        { name: 'b', sha256: sha256(b) },
      ],
    };
    const options = { outDir: dir, minScenarios: 2 };
    assert.ok(validateSnapshotEvidence(meta, 'fp-render', options).every((item) => item.ok), '一致应全绿');

    const stale = validateSnapshotEvidence(meta, 'fp-other', options);
    assert.equal(stale[0].ok, false, '输入指纹不同要报过期');

    writeFileSync(join(dir, 'a.png'), Buffer.from('png-a-tampered'));
    const tampered = validateSnapshotEvidence(meta, 'fp-render', options);
    assert.equal(tampered.at(-1).ok, false, 'sha256 不一致要失败');
    assert.match(tampered.at(-1).detail, /不一致/);

    writeFileSync(join(dir, 'a.png'), a);
    rmSync(join(dir, 'b.png'));
    const missing = validateSnapshotEvidence(meta, 'fp-render', options);
    assert.equal(missing.at(-1).ok, false, '缺文件要失败');

    writeFileSync(join(dir, 'b.png'), b);
    assert.equal(validateSnapshotEvidence({ ...meta, dpr: 1 }, 'fp-render', options)[1].ok, false);
    const errored = { ...meta, scenarios: [...meta.scenarios, { name: 'c', error: 'boom' }] };
    const failedItem = validateSnapshotEvidence(errored, 'fp-render', options).find((item) => item.name.includes('无失败场景'));
    assert.equal(failedItem.ok, false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('快照缓存：热跑 0 渲染、--force 全量、产物缺失失效、联系表按需且可复用', () => {
  const out = mkdtempSync(join(tmpdir(), 'xq-snap-'));
  try {
    const args = ['--scenario', 'menu', '--dpr', '2', '--out', out];
    const cold = runSnapshot(args);
    assert.equal(cold.cached, false);
    assert.equal(cold.rendered, 1);
    assert.equal(cold.contact, null, '默认不生成联系表');
    assert.equal(existsSync(join(out, 'contact.png')), false);
    assert.ok(existsSync(join(out, 'meta.json')));
    const meta = JSON.parse(readFileSync(join(out, 'meta.json'), 'utf8'));
    assert.equal(meta.scenarios.length, 1);
    assert.match(meta.scenarios[0].sha256, /^[0-9a-f]{64}$/);

    const warm = runSnapshot(args);
    assert.equal(warm.cached, true);
    assert.equal(warm.rendered, 0);

    const forced = runSnapshot([...args, '--force']);
    assert.equal(forced.cached, false);
    assert.equal(forced.rendered, 1);

    const contact = runSnapshot([...args, '--contact']);
    assert.equal(contact.contact, join(out, 'contact.png'));
    assert.ok(existsSync(join(out, 'contact.png')));
    const contactAgain = runSnapshot([...args, '--contact']);
    assert.equal(contactAgain.cached, true);
    assert.equal(contactAgain.rendered, 0);

    rmSync(join(out, 'menu.png'));
    const repaired = runSnapshot(args);
    assert.equal(repaired.cached, false, '产物缺失必须回退全量，不得假绿');
    assert.equal(repaired.rendered, 1);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});


test('跨平台复制：copyTree 递归复制且支持非 ASCII 路径（cpSync 在 Windows 会崩）', () => {
  const base = mkdtempSync(join(tmpdir(), 'xq-copy-游戏-'));
  const target = mkdtempSync(join(tmpdir(), 'xq-copy-dst-'));
  try {
    mkdirSync(join(base, 'a', 'b'), { recursive: true });
    writeFileSync(join(base, 'a', 'b', 'x.js'), 'export const x = 1;');
    writeFileSync(join(base, 'root.txt'), 'root');
    const count = copyTree(base, join(target, 'out'));
    assert.equal(count, 2);
    assert.equal(readFileSync(join(target, 'out', 'a', 'b', 'x.js'), 'utf8'), 'export const x = 1;');
    assert.equal(readFileSync(join(target, 'out', 'root.txt'), 'utf8'), 'root');
  } finally {
    rmSync(base, { recursive: true, force: true });
    rmSync(target, { recursive: true, force: true });
  }
});
