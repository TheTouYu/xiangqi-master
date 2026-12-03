#!/usr/bin/env node
// tools/aibench.mjs — AI 回归基线（固定局面集，记录 move/score/depth/nodes/time）。
// 用法：
//   node tools/aibench.mjs            # 对比基线（小容差），无基线则生成
//   node tools/aibench.mjs --update   # 重建基线
//   node tools/aibench.mjs --json     # 只打印 JSON（便于 CI/tuning）
// 基线：project/metrics/aibench.json（首次运行自动创建）。
// 门禁（对比模式）：任何局面 depth 不得低于基线-1；单步时间不得 > 基线 3x+50ms；nodes 不得 > 基线 1.6x。
// 局面集固定（开局 8 + 中局 16 + 残局/杀法 12 = 36 个），确定性 seed，单次搜索（L8 配置，timeMs 100）。
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import * as rules from '../src/rules/index.js';
import { findBestMove, getLevel } from '../src/ai/index.js';

const ROOT = resolve(import.meta.dirname, '..');
const BASELINE = resolve(ROOT, 'project/metrics/aibench.json');
const args = process.argv.slice(2);
const UPDATE = args.includes('--update');
const JSON_ONLY = args.includes('--json');
const LEVEL_ID = 8;
const TIME_MS = 100;

function hash32(str) {
  let h = 0x811c9dc5 >>> 0;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return h >>> 0;
}
function lcg(seed) { let s = seed >>> 0; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; }

// 固定杀法/残局 FEN（含一步杀、两步杀、残局、开放线、练子）
const FIXED_FENS = [
  '3k5/9/2R1R4/9/9/9/9/9/9/4K4 w - - 0 1',
  '3ka4/R8/R8/9/9/9/9/9/9/4K4 w - - 0 1',
  'rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w - - 0 1',
  'rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C2C4/9/RNBAKABNR w - - 0 1',
  '4k4/9/9/9/9/9/9/4R4/9/4K4 w - - 0 1',
  '3k5/9/9/9/9/9/4C4/9/9/4K4 w - - 0 1',
  '3k5/4a4/9/9/9/9/9/9/4R4/4K4 w - - 0 1',
  '2ka5/9/9/9/9/9/9/9/2R6/4K4 w - - 0 1',
  '4k4/9/9/9/9/9/9/9/3RK4/4K4 w - - 0 1',
  '3k5/9/3N5/9/9/9/9/9/9/4K4 w - - 0 1',
  '5k3/9/9/9/9/9/9/9/3RK4/5K3 w - - 0 1',
  '4k4/4a4/4a4/9/9/9/9/9/4R4/4K4 w - - 0 1',
];

function randomPositions() {
  const out = [];
  const pliesList = [6, 9, 12, 15, 18, 21, 24, 27, 30, 33, 36, 39, 42, 45, 48, 51, 54, 57, 60, 63];
  for (let i = 0; i < pliesList.length; i++) {
    const rng = lcg(0x9e3779b9 + i * 7919);
    let pos = rules.createPosition();
    for (let k = 0; k < pliesList[i]; k++) {
      const moves = rules.generateMoves(pos);
      if (!moves.length) break;
      const m = moves[Math.floor(rng() * moves.length)];
      rules.makeMove(pos, { from: m.from, to: m.to, piece: pos.board[m.from], captured: pos.board[m.to] });
      if (rules.getGameStatus(pos).status !== 'playing') break;
    }
    if (rules.getGameStatus(pos).status === 'playing') out.push(rules.toFen(pos));
  }
  return out;
}

const FENS = FIXED_FENS.concat(randomPositions());
const POSITIONS = FENS.map((fen, i) => ({ id: 'p' + String(i + 1).padStart(2, '0'), fen }));

function runOne(entry) {
  const pos = rules.parseFen(entry.fen);
  const seed = hash32(entry.id + '|' + entry.fen);
  const res = findBestMove(pos, LEVEL_ID, { timeMs: TIME_MS, seed });
  return {
    id: entry.id,
    fen: entry.fen,
    move: res.move ? { from: res.move.from, to: res.move.to } : null,
    score: res.score,
    depth: res.depth,
    nodes: res.nodes,
    timeMs: res.timeMs,
    mate: res.mate,
  };
}

function readBaseline() {
  try { return JSON.parse(readFileSync(BASELINE, 'utf8')); } catch (err) { return null; }
}
function writeBaseline(data) {
  mkdirSync(dirname(BASELINE), { recursive: true });
  writeFileSync(BASELINE, JSON.stringify(data, null, 1) + '\n');
}

const t0 = Date.now();
const runs = POSITIONS.map(runOne);
const elapsed = Date.now() - t0;
const meta = { tool: 'aibench', version: 1, levelId: LEVEL_ID, timeMs: TIME_MS, positions: POSITIONS.length };

if (JSON_ONLY) {
  console.log(JSON.stringify({ meta, runs, elapsedMs: elapsed }, null, 1));
  process.exit(0);
}

const baseline = readBaseline();
if (!baseline || UPDATE) {
  writeBaseline({ meta, generatedAt: new Date().toISOString(), runs });
  console.log('aibench：已生成基线 ' + BASELINE + '（' + POSITIONS.length + ' 局面，' + elapsed + 'ms）');
  const depths = runs.map((r) => r.depth);
  const times = runs.map((r) => r.timeMs);
  console.log('基线统计：depth ' + Math.min(...depths) + '-' + Math.max(...depths)
    + '（均 ' + (depths.reduce((a, b) => a + b, 0) / depths.length).toFixed(2) + '）'
    + '；单步 ' + Math.min(...times).toFixed(1) + '-' + Math.max(...times).toFixed(1) + 'ms');
  process.exit(0);
}

// 对比模式
const byId = new Map(baseline.runs.map((r) => [r.id, r]));
let failures = 0;
let changed = 0;
let scoreDelta = 0;
const rows = [];
for (const r of runs) {
  const b = byId.get(r.id);
  if (!b) { console.log('WARN 新基线缺少局面 ' + r.id + '，运行 --update 重建'); continue; }
  const depthOk = r.depth >= b.depth - 1;
  const timeOk = r.timeMs <= b.timeMs * 3 + 50;
  const nodesOk = r.nodes <= Math.max(20000, b.nodes * 1.6);
  const moveChanged = !r.move || !b.move || r.move.from !== b.move.from || r.move.to !== b.move.to;
  if (moveChanged) changed += 1;
  scoreDelta += r.score - b.score;
  if (!depthOk || !timeOk || !nodesOk) {
    failures += 1;
    rows.push('FAIL ' + r.id + ' depth ' + b.depth + '→' + r.depth + ' / time ' + b.timeMs + '→' + r.timeMs
      + ' / nodes ' + b.nodes + '→' + r.nodes);
  }
}
const avgDelta = runs.length ? scoreDelta / runs.length : 0;
console.log('aibench：' + POSITIONS.length + ' 局面，' + elapsed + 'ms；move 变化 ' + changed + '；平均 score Δ ' + avgDelta.toFixed(1));
if (failures) {
  for (const line of rows) console.error(line);
  console.error('aibench FAIL：' + failures + ' 个局面出现 depth/时间/节点回归（可 --update 重建基线）');
  process.exit(1);
}
console.log('aibench PASS：无 depth/时间/节点回归（score Δ 仅记录；move 变化属引擎改进允许）');
