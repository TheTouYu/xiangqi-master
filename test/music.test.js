// test/music.test.js — v1.9 程序化古风 BGM：乐句确定性/五声音阶 + Node 无头全 no-op。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createChessMusic, buildBar, buildPhrase, isPentatonic,
} from '../src/game/music.js';

test('BGM 乐理：16 小节循环、音符都在五声音阶、低音每小节一个', () => {
  const phrase = buildPhrase();
  assert.equal(phrase.length, 16, '一个循环 16 小节');
  for (const bar of phrase) {
    assert.equal(typeof bar.bass, 'object');
    assert.ok(isPentatonic(bar.bass.freq), '低音必须在五声音阶: ' + bar.bass.freq);
    assert.ok(bar.notes.length >= 1 && bar.notes.length <= 4, '每小节旋律 1-4 音');
    for (const note of bar.notes) {
      assert.ok(isPentatonic(note.freq), '旋律必须在五声音阶: ' + note.freq);
      assert.ok(note.beat >= 0 && note.beat < 4, '拍点在小节内: ' + note.beat);
      assert.ok(note.dur > 0, '时值必须为正');
    }
    // 拍点单调递增（供调度使用）
    for (let i = 1; i < bar.notes.length; i += 1) {
      assert.ok(bar.notes[i].beat >= bar.notes[i - 1].beat);
    }
  }
  // 16 小节内不同小节要有变化（不是同一个音重复）
  const freqs = new Set();
  for (const bar of phrase) for (const n of bar.notes) freqs.add(n.freq);
  assert.ok(freqs.size >= 5, '旋律应有变化（至少 5 个不同音高）: ' + freqs.size);
});

test('BGM 确定性：同种子两次生成逐字段一致，不同种子有差异', () => {
  const a = buildPhrase(20241205);
  const b = buildPhrase(20241205);
  assert.deepEqual(a, b, '同种子必须完全一致（确定性检查）');
  const barA = buildBar(3, 20241205);
  const barB = buildBar(19, 20241205); // 19 % 16 = 3
  assert.deepEqual(barA, barB, '小节索引按 16 循环');
  const c = buildPhrase(777);
  assert.notDeepEqual(a, c, '不同种子应有差异');
});

test('BGM Node 无头：无 window/AudioContext 时全 no-op 不抛错', () => {
  const music = createChessMusic({ audio: null });
  assert.equal(music.start(), false, '无浏览器环境 start 返回 false');
  assert.doesNotThrow(() => {
    music.setEnabled(true);
    music.setScene('play');
    music.setVolume(0.5);
    music.tick(1 / 60);
    music.setEnabled(false);
    music.stop();
  });
  const info = music.debugInfo();
  assert.equal(info.enabled, false);
  assert.equal(info.running, false);
  assert.equal(info.ctxState, 'none');
  assert.equal(info.phraseBars, 16);
  assert.equal(info.bpm, 76);
});
