#!/usr/bin/env node
// tools/import-player-data.mjs — 把玩家回传的「导出对局数据」包并进 data/feedback.jsonl（匿名快照）。
//
// 背景（v1.8）：APK 版不在局域网里，玩家没法点「上传对局数据」；改为在「棋缘 → 导出对局数据」
// 生成存档包（含 feedback 快照 + 完整存档），玩家通过微信/QQ/文件分享发回给开发者后，用本工具合并。
//
// 用法：
//   node tools/import-player-data.mjs <file1> [file2 ...]
//   node tools/import-player-data.mjs --file <path> [--out data/feedback.jsonl] [--dry-run]
//   npm run import-player-data -- <file1> <file2>
//
// 支持两种输入：
//   1) v1.8+ 存档包：{ app, format: 'xiangqi-pack-v1', feedback: <快照>, save: {...} } → 取 feedback
//   2) v1.3+ 旧快照：progress.exportData() 原样 JSON（app=xiangqi-master + matchHistory）
// 落盘格式与 tools/lan-server.mjs 的 POST /api/feedback 一致（{receivedAt, payload}），
// tuning-report / feedback-report 可直接读取。按 exportedAt 去重，重复导入同一份文件不会重复计入。
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SELF = fileURLToPath(import.meta.url);
const ROOT = resolve(dirname(SELF), '..');
const DEFAULT_OUT = resolve(ROOT, 'data/feedback.jsonl');

/** 解析一份输入，返回 { payload, build, format } 或 null。 */
export function normalizePack(raw) {
  let obj = raw;
  if (typeof raw === 'string') {
    try { obj = JSON.parse(raw); } catch (err) { return null; }
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null;
  // v1.8+ 存档包
  if (obj.format === 'xiangqi-pack-v1' && obj.feedback && typeof obj.feedback === 'object') {
    return { payload: obj.feedback, build: obj.build || null, format: obj.format };
  }
  // v1.3+ 匿名快照（progress.exportData() 原样）
  if (obj.app === 'xiangqi-master' && Array.isArray(obj.matchHistory)) {
    return { payload: obj, build: obj.build || null, format: 'snapshot' };
  }
  return null;
}

/** 校验匿名快照字段面（与 lan-server 的 validateFeedback 保持一致）；返回错误文案或 null。 */
export function validatePayload(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return '快照不是 JSON 对象';
  if (payload.app !== 'xiangqi-master') return 'app 字段必须为 "xiangqi-master"';
  if (!Number.isFinite(Number(payload.schemaVersion))) return '缺少 schemaVersion';
  if (typeof payload.exportedAt !== 'string' || !payload.exportedAt) return '缺少 exportedAt';
  if (!Array.isArray(payload.matchHistory)) return '缺少 matchHistory 数组';
  return null;
}

/** 读取已有 feedback.jsonl 里的 exportedAt 集合（用于去重）。 */
function existingKeys(file) {
  const keys = new Set();
  if (!existsSync(file)) return keys;
  let text = '';
  try { text = readFileSync(file, 'utf8'); } catch (err) { return keys; }
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const entry = JSON.parse(trimmed);
      const key = entry && entry.payload && entry.payload.exportedAt;
      if (typeof key === 'string' && key) keys.add(key);
    } catch (err) { /* 坏行忽略，不阻塞导入 */ }
  }
  return keys;
}

/**
 * 合并文件列表。
 * @param {string[]} files
 * @param {{out?: string, dryRun?: boolean, now?: string}} [options]
 * @returns {{out: string, dryRun: boolean, appended: object[], errors: {file: string, error: string}[], total: number}}
 */
export function importFiles(files, options = {}) {
  const out = resolve(options.out || DEFAULT_OUT);
  const dryRun = !!options.dryRun;
  const receivedAt = options.now || new Date().toISOString();
  const seen = existingKeys(out);
  const appended = [];
  const errors = [];
  for (const file of files || []) {
    const abs = resolve(file);
    let text = '';
    try { text = readFileSync(abs, 'utf8'); } catch (err) {
      errors.push({ file: abs, error: '读取失败：' + (err && err.message || err) });
      continue;
    }
    const norm = normalizePack(text);
    if (!norm) { errors.push({ file: abs, error: '无法识别：既不是 1.8 存档包，也不是匿名对局快照' }); continue; }
    const bad = validatePayload(norm.payload);
    if (bad) { errors.push({ file: abs, error: bad }); continue; }
    const key = norm.payload.exportedAt;
    if (seen.has(key)) { errors.push({ file: abs, error: '重复快照（exportedAt 已存在），已跳过' }); continue; }
    seen.add(key);
    const entry = { receivedAt, source: 'manual-export', payload: norm.payload };
    if (norm.build) entry.build = norm.build;
    appended.push(entry);
  }
  if (!dryRun && appended.length) {
    mkdirSync(dirname(out), { recursive: true });
    appendFileSync(out, appended.map((entry) => JSON.stringify(entry) + '\n').join(''), 'utf8');
  }
  return { out, dryRun, appended, errors, total: existingKeys(out).size };
}

function parseArgs(argv) {
  const files = [];
  let out = DEFAULT_OUT;
  let dryRun = false;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--dry-run') { dryRun = true; continue; }
    if (arg === '--out') { out = argv[i + 1] || out; i += 1; continue; }
    if (arg === '--file') { if (argv[i + 1]) files.push(argv[i + 1]); i += 1; continue; }
    if (arg === '--help' || arg === '-h') return { help: true, files, out, dryRun };
    if (arg.startsWith('--')) { console.error('未知参数: ' + arg); continue; }
    files.push(arg);
  }
  return { help: false, files, out, dryRun };
}

const isMain = process.argv[1] && resolve(process.argv[1]) === SELF;
if (isMain) {
  const args = parseArgs(process.argv.slice(2));
  if (args.help || !args.files.length) {
    console.log('用法: node tools/import-player-data.mjs <file1> [file2 ...] [--out data/feedback.jsonl] [--dry-run]');
    console.log('  把玩家回传的「导出对局数据」存档包并进匿名快照文件，供 tuning-report / feedback-report 汇总。');
    process.exit(args.help ? 0 : 1);
  }
  const result = importFiles(args.files, { out: args.out, dryRun: args.dryRun });
  console.log('目标文件: ' + result.out + (result.dryRun ? '（dry-run，不写入）' : ''));
  console.log('新增快照: ' + result.appended.length + ' 份 · 现有快照: ' + result.total + ' 份');
  for (const entry of result.appended) {
    const p = entry.payload || {};
    const player = p.player && p.player.rating != null ? '棋力 ' + p.player.rating : '无棋力';
    console.log('  + ' + (entry.build && entry.build.version ? 'v' + entry.build.version + ' · ' : '') + player + ' · 对局 ' + (p.plays || 0) + ' · 导出 ' + (p.exportedAt || '?'));
  }
  for (const err of result.errors) console.log('  ! ' + err.file + ' → ' + err.error);
  if (result.appended.length) {
    console.log('下一步: npm run tuning-report / npm run feedback-report 查看汇总');
  }
  process.exit(result.errors.length && !result.appended.length ? 1 : 0);
}
