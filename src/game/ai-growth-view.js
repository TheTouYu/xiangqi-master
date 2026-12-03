// src/game/ai-growth-view.js — v1.3 棋士成长可视化纯函数 view-model（契约 §13）。
//
// 职责：把「本阶配置 + 今日手风 + 复盘记忆 + 战绩」合成 UI 可直接渲染的成长视图，
// 让玩家在选关/选择对手时一眼看到 AI 当前的成长状态（评级/成长偏移/复盘次数/杀型/换谱/手风/阶段进度）。
//
// 红线（与 persona/growth 一致）：
//   - 纯函数：不读 DOM/存档、不用 Math.random、不抛异常；输入缺失或脏数据一律降级。
//   - 只展示：不参与棋局判定、不改变 AI 参数、不泄露搜索细节（只展示玩家已能感知的成长）。
//   - 硬边界：rating.current 永远落在本阶 [band[0], ceiling] 内且严格小于下一阶 band 下界。
import { LEVELS, getLevel } from '../ai/levels.js';
import { buildProfile } from '../ai/persona.js';
import { normalizeMemory } from '../ai/growth.js';

const STAGES = {};
STAGES.off = { key: 'off', label: '成长已关闭', nextLabel: '可在「棋缘 → 设置」重新开启', progress: 0, capped: false };
STAGES.rookie = { key: 'rookie', label: '新手期', nextLabel: '本阶棋士只凭直觉落子，不施压', progress: 0, capped: false };
STAGES.meet = { key: 'meet', label: '初遇', nextLabel: '赢下一局，他就会开始复盘你的棋路', progress: 0, capped: false };

function finiteOrNull(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}
function clampInt(v, lo, hi, fallback) {
  const n = Math.floor(Number(v));
  if (!Number.isFinite(n)) return fallback;
  return n < lo ? lo : (n > hi ? hi : n);
}
function round2(v) { return Math.round(v * 100) / 100; }
function pickTone(ok) { return ok ? 'good' : 'dim'; }

function resolveLevel(levelId) {
  const id = clampInt(levelId, 1, 10, 1);
  return getLevel(id) || LEVELS[0];
}

/**
 * 成长阶段（纯函数，可单独用于门禁/测试）。
 * @returns {{key:string,label:string,nextLabel:string,progress:number,capped:boolean}}
 */
export function growthStage(level, input) {
  const lvl = level && level.learn !== undefined ? level : resolveLevel(level);
  const learnable = !!(lvl && lvl.learn);
  const opts = input || {};
  const enabled = opts.learningEnabled !== false && learnable;
  if (!learnable) return { ...STAGES.rookie };
  if (!enabled) return { ...STAGES.off };
  const reviews = Math.max(0, Math.floor(Number(opts.reviews) || 0));
  if (reviews <= 0) return { ...STAGES.meet };
  const cap = Math.max(0, Number(lvl.learn.cap) || 0);
  const offset = Math.max(0, Math.min(cap, Math.round(Number(opts.ratingOffset) || 0)));
  const p = cap > 0 ? offset / cap : 0;
  let key;
  if (p >= 1) key = 'peak';
  else if (p >= 0.7) key = 'sharp';
  else if (p >= 0.35) key = 'grow';
  else key = 'observe';
  let label;
  let nextLabel;
  if (key === 'peak') {
    label = '本阶巅峰';
    nextLabel = '成长已封顶：绝不超过下一阶下界';
  } else if (key === 'sharp') {
    label = '锋芒渐露';
    nextLabel = '继续复盘，将抵达本阶巅峰';
  } else if (key === 'grow') {
    label = '渐入佳境';
    nextLabel = '继续复盘，他还在变强';
  } else {
    label = '揣摩中';
    nextLabel = '已开始复盘你的赢法';
  }
  return { key, label, nextLabel, progress: round2(Math.max(0, Math.min(1, p))), capped: key === 'peak' };
}

function formTone(key) {
  if (key === 'good') return 'good';
  if (key === 'low') return 'warn';
  return 'normal';
}

function moodQuoteText(mood) {
  const label = mood && mood.label ? String(mood.label) : '寻常状态';
  const quote = mood && mood.quote ? String(mood.quote) : '';
  if (!quote) return label;
  // 手风标语本身已含状态（如「今日略有滞涩，且慢落子。」），避免重复展示 label。
  return quote.includes(label) ? quote : label + ' · ' + quote;
}

function motifLabel(motif) {
  return motif && typeof motif.label === 'string' && motif.label ? motif.label : '';
}

/**
 * 构造单个棋士的成长视图（契约 §13.1）。
 * @param {{levelId?:number, day?:any, deviceId?:string, memory?:any, learningEnabled?:boolean,
 *          record?:{wins?:number,losses?:number,cleared?:boolean,bestMoves?:number|null}}} [input]
 */
export function buildGrowthView(input) {
  const opts = input && typeof input === 'object' ? input : {};
  const level = resolveLevel(opts.levelId);
  const day = opts.day === undefined ? 0 : opts.day;
  const deviceId = opts.deviceId === undefined ? 'local' : opts.deviceId;
  const learningEnabled = opts.learningEnabled !== false;
  const memory = opts.memory && typeof opts.memory === 'object' ? opts.memory : null;

  let profile = null;
  try {
    profile = buildProfile(level, { day, deviceId, memory, learningEnabled });
  } catch (err) {
    profile = null;
  }
  // 极端降级：persona 异常时按本阶基线展示（不影响棋局）。
  if (!profile) {
    profile = {
      levelId: level.id, levelName: level.name, master: level.master, style: level.style,
      styleLabel: level.styleLabel, motto: level.motto, disclosure: level.disclosure,
      rating: level.rating, band: level.band.slice(), mood: { key: 'normal', label: '寻常状态', qi: 50, quote: '寻常状态，稳字当头。' },
      growth: { reviews: 0, ratingOffset: 0, hasLine: false, motif: null, label: '尚未复盘', learned: false },
      params: {}, guard: { ratingMin: level.band[0], ratingMax: level.band[1], nextBandMin: null },
      avoidBook: false, badMoves: [], motifKey: null,
    };
  }

  const mem = normalizeMemory(memory);
  const learn = level.learn || null;
  const learnable = !!learn;
  const enabled = learnable && learningEnabled;
  const cap = learn ? Math.max(0, Math.floor(Number(learn.cap) || 0)) : 0;
  const base = Math.round(Number(level.rating) || 0);
  const band = [Math.round(Number(profile.band && profile.band[0]) || base), Math.round(Number(profile.band && profile.band[1]) || base)];
  const ceilingRaw = finiteOrNull(profile.guard && profile.guard.ratingMax);
  const nextRaw = finiteOrNull(profile.guard && profile.guard.nextBandMin);
  const ceiling = ceilingRaw !== null ? Math.round(ceilingRaw) : (nextRaw !== null ? Math.round(nextRaw) - 1 : band[1]);
  const nextBandMin = nextRaw !== null ? Math.round(nextRaw) : null;
  const currentRaw = Math.round(Number(profile.rating) || base);
  const current = Math.max(band[0], Math.min(ceiling, currentRaw));
  const offset = enabled ? Math.max(0, Math.min(cap, Math.round(Number(profile.growth && profile.growth.ratingOffset) || 0))) : 0;
  const reviews = enabled ? Math.max(0, Math.floor(Number(profile.growth && profile.growth.reviews) || 0)) : 0;
  const stage = growthStage(level, { ratingOffset: offset, reviews, learningEnabled });
  const progress = cap > 0 ? round2(Math.max(0, Math.min(1, offset / cap))) : 0;
  const hasLine = !!(enabled && profile.growth && profile.growth.hasLine);
  const motif = enabled && profile.growth && profile.growth.motif
    ? { key: String(profile.growth.motif.key || ''), label: String(profile.growth.motif.label || profile.growth.motif.key || '') }
    : null;
  const lines = enabled && Array.isArray(mem.lines) ? mem.lines.length : 0;
  const badMoves = enabled && Array.isArray(profile.badMoves) ? profile.badMoves.length : 0;
  const mood = profile.mood && typeof profile.mood === 'object'
    ? profile.mood
    : { key: 'normal', label: '寻常状态', qi: 50, quote: '寻常状态，稳字当头。' };

  const record = opts.record && typeof opts.record === 'object' ? opts.record : {};
  const wins = Math.max(0, Math.floor(Number(record.wins) || 0));
  const losses = Math.max(0, Math.floor(Number(record.losses) || 0));
  const cleared = !!record.cleared;
  const bestRaw = Number(record.bestMoves);
  const bestMoves = Number.isFinite(bestRaw) && bestRaw > 0 ? Math.floor(bestRaw) : null;

  let growthLabel;
  if (!learnable) growthLabel = '新手期 · 不施压';
  else if (!enabled) growthLabel = '成长已关闭' + (mem.reviews > 0 ? '（保留 ' + mem.reviews + ' 次记忆）' : '');
  else if (reviews > 0) growthLabel = '已复盘 ' + reviews + ' 次' + (motif ? ' · 防' + motif.label : '');
  else growthLabel = '尚未复盘';

  let bookLabel;
  if (!learnable) bookLabel = '新手期不换谱';
  else if (!enabled) bookLabel = '换谱随成长关闭';
  else if (hasLine) bookLabel = '会换谱（已记 ' + lines + ' 条赢法开局）';
  else bookLabel = '尚未换谱';

  const pct = band[1] > band[0] ? round2(Math.max(0, Math.min(1, (current - band[0]) / (band[1] - band[0])))) : 0;

  // 行内紧凑标签（≤5，按优先级；UI 每行最多取前 4 条）
  const chips = [];
  chips.push({ key: 'rating', text: '评级 ' + current, tone: 'normal' });
  if (!learnable) chips.push({ key: 'stage', text: '新手期 · 不施压', tone: 'dim' });
  else if (!enabled) chips.push({ key: 'stage', text: '成长关闭', tone: 'dim' });
  else if (offset > 0) chips.push({ key: 'growth', text: '成长 +' + offset, tone: 'good' });
  else chips.push({ key: 'growth', text: '待复盘', tone: 'dim' });
  if (enabled && motif) chips.push({ key: 'motif', text: '学会防' + motif.label, tone: 'good' });
  else if (hasLine) chips.push({ key: 'book', text: '会换谱', tone: 'good' });
  if (reviews > 0) chips.push({ key: 'review', text: '复盘 ' + reviews + ' 次', tone: 'normal' });
  chips.push({ key: 'form', text: '今日「' + (mood.label || '寻常状态') + '」', tone: formTone(mood.key) });

  const recordText = cleared
    ? '已通关' + (bestMoves ? ' · 最佳 ' + bestMoves + ' 手' : '')
    : (wins + losses > 0 ? wins + ' 胜 ' + losses + ' 负' : '尚未交手');

  const detailRows = [
    { label: '当前评级', value: current + '（基准 ' + base + (offset > 0 ? ' · 成长 +' + offset : '') + '）', tone: offset > 0 ? 'good' : 'normal' },
    { label: '成长阶段', value: stage.label + ' · 进度 ' + Math.round(progress * 100) + '%', tone: stage.key === 'peak' ? 'good' : 'normal' },
    { label: '复盘次数', value: reviews + ' 次' + (learnable ? '' : '（本阶不施压）'), tone: 'normal' },
    { label: '学会的杀型', value: motif ? '防「' + motif.label + '」' : (learnable ? '尚未学到' : '本阶不学习'), tone: motif ? 'good' : 'dim' },
    { label: '开局换谱', value: bookLabel, tone: hasLine ? 'good' : 'dim' },
    { label: '今日手风', value: moodQuoteText(mood), tone: formTone(mood.key) },
    { label: '成长边界', value: '封顶 ' + ceiling + (nextBandMin ? ' · 低于下一阶 ' + nextBandMin : ' · 十阶之巅'), tone: 'normal' },
    { label: '交手战绩', value: recordText, tone: 'normal' },
  ];

  let hint;
  if (!learnable) hint = '新手期棋士只凭直觉落子，不会复盘你的棋路；这是让你安心练手的阶段。';
  else if (!enabled) hint = 'AI 复盘成长已关闭：棋士不会学习，也不会施压；可随时在「棋缘 → 设置」重新开启。';
  else if (reviews <= 0) hint = '赢下本阶一局后，这位棋士会开始复盘你的赢法——但永远不会超过本阶评分带。';
  else hint = '棋士会复盘你的赢法并有限成长，所有变化都被锁在本阶评分带内，绝不越过下一阶下界；只影响他的应对，不改变棋局规则。';

  return {
    levelId: level.id,
    levelName: level.name,
    master: profile.master || level.master,
    style: profile.style || level.style,
    styleLabel: profile.styleLabel || level.styleLabel,
    motto: profile.motto || level.motto,
    disclosure: profile.disclosure || level.disclosure,
    learnable,
    enabled,
    rating: {
      base,
      current,
      offset,
      cap,
      band,
      ceiling,
      nextBandMin,
      pct,
    },
    growth: {
      reviews,
      memoryReviews: Math.max(0, Math.floor(Number(mem.reviews) || 0)),
      ratingOffset: offset,
      cap,
      progress,
      hasLine,
      lines,
      badMoves,
      motif,
      bookLabel,
      label: growthLabel,
      stage,
    },
    form: {
      key: mood.key || 'normal',
      label: mood.label || '寻常状态',
      quote: mood.quote || '',
      qi: Number.isFinite(Number(mood.qi)) ? Math.round(Number(mood.qi)) : 50,
    },
    record: { wins, losses, cleared, bestMoves },
    chips,
    detailRows,
    hint,
  };
}

/**
 * 成长总览（选关页顶部横幅）：把多个 GrowthView 聚合成一句话叙事（契约 §13.1）。
 * @param {Array} views buildGrowthView 结果数组（可含 null）
 * @returns {{masters:number,reviewedMasters:number,totalReviews:number,
 *            motifs:{key:string,label:string,levelId:number}[],headline:string,subline:string}}
 */
export function summarizeGrowth(views) {
  const list = Array.isArray(views) ? views.filter((v) => v && typeof v === 'object') : [];
  let masters = 0;
  let reviewedMasters = 0;
  let totalReviews = 0;
  const motifs = [];
  const seen = new Set();
  for (const view of list) {
    if (!view.learnable) continue;
    masters += 1;
    const reviews = Math.max(0, Math.floor(Number(view.growth && view.growth.reviews) || 0));
    totalReviews += reviews;
    if (reviews > 0) reviewedMasters += 1;
    const motif = view.growth && view.growth.motif;
    if (motif && motif.key && !seen.has(motif.key)) {
      seen.add(motif.key);
      motifs.push({ key: String(motif.key), label: String(motif.label || motif.key), levelId: view.levelId });
    }
  }
  let headline;
  let subline;
  if (totalReviews <= 0) {
    headline = '十阶棋士尚未复盘';
    subline = '赢下一局，他们就会开始学你的棋路（永远不超过本阶水平）';
  } else {
    headline = '棋士已复盘 ' + totalReviews + ' 次 · 学会 ' + motifs.length + ' 种杀型';
    subline = reviewedMasters + ' / ' + masters + ' 位棋士正在成长 · 全部锁在本阶评分带内';
  }
  return { masters, reviewedMasters, totalReviews, motifs, headline, subline };
}

export default { buildGrowthView, growthStage, summarizeGrowth };