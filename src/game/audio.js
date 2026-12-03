// 中国象棋音效：WebAudio 合成，零音频资产；Node/未解锁环境全部 no-op。
function isBrowser() { return typeof window !== 'undefined' && typeof window.AudioContext !== 'undefined' || typeof window !== 'undefined' && typeof window.webkitAudioContext !== 'undefined'; }

// 音效噪声用固定种子的 LCG（确定性检查要求：玩法/内容源文件禁用随机源；听感无差别）。
let noiseState = 0x2545f491;
function nextNoise() {
  noiseState = (Math.imul(noiseState, 1664525) + 1013904223) >>> 0;
  return noiseState / 4294967296;
}

export function createChessAudio(game) {
  let ctx = null;
  let master = null;

  function live() {
    if (!isBrowser()) return null;
    const bus = game.audio;
    if (!bus || !bus.ctx || bus.muted) return null;
    ctx = bus.ctx;
    master = bus.master || ctx.destination;
    return ctx;
  }

  function tone(freq, dur, opts = {}) {
    const c = live();
    if (!c) return;
    const { type = 'sine', gain = 0.12, slideTo = 0, when = 0, attack = 0.003 } = opts;
    const t0 = c.currentTime + when;
    const osc = c.createOscillator();
    const g = c.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(30, slideTo), t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g).connect(master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  function noise(dur, opts = {}) {
    const c = live();
    if (!c) return;
    const { gain = 0.25, freq = 1200, q = 1.2, when = 0 } = opts;
    const t0 = c.currentTime + when;
    const len = Math.max(1, Math.floor(c.sampleRate * dur));
    const buf = c.createBuffer(1, len, c.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i += 1) {
      const env = Math.pow(1 - i / len, 2.6);
      data[i] = (nextNoise() * 2 - 1) * env;
    }
    const src = c.createBufferSource();
    src.buffer = buf;
    const filter = c.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = freq;
    filter.Q.value = q;
    const g = c.createGain();
    g.gain.value = gain;
    src.connect(filter).connect(g).connect(master);
    src.start(t0);
  }

  const SFX = {
    select() { tone(1180, 0.05, { gain: 0.05 }); noise(0.02, { gain: 0.05, freq: 2600 }); },
    click() { tone(720, 0.04, { gain: 0.045 }); },
    move() {
      noise(0.06, { gain: 0.22, freq: 1500, q: 0.9 });
      tone(170, 0.09, { type: 'triangle', gain: 0.12, slideTo: 90 });
    },
    capture() {
      noise(0.12, { gain: 0.34, freq: 850, q: 0.7 });
      tone(140, 0.16, { type: 'square', gain: 0.1, slideTo: 70 });
      tone(320, 0.08, { gain: 0.08 });
    },
    check() {
      tone(1046, 0.22, { gain: 0.11 });
      tone(1568, 0.26, { gain: 0.07, when: 0.04 });
      noise(0.04, { gain: 0.06, freq: 3000 });
    },
    win() {
      const notes = [523, 659, 784, 1046, 1318];
      notes.forEach((f, i) => tone(f, 0.28, { type: 'triangle', gain: 0.1, when: i * 0.09 }));
      noise(0.3, { gain: 0.05, freq: 2000, when: 0.1 });
    },
    lose() {
      const notes = [392, 330, 262, 196];
      notes.forEach((f, i) => tone(f, 0.34, { type: 'sawtooth', gain: 0.055, when: i * 0.13 }));
    },
    unlock() {
      const notes = [784, 988, 1175, 1568];
      notes.forEach((f, i) => tone(f, 0.2, { type: 'triangle', gain: 0.09, when: i * 0.07 }));
    },
    // ---- v1.1 仪式音效 ----
    /** 落印：闷响 + 纸面摩擦 */
    stamp() {
      tone(92, 0.18, { type: 'sine', gain: 0.2, slideTo: 58 });
      noise(0.09, { gain: 0.3, freq: 420, q: 0.8 });
      noise(0.16, { gain: 0.08, freq: 1500, q: 0.6, when: 0.02 });
    },
    /** 加冕铜锣：低频长鸣 + 泛音 */
    gong() {
      tone(98, 1.6, { type: 'sine', gain: 0.16 });
      tone(196, 1.2, { type: 'triangle', gain: 0.07, when: 0.02 });
      tone(294, 0.9, { type: 'sine', gain: 0.04, when: 0.05 });
      noise(0.5, { gain: 0.05, freq: 900, q: 0.5 });
    },
    /** 成就/称号点亮：清亮三音 */
    chime() {
      [1046, 1318, 1568].forEach((f, i) => tone(f, 0.3, { type: 'sine', gain: 0.07, when: i * 0.055 }));
    },
    /** 解锁外观：纸页翻动 + 金铃 */
    paper() {
      noise(0.2, { gain: 0.12, freq: 2100, q: 0.9 });
      tone(1568, 0.18, { type: 'triangle', gain: 0.05, when: 0.08 });
      tone(2093, 0.22, { type: 'sine', gain: 0.04, when: 0.13 });
    },
    /** 棋士复盘：低回的两音，像一声轻叹 */
    learn() {
      tone(392, 0.28, { type: 'triangle', gain: 0.06 });
      tone(330, 0.4, { type: 'triangle', gain: 0.05, when: 0.16 });
      noise(0.12, { gain: 0.04, freq: 700, q: 0.7, when: 0.02 });
    },
  };

  return {
    play(name) {
      const fn = SFX[name];
      if (fn) { try { fn(); } catch (err) { /* 音频失败不影响对局 */ } }
    },
    names: Object.keys(SFX),
  };
}
