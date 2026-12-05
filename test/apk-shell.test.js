// test/apk-shell.test.js — v1.8.2 APK 壳启动期 WindowInsets 时序回归门禁。
// 事故：v1.8.0 在 setContentView() 之前调用 hideSystemBars()；荣耀 MagicOS 定制
// PhoneWindow.getInsetsController() 在 decor 未安装时直接解引用 mDecor → NPE → 启动闪退。
// AOSP 上不抛，所以真机前所有自测都通过；这里静态守住源码，防止后续重构回归。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const MAIN_ACTIVITY = new URL('../tools/android/java/com/xiangqi/master/MainActivity.java', import.meta.url);

function readMainActivity() {
  return readFileSync(MAIN_ACTIVITY, 'utf8');
}

test('APK 壳：hideSystemBars() 首次调用必须在 setContentView(webView) 之后', () => {
  const source = readMainActivity();
  const contentView = source.indexOf('setContentView(webView)');
  const firstCall = source.indexOf('hideSystemBars();');
  assert.ok(contentView >= 0, '缺少 setContentView(webView)');
  assert.ok(firstCall >= 0, '缺少 hideSystemBars() 调用');
  assert.ok(
    firstCall > contentView,
    'hideSystemBars() 不允许出现在 setContentView() 之前：荣耀 MagicOS 的 PhoneWindow.getInsetsController() 在 decor 未安装时会 NPE 闪退',
  );
});

test('APK 壳：hideSystemBars() 内必须 peekDecorView() 判空 + try/catch 兜底', () => {
  const source = readMainActivity();
  const start = source.indexOf('private void hideSystemBars()');
  assert.ok(start >= 0, '缺少 hideSystemBars() 方法');
  const end = source.indexOf('onWindowFocusChanged', start);
  const body = source.slice(start, end > start ? end : source.length);
  assert.ok(/peekDecorView\(\)/.test(body), 'hideSystemBars() 必须先 peekDecorView() 判空再取 WindowInsetsController');
  assert.ok(/decor\s*==\s*null/.test(body), 'hideSystemBars() 需要 decor == null 的早退分支（荣耀 OEM 框架 NPE 防护）');
  assert.ok(/try\s*\{/.test(body), 'hideSystemBars() 需要 try/catch 兜底（OEM 框架差异不应让 App 崩溃）');
});
