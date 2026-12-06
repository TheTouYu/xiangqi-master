// src/game/music.js — 程序化古风背景音乐（零音频资产，WebAudio 合成）。
// v1.9（F-20261205-06）：五声音阶（宫商角徵羽）+ 古筝式拨弦 + 低音持续音，16 小节循环，音量克制不抢音效。
// Node / 无 AudioContext / 未解锁（ctx suspended）环境全部 no-op，不抛错、不碰 document（隐藏监听有保护）。
// 确定性：乐句只由固定种子 LCG 生成（不使用随机数与当前时间），可单测（src/game/music.test 见 test/music.test.js）。
const PENTATONIC = Object.freeze([0, 2, 4, 7, 9]); // 宫商角徵羽（半音偏移）
const MELODY_DEGREES = Object.freeze([0, 2, 4, 7, 9, 12, 14, 16, 19, 21]); // 两个八度内的可用音级
const BASS_DEGREES = Object.freeze([0, 7, 9, 4]); // 低音持续音循环（宫/徵/羽/角）
const BPM = 76;
const BEAT_SECONDS = 60 / BPM;
const BEATS_PER_BAR = 4;
const BAR_SECONDS = BEAT_SECONDS * BEATS_PER_BAR;
const BARS_PER_LOOP = 16;
const DEFAULT_SEED = 20241205;
const LOOKAHEAD_SECONDS = 0.7;
const SCHEDULER_INTERVAL_MS = 150;
// 场景音量：对局里更安静，菜单/选关/棋缘稍亮；整体压低，保证棋子的落子/吃子音效清晰。
const SCENE_GAIN = { menu: 0.075, levels: 0.075, collection: 0.07, play: 0.052 };
const DEFAULT_SCENE = 'menu';

function isBrowser() {
  return typeof window !== 'undefined'
    && (typeof window.AudioContext !== 'undefined' || typeof window.webkitAudioContext !== 'undefined');
}

function clamp01(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return n < 0 ? 0 : n > 1 ? 1 : n;
}

function round3(v) { return Math.round(v * 1000) / 1000; }
function round2(v) { return Math.round(v * 100) / 100; }

/** 固定种子 LCG（与 audio.js 的噪声同构，确定性）。 */
function lcg(seed) {
  let state = seed >>> 0;
  return function next() {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

const C4 = 261.625565; // 中央 C：宫音基准
const C3 = 130.812783;

function freqOf(base, semitone) {
  return round2(base * Math.pow(2, semitone / 12));
}

/** 纯函数：生成第 barIndex 小节（供单测/确定性检查；barIndex 0..15 构成一个循环）。 */
export function buildBar(barIndex, seed = DEFAULT_SEED) {
  const index = ((Math.floor(barIndex) % BARS_PER_LOOP) + BARS_PER_LOOP) % BARS_PER_LOOP;
  const rng = lcg((seed + index * 2654435761) >>> 0);
  const phrase = Math.floor(index / 4); // 每 4 小节一个乐句
  const bassDeg = BASS_DEGREES[(phrase + Math.floor(rng() * 2)) % BASS_DEGREES.length];
  const bass = { beat: 0, freq: freqOf(C3, bassDeg), dur: round2(BAR_SECONDS * 0.92), gain: 0.05, kind: 'bass' };
  // 旋律：第 1/4 小节留白偏多；奇数小节 2-3 音；节奏点按均分 + 少量确定性偏移。
  const dense = index % 4 === 0 ? 1 : (index % 2 === 1 ? 3 : 2);
  const count = dense === 1 ? 1 : 2 + Math.floor(rng() * 2);
  const notes = [];
  for (let i = 0; i < count; i += 1) {
    const slot = (BEATS_PER_BAR / count) * i;
    const jitter = rng() < 0.3 ? 0.5 : 0;
    const beat = round2(Math.min(BEATS_PER_BAR - 0.5, slot + jitter));
    const degree = MELODY_DEGREES[Math.floor(rng() * MELODY_DEGREES.length)];
    const dur = round2(Math.min(BAR_SECONDS * 0.9, (0.55 + rng() * 1.35) * (i === count - 1 ? 1.25 : 1)));
    const gain = round3(0.052 + rng() * 0.03);
    notes.push({ beat, freq: freqOf(C4, degree), dur, gain, kind: 'pluck' });
  }
  notes.sort((a, b) => a.beat - b.beat);
  return { index, bass, notes };
}

/** 纯函数：生成完整 16 小节循环（确定性；单测直接断言结构与音级）。 */
export function buildPhrase(seed = DEFAULT_SEED) {
  const bars = [];
  for (let i = 0; i < BARS_PER_LOOP; i += 1) bars.push(buildBar(i, seed));
  return bars;
}

/** 五声音阶判定（单测/乐理门禁用）。 */
export function isPentatonic(freq) {
  const hz = Number(freq);
  if (!Number.isFinite(hz) || hz <= 0) return false;
  const semis = 12 * Math.log2(hz / C4);
  const nearest = Math.round(semis);
  if (Math.abs(semis - nearest) > 0.06) return false;
  const mod = ((nearest % 12) + 12) % 12;
  return PENTATONIC.indexOf(mod) >= 0;
}

export function createChessMusic(game) {
  const phrase = buildPhrase(DEFAULT_SEED);
  let enabled = true;
  let scene = DEFAULT_SCENE;
  let volume = 1;
  let started = false; // 是否已 start()（意图播放）
  let running = false; // 是否真的在调度
  let ctx = null;
  let musicGain = null;
  let timer = null;
  let nextBarTime = 0;
  let barCursor = 0;
  let lastScheduleWarn = 0;

  function bus() {
    try { return game && game.audio ? game.audio : null; } catch (err) { return null; }
  }

  function sceneGain() {
    return (SCENE_GAIN[scene] || SCENE_GAIN[DEFAULT_SCENE]) * (0.55 + 0.45 * clamp01(volume));
  }

  function ensureGraph(b) {
    if (!b || !b.ctx || typeof b.ctx.createGain !== 'function') return null;
    if (!ctx || ctx !== b.ctx) {
      ctx = b.ctx;
      musicGain = ctx.createGain();
      musicGain.gain.setValueAtTime(0.0001, ctx.currentTime);
      try { musicGain.connect(b.master || ctx.destination); } catch (err) { musicGain.connect(ctx.destination); }
      nextBarTime = 0; // 换 ctx / 恢复后重新对齐
    }
    return musicGain;
  }

  function rampGain(target, seconds) {
    if (!ctx || !musicGain || !ctx.currentTime && ctx.currentTime !== 0) return;
    try {
      const t = ctx.currentTime;
      musicGain.gain.cancelScheduledValues(t);
      musicGain.gain.setValueAtTime(Math.max(0.0001, musicGain.gain.value), t);
      musicGain.gain.exponentialRampToValueAtTime(Math.max(0.0001, target), t + (seconds || 0.6));
    } catch (err) { /* 增益失败不影响主流程 */ }
  }

  function playPluck(note, time, gainNode) {
    try {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(note.freq, time);
      osc.detune.setValueAtTime((note.beat * 7 % 9) - 4, time); // 极轻微失谐，像人手上的揉弦
      g.gain.setValueAtTime(0.0001, time);
      g.gain.exponentialRampToValueAtTime(Math.max(0.001, note.gain), time + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, time + Math.max(0.12, note.dur));
      osc.connect(g);
      g.connect(gainNode);
      osc.start(time);
      osc.stop(time + note.dur + 0.05);
      // 高八度泛音：古筝的清脆感（很轻）
      const over = ctx.createOscillator();
      const og = ctx.createGain();
      over.type = 'sine';
      over.frequency.setValueAtTime(note.freq * 2, time);
      og.gain.setValueAtTime(0.0001, time);
      og.gain.exponentialRampToValueAtTime(Math.max(0.0005, note.gain * 0.22), time + 0.01);
      og.gain.exponentialRampToValueAtTime(0.0001, time + Math.max(0.08, note.dur * 0.6));
      over.connect(og);
      og.connect(gainNode);
      over.start(time);
      over.stop(time + note.dur * 0.7 + 0.05);
    } catch (err) { /* 单音失败跳过 */ }
  }

  function playBass(note, time, gainNode) {
    try {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(note.freq, time);
      g.gain.setValueAtTime(0.0001, time);
      g.gain.exponentialRampToValueAtTime(Math.max(0.001, note.gain), time + 0.09);
      g.gain.exponentialRampToValueAtTime(0.0001, time + Math.max(0.3, note.dur));
      osc.connect(g);
      g.connect(gainNode);
      osc.start(time);
      osc.stop(time + note.dur + 0.05);
    } catch (err) { /* 单音失败跳过 */ }
  }

  function scheduleBarAt(bar, time, gainNode) {
    playBass(bar.bass, time + bar.bass.beat * BEAT_SECONDS, gainNode);
    for (const note of bar.notes) playPluck(note, time + note.beat * BEAT_SECONDS, gainNode);
  }

  function stopTimer() {
    if (timer != null) {
      try { clearInterval(timer); } catch (err) { /* 忽略 */ }
      timer = null;
    }
    running = false;
  }

  /** 每个调度周期：把未来 LOOKAHEAD_SECONDS 内的小节排进去；ctx 未解锁/静音时保留意图。 */
  function scheduleTick() {
    const b = bus();
    if (!enabled || !started || !b) { running = false; return; }
    const g = ensureGraph(b);
    if (!ctx || !g || ctx.state === 'suspended') { running = false; return; }
    if (b.muted) { running = false; return; }
    running = true;
    rampGain(sceneGain(), 0.9);
    try {
      if (nextBarTime <= 0 || nextBarTime < ctx.currentTime - BAR_SECONDS) nextBarTime = ctx.currentTime + 0.06;
      while (nextBarTime < ctx.currentTime + LOOKAHEAD_SECONDS) {
        scheduleBarAt(phrase[barCursor % BARS_PER_LOOP], nextBarTime, g);
        barCursor += 1;
        nextBarTime += BAR_SECONDS;
      }
    } catch (err) {
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      if (now - lastScheduleWarn > 5000) {
        lastScheduleWarn = now;
        console.warn('[music] schedule failed', err);
      }
    }
  }

  function ensureTimer() {
    if (timer != null) return;
    if (typeof setInterval !== 'function') return;
    try {
      timer = setInterval(scheduleTick, SCHEDULER_INTERVAL_MS);
      if (timer && typeof timer.unref === 'function') timer.unref();
    } catch (err) { timer = null; }
  }

  function start() {
    if (!isBrowser()) return false;
    started = true;
    ensureTimer();
    if (enabled) scheduleTick();
    return true;
  }

  function stop() {
    started = false;
    stopTimer();
    rampGain(0.0001, 0.25);
  }

  const api = {
    start,
    stop,
    setEnabled(on) {
      enabled = !!on;
      if (!enabled) { stopTimer(); rampGain(0.0001, 0.3); }
      else if (started) start();
      return enabled;
    },
    setScene(sceneId) {
      scene = SCENE_GAIN[sceneId] ? sceneId : DEFAULT_SCENE;
      if (running) rampGain(sceneGain(), 0.8);
      return scene;
    },
    setVolume(v) {
      volume = clamp01(v);
      if (running) rampGain(sceneGain(), 0.4);
      return volume;
    },
    /** 每帧调用（可选）：浏览器里由内部 timer 调度，这里只在恢复/解锁后补一次状态。 */
    tick() {
      if (!enabled || !started) { return; }
      if (!running) scheduleTick();
    },
    debugInfo() {
      return {
        enabled,
        started,
        running,
        scene,
        volume,
        bar: barCursor % BARS_PER_LOOP,
        phraseBars: phrase.length,
        ctxState: ctx ? ctx.state : 'none',
        nextBarIn: running && ctx ? Math.max(0, round2(nextBarTime - ctx.currentTime)) : null,
        bpm: BPM,
      };
    },
    names: {
      scales: 'pentatonic', bpm: BPM, bars: BARS_PER_LOOP,
    },
  };

  // 页面隐藏时暂停调度，回来重新对齐，避免切后台回来一口气补播一串小节。
  try {
    if (typeof document !== 'undefined' && document && typeof document.addEventListener === 'function') {
      document.addEventListener('visibilitychange', function () {
        if (document.hidden) { stopTimer(); }
        else if (enabled && started) { nextBarTime = 0; ensureTimer(); scheduleTick(); }
      });
    }
  } catch (err) { /* 非浏览器/受限环境忽略 */ }

  return api;
}
