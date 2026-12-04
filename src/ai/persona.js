// src/ai/persona.js — AI 棋士「每日手风 + 硬评分带 + 成长画像」纯函数层（契约 v1.1）。
//
// 设计约束（产品红线）：
//   - 纯函数：不访问 window/document/localStorage，不用 Math.random；同 day+deviceId+level 结果稳定，跨天变化。
//   - 手风只是「像人」的状态波动：timeMs ×0.85~1.15、blunder ×0.7~1.3、noise ×0.75~1.25，
//     且折算出的有效棋力永远夹在本阶 band 内、绝不越过下一阶 band 下界（clampRating / strengthIndex）。
//   - 成长只在本阶 band 内生效：ratingOffset ∈ [0, learn.cap]；learningEnabled=false 时成长归零（手风仍生效）。
//   - L1-L3 的 learn=null：新手期不施压，永远按当前实力走。
//   - v1.7-C（契约 §19.2）段位细分：options.segment ∈ 1|2|3（I/II/III，缺省 1，非法值归一化）。
//     段位在本阶硬评分带内提供 +0/+20/+40 评级偏移，并按 [0.92,1.0,1.08] / [1.15,1.0,0.85] / [1.1,1.0,0.9]
//     微调 timeMs / blunder / noise（depth 不变）；L1-L3 也支持段位偏移，但不改变新手 band 下限。
//     ratingOffset（成长+段位）只用于展示与强度索引，最终 rating 仍由 clampRating 夹进 band 与下一阶下界。
//
// 典型调用（app / play / ai-controller）：
//   const day = '2026-12-03';                       // 由 app 每天生成，建议 YYYY-MM-DD
//   const profile = buildProfile(getLevel(7), { day, deviceId: 'local', memory: saved });
//   const persona = { ...profile.params, seed: daySeed(day, 'local'),
//                     avoidBook: profile.avoidBook, badMoves: profile.badMoves, motifKey: profile.motifKey };
//   ai.think(pos, 7, { keys, persona });
import {
  LEVELS,
  SEGMENT_RATING_OFFSET, SEGMENT_TIME_MULT, SEGMENT_BLUNDER_MULT, SEGMENT_NOISE_MULT, SEGMENT_TIME_MS_MAX,
} from './levels.js';
import { buildBadMoves } from './growth.js';

const MOOD_DEFS = {
  good: {
    label: '手风正顺',
    quote: '今日手风正顺，落子如有神。',
    qiBase: 68, qiSpan: 24,
    time: [1.05, 0.10],   // 1.05 ~ 1.15
    blunder: [0.70, 0.15], // 0.70 ~ 0.85
    noise: [0.75, 0.15],  // 0.75 ~ 0.90
  },
  normal: {
    label: '寻常状态',
    quote: '寻常状态，稳字当头。',
    qiBase: 42, qiSpan: 26,
    time: [0.97, 0.06],   // 0.97 ~ 1.03
    blunder: [0.95, 0.10], // 0.95 ~ 1.05
    noise: [0.95, 0.10],  // 0.95 ~ 1.05
  },
  low: {
    label: '略有滞涩',
    quote: '今日略有滞涩，且慢落子。',
    qiBase: 16, qiSpan: 24,
    time: [0.85, 0.10],   // 0.85 ~ 0.95
    blunder: [1.15, 0.15], // 1.15 ~ 1.30
    noise: [1.10, 0.15],  // 1.10 ~ 1.25
  },
};

/* ------------------------------------------------------------------ */
/* 确定性哈希 / 日期规整                                               */
/* ------------------------------------------------------------------ */

function mix32(h) {
  let x = h >>> 0;
  x ^= x >>> 16;
  x = Math.imul(x, 0x85ebca6b) >>> 0;
  x ^= x >>> 13;
  x = Math.imul(x, 0xc2b2ae35) >>> 0;
  x ^= x >>> 16;
  return x >>> 0;
}
function hashString(str, seed) {
  let h = (seed === undefined ? 0x811c9dc5 : seed) >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}
function normalizeDay(day) {
  if (day === null || day === undefined) return '0';
  if (typeof day === 'number' && Number.isFinite(day)) return String(Math.floor(day));
  if (day instanceof Date && !Number.isNaN(day.getTime())) {
    try { return day.toISOString().slice(0, 10); } catch (err) { return '0'; }
  }
  const s = String(day).trim();
  return s || '0';
}
function round3(v) {
  return Math.round(v * 1000) / 1000;
}
function clampNum(v, lo, hi) {
  if (!Number.isFinite(v)) return lo;
  return v < lo ? lo : (v > hi ? hi : v);
}
/** v1.7-C：段位归一化 → 1|2|3；缺省/非法（NaN、非数）归一为 1，越界向下取整后夹到 [1,3]。 */
function normalizeSegment(segment) {
  if (segment === null || segment === undefined) return 1;
  const n = Number(segment);
  if (!Number.isFinite(n)) return 1;
  const v = Math.floor(n);
  if (v < 1) return 1;
  if (v > 3) return 3;
  return v;
}

/** v1.7-C：段位参数微调（在本阶手风参数之后叠加；depth 不变；timeMs 受 3400ms 硬上限保护）。 */
function segmentParams(params, segment) {
  const i = segment - 1;
  return {
    timeMs: Math.max(4, Math.min(SEGMENT_TIME_MS_MAX, Math.round(params.timeMs * SEGMENT_TIME_MULT[i]))),
    depth: params.depth,
    blunder: round3(Math.max(0, params.blunder * SEGMENT_BLUNDER_MULT[i])),
    noise: round3(Math.max(0, params.noise * SEGMENT_NOISE_MULT[i])),
  };
}

function resolveLevel(level) {
  if (level && typeof level === 'object' && Array.isArray(level.band) && level.band.length === 2) return level;
  const n = Number(level);
  for (let i = 0; i < LEVELS.length; i++) if (LEVELS[i].id === n) return LEVELS[i];
  return LEVELS[0];
}
function nextLevelOf(level) {
  const id = Number(level && level.id);
  for (let i = 0; i < LEVELS.length; i++) if (LEVELS[i].id === id) return LEVELS[i + 1] || null;
  return null;
}
function bandOf(level) {
  const lvl = resolveLevel(level);
  const band = lvl.band;
  if (Array.isArray(band) && band.length === 2 && Number.isFinite(Number(band[0])) && Number.isFinite(Number(band[1]))) {
    return [Math.round(Number(band[0])), Math.round(Number(band[1]))];
  }
  const r = Math.round(Number(lvl.rating) || 1000);
  return [r, r];
}
/** 本阶允许的最强 rating：band 上限与本阶 band 内、且严格小于下一阶 band 下界 */
function ratingCeiling(level) {
  const lvl = resolveLevel(level);
  const band = bandOf(lvl);
  const next = nextLevelOf(lvl);
  const nextMin = next ? bandOf(next)[0] : Infinity;
  return Math.min(band[1], nextMin - 1);
}

/* ------------------------------------------------------------------ */
/* 每日种子 / 手风                                                     */
/* ------------------------------------------------------------------ */

/**
 * 每日种子：同 (day, deviceId) 稳定；day 接受 'YYYY-MM-DD' / 数字 / Date。
 * @returns {number} uint32
 */
export function daySeed(day, deviceId) {
  const d = normalizeDay(day);
  const dev = deviceId === null || deviceId === undefined ? 'local' : String(deviceId);
  return mix32(hashString(d + '|' + dev, 0x9e3779b9));
}

/**
 * 今日手风：约 20% 手顺 / 60% 寻常 / 20% 滞涩；同 day+deviceId+level 稳定，跨天变化。
 * @param {any} level levels.js 的等级对象（也接受 1..10 的 id）
 * @param {{day?: any, deviceId?: string}} [options]
 * @returns {{key:'good'|'normal'|'low', label:string, qi:number, quote:string,
 *            factors:{time:number, blunder:number, noise:number}}}
 */
export function getDailyMood(level, options) {
  const lvl = resolveLevel(level);
  const opts = options || {};
  const day = opts.day !== undefined ? opts.day : 0;
  const deviceId = opts.deviceId !== undefined ? opts.deviceId : 'local';
  const ds = daySeed(day, deviceId);
  const lv = (Number(lvl.id) || 1) >>> 0;
  const h = mix32((ds ^ Math.imul(lv, 2654435761)) >>> 0);
  const bucket = h % 100000;
  const key = bucket < 20000 ? 'good' : (bucket < 80000 ? 'normal' : 'low');
  const def = MOOD_DEFS[key];
  const fh = mix32((h ^ 0x9e3779b9) >>> 0);
  const uTime = (fh % 1000) / 1000;
  const uBlunder = (mix32((fh ^ 0x85ebca6b) >>> 0) % 1000) / 1000;
  const uNoise = (mix32((fh ^ 0xc2b2ae35) >>> 0) % 1000) / 1000;
  const qh = mix32((h ^ 0x27d4eb2f) >>> 0);
  const qi = def.qiBase + (qh % (def.qiSpan + 1));
  return {
    key,
    label: def.label,
    qi,
    quote: def.quote,
    factors: {
      time: clampNum(round3(def.time[0] + def.time[1] * uTime), 0.85, 1.15),
      blunder: clampNum(round3(def.blunder[0] + def.blunder[1] * uBlunder), 0.7, 1.3),
      noise: clampNum(round3(def.noise[0] + def.noise[1] * uNoise), 0.75, 1.25),
    },
  };
}

/* ------------------------------------------------------------------ */
/* 硬评分带 / 强度指数                                                 */
/* ------------------------------------------------------------------ */

/**
 * 把任意 rating 夹进本阶 band，并保证严格小于下一阶 band 下界。
 * @returns {{rating:number, capped:boolean}}
 */
export function clampRating(level, rating) {
  const lvl = resolveLevel(level);
  const band = bandOf(lvl);
  const max = ratingCeiling(lvl);
  const min = band[0];
  const raw = Number(rating);
  const value = Number.isFinite(raw) ? Math.round(raw) : Math.round(Number(lvl.rating) || min);
  const clamped = Math.max(min, Math.min(max, value));
  return { rating: clamped, capped: clamped !== value };
}

/**
 * 强度指数（越大越强）：用于校准/门禁断言，不是玩家可见分数。
 * params 可含 {timeMs, depth, blunder, noise, ratingOffset, segment}，缺省用本阶基线；
 * ratingOffset 为成长偏移（夹在 [0, learn.cap]），segment ∈ 1|2|3 另加段位偏移
 * （L1-L3 learn=null 也生效，不受成长 cap 限制）；结果被夹在本阶 band 内，
 * 因此「第 N 阶任何状态 < 第 N+1 阶下界」恒成立（含 I/II/III 段）。
 */
export function strengthIndex(level, params) {
  const lvl = resolveLevel(level);
  const p = params || {};
  const band = bandOf(lvl);
  const max = ratingCeiling(lvl);
  const learn = lvl.learn;
  const cap = learn && Number.isFinite(Number(learn.cap)) ? Math.max(0, Number(learn.cap)) : 0;
  const offsetRaw = Number(p.ratingOffset);
  const offset = Number.isFinite(offsetRaw) ? clampNum(offsetRaw, 0, cap) : 0;
  const segment = normalizeSegment(p.segment);
  const segmentOffset = SEGMENT_RATING_OFFSET[segment - 1];
  let value = (Number(lvl.rating) || band[0]) + offset + segmentOffset;
  const baseTime = Math.max(4, Number(lvl.timeMs) || 4);
  const timeMs = Number.isFinite(Number(p.timeMs)) ? Number(p.timeMs) : baseTime;
  value += 12 * clampNum(Math.log2(Math.max(4, timeMs) / baseTime), -0.6, 0.6);
  const baseDepth = Math.max(1, Number(lvl.depth) || 1);
  const depth = Number.isFinite(Number(p.depth)) ? Number(p.depth) : baseDepth;
  value += 8 * clampNum(depth - baseDepth, -3, 3);
  const baseBlunder = Math.max(0, Number(lvl.blunder) || 0);
  const blunder = Number.isFinite(Number(p.blunder)) ? Number(p.blunder) : baseBlunder;
  value += clampNum(150 * (baseBlunder - blunder), -14, 14);
  const baseNoise = Math.max(0, Number(lvl.noise) || 0);
  const noise = Number.isFinite(Number(p.noise)) ? Number(p.noise) : baseNoise;
  value += clampNum(0.04 * (baseNoise - noise), -8, 8);
  return Math.round(clampNum(value, band[0], max) * 100) / 100;
}

/* ------------------------------------------------------------------ */
/* 成长画像                                                            */
/* ------------------------------------------------------------------ */

function zeroGrowth(level, learningEnabled) {
  let label;
  if (!level || !level.learn) label = '新手期 · 暂不施压';
  else if (!learningEnabled) label = '成长已关闭';
  else label = '尚未复盘';
  return { reviews: 0, ratingOffset: 0, hasLine: false, motif: null, label, learned: false };
}
function growthOf(level, memory, learningEnabled) {
  if (!level || !level.learn) return zeroGrowth(level, learningEnabled);
  if (!learningEnabled) return zeroGrowth(level, learningEnabled);
  const mem = memory && typeof memory === 'object' ? memory : {};
  const learn = level.learn;
  const cap = Math.max(0, Number(learn.cap) || 0);
  const rate = clampNum(Number(learn.rate), 0, 0.95);
  const reviews = Math.max(0, Math.floor(Number(mem.reviews) || 0));
  const raw = cap * (1 - Math.pow(1 - rate, reviews));
  const ratingOffset = Math.max(0, Math.min(cap, Math.round(raw)));
  const lines = Array.isArray(mem.lines) ? mem.lines : [];
  const hasLine = lines.length > 0;
  const motif = mem.motif && typeof mem.motif === 'object' && typeof mem.motif.key === 'string' && mem.motif.key
    ? { key: mem.motif.key, label: typeof mem.motif.label === 'string' && mem.motif.label ? mem.motif.label : mem.motif.key }
    : null;
  const learned = hasLine || reviews > 0;
  let label;
  if (reviews > 0) label = '已复盘 ' + reviews + ' 次';
  else label = '尚未复盘';
  if (motif && learned) label += ' · 防' + motif.label;
  return { reviews, ratingOffset, hasLine, motif, label, learned };
}
function moodParams(level, mood) {
  const f = mood.factors;
  const baseTime = Math.max(4, Number(level.timeMs) || 4);
  const timeFloor = Math.max(4, Math.floor(baseTime * 0.85));
  const timeCeil = Math.max(timeFloor, Math.ceil(baseTime * 1.15));
  const timeMs = Math.max(timeFloor, Math.min(timeCeil, Math.round(baseTime * f.time)));
  const blunderFloor = Number(level.blunder) * 0.7;
  const blunderCeil = Number(level.blunder) * 1.3;
  const blunder = round3(clampNum(Number(level.blunder) * f.blunder, blunderFloor, blunderCeil));
  const noiseFloor = Number(level.noise) * 0.75;
  const noiseCeil = Number(level.noise) * 1.25;
  const noise = round3(clampNum(Number(level.noise) * f.noise, noiseFloor, noiseCeil));
  return { timeMs, depth: Number(level.depth) || 1, blunder, noise };
}

/**
 * 生成供 app / UI / worker 使用的棋士画像（纯数据，可直接 JSON 序列化）。
 * v1.7-C（契约 §19.2）：options.segment ∈ 1|2|3（I/II/III，缺省 1，非法值归一化）——
 * 段位评级偏移 +0/+20/+40 与时间/失误/噪声微调只在本阶硬评分带内生效；
 * ratingOffset = 成长偏移 + 段位偏移（未夹带前），rating 已由 clampRating 夹进 band 与下一阶下界。
 * @param {any} level levels.js 等级对象（也接受 1..10 的 id）
 * @param {{day?: any, deviceId?: string, memory?: any, learningEnabled?: boolean, segment?: 1|2|3}} [options]
 */
export function buildProfile(level, options) {
  const lvl = resolveLevel(level);
  const opts = options || {};
  const day = opts.day !== undefined ? opts.day : 0;
  const deviceId = opts.deviceId !== undefined ? opts.deviceId : 'local';
  const learningEnabled = opts.learningEnabled !== false;
  const memory = opts.memory || null;
  const segment = normalizeSegment(opts.segment);
  const mood = getDailyMood(lvl, { day, deviceId });
  const growth = growthOf(lvl, memory, learningEnabled);
  const params = segmentParams(moodParams(lvl, mood), segment);
  const band = bandOf(lvl);
  const next = nextLevelOf(lvl);
  const guardMax = ratingCeiling(lvl);
  const ratingOffset = growth.ratingOffset + SEGMENT_RATING_OFFSET[segment - 1];
  const rating = clampRating(lvl, (Number(lvl.rating) || band[0]) + ratingOffset).rating;
  const learn = !!lvl.learn;
  return {
    levelId: lvl.id,
    levelName: lvl.name,
    segment,
    ratingOffset,
    master: lvl.master,
    style: lvl.style,
    styleLabel: lvl.styleLabel,
    motto: lvl.motto,
    disclosure: lvl.disclosure,
    rating,
    band: [band[0], band[1]],
    mood: { key: mood.key, label: mood.label, qi: mood.qi, quote: mood.quote },
    growth,
    params,
    guard: {
      ratingMin: band[0],
      ratingMax: guardMax,
      nextBandMin: next ? bandOf(next)[0] : null,
    },
    avoidBook: !!(learningEnabled && learn && growth.hasLine),
    badMoves: learningEnabled && learn ? buildBadMoves(memory, lvl) : [],
    motifKey: learningEnabled && learn && growth.motif ? growth.motif.key : null,
  };
}

export default {
  daySeed,
  getDailyMood,
  clampRating,
  strengthIndex,
  buildProfile,
};
