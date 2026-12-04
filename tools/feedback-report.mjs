#!/usr/bin/env node
// tools/feedback-report.mjs — 把局域网 POST /api/feedback 收到的匿名玩家快照汇总成玩家看得懂的中文报告。
//
// 用法：
//   node tools/feedback-report.mjs                          # 读取 data/feedback.jsonl 并打印摘要
//   node tools/feedback-report.mjs --file <path>            # 指定 JSONL（默认 data/feedback.jsonl）
//   node tools/feedback-report.mjs --out <md 路径>          # 同时生成 Markdown 报告
//   node tools/feedback-report.mjs --json                   # 机器可读 JSON（字段稳定，无 NaN）
//   node tools/feedback-report.mjs --moves                  # 逐局打印中文棋谱（v1.5-A 起快照含 moves）
//   --min-serious 3                                         # 认真局判定：每手平均用时 >= 3 秒（默认 3）
//
// 数据来源：玩家在局域网版「棋缘 → 上传对局数据」（tools/lan-server.mjs POST /api/feedback）上传的本地快照，
// 内容与「棋缘 → 导出对局数据」一致（匿名、无个人信息）。本工具只读本地 JSONL，不联网。
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');

const REASON_TEXT = {
  checkmate: '将死',
  repetition: '三次重复',
  move50: '自然限着',
  longcheck: '长将',
  resign: '认输',
  stalemate: '困毙',
  debug: '调试对局',
};
const RESULT_TEXT = { win: '胜', lose: '负', draw: '和' };
const VOTE_TEXT = { tooEasy: '太简单', justRight: '刚好', tooHard: '太难' };

function parseArgs(argv) {
  const out = {
    file: resolve(ROOT, 'data/feedback.jsonl'),
    out: null,
    json: false,
    moves: false,
    minSerious: 3,
    help: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    const v = argv[i + 1];
    if (a === '--file') { out.file = resolve(v); i += 1; }
    else if (a === '--out') { out.out = resolve(v); i += 1; }
    else if (a === '--json') out.json = true;
    else if (a === '--moves') out.moves = true;
    else if (a === '--min-serious') { out.minSerious = Math.max(0.5, Math.min(30, Number(v) || 3)); i += 1; }
    else if (a === '--help' || a === '-h') out.help = true;
  }
  return out;
}

function num(v, fallback = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function int(v, fallback = 0) {
  return Math.floor(num(v, fallback));
}

function clampInt(v, min, max, fallback) {
  return Math.max(min, Math.min(max, int(v, fallback)));
}

function round1(v) {
  return Math.round(num(v) * 10) / 10;
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

/** 时间戳/ISO 字符串 → 本地「YYYY-MM-DD HH:mm」；无法解析显示 —。 */
function fmtTime(value) {
  let d = null;
  if (typeof value === 'number') d = new Date(value);
  else if (typeof value === 'string' && value) d = new Date(value);
  if (!d || Number.isNaN(d.getTime())) return '—';
  return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
}

/** 秒 → 玩家可读时长。 */
function fmtDuration(seconds) {
  const s = Math.max(0, Math.round(num(seconds)));
  if (s < 60) return s + ' 秒';
  const m = Math.floor(s / 60);
  const r = s % 60;
  return m + ' 分' + (r ? ' ' + r + ' 秒' : '');
}

function chunkMoves(moves, size) {
  const chunks = [];
  for (let i = 0; i < moves.length; i += size) chunks.push(moves.slice(i, i + size));
  return chunks;
}

function loadSnapshots(file) {
  if (!existsSync(file)) return { snapshots: [], skipped: 0 };
  const lines = readFileSync(file, 'utf8').split('\n');
  const snapshots = [];
  let skipped = 0;
  for (const line of lines) {
    const text = line.trim();
    if (!text) continue;
    try {
      const entry = JSON.parse(text);
      if (entry && entry.payload && typeof entry.payload === 'object' && !Array.isArray(entry.payload)) {
        snapshots.push({ receivedAt: typeof entry.receivedAt === 'string' ? entry.receivedAt : null, payload: entry.payload });
      } else skipped += 1;
    } catch (err) { skipped += 1; /* 跳过坏行 */ }
  }
  return { snapshots, skipped };
}

function isMatch(m) {
  return !!m && typeof m === 'object' && !Array.isArray(m) && m.reason !== 'restart';
}

function sumResult(bucket, result) {
  if (result === 'win') bucket.wins += 1;
  else if (result === 'lose') bucket.losses += 1;
  else bucket.draws += 1;
}

function emptyBucket() {
  return { games: 0, wins: 0, losses: 0, draws: 0, plies: 0, seconds: 0, avgPlies: 0, avgSeconds: 0 };
}

function summarizeMatch(m) {
  const reason = String(m.reason || '');
  const plies = Math.max(0, int(m.p, 0));
  const seconds = Math.max(0, round1(m.s));
  const moves = Array.isArray(m.moves) ? m.moves.filter((x) => typeof x === 'string' && x) : [];
  const fb = m.fb === 'tooEasy' || m.fb === 'justRight' || m.fb === 'tooHard' ? m.fb : null;
  return {
    t: int(m.t),
    level: clampInt(m.l, 1, 10, 1),
    result: m.k === 'win' ? 'win' : m.k === 'lose' ? 'lose' : 'draw',
    reason,
    reasonText: REASON_TEXT[reason] || (reason || '未记录'),
    plies,
    seconds,
    serious: false,
    undo: Math.max(0, int(m.u)),
    hints: Math.max(0, int(m.h)),
    voteKey: fb,
    vote: VOTE_TEXT[fb] || '—',
    ratingDelta: Math.round(num(m.rt)),
    moveCount: moves.length,
    moves,
  };
}

function summarizePayload(payload, minSerious) {
  const rawMatches = Array.isArray(payload.matchHistory) ? payload.matchHistory.filter(isMatch) : [];
  const matchList = rawMatches.map(summarizeMatch);
  for (const m of matchList) m.serious = m.plies > 0 && m.seconds / m.plies >= minSerious;

  const levelBuckets = {};
  for (let id = 1; id <= 10; id += 1) levelBuckets[id] = emptyBucket();
  for (const m of matchList) {
    const b = levelBuckets[m.level];
    b.games += 1;
    b.plies += m.plies;
    b.seconds += m.seconds;
    sumResult(b, m.result);
  }
  for (let id = 1; id <= 10; id += 1) {
    const b = levelBuckets[id];
    b.avgPlies = b.games ? Math.round(b.plies / b.games) : 0;
    b.avgSeconds = b.games ? round1(b.seconds / b.games) : 0;
  }

  const votes = { tooHard: 0, justRight: 0, tooEasy: 0 };
  if (payload.feedbackStats && typeof payload.feedbackStats === 'object') {
    votes.tooHard = Math.max(0, int(payload.feedbackStats.tooHard));
    votes.justRight = Math.max(0, int(payload.feedbackStats.justRight));
    votes.tooEasy = Math.max(0, int(payload.feedbackStats.tooEasy));
  } else {
    for (const m of matchList) if (m.voteKey) votes[m.voteKey] += 1;
  }

  const player = payload.player && typeof payload.player === 'object' ? payload.player : {};
  const title = payload.title && typeof payload.title === 'object' ? String(payload.title.name || '') : String(payload.title || '');
  const clearedLevels = Array.isArray(payload.clearedLevels)
    ? [...new Set(payload.clearedLevels.map((v) => int(v)).filter((v) => v >= 1 && v <= 10))].sort((a, b) => a - b)
    : [];
  const achievements = Array.isArray(payload.achievements)
    ? payload.achievements
      .filter((a) => a && typeof a === 'object')
      .map((a) => ({ id: String(a.id || ''), name: String(a.name || a.id || ''), at: int(a.at) }))
    : [];
  const cosmeticPayload = payload.cosmetics && typeof payload.cosmetics === 'object' ? payload.cosmetics : {};
  const owned = Array.isArray(cosmeticPayload.owned) ? cosmeticPayload.owned.filter((id) => typeof id === 'string') : [];
  const unlockedAt = {};
  if (cosmeticPayload.unlockedAt && typeof cosmeticPayload.unlockedAt === 'object') {
    for (const [id, at] of Object.entries(cosmeticPayload.unlockedAt)) unlockedAt[id] = int(at);
  }
  const equipped = {};
  if (cosmeticPayload.equipped && typeof cosmeticPayload.equipped === 'object') {
    for (const [type, id] of Object.entries(cosmeticPayload.equipped)) if (typeof id === 'string') equipped[type] = id;
  }

  const seriousList = matchList.filter((m) => m.serious);
  const quickList = matchList.filter((m) => !m.serious);
  const totalSeconds = round1(matchList.reduce((sum, m) => sum + m.seconds, 0));
  return {
    exportedAt: typeof payload.exportedAt === 'string' ? payload.exportedAt : null,
    title,
    player: {
      rating: Math.round(num(player.rating)),
      rd: Math.round(num(player.rd)),
      games: Math.max(0, int(player.games, matchList.length)),
      delta: Math.round(num(player.delta)),
      label: String(player.label || ''),
      form: String(player.form || ''),
    },
    clearedLevels,
    matches: matchList.length,
    serious: seriousList.length,
    quick: quickList.length,
    totalSeconds,
    levelBuckets,
    votes,
    achievements,
    cosmetics: { owned, equipped, unlockedAt },
    matchList,
  };
}

function levelTableLines(buckets) {
  const lines = [];
  lines.push('| 阶 | 局数 | 胜 | 负 | 和 | 平均手数 | 平均用时 |');
  lines.push('| --- | --- | --- | --- | --- | --- | --- |');
  for (let id = 1; id <= 10; id += 1) {
    const b = buckets[id] || emptyBucket();
    if (!b.games) {
      lines.push('| L' + id + ' | 0 | — | — | — | — | — |');
    } else {
      lines.push('| L' + id + ' | ' + b.games + ' | ' + b.wins + ' | ' + b.losses + ' | ' + b.draws + ' | ' + b.avgPlies + ' | ' + fmtDuration(b.avgSeconds) + ' |');
    }
  }
  return lines;
}

function cosmeticsLines(cosmetics) {
  const lines = [];
  if (!cosmetics.owned.length) {
    lines.push('外观（0）：暂无');
    return lines;
  }
  const pieces = cosmetics.owned.map((id) => {
    const at = cosmetics.unlockedAt[id];
    return id + '（' + (at ? fmtTime(at) : '初始') + '）';
  });
  lines.push('外观（已解锁 ' + cosmetics.owned.length + '）：' + pieces.join('、'));
  const eq = cosmetics.equipped;
  const equippedParts = [];
  if (eq.board) equippedParts.push('棋盘 ' + eq.board);
  if (eq.pieces) equippedParts.push('棋子 ' + eq.pieces);
  if (eq.frame) equippedParts.push('头像框 ' + eq.frame);
  lines.push('已装备：' + (equippedParts.join(' · ') || '—'));
  return lines;
}

function achievementsLines(achievements) {
  if (!achievements.length) return ['成就（0）：暂无'];
  return ['成就（' + achievements.length + '）：' + achievements.map((a) => a.name + '（' + fmtTime(a.at) + '）').join('、')];
}

function matchLine(m, index) {
  return '  #' + (index + 1) + ' L' + m.level + ' ' + RESULT_TEXT[m.result]
    + ' · ' + m.reasonText
    + ' · ' + m.plies + ' 手'
    + ' · ' + fmtDuration(m.seconds)
    + ' · 悔棋 ' + m.undo
    + ' · 提示 ' + m.hints
    + ' · 难度票 ' + m.vote
    + ' · 棋力 ' + (m.ratingDelta >= 0 ? '+' : '') + m.ratingDelta
    + ' · 棋谱 ' + (m.moveCount ? m.moveCount + ' 手' : '—');
}

function renderSnapshotText(entry, summary, index, total, args) {
  const lines = [];
  lines.push('');
  lines.push('—— 快照 ' + (index + 1) + '/' + total + ' · 收到于 ' + fmtTime(entry.receivedAt) + ' ——');
  lines.push('导出时间：' + fmtTime(summary.exportedAt));
  lines.push('称号：' + (summary.title || '—'));
  lines.push('棋力：' + summary.player.rating + ' ± ' + summary.player.rd
    + ' · ' + (summary.player.label || '—')
    + ' · 近况：' + (summary.player.form || '—')
    + ' · 累计 ' + summary.player.games + ' 局（本快照 ' + summary.matches + ' 局）');
  lines.push('分阶（局数/胜/负/和/平均手数/平均用时）：');
  lines.push(...levelTableLines(summary.levelBuckets));
  lines.push('');
  lines.push('认真局（每手 ≥' + args.minSerious + ' 秒）：' + summary.serious + ' 局 · 快速局：' + summary.quick + ' 局');
  lines.push('难度票：太难 ' + summary.votes.tooHard + ' · 刚好 ' + summary.votes.justRight + ' · 太简单 ' + summary.votes.tooEasy);
  lines.push(...achievementsLines(summary.achievements));
  lines.push(...cosmeticsLines(summary.cosmetics));
  lines.push('棋士画像（通关解锁）：' + (summary.clearedLevels.length ? '第 ' + summary.clearedLevels.join('、') + ' 阶' : '无'));
  lines.push('');
  lines.push('逐局（' + summary.matches + ' 局）：');
  if (!summary.matchList.length) lines.push('  暂无对局');
  summary.matchList.forEach((m, i) => {
    lines.push(matchLine(m, i));
    if (args.moves && m.moves.length) {
      for (const chunk of chunkMoves(m.moves, 8)) lines.push('      棋谱：' + chunk.join(' '));
    }
  });
  return lines;
}

function renderText(report, entries, summaries, args) {
  const latestEntry = entries[entries.length - 1];
  const latestSummary = summaries[summaries.length - 1];
  const lines = [];
  lines.push('=== 玩家上传快照（' + report.snapshots + ' 份）===');
  lines.push('数据文件: ' + args.file);
  lines.push('最近上传: ' + fmtTime(latestEntry.receivedAt) + '（导出 ' + fmtTime(latestSummary.exportedAt) + '）');
  if (report.skipped) lines.push('已跳过无法解析的行: ' + report.skipped);
  summaries.forEach((summary, i) => lines.push(...renderSnapshotText(entries[i], summary, i, summaries.length, args)));
  const anyMoves = summaries.some((s) => s.matchList.some((m) => m.moves.length));
  if (args.moves && !anyMoves) {
    lines.push('');
    lines.push('提示：--moves 已开启，但这份数据没有逐手棋谱（moves 自 v1.5-A 起随导出/上传提供）。');
  }
  return lines.join('\n');
}

function renderMarkdown(report, entries, summaries, args) {
  const lines = [];
  lines.push('# 玩家上传对局数据（局域网快照汇总）');
  lines.push('');
  lines.push('> 数据文件：`' + args.file + '` · 共 ' + report.snapshots + ' 份快照 · 认真局口径：每手平均 ≥ ' + args.minSerious + ' 秒');
  lines.push('> 生成：`node tools/feedback-report.mjs`（只读本地 JSONL，不联网）；字段与「棋缘 → 导出对局数据」一致。');
  summaries.forEach((summary, i) => {
    const entry = entries[i];
    lines.push('');
    lines.push('## 快照 ' + (i + 1) + ' · ' + (summary.title || '未命名') + ' · 收到于 ' + fmtTime(entry.receivedAt));
    lines.push('');
    lines.push('- 导出时间：' + fmtTime(summary.exportedAt));
    lines.push('- 棋力：' + summary.player.rating + ' ± ' + summary.player.rd + '（' + (summary.player.label || '—') + '）· 近况 ' + (summary.player.form || '—') + ' · 累计 ' + summary.player.games + ' 局');
    lines.push('- 本快照对局 ' + summary.matches + ' 局：认真局 ' + summary.serious + ' · 快速局 ' + summary.quick + ' · 总用时 ' + fmtDuration(summary.totalSeconds));
    lines.push('- 难度票：太难 ' + summary.votes.tooHard + ' / 刚好 ' + summary.votes.justRight + ' / 太简单 ' + summary.votes.tooEasy);
    lines.push('- 棋士画像（通关解锁）：' + (summary.clearedLevels.length ? '第 ' + summary.clearedLevels.join('、') + ' 阶' : '无'));
    lines.push('');
    lines.push('### 分阶（含快速局）');
    lines.push('');
    lines.push(...levelTableLines(summary.levelBuckets));
    lines.push('');
    lines.push('### 成就 / 外观');
    lines.push('');
    lines.push(...achievementsLines(summary.achievements).map((line) => '- ' + line));
    lines.push(...cosmeticsLines(summary.cosmetics).map((line) => '- ' + line));
    lines.push('');
    lines.push('### 逐局');
    lines.push('');
    if (!summary.matchList.length) lines.push('暂无对局。');
    summary.matchList.forEach((m, index) => {
      lines.push('- #' + (index + 1) + ' L' + m.level + ' ' + RESULT_TEXT[m.result] + ' · ' + m.reasonText
        + ' · ' + m.plies + ' 手 · ' + fmtDuration(m.seconds)
        + ' · 悔棋 ' + m.undo + ' · 提示 ' + m.hints + ' · 难度票 ' + m.vote
        + ' · 棋力 ' + (m.ratingDelta >= 0 ? '+' : '') + m.ratingDelta
        + ' · 棋谱 ' + (m.moveCount ? m.moveCount + ' 手' : '—'));
      if (args.moves && m.moves.length) {
        for (const chunk of chunkMoves(m.moves, 8)) lines.push('  - 棋谱：' + chunk.join(' '));
      }
    });
  });
  return lines.join('\n');
}

function latestJson(entries, summaries) {
  if (!summaries.length) return null;
  const summary = summaries[summaries.length - 1];
  const entry = entries[entries.length - 1];
  return {
    receivedAt: entry.receivedAt,
    exportedAt: summary.exportedAt,
    matches: summary.matches,
    player: summary.player,
    levelBuckets: summary.levelBuckets,
    votes: summary.votes,
    serious: summary.serious,
  };
}

function snapshotJson(entry, summary) {
  return {
    receivedAt: entry.receivedAt,
    exportedAt: summary.exportedAt,
    title: summary.title,
    player: summary.player,
    clearedLevels: summary.clearedLevels,
    matches: summary.matches,
    serious: summary.serious,
    quick: summary.quick,
    totalSeconds: summary.totalSeconds,
    levelBuckets: summary.levelBuckets,
    votes: summary.votes,
    achievements: summary.achievements,
    cosmetics: summary.cosmetics,
    matchList: summary.matchList,
  };
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log('用法: node tools/feedback-report.mjs [--file data/feedback.jsonl] [--out docs/FEEDBACK-latest.md] [--json] [--moves] [--min-serious 3]');
    return;
  }
  const loaded = loadSnapshots(args.file);
  const entries = loaded.snapshots;
  const summaries = entries.map((entry) => summarizePayload(entry.payload, args.minSerious));
  const report = { tool: 'feedback-report', file: args.file, snapshots: entries.length, skipped: loaded.skipped, minSerious: args.minSerious };

  if (!entries.length) {
    if (args.json) {
      console.log(JSON.stringify({ ...report, latest: null, perSnapshot: [] }, null, 1));
    } else {
      console.log('暂无上传快照（' + args.file + '）。玩家在局域网版点「上传对局数据」后这里会出现。');
      if (loaded.skipped) console.log('已跳过无法解析的行: ' + loaded.skipped);
    }
    return;
  }

  if (args.json) {
    const payload = {
      ...report,
      latest: latestJson(entries, summaries),
      perSnapshot: entries.map((entry, i) => snapshotJson(entry, summaries[i])),
    };
    console.log(JSON.stringify(payload, null, 1));
  } else {
    console.log(renderText(report, entries, summaries, args));
  }

  if (args.out) {
    mkdirSync(dirname(args.out), { recursive: true });
    writeFileSync(args.out, renderMarkdown(report, entries, summaries, args) + '\n', 'utf8');
    if (args.json) console.error('报告已写入 ' + args.out);
    else console.log('报告已写入 ' + args.out);
  }
}

main();
