// test/apk-native.test.js — v1.8 APK 原生桥模式：棋缘页「导入存档」入口 + 导出包走 bridge。
// 浏览器/无头环境没有 window.XiangqiNative；本测试在 app 构造完成后临时注入 stub 模拟 APK WebView
// （不能更早注入：game-forge 的 Input 会把 window 当浏览器并绑定 addEventListener）。
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHeadlessApp } from '../tools/lib/common.mjs';

test('v1.8 APK 原生模式：检测 bridge、导出包带 APK 版本且走 shareFile、导入可恢复', async () => {
  const env = await createHeadlessApp({ dpr: 1 });
  const app = env.game.app;
  const game = env.game;
  app.progress.reset('all');
  app.progress.recordWin(1);
  const playsBefore = app.progress.plays;
  const shared = [];
  const bridge = {
    getVersion: () => '1.8.0',
    shareFile: (name, json) => { shared.push({ name, json }); return 'ok:/sdcard/Download/DSH-Go/弈境/xiangqi-对局数据.json'; },
    saveFile: (name, json) => { shared.push({ name, json, save: true }); return 'ok:/sdcard/Download/x.json'; },
    toast: () => {},
  };
  try {
    globalThis.window = { XiangqiNative: bridge };
    app.go('collection');
    game.step(1 / 60);
    game.render();
    const debug = game.scene.debug;
    assert.equal(debug.hasNativeBridge(), true, 'APK 内应检测到原生桥');
    const buttons = debug.dataButtons();
    assert.equal(buttons.native, true);
    assert.equal(buttons.uploadAvailable, false, 'APK 不应再显示局域网「上传对局数据」按钮');
    // 导出包：版本来自 bridge，runtime=android-apk，含 feedback + save
    const pack = debug.exportPack();
    assert.equal(pack.build.runtime, 'android-apk');
    assert.equal(pack.build.version, '1.8.0');
    assert.ok(pack.feedback && Array.isArray(pack.feedback.matchHistory));
    assert.ok(pack.save && pack.save.progress);
    // 点击「导出对局数据」热区：应调用原生 bridge（shareFile 优先）
    const rect = debug.dataButtons().exportRect;
    game.input.taps = [{ x: rect.x + rect.w / 2, y: rect.y + rect.h / 2 }];
    game.step(1 / 60);
    assert.ok(shared.length >= 1, '导出按钮应调用原生 bridge');
    const last = shared[shared.length - 1];
    assert.equal(last.name, 'xiangqi-对局数据.json');
    const fromBridge = JSON.parse(last.json);
    assert.equal(fromBridge.format, 'xiangqi-pack-v1');
    assert.ok(fromBridge.save.progress, '分享的包要包含完整存档');
    // 导入回同一个包：进度恢复
    app.progress.reset('all');
    const result = debug.importPack(fromBridge);
    assert.equal(result.ok, true);
    assert.equal(app.progress.plays, playsBefore, '导入后对局数恢复');
  } finally {
    delete globalThis.window;
  }
  // 去掉 bridge 后重新进棋缘页：不崩，退回浏览器模式
  app.openCollection('profile');
  game.step(1 / 60);
  game.render();
  assert.equal(game.scene.debug.hasNativeBridge(), false);
});
