// src/render/battle-fx.js — v1.5-B 战报大字 + 屏幕特效（契约 §16.2，冻结导出）。
// 纯渲染/纯数据状态机：不读 DOM/存储、不 import skins.js；Node 无 canvas 环境安全（draw 缺 ctx 返回 null）。
// 战报只改变展示：不影响规则、AI、可见信息量。抖动确定性（禁止 Math.random，用 state.seq + age 推导）。
import { VIEW } from '../config.js';
import { FONT, clamp, easeOutCubic, mulberry32 } from './theme.js';

/** 可装备特效皮肤 id（与 src/game/cosmetics.js 的 EFFECTS 一一对应，测试期对齐）。 */
export const BATTLE_EFFECTS = Object.freeze(['flash-cut', 'ink-splash', 'seal-burst', 'ripple']);
export const BATTLE_DEFAULT_EFFECT = 'flash-cut';
/** 单条播报时长（秒）。 */
export const BATTLE_DURATION = 1.15;
/** 大字最多 4 个字符（契约 §16.2）。 */
export const BATTLE_BIG_MAX = 4;
/** 同 kind 在该窗口内再次 push 则重置当前条（不叠加）。 */
export const BATTLE_RESET_WINDOW = 0.35;
/** 队列上限（不含正在播报的一条）。 */
export const BATTLE_QUEUE_MAX = 2;

/** 大字中心 / 字号（360×640 逻辑画布；不压 HUD：HUD 底 y≤90）。 */
const BIG_CX = 180;
const BIG_CY = 232;
const SMALL_Y = 262;

const TONES = {
  gold: { fill: '#fff0c2', fill2: '#e8ae3e', glow: 'rgba(255,214,130,0.95)', edge: 'rgba(38,20,8,0.98)' },
  red: { fill: '#ffd9c4', fill2: '#d4543a', glow: 'rgba(255,140,100,0.9)', edge: 'rgba(44,10,6,0.98)' },
  ice: { fill: '#f2faff', fill2: '#9cc6e4', glow: 'rgba(180,216,240,0.9)', edge: 'rgba(10,20,32,0.98)' },
  dim: { fill: '#f7eed8', fill2: '#c6b28a', glow: 'rgba(226,210,170,0.8)', edge: 'rgba(26,20,12,0.98)' },
};

const TEMPLATES = {
  'check-give': { big: '将！', small: '一将抢先 · 对手须应', tone: 'gold' },
  'check-take': { big: '解将！', small: '你被将军 · 先解围再反击', tone: 'red' },
  capture: { big: '吃！', small: '得子', tone: 'gold' },
  'capture-taken': { big: '失子！', small: '对手吃了你的子', tone: 'red' },
  mate: { big: '绝杀！', small: '将军无解 · 胜负已定', tone: 'gold' },
  draw: { big: '和棋', small: '势均力敌 · 握手言和', tone: 'dim' },
  timeout: { big: '超时', small: '时间用尽 · 本局判负', tone: 'ice' },
};

/** 外观数据层（cosmetics EFFECTS）的皮肤 id → 视觉特效 id 别名（契约 §16.4 特效皮肤只决定样式）。 */
const EFFECT_ALIASES = {
  'fx.flash': 'flash-cut',
  'fx.ink': 'ink-splash',
  'fx.seal': 'seal-burst',
  'fx.ripple': 'ripple',
};

function toneOf(name) {
  return TONES[name] || TONES.gold;
}

function safeString(v) {
  return typeof v === 'string' ? v : '';
}

function clipBig(str) {
  const chars = Array.from(safeString(str));
  return chars.slice(0, BATTLE_BIG_MAX).join('');
}

function finite(v, fallback) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

/** 特效 id 归一化：接受视觉 id（BATTLE_EFFECTS）与皮肤 id（fx.*），非法回退默认。 */
function normalizeEffect(effectId) {
  if (BATTLE_EFFECTS.indexOf(effectId) >= 0) return effectId;
  if (typeof effectId === 'string' && Object.prototype.hasOwnProperty.call(EFFECT_ALIASES, effectId)) return effectId;
  return BATTLE_DEFAULT_EFFECT;
}

/** 皮肤 id → 实际绘制的视觉特效 id。 */
function visualEffect(effectId) {
  if (BATTLE_EFFECTS.indexOf(effectId) >= 0) return effectId;
  return EFFECT_ALIASES[effectId] || BATTLE_DEFAULT_EFFECT;
}

/**
 * 战报模板（契约 §16.2 冻结表格）。
 * opts: { label?, reasonText? }；未知 kind 返回 null。
 */
export function battleTemplate(kind, opts = {}) {
  try {
    if (typeof kind !== 'string' || !Object.prototype.hasOwnProperty.call(TEMPLATES, kind)) return null;
    const t = TEMPLATES[kind];
    const o = opts && typeof opts === 'object' ? opts : {};
    let small = t.small;
    if (kind === 'capture') {
      const label = safeString(o.label);
      small = label ? '得' + label : '得子';
    } else if (kind === 'capture-taken') {
      const label = safeString(o.label);
      small = label ? '对手吃了你的' + label : '对手吃了你的子';
    } else if (kind === 'draw') {
      const reason = safeString(o.reasonText).trim();
      if (reason) small = reason;
    }
    return { kind, big: clipBig(t.big), small, tone: t.tone };
  } catch (err) {
    return null;
  }
}

function makeEntry(kind, opts, seq, effect) {
  const tpl = battleTemplate(kind, opts);
  if (!tpl) return null;
  return {
    kind: tpl.kind,
    big: tpl.big,
    small: tpl.small,
    tone: tpl.tone,
    age: 0,
    ttl: BATTLE_DURATION,
    seq,
    effect: normalizeEffect(effect),
    pushClock: 0,
  };
}

function activeSnapshot(entry) {
  if (!entry) return null;
  return {
    kind: entry.kind,
    big: entry.big,
    small: entry.small,
    ttl: Math.max(0, finite(entry.ttl, BATTLE_DURATION) - finite(entry.age, 0)),
  };
}

function promoteNext(state) {
  const next = state.queue.shift();
  if (!next) return null;
  next.age = 0;
  return next;
}

/**
 * 创建战报状态机（纯数据，非 canvas）。
 * opts: { reduced?: boolean, effect?: string }
 */
export function createBattleFx(opts = {}) {
  const o = opts && typeof opts === 'object' ? opts : {};
  return {
    reduced: !!o.reduced,
    effect: normalizeEffect(o.effect),
    active: null,
    queue: [],
    seq: 0,
    clock: 0,
  };
}

/** 减弱动态效果开关（reduced=true → 0 抖动 + 粒子减量）。返回 state。 */
export function setBattleReduced(state, reduced) {
  if (state && typeof state === 'object') state.reduced = !!reduced;
  return state;
}

/** 设置播报特效皮肤；非法回退默认并返回实际生效 id。 */
export function setBattleEffect(state, effectId) {
  const applied = normalizeEffect(effectId);
  if (state && typeof state === 'object') state.effect = applied;
  return applied;
}

/**
 * 注入一条战报：event: { kind, label?, reasonText?, effect? }。
 * 同 kind 在 0.35s 内重复 → 重置当前条（不叠加）；队列最多 2 条；返回是否接受。
 */
export function pushBattleFx(state, event) {
  try {
    if (!state || typeof state !== 'object' || !event || typeof event !== 'object') return false;
    const kind = typeof event.kind === 'string' ? event.kind : '';
    if (!kind) return false;
    state.seq = finite(state.seq, 0) + 1;
    const seq = state.seq;
    const effect = event.effect == null ? state.effect : event.effect;
    const entry = makeEntry(kind, event, seq, effect);
    if (!entry) return false;
    const now = finite(state.clock, 0);
    entry.pushClock = now;
    if (state.active) {
      // 同 kind 短窗口内重复 → 重置当前条（只刷新，不叠加）。
      if (state.active.kind === entry.kind
        && now - finite(state.active.pushClock, 0) <= BATTLE_RESET_WINDOW + 1e-9) {
        state.active = entry;
        return true;
      }
      if (state.queue.length >= BATTLE_QUEUE_MAX) return false;
      state.queue.push(entry);
      return true;
    }
    state.active = entry;
    return true;
  } catch (err) {
    return false;
  }
}

/**
 * 推进时间：dt 秒。返回当前 active（含剩余 ttl 的形状）或 null。
 * 跨过 ttl 时自动从队列补位（多余时间继续结算）。
 */
export function updateBattleFx(state, dt) {
  try {
    if (!state || typeof state !== 'object') return null;
    let remaining = Math.max(0, finite(dt, 0));
    state.clock = finite(state.clock, 0) + remaining;
    if (!state.active) state.active = promoteNext(state);
    while (state.active && remaining > 0) {
      const a = state.active;
      const left = Math.max(0, finite(a.ttl, BATTLE_DURATION) - finite(a.age, 0));
      if (remaining < left) {
        a.age = finite(a.age, 0) + remaining;
        remaining = 0;
        break;
      }
      remaining -= left;
      state.active = promoteNext(state);
      if (state.active) state.active.age = 0;
    }
    return state.active ? activeSnapshot(state.active) : null;
  } catch (err) {
    return null;
  }
}

/**
 * 屏幕抖动偏移：确定性（state.seq + age 推导），峰值 |x|,|y| ≤6px、|rot| ≤0.02rad。
 * reduced=true 或无播报时恒返回 {x:0,y:0,rot:0}。
 */
export function battleShakeOffset(state) {
  try {
    const zero = { x: 0, y: 0, rot: 0 };
    if (!state || typeof state !== 'object' || state.reduced) return zero;
    const a = state.active;
    if (!a) return zero;
    const age = Math.max(0, finite(a.age, 0));
    const ttl = Math.max(0.001, finite(a.ttl, BATTLE_DURATION));
    const k = clamp(age / ttl);
    const attack = clamp((age + 0.02) / 0.07);
    const env = attack * Math.pow(1 - k, 1.5);
    const ph = finite(a.seq, 0) * 1.37 + 0.11;
    return {
      x: Math.sin(age * 57 + ph) * 6 * env,
      y: Math.cos(age * 43 + ph * 1.9) * 4.6 * env,
      rot: Math.sin(age * 49 + ph * 0.7) * 0.02 * env,
    };
  } catch (err) {
    return { x: 0, y: 0, rot: 0 };
  }
}

// ---------------------------------------------------------------------------
// 绘制
// ---------------------------------------------------------------------------

/** 大字+小字区域的淡暗色 scrim：让战报区从棋盘里「浮出来」（不盖 HUD：顶边 y≈150 > 90）。 */
function drawScrim(ctx, alpha) {
  if (!(alpha > 0.002)) return;
  ctx.save();
  ctx.globalAlpha *= alpha * 0.26;
  ctx.translate(BIG_CX, BIG_CY);
  ctx.scale(1, 0.34);
  const g = ctx.createRadialGradient(0, 0, 24, 0, 0, 238);
  g.addColorStop(0, 'rgba(8,5,3,1)');
  g.addColorStop(0.55, 'rgba(8,5,3,0.72)');
  g.addColorStop(1, 'rgba(8,5,3,0)');
  ctx.fillStyle = g;
  ctx.fillRect(-240, -240, 480, 480);
  ctx.restore();
}

function measureWidth(ctx, str, size, weight) {
  try {
    if (ctx && typeof ctx.measureText === 'function') {
      ctx.save();
      ctx.font = (weight == null ? 700 : weight) + ' ' + size + 'px ' + FONT;
      const w = ctx.measureText(String(str)).width;
      ctx.restore();
      return Number.isFinite(w) ? w : 0;
    }
  } catch (err) { /* 回退估算 */ }
  return Array.from(String(str)).length * size * 0.98;
}

function bigFontSize(len) {
  if (len <= 2) return 46;
  if (len === 3) return 40;
  return 34;
}

function drawBigText(ctx, entry, alpha) {
  const chars = Array.from(entry.big);
  const size = bigFontSize(chars.length);
  const tone = toneOf(entry.tone);
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.font = '700 ' + size + 'px ' + FONT;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  // 光晕：先画一层带阴影的亮字（让大字从棋盘背景里“浮”出来）
  ctx.shadowColor = tone.glow;
  ctx.shadowBlur = 22;
  ctx.fillStyle = tone.fill;
  ctx.fillText(entry.big, BIG_CX, BIG_CY);
  ctx.shadowBlur = 0;
  // 双描边：外深墨边（满不透明，保证任何背景上都有硬边界）+ 内亮金边
  ctx.lineWidth = Math.max(4.5, size * 0.17);
  ctx.strokeStyle = tone.edge;
  ctx.strokeText(entry.big, BIG_CX, BIG_CY);
  ctx.lineWidth = Math.max(1.2, size * 0.032);
  ctx.strokeStyle = 'rgba(255,246,222,0.55)';
  ctx.strokeText(entry.big, BIG_CX, BIG_CY);
  // 主字：竖向渐变（亮 → 金），满揭示时实心高对比
  let fill = tone.fill;
  try {
    const g = ctx.createLinearGradient(0, BIG_CY - size * 0.55, 0, BIG_CY + size * 0.55);
    g.addColorStop(0, tone.fill);
    g.addColorStop(0.55, tone.fill);
    g.addColorStop(1, tone.fill2);
    fill = g;
  } catch (err) { /* 无渐变能力时用纯色 */ }
  ctx.fillStyle = fill;
  ctx.fillText(entry.big, BIG_CX, BIG_CY);
  // 再补一层亮色内描边（细），既保留双描边又不让字看起来空心
  ctx.globalAlpha *= 0.7;
  ctx.lineWidth = 1.1;
  ctx.strokeStyle = 'rgba(255,250,235,0.85)';
  ctx.strokeText(entry.big, BIG_CX, BIG_CY);
  ctx.restore();
}

function drawSmallText(ctx, entry, alpha) {
  const tone = toneOf(entry.tone);
  const text = entry.small;
  if (!text) return;
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.font = '600 12px ' + FONT;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  // 深色描边打底（压在棋盘「楚河汉界」大字上也清楚）
  ctx.lineWidth = 3.2;
  ctx.strokeStyle = 'rgba(8,5,3,0.82)';
  ctx.strokeText(text, 180, SMALL_Y);
  // 再填亮色 + 轻阴影
  ctx.shadowColor = 'rgba(0,0,0,0.65)';
  ctx.shadowBlur = 3;
  ctx.shadowOffsetY = 1;
  ctx.fillStyle = tone.fill;
  ctx.fillText(text, 180, SMALL_Y);
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;
  // 两侧细金线
  const w = measureWidth(ctx, text, 12, 600);
  ctx.strokeStyle = 'rgba(232,186,105,0.55)';
  ctx.lineWidth = 1;
  for (const dir of [-1, 1]) {
    const x0 = 180 + dir * (w / 2 + 12);
    const x1 = 180 + dir * (w / 2 + 28);
    ctx.beginPath();
    ctx.moveTo(x0, SMALL_Y);
    ctx.lineTo(x1, SMALL_Y);
    ctx.stroke();
  }
  ctx.restore();
}

function effectEnv(entry) {
  const age = Math.max(0, finite(entry.age, 0));
  const ttl = Math.max(0.001, finite(entry.ttl, BATTLE_DURATION));
  const k = clamp(age / ttl);
  return { age, k, fadeIn: clamp(age / 0.1), fadeOut: clamp((ttl - age) / 0.3) };
}

function drawFlashCut(ctx, entry, env, reduced) {
  const alpha = env.fadeIn * env.fadeOut;
  const flash = alpha * (reduced ? 0.08 : Math.max(0, 0.3 - env.age * 1.6));
  if (flash > 0.001) {
    ctx.save();
    ctx.globalAlpha *= flash;
    const g = ctx.createLinearGradient(0, 0, 0, VIEW.height);
    g.addColorStop(0, '#fffbf0');
    g.addColorStop(0.5, '#fff4dc');
    g.addColorStop(1, '#f4e2b8');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, VIEW.width, VIEW.height);
    ctx.restore();
  }
  // 快门横条：上下两条向中心收拢
  if (reduced) return;
  const close = easeOutCubic(clamp(env.age / 0.22));
  const barH = 26 * (1 - close) + 2;
  ctx.save();
  ctx.globalAlpha *= alpha * 0.30;
  const bg = ctx.createLinearGradient(0, 0, 0, barH);
  bg.addColorStop(0, 'rgba(255,250,236,0.9)');
  bg.addColorStop(1, 'rgba(255,250,236,0)');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, VIEW.width, barH);
  ctx.save();
  ctx.translate(0, VIEW.height);
  ctx.scale(1, -1);
  ctx.fillRect(0, 0, VIEW.width, barH);
  ctx.restore();
  ctx.restore();
}

function drawInkSplash(ctx, entry, env, reduced) {
  const alpha = env.fadeIn * env.fadeOut;
  const rng = mulberry32((finite(entry.seq, 1) * 2654435761) >>> 0);
  const n = reduced ? 6 : 18;
  ctx.save();
  ctx.globalAlpha *= alpha * 0.9;
  for (let i = 0; i < n; i += 1) {
    const ang = rng() * Math.PI * 2;
    const speed = 40 + rng() * 150;
    const spread = reduced ? 12 : easeOutCubic(clamp(env.age / 0.45));
    const dist = 14 + speed * spread;
    const r = 2 + rng() * (reduced ? 4 : 9);
    const cx = BIG_CX + Math.cos(ang) * dist;
    const cy = BIG_CY + Math.sin(ang) * dist * 0.72;
    ctx.beginPath();
    ctx.fillStyle = 'rgba(24,16,11,' + (0.30 + rng() * 0.34).toFixed(3) + ')';
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    if (i % 4 === 0) {
      // 飞溅细线
      ctx.beginPath();
      ctx.strokeStyle = 'rgba(30,20,13,' + (0.18 + rng() * 0.2).toFixed(3) + ')';
      ctx.lineWidth = 1 + rng() * 1.6;
      ctx.moveTo(BIG_CX + Math.cos(ang) * (dist - 6), BIG_CY + Math.sin(ang) * (dist - 6) * 0.72);
      ctx.lineTo(cx, cy);
      ctx.stroke();
    }
  }
  ctx.restore();
}

function drawSealBurst(ctx, entry, env, reduced) {
  const alpha = env.fadeIn * env.fadeOut;
  const spread = easedSpread(env, 0.32);
  ctx.save();
  ctx.globalAlpha *= alpha;
  // 放射金线
  const rays = reduced ? 6 : 12;
  for (let i = 0; i < rays; i += 1) {
    const ang = (i / rays) * Math.PI * 2 + 0.16;
    const r0 = 26 + 18 * spread;
    const r1 = r0 + (reduced ? 12 : 46 * (0.5 + spread));
    ctx.beginPath();
    ctx.strokeStyle = i % 2 ? 'rgba(240,196,110,0.55)' : 'rgba(217,164,65,0.85)';
    ctx.lineWidth = i % 2 ? 1 : 2;
    ctx.moveTo(BIG_CX + Math.cos(ang) * r0, BIG_CY + Math.sin(ang) * r0);
    ctx.lineTo(BIG_CX + Math.cos(ang) * r1, BIG_CY + Math.sin(ang) * r1);
    ctx.stroke();
  }
  // 方印轮廓（外框随展开放大但始终在画面内）
  const size = 74 + 46 * spread;
  const half = size / 2;
  ctx.translate(BIG_CX, BIG_CY);
  ctx.rotate(-0.045);
  ctx.strokeStyle = 'rgba(232,186,105,' + (0.5 * (1 - env.k * 0.35)).toFixed(3) + ')';
  ctx.lineWidth = 1.6;
  ctx.strokeRect(-half, -half, size, size);
  ctx.strokeStyle = 'rgba(240,206,140,0.28)';
  ctx.lineWidth = 1;
  const inset = size * 0.12;
  ctx.strokeRect(-half + inset, -half + inset, size - inset * 2, size - inset * 2);
  ctx.restore();
}

function drawRipple(ctx, entry, env, reduced) {
  const alpha = env.fadeIn * env.fadeOut;
  const rings = reduced ? 2 : 4;
  ctx.save();
  ctx.globalAlpha *= alpha;
  for (let i = 0; i < rings; i += 1) {
    const phase = clamp(env.age / 0.75 - i * 0.12);
    const r = 22 + (reduced ? 40 : 130) * easeOutCubic(phase);
    const a = (1 - phase) * (reduced ? 0.32 : 0.5);
    if (a <= 0.01) continue;
    ctx.beginPath();
    ctx.strokeStyle = 'rgba(168,206,232,' + a.toFixed(3) + ')';
    ctx.lineWidth = Math.max(0.8, 2.2 - phase * 1.6);
    ctx.arc(BIG_CX, BIG_CY, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
}

function easedSpread(env, span) {
  return easeOutCubic(clamp(env.age / span));
}

function drawEffect(ctx, entry, reduced) {
  const env = effectEnv(entry);
  if (env.fadeIn <= 0 || env.fadeOut <= 0) return;
  const effect = visualEffect(entry.effect);
  try {
    if (effect === 'ink-splash') drawInkSplash(ctx, entry, env, reduced);
    else if (effect === 'seal-burst') drawSealBurst(ctx, entry, env, reduced);
    else if (effect === 'ripple') drawRipple(ctx, entry, env, reduced);
    else drawFlashCut(ctx, entry, env, reduced);
  } catch (err) { /* 单个特效失败不影响后续 */ }
}

/**
 * 绘制战报层（最后绘制，覆盖在结算/弹层之上）。
 * opts: { alpha? }；返回 { big:{x,y,w,h}, ttl }（ttl=剩余可读秒数），无播报/缺 ctx 返回 null。
 */
export function drawBattleFx(ctx, state, opts = {}) {
  try {
    const active = state && typeof state === 'object' ? state.active : null;
    if (!active || !ctx || typeof ctx.save !== 'function') return null;
    const o = opts && typeof opts === 'object' ? opts : {};
    const extraAlpha = clamp(finite(o.alpha, 1));
    const age = Math.max(0, finite(active.age, 0));
    const ttl = Math.max(0.001, finite(active.ttl, BATTLE_DURATION));
    const remain = Math.max(0, ttl - age);
    // 0.07s 快速淡入（0.2s 时必为满不透明），末尾 0.26s 淡出
    const alpha = clamp(age / 0.07) * clamp(remain / 0.26) * extraAlpha;
    if (alpha <= 0.002) {
      const w0 = measureWidth(ctx, active.big, bigFontSize(Array.from(active.big).length), 700);
      const size0 = bigFontSize(Array.from(active.big).length);
      return { big: { x: BIG_CX - w0 / 2, y: BIG_CY - size0 / 2, w: w0, h: size0 }, ttl: remain };
    }
    drawEffect(ctx, active, !!state.reduced);
    drawScrim(ctx, alpha);
    drawBigText(ctx, active, alpha);
    drawSmallText(ctx, active, alpha);
    const size = bigFontSize(Array.from(active.big).length);
    const w = measureWidth(ctx, active.big, size, 700);
    return {
      big: { x: BIG_CX - w / 2, y: BIG_CY - size / 2, w, h: size },
      ttl: remain,
    };
  } catch (err) {
    return null;
  }
}

/** 快照/调试信息（play.debug battleInfo 同源）。 */
export function battleFxInfo(state) {
  try {
    if (!state || typeof state !== 'object') {
      return { active: null, queue: 0, reduced: false, effect: BATTLE_DEFAULT_EFFECT, shake: { x: 0, y: 0, rot: 0 } };
    }
    return {
      active: activeSnapshot(state.active),
      queue: Array.isArray(state.queue) ? state.queue.length : 0,
      reduced: !!state.reduced,
      effect: normalizeEffect(state.effect),
      shake: battleShakeOffset(state),
    };
  } catch (err) {
    return { active: null, queue: 0, reduced: false, effect: BATTLE_DEFAULT_EFFECT, shake: { x: 0, y: 0, rot: 0 } };
  }
}

export default {
  BATTLE_EFFECTS, BATTLE_DEFAULT_EFFECT, BATTLE_DURATION, BATTLE_BIG_MAX,
  battleTemplate, createBattleFx, setBattleReduced, setBattleEffect, pushBattleFx,
  updateBattleFx, battleShakeOffset, drawBattleFx, battleFxInfo,
};
