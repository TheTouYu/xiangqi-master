#!/usr/bin/env node
// 测试证据：同一 suite 只跑一次，产出机器可读 TAP + JSON 摘要（spec/07 §6.5）。
//
//   node tools/test-evidence.mjs [--json] [--tail <lines>]
//
// 写入 shots/test-report.tap / shots/test-report.json；verify 只校验这两份证据，不再重跑测试。
// 测试入口显式列出 test/*.test.js：Node 默认发现会扫进 tools/android/test/desktop-http/run.mjs
//（缺 .apk/build/assets 时必红，属构建依赖，不是单测）。
import { spawnSync } from 'node:child_process';
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { gitShortHash, nowIso } from './lib/common.mjs';
import { testInputs } from './lib/evidence.mjs';

const ROOT = resolve(process.cwd());
const OUT = join(ROOT, 'shots');
const REPORT_JSON = join(OUT, 'test-report.json');
const REPORT_TAP = join(OUT, 'test-report.tap');
const MIN_TESTS = 213;

function parse(argv) {
  const options = { json: false, tail: 20 };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--json') options.json = true;
    else if (arg === '--tail') { options.tail = Number(argv[i + 1]) || 20; i += 1; }
    else if (arg === '--help' || arg === '-h') { options.help = true; }
    else throw new Error('未知参数：' + arg);
  }
  return options;
}

function testFiles() {
  return readdirSync(join(ROOT, 'test'))
    .filter((entry) => entry.endsWith('.test.js'))
    .sort()
    .map((entry) => join('test', entry));
}

function summaryFromTap(tap) {
  const find = (name) => {
    const re = new RegExp('^# ' + name + ' (\\d+)$', 'gm');
    let value = 0;
    let match;
    while ((match = re.exec(tap))) value = Number(match[1]);
    return value;
  };
  return {
    tests: find('tests'),
    pass: find('pass'),
    fail: find('fail'),
    skipped: find('skipped'),
    todo: find('todo'),
  };
}

function main() {
  const options = parse(process.argv.slice(2));
  if (options.help) {
    console.log('用法: node tools/test-evidence.mjs [--json] [--tail <lines>]');
    return;
  }
  const files = testFiles();
  if (!files.length) {
    console.error('test/ 下没有 *.test.js');
    process.exit(1);
  }
  mkdirSync(OUT, { recursive: true });
  const inputs = testInputs(ROOT);
  const started = Date.now();
  const result = spawnSync(process.execPath, ['--test', '--test-reporter=tap', ...files], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 300000,
    maxBuffer: 64 * 1024 * 1024,
  });
  const durationMs = Date.now() - started;
  const tap = String(result.stdout || '');
  const stderr = String(result.stderr || '');
  const summary = summaryFromTap(tap);
  writeFileSync(REPORT_TAP, tap);
  const report = {
    schemaVersion: 1,
    generatedAt: nowIso(),
    git: gitShortHash(),
    node: process.version,
    platform: process.platform,
    fingerprint: inputs.hash,
    inputsFiles: inputs.files,
    files: files.map((file) => file.split('\\').join('/')),
    command: 'node --test test/*.test.js',
    exitCode: result.status,
    durationMs,
    ...summary,
    minTests: MIN_TESTS,
    report: 'shots/test-report.tap',
  };
  writeFileSync(REPORT_JSON, JSON.stringify(report, null, 2) + '\n');
  if (options.json) console.log(JSON.stringify(report, null, 2));
  else {
    console.log('测试证据：' + summary.tests + ' 项 · pass ' + summary.pass + ' · fail ' + summary.fail
      + ' · ' + durationMs + 'ms · 指纹 ' + inputs.hash.slice(0, 12) + ' → ' + REPORT_JSON);
    if (result.status !== 0 && stderr) {
      console.error(stderr.split('\n').slice(-options.tail).join('\n'));
    }
  }
  process.exitCode = result.status === 0 ? 0 : 1;
}

try {
  main();
} catch (error) {
  console.error('✖ ' + (error && error.message || error));
  process.exit(2);
}
