#!/usr/bin/env node
// tools/playoff.mjs — v1.3 新旧 AI 同时间自对弈门禁（新 src/ai vs tools/baselines/ai-v1.2.0 快照）。
//
// 用法：
//   node tools/playoff.mjs [--games 4] [--time-ms 200] [--levels 6,7,8,9,10] [--workers 4]
//                          [--seed 20261204] [--max-plies 160] [--json]
//
// 口径（公平性）：
//   - 两边每步给相同 timeMs（真实墙钟时限，deterministic:false，非节点预算），同一局面、同一对局种子；
//   - 每局轮换先后手；固定 3 条 48 手随机开局线起下（确定性生成，避免每局完全相同）；
//   - 新方用现行 src/ai 的 level 配置与引擎，旧方用 v1.2.0 快照的配置与引擎（同 levelId）；
//   - 和棋不计胜负，但计入得分率（胜=1 和=0.5 负=0）。
//
// 门禁（默认口径）：
//   - 总局数 >= 20；新方得分率 >= 55% 且决出胜场 新 > 旧 → PASS；否则 FAIL（exit 1）。
//   - --games 为每个 level 的局数；默认 4 局 × 5 阶 = 20 局。
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import * as rules from '../src/rules/index.js';

const ROOT = new URL('..', import.meta.url);

function parseArgs(argv) {
  const out = {
    games: 4, timeMs: 200, levels: '6,7,8,9,10', workers: 4,
    seed: 20261204, maxPlies: 160, json: false, help: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    const v = argv[i + 1];
    if (a === '--games') { out.games = Math.max(1, Math.min(20, Math.floor(Number(v)) || 4)); i += 1; }
    else if (a === '--time-ms') { out.timeMs = Math.max(20, Math.min(3000, Math.floor(Number(v)) || 200)); i += 1; }
    else if (a === '--levels') { out.levels = String(v); i += 1; }
    else if (a === '--workers') { out.workers = Math.max(1, Math.min(8, Math.floor(Number(v)) || 4)); i += 1; }
    else if (a === '--seed') { out.seed = (Number(v) >>> 0) || 20261204; i += 1; }
    else if (a === '--max-plies') { out.maxPlies = Math.max(20, Math.min(300, Math.floor(Number(v)) || 160)); i += 1; }
    else if (a === '--json') out.json = true;
    else if (a === '--help' || a === '-h') out.help = true;
  }
  out.levelIds = out.levels.split(',').map((s) => Math.floor(Number(s.trim()))).filter((n) => n >= 1 && n <= 10);
  if (!out.levelIds.length) out.levelIds = [6, 7, 8, 9, 10];
  return out;
}

function lcg(seed) { let s = seed >>> 0; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; }
function clonePos(pos) { return { board: new Int8Array(pos.board), turn: pos.turn, halfmove: pos.halfmove | 0, fullmove: pos.fullmove | 0 || 1 }; }

/** 固定 3 条 48 手随机开局线（合法性用规则引擎生成，确定性）。 */
function buildOpenings() {
  const list = [];
  for (let k = 0; k < 3; k += 1) {
    const rng = lcg(0x51ed + k * 7919);
    const pos = rules.createPosition();
    let alive = true;
    for (let ply = 0; ply < 48; ply += 1) {
      const moves = rules.generateMoves(pos);
      if (!moves.length) { alive = false; break; }
      const m = moves[Math.floor(rng() * moves.length)];
      rules.makeMove(pos, { from: m.from, to: m.to, piece: pos.board[m.from], captured: pos.board[m.to] });
      if (rules.getGameStatus(pos).status !== 'playing') { alive = false; break; }
    }
    if (alive) list.push(pos);
  }
  return list.length ? list : [rules.createPosition()];
}

function playGame(openings, newIsRed, levelId, gameSeed, timeMs, maxPlies, newBest, oldBest) {
  const rng = lcg(gameSeed ^ 0x9e3779b9);
  const pos = clonePos(openings[gameSeed % openings.length]);
  const keys = [rules.positionKey(pos)];
  for (let ply = 0; ply < maxPlies; ply += 1) {
    const status = rules.getGameStatus(pos);
    if (status.status === 'checkmate' || status.status === 'stalemate') return { winner: status.winner || null, plies: ply };
    const newSide = (pos.turn === 'red') === newIsRed;
    const seed = (gameSeed + Math.floor(rng() * 0xffff) + ply * 7919) >>> 0;
    // 关键：deterministic:false 让两边都按真实墙钟 timeMs 搜（同时间预算），
    // 而不是 seed 触发的固定节点预算；seed 只用于 blunder/noise 的确定性抽取。
    const options = { keys: keys.slice(-6), seed, timeMs, deterministic: false };
    const res = newSide ? newBest(pos, levelId, options) : oldBest(pos, levelId, options);
    if (!res || !res.move) return { winner: null, plies: ply };
    const from = res.move.from, to = res.move.to;
    if (!rules.isLegalMove(pos, { from, to })) return { winner: null, plies: ply };
    rules.makeMove(pos, { from, to, piece: pos.board[from], captured: pos.board[to] });
    keys.push(rules.positionKey(pos));
    if (keys.length > 6) keys.shift();
    const draw = rules.detectDraw(pos, keys, []);
    if (draw) return { winner: draw.winner || null, plies: ply + 1 };
  }
  return { winner: null, plies: maxPlies };
}

function runLevel(data, newBest, oldBest) {
  const openings = buildOpenings();
  let newWins = 0, oldWins = 0, draws = 0, pliesTotal = 0;
  for (let g = 0; g < data.games; g += 1) {
    const newIsRed = g % 2 === 0;
    const gameSeed = (data.seed + data.levelId * 104729 + g * 7919) >>> 0;
    const r = playGame(openings, newIsRed, data.levelId, gameSeed, data.timeMs, data.maxPlies, newBest, oldBest);
    pliesTotal += r.plies;
    if (r.winner === 'red' || r.winner === 'black') {
      if ((r.winner === 'red') === newIsRed) newWins += 1; else oldWins += 1;
    } else draws += 1;
  }
  return { levelId: data.levelId, games: data.games, newWins, oldWins, draws, pliesTotal };
}

if (!isMainThread) {
  const data = workerData || {};
  (async () => {
    try {
      const newMod = await import(new URL('../src/ai/index.js', import.meta.url));
      const oldMod = await import(new URL('./baselines/ai-v1.2.0/index.js', import.meta.url));
      parentPort.postMessage(runLevel(data, newMod.findBestMove, oldMod.findBestMove));
    } catch (error) {
      parentPort.postMessage({ error: error && error.stack ? error.stack : String(error) });
    }
  })();
} else {
  await main();

  async function main() {
    const args = parseArgs(process.argv.slice(2));
    if (args.help) {
      console.log('用法: node tools/playoff.mjs [--games 4] [--time-ms 200] [--levels 6,7,8,9,10] [--workers 4] [--seed 20261204] [--max-plies 160] [--json]');
      return;
    }
    const t0 = Date.now();
    if (!args.json) {
      console.log('=== 新旧 AI 同时间自对弈（新 v1.3 src/ai vs v1.2.0 快照）===');
      console.log('时间预算 ' + args.timeMs + 'ms/步 · 每阶 ' + args.games + ' 局（轮换先后手）· 固定 3 条 48 手开局 · 最多 ' + args.maxPlies + ' 手');
      console.log('门禁：总 >=20 局；新方得分率 >=55% 且决出胜场 新>旧 → PASS\n');
    }
    const results = new Array(args.levelIds.length);
    const queue = args.levelIds.map((levelId, i) => ({ levelId, i }));
    let next = 0, running = 0, failed = null;
    await new Promise((resolve, reject) => {
      function launch() {
        while (running < args.workers && next < queue.length) {
          const job = queue[next]; next += 1; running += 1;
          const w = new Worker(new URL(import.meta.url), {
            workerData: {
              levelId: job.levelId, games: args.games, timeMs: args.timeMs,
              seed: args.seed, maxPlies: args.maxPlies,
            },
          });
          w.once('message', (msg) => {
            running -= 1;
            if (msg && msg.error) { failed = msg.error; reject(new Error(msg.error)); return; }
            results[job.i] = msg;
            launch();
          });
          w.once('error', reject);
          w.once('exit', (code) => { if (code !== 0 && !failed) reject(new Error('worker exit ' + code)); });
        }
        if (running === 0 && next >= queue.length) resolve();
      }
      launch();
    });
    let newWins = 0, oldWins = 0, draws = 0, totalGames = 0;
    const rows = [];
    for (const r of results) {
      newWins += r.newWins; oldWins += r.oldWins; draws += r.draws; totalGames += r.games;
      const score = (r.newWins + 0.5 * r.draws) / r.games;
      const decisive = r.newWins + r.oldWins;
      rows.push({
        levelId: r.levelId, games: r.games, newWins: r.newWins, oldWins: r.oldWins, draws: r.draws,
        score, decisiveRate: decisive ? r.newWins / decisive : null, plies: Math.round(r.pliesTotal / r.games),
      });
      if (!args.json) {
        console.log(('L' + r.levelId).padEnd(4)
          + ' 新胜 ' + String(r.newWins).padStart(2) + ' / 旧胜 ' + String(r.oldWins).padStart(2)
          + ' / 和 ' + String(r.draws).padStart(2)
          + '  得分率 ' + (score * 100).toFixed(0).padStart(3) + '%'
          + '  决出胜率 ' + (rows[rows.length - 1].decisiveRate == null ? ' -  ' : (rows[rows.length - 1].decisiveRate * 100).toFixed(0) + '%')
          + '  平均 ' + String(rows[rows.length - 1].plies).padStart(3) + ' 手');
      }
    }
    const scoreRate = totalGames ? (newWins + 0.5 * draws) / totalGames : 0;
    const decisiveTotal = newWins + oldWins;
    const decisiveRate = decisiveTotal ? newWins / decisiveTotal : 0;
    const enough = totalGames >= 20;
    const pass = enough && scoreRate >= 0.55 && newWins > oldWins;
    const elapsed = (Date.now() - t0) / 1000;
    const summary = {
      pass, enough, totalGames, newWins, oldWins, draws,
      scoreRate, decisiveRate, timeMs: args.timeMs, elapsedSec: Math.round(elapsed * 10) / 10, levels: rows,
    };
    if (args.json) { console.log(JSON.stringify(summary, null, 1)); }
    else {
      console.log('\n合计 ' + totalGames + ' 局：新胜 ' + newWins + ' / 旧胜 ' + oldWins + ' / 和 ' + draws
        + ' · 得分率 ' + (scoreRate * 100).toFixed(1) + '% · 决出胜率 ' + (decisiveTotal ? (decisiveRate * 100).toFixed(1) + '%' : '-')
        + ' · ' + elapsed.toFixed(1) + 's');
      if (pass) console.log('playoff PASS：新 AI 在同时间预算下明显强于 v1.2（>55%）');
      else if (!enough) console.log('playoff FAIL：总局数 ' + totalGames + ' < 20，样本不足');
      else console.log('playoff FAIL：未达门禁（得分率 ' + (scoreRate * 100).toFixed(1) + '% < 55% 或决出胜场未超过旧方）');
    }
    if (!pass) process.exitCode = 1;
  }
}