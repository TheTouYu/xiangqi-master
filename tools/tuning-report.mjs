#!/usr/bin/env node
// tools/tuning-report.mjs — 汇总局域网 POST /api/feedback 收到的匿名对局快照，生成玩家真实数据报告。
//
// 用法：
//   node tools/tuning-report.mjs                          # 读取 data/feedback.jsonl 并打印摘要
//   node tools/tuning-report.mjs --file <path>            # 指定 JSONL
//   node tools/tuning-report.mjs --out docs/PLAYER-DATA-latest.md   # 同时生成 Markdown 报告
//   node tools/tuning-report.mjs --json                   # 机器可读 JSON
//   --min-serious 3                                       # 认真局判定：每手平均用时 >= 3 秒
//
// 数据来源：玩家在局域网版（tools/lan-server.mjs + POST /api/feedback）上传的本地快照，
// 内容与「棋缘 → 导出对局数据」一致（匿名、无个人信息）。本工具只读本地 JSONL，不联网。
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');

function parseArgs(argv) {
  const out = {
    file: resolve(ROOT, 'data/feedback.jsonl'),
    out: null,
    json: false,
    minSerious: 3,
    help: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    const v = argv[i + 1];
    if (a === '--file') { out.file = resolve(v); i += 1; }
    else if (a === '--out') { out.out = resolve(v); i += 1; }
    else if (a === '--json') out.json = true;
    else if (a === '--min-serious') { out.minSerious = Math.max(0.5, Math.min(30, Number(v) || 3)); i += 1; }
    else if (a === '--help' || a === '-h') out.help = true;
  }
  return out;
}

function num(v, fallback = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function loadSnapshots(file) {
  if (!existsSync(file)) return [];
  const lines = readFileSync(file, 'utf8').split('\n');
  const snapshots = [];
  for (const line of lines) {
    const text = line.trim();
    if (!text) continue;
    try {
      const entry = JSON.parse(text);
      if (entry && entry.payload && typeof entry.payload === 'object') {
        snapshots.push({ receivedAt: entry.receivedAt || null, payload: entry.payload });
      }
    } catch (err) { /* 跳过坏行 */ }
  }
  return snapshots;
}

function hasMatch(m) {
  return m && typeof m === 'object' && m.reason !== 'restart';
}
function isSerious(m, minSerious) {
  const plies = num(m.p, 0);
  const seconds = num(m.s, 0);
  return plies > 0 && seconds / plies >= minSerious;
}

function levelBucket() {
  return { wins: 0, losses: 0, draws: 0, plies: 0, seconds: 0, games: 0 };
}
function addTo(bucket, m) {
  bucket.games += 1;
  bucket.plies += num(m.p, 0);
  bucket.seconds += num(m.s, 0);
  if (m.k === 'win') bucket.wins += 1;
  else if (m.k === 'lose') bucket.losses += 1;
  else bucket.draws += 1;
}

function summarize(payload, minSerious) {
  const matches = Array.isArray(payload.matchHistory) ? payload.matchHistory.filter(hasMatch) : [];
  const serious = matches.filter((m) => isSerious(m, minSerious));
  const quick = matches.filter((m) => !isSerious(m, minSerious));
  const byLevel = {};
  const seriousByLevel = {};
  for (let id = 1; id <= 10; id += 1) { byLevel[id] = levelBucket(); seriousByLevel[id] = levelBucket(); }
  for (const m of matches) {
    const id = Math.max(1, Math.min(10, Math.floor(num(m.l, 1))));
    addTo(byLevel[id], m);
    if (isSerious(m, minSerious)) addTo(seriousByLevel[id], m);
  }
  const votes = { tooEasy: 0, justRight: 0, tooHard: 0 };
  if (payload.feedbackStats && typeof payload.feedbackStats === 'object') {
    votes.tooEasy = num(payload.feedbackStats.tooEasy, 0);
    votes.justRight = num(payload.feedbackStats.justRight, 0);
    votes.tooHard = num(payload.feedbackStats.tooHard, 0);
  } else {
    for (const m of matches) if (m.fb && votes[m.fb] !== undefined) votes[m.fb] += 1;
  }
  const aiMemory = {};
  if (payload.aiMemory && typeof payload.aiMemory === 'object') {
    for (const [id, mem] of Object.entries(payload.aiMemory)) {
      if (!mem || typeof mem !== 'object') continue;
      aiMemory[id] = {
        reviews: Math.max(0, Math.floor(num(mem.reviews, 0))),
        motif: mem.motif && typeof mem.motif === 'object' ? String(mem.motif.label || mem.motif.key || '') : '',
        lines: Array.isArray(mem.lines) ? mem.lines.length : 0,
        badMoves: Array.isArray(mem.badMoves) ? mem.badMoves.length : 0,
      };
    }
  }
  // v1.5-A：逐手棋谱摘要（旧快照无 moves 时为 0；有棋谱的对局可离线复盘）
  const withMoves = matches.filter((m) => Array.isArray(m.moves) && m.moves.length > 0);
  const movesSummary = {
    games: withMoves.length,
    plies: withMoves.reduce((sum, m) => sum + Math.min(200, m.moves.length), 0),
    recent: withMoves.slice(-5).map((m) => ({
      levelId: Math.max(1, Math.min(10, Math.floor(num(m.l, 1)))),
      kind: m.k,
      reason: typeof m.reason === 'string' ? m.reason : '',
      plies: num(m.p, 0),
      moves: m.moves.filter((s) => typeof s === 'string').slice(0, 200),
    })),
  };
  const player = payload.player && typeof payload.player === 'object' ? payload.player : {};
  return {
    exportedAt: typeof payload.exportedAt === 'string' ? payload.exportedAt : null,
    title: payload.title && typeof payload.title === 'object' ? String(payload.title.name || '') : String(payload.title || ''),
    player: {
      rating: num(player.rating, 0),
      rd: num(player.rd, 0),
      label: String(player.label || ''),
      form: String(player.form || ''),
    },
    clearedLevels: Array.isArray(payload.clearedLevels) ? payload.clearedLevels.slice() : [],
    matches: matches.length,
    serious: serious.length,
    quick: quick.length,
    votes,
    byLevel,
    seriousByLevel,
    aiMemory,
    moves: movesSummary,
  };
}

function levelRecord(bucket) {
  const avgPlies = bucket.games ? Math.round(bucket.plies / bucket.games) : 0;
  const spm = bucket.plies ? bucket.seconds / bucket.plies : 0;
  return { ...bucket, avgPlies, spm: Math.round(spm * 10) / 10 };
}

function formatLevelTable(byLevel) {
  const rows = [];
  rows.push('| 阶 | 胜/负/和 | 平均手数 | 平均每手秒 |');
  rows.push('|---|---|---|---|');
  for (let id = 1; id <= 10; id += 1) {
    const b = byLevel[id];
    if (!b || !b.games) continue;
    const r = levelRecord(b);
    rows.push('| L' + id + ' | ' + r.wins + ' / ' + r.losses + ' / ' + r.draws + ' | ' + r.avgPlies + ' | ' + r.spm.toFixed(1) + ' |');
  }
  if (rows.length === 2) rows.push('| — | 暂无对局 | — | — |');
  return rows.join('\n');
}

function autoHints(latest) {
  const hints = [];
  let worst = null;
  for (let id = 1; id <= 10; id += 1) {
    const b = latest.seriousByLevel[id];
    if (!b || !b.games) continue;
    if (!worst || b.losses > worst.losses) worst = { id, ...b };
    if (b.wins + b.losses > 0 && b.losses >= b.wins + 2) {
      hints.push('- 认真局卡点：L' + id + ' 负 ' + b.losses + ' / 胜 ' + b.wins + '——下一轮优先观察该阶体验与「换低一阶」建议是否生效。');
    }
  }
  if (worst && worst.losses >= 2) hints.push('- 认真局负场最多：L' + worst.id + '（' + worst.losses + ' 负）。');
  if (latest.serious < 30) hints.push('- 样本提醒：认真局仅 ' + latest.serious + ' 局（<30），调参只作方向参考，不做精确拟合。');
  if (latest.votes.tooEasy > 0 && latest.votes.tooHard === 0) {
    hints.push('- 难度票偏「太简单」' + latest.votes.tooEasy + ' 次：注意核对是否投在输局（v1.2 曾出现误投）。');
  }
  if (!hints.length) hints.push('- 暂无异常信号。');
  return hints;
}

function renderMarkdown(report, file) {
  const lines = [];
  const latest = report.latest;
  lines.push('# 玩家真实对局数据（局域网自动汇总）');
  lines.push('');
  lines.push('> 来源：tools/lan-server.mjs 的 POST /api/feedback（匿名快照，仅本机落盘）；');
  lines.push('> 数据文件：' + file + '；共 ' + report.snapshots + ' 份快照。');
  lines.push('> 生成命令：node tools/tuning-report.mjs --out <path>（认真局 = 每手平均 >= ' + report.minSerious + 's，快速局忽略）。');
  lines.push('');
  lines.push('## 一、最近一份快照总览');
  if (!latest) {
    lines.push('');
    lines.push('暂无上传快照。');
    return lines.join('\n');
  }
  lines.push('');
  lines.push('- 导出时间：' + (latest.exportedAt || '—'));
  lines.push('- 对局 ' + latest.matches + ' 局（认真局 ' + latest.serious + ' · 快速局 ' + latest.quick + ' 忽略）');
  lines.push('- 已通关：' + (latest.clearedLevels.length ? '1-' + Math.max(...latest.clearedLevels) : '无'));
  lines.push('- 棋力：' + latest.player.rating + ' ± ' + latest.player.rd + '（' + (latest.player.label || '—') + '）· 近 5 局 ' + (latest.player.form || '—'));
  lines.push('- 称号：' + (latest.title || '—'));
  lines.push('- 难度票：太简单 ' + latest.votes.tooEasy + ' / 刚好 ' + latest.votes.justRight + ' / 太难 ' + latest.votes.tooHard);
  lines.push('- 逐手棋谱：' + latest.moves.games + ' 局可复盘（共 ' + latest.moves.plies + ' 手；v1.5-A 起随快照上传）');
  lines.push('');
  lines.push('## 二、认真局分阶（每手 >= ' + report.minSerious + 's）');
  lines.push('');
  lines.push(formatLevelTable(latest.seriousByLevel));
  lines.push('');
  lines.push('## 三、全部对局分阶（含快速局，仅供参考）');
  lines.push('');
  lines.push(formatLevelTable(latest.byLevel));
  lines.push('');
  lines.push('## 四、最近可复盘棋谱（逐手中文记谱）');
  lines.push('');
  if (!latest.moves.recent.length) {
    lines.push('- 暂无带棋谱的对局（旧版快照或尚未对局）。');
  } else {
    for (const game of latest.moves.recent) {
      lines.push('- L' + game.levelId + ' · ' + game.kind + (game.reason ? '（' + game.reason + '）' : '') + ' · ' + game.plies + ' 手：' + game.moves.join(' '));
    }
  }
  lines.push('');
  lines.push('## 五、AI 复盘记忆');
  lines.push('');
  const memIds = Object.keys(latest.aiMemory).sort((a, b) => Number(a) - Number(b));
  if (!memIds.length) lines.push('- 尚无棋士复盘记忆。');
  else for (const id of memIds) {
    const mem = latest.aiMemory[id];
    lines.push('- L' + id + '：复盘 ' + mem.reviews + ' 次' + (mem.motif ? ' · 防' + mem.motif : '') + ' · 开局线 ' + mem.lines + ' 条 · 坏着 ' + mem.badMoves + ' 条');
  }
  lines.push('');
  lines.push('## 六、与上一份快照对比');
  lines.push('');
  if (report.delta) {
    lines.push('- 对局 +' + report.delta.matches + ' · 认真局 +' + report.delta.serious + ' · 通关阶 ' + (report.delta.clearedFrom || '—') + ' → ' + (report.delta.clearedTo || '—'));
    lines.push('- 棋力 ' + report.delta.ratingFrom + ' → ' + report.delta.ratingTo + '（' + (report.delta.ratingDelta >= 0 ? '+' : '') + report.delta.ratingDelta + '）');
    lines.push('- 认真局分阶变化：' + (report.delta.levels || '无'));
  } else {
    lines.push('- 只有一份快照，暂无对比。');
  }
  lines.push('');
  lines.push('## 七、自动提示');
  lines.push('');
  lines.push(...autoHints(latest));
  return lines.join('\n');
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log('用法: node tools/tuning-report.mjs [--file data/feedback.jsonl] [--out docs/PLAYER-DATA-latest.md] [--json] [--min-serious 3]');
    return;
  }
  const snapshots = loadSnapshots(args.file);
  const latestEntry = snapshots.length ? snapshots[snapshots.length - 1] : null;
  const previousEntry = snapshots.length > 1 ? snapshots[snapshots.length - 2] : null;
  const latest = latestEntry ? summarize(latestEntry.payload, args.minSerious) : null;
  const previous = previousEntry ? summarize(previousEntry.payload, args.minSerious) : null;
  let delta = null;
  if (latest && previous) {
    const levelChanges = [];
    for (let id = 1; id <= 10; id += 1) {
      const a = previous.seriousByLevel[id], b = latest.seriousByLevel[id];
      if (!a || !b) continue;
      const dw = b.wins - a.wins, dl = b.losses - a.losses;
      if (dw !== 0 || dl !== 0) levelChanges.push('L' + id + ' ' + (dw >= 0 ? '+' : '') + dw + '胜/' + (dl >= 0 ? '+' : '') + dl + '负');
    }
    delta = {
      matches: latest.matches - previous.matches,
      serious: latest.serious - previous.serious,
      clearedFrom: previous.clearedLevels.length ? '1-' + Math.max(...previous.clearedLevels) : '无',
      clearedTo: latest.clearedLevels.length ? '1-' + Math.max(...latest.clearedLevels) : '无',
      ratingFrom: previous.player.rating,
      ratingTo: latest.player.rating,
      ratingDelta: latest.player.rating - previous.player.rating,
      levels: levelChanges.join(' · ') || '无',
    };
  }
  const report = {
    tool: 'tuning-report', file: args.file, snapshots: snapshots.length, minSerious: args.minSerious,
    latestReceivedAt: latestEntry ? latestEntry.receivedAt : null,
    latest, previous, delta,
  };
  if (args.json) {
    console.log(JSON.stringify(report, null, 1));
  } else {
    console.log('=== 局域网对局数据汇总（' + snapshots.length + ' 份快照）===');
    console.log('数据文件: ' + args.file);
    if (!latest) {
      console.log('暂无上传快照：玩家在局域网版「棋缘 → 棋力档案」点「上传对局数据」后即可汇总。');
    } else {
      console.log('最近快照: ' + (latest.exportedAt || '—') + '（收到于 ' + (latestEntry.receivedAt || '—') + '）');
      console.log('- 对局 ' + latest.matches + ' 局（认真局 ' + latest.serious + ' · 快速局 ' + latest.quick + '）');
      console.log('- 已通关 ' + (latest.clearedLevels.length ? '1-' + Math.max(...latest.clearedLevels) : '无') + ' · 棋力 ' + latest.player.rating + '（' + latest.player.label + '）');
      console.log('- 难度票: 太简单 ' + latest.votes.tooEasy + ' / 刚好 ' + latest.votes.justRight + ' / 太难 ' + latest.votes.tooHard);
      const seriousParts = [];
      for (let id = 1; id <= 10; id += 1) {
        const b = latest.seriousByLevel[id];
        if (b && b.games) seriousParts.push('L' + id + ' ' + b.wins + 'W' + b.losses + 'L');
      }
      console.log('- 认真局分阶: ' + (seriousParts.join(' · ') || '无'));
      const memIds = Object.keys(latest.aiMemory).sort((a, b) => Number(a) - Number(b));
      console.log('- AI 复盘: ' + (memIds.length ? memIds.map((id) => 'L' + id + ' ' + latest.aiMemory[id].reviews + '次' + (latest.aiMemory[id].motif ? '/' + latest.aiMemory[id].motif : '')).join(' · ') : '无'));
      if (delta) console.log('- 较上一份: 对局 +' + delta.matches + ' · 认真局 +' + delta.serious + ' · 棋力 ' + delta.ratingFrom + '→' + delta.ratingTo);
    }
  }
  if (args.out) {
    mkdirSync(dirname(args.out), { recursive: true });
    writeFileSync(args.out, renderMarkdown(report, args.file) + '\n', 'utf8');
    console.log('报告已写入 ' + args.out);
  }
}

main();
