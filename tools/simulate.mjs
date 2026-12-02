#!/usr/bin/env node
// AI 自对弈 / 对局流程集成验证：
// 走真实 play 场景的落子与终局流程（debug 钩子），每步由 src/ai 搜索决定。
//   node tools/simulate.mjs --red 3 --black 1 --max 160
import { createHeadlessApp, parseArgs, nowIso, writeJsonFile } from './lib/common.mjs';
import * as rules from '../src/rules/index.js';
import * as ai from '../src/ai/index.js';

const args = parseArgs(process.argv.slice(2), {
  red: { type: 'number', default: 3 },
  black: { type: 'number', default: 1 },
  max: { type: 'number', default: 160 },
  seed: { type: 'number', default: 20241205 },
  out: { type: 'string', default: 'shots/simulate.json' },
  help: { type: 'boolean', default: false },
});

async function main() {
  if (args.help) { console.log('用法: node tools/simulate.mjs --red 3 --black 1 --max 160'); return; }
  const redLevel = Math.max(1, Math.min(10, args.red));
  const blackLevel = Math.max(1, Math.min(10, args.black));
  const boot = await createHeadlessApp({ dpr: 1 });
  const { game } = boot;
  const app = game.app;
  app.match = { levelId: redLevel };
  game.setScene('play');
  game.step(1 / 60);
  const scene = game.scene;
  scene.debug.setAutoAi(false);
  scene.debug.setLevel(Math.max(redLevel, blackLevel));

  const moves = [];
  let result = null;
  let error = null;
  const t0 = Date.now();
  for (let ply = 0; ply < args.max; ply += 1) {
    const st = scene.debug.status();
    if (st.status !== 'playing' || st.result) { result = st.result || { kind: 'rule', status: st.status }; break; }
    const pos = rules.parseFen(st.fen);
    const levelId = pos.turn === 'red' ? redLevel : blackLevel;
    const started = Date.now();
    const searched = ai.findBestMove(pos, levelId, { seed: args.seed + ply });
    const searchMs = Date.now() - started;
    if (!searched || !searched.move) { error = 'AI 无着法 @ply ' + ply; break; }
    const notation = rules.moveToChinese(pos, searched.move);
    const ok = scene.debug.playUserMove(searched.move.from, searched.move.to);
    if (!ok) { error = 'playUserMove 拒绝合法着法 @ply ' + ply + ' ' + JSON.stringify(searched.move); break; }
    moves.push({
      ply: ply + 1,
      side: pos.turn,
      levelId,
      from: rules.squareName(searched.move.from),
      to: rules.squareName(searched.move.to),
      notation,
      searchMs,
      depth: searched.depth,
      nodes: searched.nodes,
      score: searched.score,
    });
    if (ply % 10 === 0) process.stdout.write('.');
  }
  if (!result && !error) result = { kind: 'max-plies', status: 'playing' };
  const st = scene.debug.status();
  const totals = { redMs: 0, blackMs: 0, redMoves: 0, blackMoves: 0 };
  for (const m of moves) {
    if (m.side === 'red') { totals.redMs += m.searchMs; totals.redMoves += 1; }
    else { totals.blackMs += m.searchMs; totals.blackMoves += 1; }
  }
  const report = {
    now: nowIso(),
    redLevel,
    blackLevel,
    plies: moves.length,
    result: st.result || result,
    fen: st.fen,
    error,
    wallMs: Date.now() - t0,
    avgMoveMs: moves.length ? Math.round((totals.redMs + totals.blackMs) / moves.length) : 0,
    maxMoveMs: moves.reduce((m, x) => Math.max(m, x.searchMs), 0),
    totals,
    moves,
  };
  writeJsonFile(args.out, report);
  console.log('\n红 L' + redLevel + ' vs 黑 L' + blackLevel + ' → ' + JSON.stringify(report.result) + ' · ' + moves.length + ' 手 · 平均 ' + report.avgMoveMs + 'ms/步 · 最长 ' + report.maxMoveMs + 'ms');
  console.log('最后 10 手: ' + moves.slice(-10).map((m) => m.notation).join(' '));
  if (error) { console.error('错误:', error); process.exitCode = 1; }
}

main().catch((error) => { console.error(error); process.exit(1); });
