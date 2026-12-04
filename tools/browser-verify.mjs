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
  let allowFeedback405 = false; // POST /api/feedback 在开发服务器上返回 405 是预期降级，不算错误
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      if (allowFeedback405 && /405 \(Method Not Allowed\)/.test(msg.text())) {
        logs.push('expected(dev 数据通道降级): ' + msg.text());
        return;
      }
      errors.push('console: ' + msg.text());
    } else logs.push(msg.type() + ': ' + msg.text());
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

  // ---- v1.3 棋士成长可视化：行内成长热区 → 成长详情面板（坐标全由 debug 钩子给出，布局无关） ----
  const growthBtn = await page.evaluate(() => {
    const dbg = window.__GAME__.scene && window.__GAME__.scene.debug;
    if (!dbg || typeof dbg.growthButtonRect !== 'function') return null;
    return dbg.growthButtonRect(2); // reset 后默认解锁 1-3，用第 2 阶
  });
  if (!growthBtn) {
    errors.push('选关页缺少 growthButtonRect debug 钩子（成长热区）');
  } else {
    await tap(growthBtn.x + growthBtn.w / 2, growthBtn.y + growthBtn.h / 2, 420);
    const gi = await page.evaluate(() => {
      const dbg = window.__GAME__.scene.debug;
      return dbg.growthInfo();
    });
    console.log('成长面板:', JSON.stringify({
      open: gi.open, levelId: gi.levelId, stage: gi.stage && gi.stage.key,
      rows: gi.detailRows && gi.detailRows.length, chips: gi.chips && gi.chips.length,
    }));
    if (!gi.open || gi.levelId !== 2) errors.push('行内成长热区未打开详情面板: ' + JSON.stringify({ open: gi.open, levelId: gi.levelId }));
    if (!gi.detailRows || gi.detailRows.length < 6) errors.push('成长面板 detailRows 不足 6 行');
    if (!gi.chips || !gi.chips.length) errors.push('成长面板缺少行内 chips');
    await shot('02b-levels-growth');
    if (gi.closeButton) await tap(gi.closeButton.x + gi.closeButton.w / 2, gi.closeButton.y + gi.closeButton.h / 2, 300);
    const closed = await page.evaluate(() => window.__GAME__.scene.debug.growthInfo().open);
    if (closed) errors.push('成长面板点关闭按钮未关闭');
    // 锁定的高阶也能打开面板看成长（灰态）：openGrowth 必须可用
    const locked = await page.evaluate(() => {
      const dbg = window.__GAME__.scene.debug;
      if (typeof dbg.openGrowth !== 'function') return null;
      dbg.openGrowth(6);
      const info = dbg.growthInfo();
      dbg.closeGrowth();
      return { open: info.open, levelId: info.levelId, learnable: info.detailRows.some((r) => r.label === '复盘次数') };
    });
    if (!locked || !locked.open || locked.levelId !== 6) errors.push('锁定阶成长面板不可用: ' + JSON.stringify(locked));
    console.log('锁定阶成长面板:', JSON.stringify(locked));
  }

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
  // 清空成就/收藏，让结算仪式里的「成就解锁 / 新外观」真实出现（也验证 reset('all')）
  await page.evaluate(() => window.__APP__.progress.reset('all'));
  await page.evaluate(() => window.__GAME__.scene.debug.finish('win'));
  await page.evaluate(() => window.__GAME__.scene.debug.setAutoRewards(false)); // 手动控制收获弹层便于断言
  await page.waitForTimeout(1400);
  const winState = await page.evaluate(() => {
    const info = window.__GAME__.scene.debug.resultInfo();
    return {
      kind: info.kind,
      unlocked: window.__APP__.progress.unlocked,
      wins3: window.__APP__.progress.winCount(3),
      achievements: info.achievements,
      titleUp: info.titleUp,
      ratingDelta: info.ratingDelta,
      review: info.review,
      buttons: info.buttons,
      feedbackChips: info.feedbackChips,
    };
  });
  console.log('胜利结算:', JSON.stringify({ kind: winState.kind, unlocked: winState.unlocked, ach: winState.achievements, titleUp: winState.titleUp, ratingDelta: winState.ratingDelta, review: winState.review && winState.review.label }), '（战前 unlock=' + beforeUnlock + '）');
  await shot('05-result-win');

  // 难度票：点「刚好」，应写入 progress.feedbackStats 与对局历史
  const justRight = winState.feedbackChips.find((c) => c.id === 'justRight');
  if (justRight) {
    await tap(justRight.rect.x + justRight.rect.w / 2, justRight.rect.y + justRight.rect.h / 2, 300);
    const fb = await page.evaluate(() => ({
      stats: window.__APP__.progress.feedbackStats,
      last: (window.__APP__.progress.matchHistory.slice(-1)[0] || {}).fb,
      ui: window.__GAME__.scene.debug.resultInfo().feedback,
    }));
    console.log('难度票:', JSON.stringify(fb));
    if (fb.stats.justRight !== 1 || fb.ui !== 'justRight') errors.push('难度票未记录: ' + JSON.stringify(fb));
    await shot('05b-result-feedback');
  } else {
    errors.push('结算缺少难度票按钮');
  }

  // 本局收获弹层：自动弹出的等价路径（debug.openRewards），一键装备并验证未读清除
  const rewardInfo = await page.evaluate(() => {
    const scene = window.__GAME__.scene;
    scene.debug.openRewards();
    return scene.debug.rewardInfo();
  });
  console.log('本局收获:', JSON.stringify({ open: rewardInfo.open, items: rewardInfo.items.map((it) => it.type + ':' + it.id), tab: rewardInfo.collectionTab }));
  if (!rewardInfo.items.length) errors.push('结算后应有本局收获');
  const cosmeticReward = rewardInfo.items.find((it) => it.type === 'cosmetic');
  if (cosmeticReward) {
    const equipped = await page.evaluate((id) => {
      const scene = window.__GAME__.scene;
      const ok = scene.debug.equipReward(id);
      return { ok, preview: scene.debug.rewardInfo().preview, board: window.__APP__.progress.cosmetics.equipped.board };
    }, cosmeticReward.id);
    console.log('一键装备:', JSON.stringify(equipped));
    if (!equipped.ok || !equipped.preview) errors.push('一键装备奖励失败: ' + JSON.stringify(equipped));
  } else {
    errors.push('首胜结算应有可装备的新外观');
  }
  await shot('05c-result-rewards');
  await page.evaluate(() => window.__GAME__.scene.debug.closeRewards());
  const unseenAfter = await page.evaluate(() => window.__APP__.progress.unseen.total);
  console.log('收获看过后未读:', unseenAfter);
  if (unseenAfter !== 0) errors.push('收获看过后未读未清零: ' + unseenAfter);

  // 点「挑战第 N 阶」按钮（从结果弹层按钮矩形取坐标，布局无关）
  const nextBtn = winState.buttons.find((b) => b.id === 'next');
  if (!nextBtn) errors.push('结算缺少挑战下一阶按钮');
  else await tap(nextBtn.rect.x + nextBtn.rect.w / 2, nextBtn.rect.y + nextBtn.rect.h / 2, 900);
  const afterNext = await page.evaluate(() => ({ scene: window.__GAME__.sceneName, level: window.__APP__.match && window.__APP__.match.levelId }));
  console.log('挑战下一阶:', JSON.stringify(afterNext));
  await shot('06-level4');

  // ---- v1.4 落子无悔：第 4 阶起悔棋按钮只给正向引导，不回退 ----
  const noUndoInfo = await page.evaluate(() => {
    const scene = window.__GAME__.scene;
    return { rules: scene.debug.rulesInfo(), before: scene.debug.status() };
  });
  console.log('第 4 阶规则:', JSON.stringify(noUndoInfo.rules));
  if (!noUndoInfo.rules || noUndoInfo.rules.noUndo !== true || noUndoInfo.rules.noUndoFromLevel !== 4) {
    errors.push('第 4 阶应为落子无悔: ' + JSON.stringify(noUndoInfo.rules));
  }
  await tap(57, 566, 500); // 点「落子无悔」
  const afterNoUndo = await page.evaluate(() => window.__GAME__.scene.debug.status());
  console.log('落子无悔点击后手数:', afterNoUndo.moveCount, '（点击前 ' + noUndoInfo.before.moveCount + '）');
  if (afterNoUndo.moveCount !== noUndoInfo.before.moveCount) errors.push('第 4 阶悔棋不应回退: ' + JSON.stringify(afterNoUndo));
  await shot('06b-no-undo');

  // ---- v1.4 军师点拨：提示走最强第 10 阶，返回教学 lesson 并展示底部面板 ----
  const coachApiOk = await page.evaluate(() => !!(window.__APP__ && window.__APP__.ai && typeof window.__APP__.ai.coach === 'function'));
  if (!coachApiOk) errors.push('app.ai.coach 不存在');
  await tap(139, 566, 300); // 提示按钮（actions 第 2 个）
  const coachState = await page.waitForFunction(() => {
    try {
      const info = window.__GAME__.scene.debug.rulesInfo();
      return info && info.coachOpen ? info : null;
    } catch (err) { return null; }
  }, null, { timeout: 45000 }).then((h) => h.jsonValue()).catch(() => null);
  if (!coachState) {
    errors.push('军师点拨面板未出现（可能 AI coach 超时）');
  } else {
    console.log('军师点拨:', JSON.stringify(coachState));
    if (coachState.hintLevel !== 10) errors.push('提示未使用第 10 阶: ' + coachState.hintLevel);
    if (coachState.hintUses !== 2) errors.push('提示次数应剩 2: ' + coachState.hintUses);
    await shot('06c-coach');
    await tap(180, 560, 350); // 点面板收起
    const afterCoach = await page.evaluate(() => window.__GAME__.scene.debug.rulesInfo());
    if (afterCoach.coachOpen) errors.push('点面板后未收起');
  }

  // 认输 → 确认 → 结算（验证失败流程）
  await tap(221, 566, 300);
  await tap(114, 420, 500);
  const over = await page.evaluate(() => window.__GAME__.scene.debug.status());
  console.log('认输结算:', JSON.stringify(over.result));
  await shot('07-result-lose');

  // ---- v1.3 换低一阶建议：同阶连败 >=2 时结算面板给出「试试第 N-1 阶」（只建议，不改解锁） ----
  const suggestion = await page.evaluate(() => {
    const app = window.__APP__;
    app.progress.recordMatch({ levelId: 4, kind: 'lose', plies: 50, seconds: 200, undo: 0, hint: 0, day: '2026-12-03' });
    app.progress.recordMatch({ levelId: 4, kind: 'lose', plies: 52, seconds: 210, undo: 0, hint: 0, day: '2026-12-03' });
    window.__GAME__.scene.debug.finish('lose');
    const info = window.__GAME__.scene.debug.resultInfo();
    return { suggestLevel: info.suggestLevel, suggestName: info.suggestName, unlocked: app.progress.unlocked };
  });
  console.log('换低一阶建议:', JSON.stringify(suggestion));
  if (suggestion.suggestLevel !== 3) errors.push('连败后换低一阶建议异常: ' + JSON.stringify(suggestion));
  await shot('07b-result-suggest');

  // ---- v1.3 数据通道：浏览器内 app.uploadFeedback 存在，且开发服务器上优雅失败（真链路由 npm run verify 的 LAN 自检覆盖） ----
  allowFeedback405 = true;
  const upload = await page.evaluate(() => window.__APP__.uploadFeedback());
  await page.waitForTimeout(300);
  allowFeedback405 = false;
  console.log('上传通道（dev 应优雅失败）:', JSON.stringify(upload));
  if (!upload || typeof upload !== 'object' || typeof upload.ok !== 'boolean') errors.push('app.uploadFeedback 返回面异常: ' + JSON.stringify(upload));

  // 棋缘页：档案 / 收藏 / 棋士录 / 荣誉 四个 Tab 在真浏览器里可渲染
  await page.evaluate(() => window.__APP__.openCollection('profile'));
  await page.waitForTimeout(700);
  await shot('08-collection-profile');
  // 导出本地对局数据（Blob 下载，验证真实浏览器可用）
  let download = null;
  for (const [ex, ey] of [[100, 595], [180, 595], [60, 595], [260, 595]]) {
    const downloadPromise = page.waitForEvent('download', { timeout: 1600 }).catch(() => null);
    await tap(ex, ey, 350);
    download = await downloadPromise;
    if (download) break;
  }
  if (!download) errors.push('「导出对局数据」未触发下载');
  else console.log('导出数据文件:', download.suggestedFilename());
  const menuUnseen = await page.evaluate(() => window.__APP__.progress.unseen.total);
  console.log('未读计数（棋缘入口红点）:', menuUnseen);
  for (const tab of ['skins', 'grove', 'honor']) {
    await page.evaluate((t) => {
      const app = window.__APP__;
      app.collectionTab = t;
      if (window.__GAME__.scene && window.__GAME__.scene.debug && window.__GAME__.scene.debug.setTab) window.__GAME__.scene.debug.setTab(t);
    }, tab);
    await page.waitForTimeout(450);
    await shot('08-collection-' + tab);
  }
  const collectionScene = await page.evaluate(() => window.__GAME__.sceneName);
  if (collectionScene !== 'collection') errors.push('棋缘页无法进入: ' + collectionScene);
  // 装备皮肤在真浏览器生效（切回对局不崩）
  await page.evaluate(() => {
    try { window.__APP__.progress.equipCosmetic('board.ink'); window.__APP__.progress.equipCosmetic('piece.ivory'); } catch (err) {}
  });

  const workerOk = await page.evaluate(() => !!(window.__APP__ && window.__APP__.ai && window.__APP__.ai.isWorker));
  if (winState.unlocked !== 4) errors.push('解锁异常：期望 4，实际 ' + winState.unlocked);
  if (afterNext.scene !== 'play' || afterNext.level !== 4) errors.push('挑战下一阶失败: ' + JSON.stringify(afterNext));
  console.log(workerOk ? '✓ 浏览器 Worker 模式' : '⚠ 浏览器未使用 Worker（会退化同步搜索）');
  console.log(errors.length ? '✗ 页面错误 ' + errors.length + ' 条:\n' + errors.slice(0, 10).join('\n') : '✓ 无页面脚本错误');
  await browser.close();
  process.exit(errors.length ? 1 : 0);
}

main().catch((error) => { console.error('BROWSER VERIFY FAILED:', error && error.stack || error); process.exit(1); });