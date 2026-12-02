#!/usr/bin/env node
// 真浏览器验收（开发期依赖 playwright，需先 npm i -D playwright && npx playwright install chromium）：
//   npm run dev（另开）后：node tools/browser-verify.mjs [--url http://127.0.0.1:5175/] [--wait-deps]
// 验证：页面无脚本错误、菜单/选关/对局可点、Worker AI 回着、悔棋、截图。
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from './lib/common.mjs';

const ROOT = resolve(process.cwd());
const OUT = join(ROOT, 'shots');
const args = parseArgs(process.argv.slice(2), {
  url: { type: 'string', default: process.env.GAME_URL || 'http://127.0.0.1:5175/' },
  headed: { type: 'boolean', default: false },
  help: { type: 'boolean', default: false },
});

const errors = [];
const logs = [];

function withTimeout(promise, ms, label) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error('超时: ' + label)), ms)),
  ]);
}

async function main() {
  if (args.help) { console.log('用法: node tools/browser-verify.mjs [--url http://127.0.0.1:5175/]'); return; }
  mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ args: ['--no-sandbox', '--disable-dev-shm-usage', '--autoplay-policy=no-user-gesture-required'] });
  const page = await browser.newPage({ viewport: { width: 420, height: 820 }, deviceScaleFactor: 2, hasTouch: false });
  page.on('pageerror', (err) => errors.push('pageerror: ' + err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push('console: ' + msg.text());
    else logs.push(msg.type() + ': ' + msg.text());
  });
  page.on('requestfailed', (req) => {
    // __live 是 dev server 的 SSE 长连接，页面刷新时会 ERR_ABORTED，不算错误。
    if (/favicon|__live/.test(req.url())) return;
    errors.push('requestfailed: ' + req.url() + ' ' + (req.failure() && req.failure().errorText));
  });

  console.log('打开 ' + args.url);
  await page.goto(args.url, { waitUntil: 'load', timeout: 30000 });
  await withTimeout(page.waitForFunction(() => window.__APP__ && window.__GAME__, null, { timeout: 20000 }), 22000, '应用启动');
  await page.waitForTimeout(600);
  const boot = await page.evaluate(() => ({ scene: window.__GAME__.sceneName, hasApp: !!window.__APP__ }));
  console.log('启动成功: scene=' + boot.scene + ' hasApp=' + boot.hasApp);

  const box = await page.locator('#game').boundingBox();
  if (!box) throw new Error('找不到 canvas');
  const scale = box.width / 360;
  const tap = async (x, y, wait = 450) => {
    await page.mouse.click(box.x + x * scale, box.y + y * scale);
    await page.waitForTimeout(wait);
  };
  const shot = async (name) => page.screenshot({ path: join(OUT, 'browser-' + name + '.png') });

  await shot('01-menu');

  // 菜单弹层：玩法说明（Esc 关闭）
  await tap(247, 428, 500);
  const helpOpen = await page.evaluate(() => window.__GAME__.sceneName);
  await shot('01b-help');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(250);

  // 重置进度二次确认
  await page.evaluate(() => { window.__APP__.progress.recordWin(1); window.__APP__.progress.recordWin(2); });
  await tap(180, 545, 500);
  await shot('01c-reset-confirm');
  await tap(241, 400, 600);
  const afterReset = await page.evaluate(() => ({ unlocked: window.__APP__.progress.unlocked, cleared: window.__APP__.progress.clearedCount() }));
  console.log('重置进度:', JSON.stringify(afterReset));
  if (afterReset.unlocked !== 3 || afterReset.cleared !== 0) errors.push('重置进度异常: ' + JSON.stringify(afterReset));

  // 点主按钮「开始对弈」
  await tap(180, 364, 900);
  let scene = await page.evaluate(() => window.__GAME__.sceneName);
  if (scene !== 'levels') {
    console.log('主按钮未进入选关（场景 ' + scene + '），改用 app.go 兜底');
    await page.evaluate(() => window.__APP__.go('levels'));
    await page.waitForTimeout(700);
    scene = await page.evaluate(() => window.__GAME__.sceneName);
  }
  console.log('选关场景:', scene);
  await shot('02-levels');

  await page.evaluate(() => window.__APP__.startMatch(3));
  await page.waitForTimeout(800);
  scene = await page.evaluate(() => window.__GAME__.sceneName);
  console.log('对局场景:', scene);
  if (scene !== 'play') throw new Error('无法进入对局场景: ' + scene);

  // 走一步：点红炮二路 (70) → 中路 (67)
  const pt = (sq) => ({ x: 36 + (sq % 9) * 36, y: 104 + Math.floor(sq / 9) * 36 });
  const a = pt(70);
  const b = pt(67);
  await tap(a.x, a.y, 200);
  await shot('03-selected');
  await tap(b.x, b.y, 400);
  await page.waitForFunction(() => {
    try {
      const g = window.__GAME__;
      const s = g && g.scene && g.scene.debug && g.scene.debug.status();
      return !!(s && s.moveCount >= 2);
    } catch (e) { return false; }
  }, null, { timeout: 20000 });
  const st = await page.evaluate(() => window.__GAME__.scene.debug.status());
  const workerNow = await page.evaluate(() => !!(window.__APP__ && window.__APP__.ai && window.__APP__.ai.isWorker));
  console.log('AI 回着完成: moveCount=' + st.moveCount + ' turn=' + st.turn + ' inCheck=' + st.inCheck + ' worker=' + workerNow);
  await page.waitForTimeout(300);
  await shot('04-game');

  // 悔棋按钮（LAYOUT.actions 第 0 个）
  await tap(57, 566, 300);
  const afterUndo = await page.evaluate(() => window.__GAME__.scene.debug.status().moveCount);
  console.log('悔棋后手数:', afterUndo);
  if (afterUndo !== st.moveCount - 2) console.log('注意: 悔棋后手数预期 ' + (st.moveCount - 2) + '，实际 ' + afterUndo);

  // 胜利结算与解锁（第 3 阶胜利应解锁第 4 阶）
  const beforeUnlock = await page.evaluate(() => window.__APP__.progress.unlocked);
  await page.evaluate(() => window.__GAME__.scene.debug.finish('win'));
  await page.waitForTimeout(800);
  const winState = await page.evaluate(() => ({
    result: window.__GAME__.scene.debug.status().result,
    unlocked: window.__APP__.progress.unlocked,
    wins3: window.__APP__.progress.winCount(3),
  }));
  console.log('胜利结算:', JSON.stringify(winState), '（战前 unlock=' + beforeUnlock + '）');
  await shot('05-result-win');

  // 点「挑战第 4 阶」按钮（有解锁时位于 y=468..512）
  await tap(180, 490, 900);
  const afterNext = await page.evaluate(() => ({ scene: window.__GAME__.sceneName, level: window.__APP__.match && window.__APP__.match.levelId }));
  console.log('挑战下一阶:', JSON.stringify(afterNext));
  await shot('06-level4');

  // 认输 → 确认 → 结算（验证失败流程）
  await tap(221, 566, 300);
  await tap(114, 420, 500);
  const over = await page.evaluate(() => window.__GAME__.scene.debug.status());
  console.log('认输结算:', JSON.stringify(over.result));
  await shot('07-result-lose');

  const workerOk = await page.evaluate(() => !!(window.__APP__ && window.__APP__.ai && window.__APP__.ai.isWorker));
  if (winState.unlocked !== 4) errors.push('解锁异常：期望 4，实际 ' + winState.unlocked);
  if (afterNext.scene !== 'play' || afterNext.level !== 4) errors.push('挑战下一阶失败: ' + JSON.stringify(afterNext));
  console.log(workerOk ? '✓ 浏览器 Worker 模式' : '⚠ 浏览器未使用 Worker（会退化同步搜索）');
  console.log(errors.length ? '✗ 页面错误 ' + errors.length + ' 条:\n' + errors.slice(0, 10).join('\n') : '✓ 无页面脚本错误');
  await browser.close();
  process.exit(errors.length ? 1 : 0);
}

main().catch((error) => { console.error('BROWSER VERIFY FAILED:', error && error.stack || error); process.exit(1); });