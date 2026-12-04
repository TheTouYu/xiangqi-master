#!/usr/bin/env node
// 真浏览器验收（开发期依赖 playwright，需先 npm i -D playwright && npx playwright install chromium）：
//   npm run dev（另开）后：node tools/browser-verify.mjs [--url http://127.0.0.1:5175/]
//   LAN 预览服：node tools/browser-verify.mjs --url http://127.0.0.1:8000/ --skip-upload（不写玩家 data）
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
  'skip-upload': { type: 'boolean', default: false },
  help: { type: 'boolean', default: false },
});
// LAN 预览服（8000 等非 dev 5175 目标）默认跳过真实上传：POST /api/feedback 会写入玩家数据文件，
// QA 的摆拍快照不应污染 data/feedback*.jsonl；dev 5175 保持原行为（405 优雅降级算预期）。
const skipUpload = args['skip-upload'] || !/:5175(?:\/|$)/.test(args.url);

const errors = [];
const logs = [];

function withTimeout(promise, ms, label) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error('超时: ' + label)), ms)),
  ]);
}

async function main() {
  if (args.help) { console.log('用法: node tools/browser-verify.mjs [--url http://127.0.0.1:5175/] [--skip-upload]'); return; }
  if (skipUpload) console.log('上传通道: 跳过真实上传（预览服/--skip-upload），仅断言 API 存在');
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

  // ---- v1.5-A 无悔引导：第 4 阶首次进入弹「棋士之约」卡 → 点「知道了」→ 老用户不再弹 ----
  const guide0 = await page.evaluate(() => window.__GAME__.scene.debug.guideInfo());
  console.log('无悔引导卡:', JSON.stringify({ open: guide0.open, seen: guide0.seen, button: guide0.button, enabled: guide0.enabled }));
  if (!guide0.open) errors.push('第 4 阶首次进入未弹「棋士之约」引导卡: ' + JSON.stringify(guide0));
  if (guide0.open && guide0.button) {
    await shot('06-level4-guide');
    await tap(guide0.button.x + guide0.button.w / 2, guide0.button.y + guide0.button.h / 2, 400); // 点「知道了」
  }
  const guide1 = await page.evaluate(() => window.__GAME__.scene.debug.guideInfo());
  if (guide1.open) errors.push('点「知道了」后引导卡未关闭: ' + JSON.stringify(guide1));
  if (!guide1.seen) errors.push('点「知道了」后未记入本地存档（seen=false）: ' + JSON.stringify(guide1));
  const guide2 = await page.evaluate(() => {
    window.__GAME__.scene.debug.setLevel(4); // 再次进入第 4 阶
    return window.__GAME__.scene.debug.guideInfo();
  });
  if (guide2.open) errors.push('看过一次后再次进入第 4 阶不应再弹引导卡: ' + JSON.stringify(guide2));

  // ---- v1.4 落子无悔 + v1.5-A 说明面板：第 4 阶按钮为锁形「落子无悔」，点击打开完整说明（非 toast），不回退 ----
  const noUndoInfo = await page.evaluate(() => {
    const scene = window.__GAME__.scene;
    return { rules: scene.debug.rulesInfo(), before: scene.debug.status() };
  });
  console.log('第 4 阶规则:', JSON.stringify(noUndoInfo.rules));
  if (!noUndoInfo.rules || noUndoInfo.rules.noUndo !== true || noUndoInfo.rules.noUndoFromLevel !== 4) {
    errors.push('第 4 阶应为落子无悔: ' + JSON.stringify(noUndoInfo.rules));
  }
  await tap(57, 566, 450); // 点锁形「落子无悔」（LAYOUT.actions 第 0 个）
  const helpState = await page.evaluate(() => ({
    guide: window.__GAME__.scene.debug.guideInfo(),
    moveCount: window.__GAME__.scene.debug.status().moveCount,
  }));
  console.log('落子无悔说明面板:', JSON.stringify({ helpOpen: helpState.guide.helpOpen, moveCount: helpState.moveCount }));
  if (!helpState.guide.helpOpen) errors.push('点「落子无悔」未打开完整说明面板（helpOpen=false）: ' + JSON.stringify(helpState.guide));
  if (helpState.moveCount !== noUndoInfo.before.moveCount) errors.push('第 4 阶悔棋/说明面板不应回退棋局: ' + JSON.stringify(helpState));
  await shot('06b-no-undo-help');
  await tap(180, 500, 300); // 点任意处关闭说明面板
  const helpClosed = await page.evaluate(() => window.__GAME__.scene.debug.guideInfo().helpOpen);
  if (helpClosed) errors.push('点任意处未关闭落子无悔说明面板');
  const afterNoUndo = await page.evaluate(() => window.__GAME__.scene.debug.status());
  console.log('落子无悔点击后手数:', afterNoUndo.moveCount, '（点击前 ' + noUndoInfo.before.moveCount + '）');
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

  // ---- v1.3 数据通道：浏览器内 app.uploadFeedback 存在；dev 上应优雅失败，预览服上跳过真实上传（不写玩家数据文件） ----
  if (skipUpload) {
    const uploadApi = await page.evaluate(() => typeof window.__APP__.uploadFeedback === 'function');
    console.log('上传通道: 预览/跳传模式，仅断言 app.uploadFeedback 存在 =', uploadApi);
    if (!uploadApi) errors.push('app.uploadFeedback 不存在');
  } else {
    allowFeedback405 = true;
    const upload = await page.evaluate(() => window.__APP__.uploadFeedback());
    await page.waitForTimeout(300);
    allowFeedback405 = false;
    console.log('上传通道（dev 应优雅失败）:', JSON.stringify(upload));
    if (!upload || typeof upload !== 'object' || typeof upload.ok !== 'boolean') errors.push('app.uploadFeedback 返回面异常: ' + JSON.stringify(upload));
  }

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

  // ===========================================================================
  // v1.5-A 批次 A：对局 HUD 头像框 / 悔棋之约二次确认 / 和棋原因 + 本局棋谱 / moves 导出
  // ===========================================================================
  const INITIAL_FEN = 'rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w - - 0 1';

  // (1) 对局 HUD：解锁 6 阶并装备 frame.gold，头像外圈绘制金色头像框；无被将军小胶囊、手风不重复、时钟完整
  await page.evaluate(() => {
    const app = window.__APP__;
    app.progress.reset('all');
    for (let id = 1; id <= 6; id += 1) app.progress.recordWin(id);
    app.progress.equipCosmetic('board.ink');
    app.progress.equipCosmetic('piece.porcelain');
    app.progress.equipCosmetic('frame.gold');
    app.startMatch(6);
  });
  await page.waitForTimeout(800);
  const hud = await page.evaluate((fen) => {
    const scene = window.__GAME__.scene;
    scene.debug.setAutoAi(false);
    scene.debug.setGuideSeen(true);
    scene.debug.setLevel(6);
    scene.debug.loadFen(fen);
    scene.debug.setProfile({ mood: { key: 'good', label: '手风正顺', qi: 60, quote: '' } });
    return scene.debug.hudInfo();
  }, INITIAL_FEN);
  console.log('v1.5-A 对局 HUD:', JSON.stringify({ playerFrame: hud.playerFrame, checkChip: hud.checkChip, subParts: hud.subParts, clock: [hud.clockRed, hud.clockBlack] }));
  if (hud.playerFrame !== 'frame.gold') errors.push('对局 HUD 未使用已装备头像框 frame.gold: ' + JSON.stringify(hud));
  if (hud.checkChip !== false) errors.push('被将军小胶囊应移除（hudInfo.checkChip=false）: ' + JSON.stringify(hud));
  if (hud.subParts.join('·').includes('手风手风')) errors.push('手风文案重复拼接: ' + JSON.stringify(hud.subParts));
  if (!/^\d{2}:\d{2}$/.test(hud.clockRed) || !/^\d{2}:\d{2}$/.test(hud.clockBlack)) errors.push('HUD 时钟不完整: ' + JSON.stringify(hud));
  await shot('09-hud-frame');

  // (1b) 将军提示链路（v1.5-A givesCheck 修复后）：我方给将 → toast「将军！」+ 被将方 inCheck + 棋谱「!」
  const CHECK_GIVE_FEN = '4k4/9/9/9/9/R8/9/9/9/3K5 w - - 0 1';
  const checkGive = await page.evaluate((fen) => {
    const scene = window.__GAME__.scene;
    scene.debug.setGuideSeen(true);
    scene.debug.setLevel(3);
    scene.debug.loadFen(fen);
    const ok = scene.debug.playUserMove(45, 49); // 红车 a5 → e5 将军
    return { ok, toast: scene.debug.toastInfo(), status: scene.debug.status() };
  }, CHECK_GIVE_FEN);
  console.log('将军提示:', JSON.stringify({ ok: checkGive.ok, toast: checkGive.toast.text, inCheck: checkGive.status.inCheck, turn: checkGive.status.turn }));
  if (!checkGive.ok) errors.push('构造将军落子失败');
  if (checkGive.toast.text !== '将军！') errors.push('我方将军对方未出现「将军！」提示: ' + JSON.stringify(checkGive.toast));
  if (checkGive.status.inCheck !== true) errors.push('将军走后应处于被将状态（inCheck=true）: ' + JSON.stringify(checkGive.status));
  await shot('09b-check-give');

  // (2) 悔棋之约二次确认：继续对局 → 棋局与 restarts 都不变；确认重开 → 手数归零且 restarts+1
  await page.evaluate(() => {
    const app = window.__APP__;
    app.progress.reset('all');
    app.progress.recordMatch({ levelId: 5, kind: 'win', plies: 44, seconds: 120, undo: 0, hint: 0, day: '2026-12-03' }); // clean5 = 一子定乾坤
    app.startMatch(3);
  });
  await page.waitForTimeout(700);
  const honorBase = await page.evaluate((fen) => {
    const scene = window.__GAME__.scene;
    scene.debug.setAutoAi(false);
    scene.debug.setGuideSeen(true);
    scene.debug.loadFen(fen);
    scene.debug.playUserMove(70, 67);
    return { honor: scene.debug.honorInfo(), moveCount: scene.debug.status().moveCount };
  }, INITIAL_FEN);
  console.log('悔棋之约基线:', JSON.stringify(honorBase));
  if (honorBase.honor.active !== true) errors.push('达成 clean5 后悔棋之约应生效: ' + JSON.stringify(honorBase.honor));
  await tap(57, 566, 400); // 点悔棋 → 应弹「落子无悔之约」二次确认
  const honorConfirm = await page.evaluate(() => ({ honor: window.__GAME__.scene.debug.honorInfo(), moveCount: window.__GAME__.scene.debug.status().moveCount }));
  console.log('悔棋之约二次确认:', JSON.stringify({ confirmType: honorConfirm.honor.confirmType, moveCount: honorConfirm.moveCount }));
  if (honorConfirm.honor.confirmType !== 'restart') errors.push('点悔棋应弹「落子无悔之约」二次确认: ' + JSON.stringify(honorConfirm.honor));
  if (honorConfirm.moveCount !== honorBase.moveCount) errors.push('二次确认弹出时不应改变手数');
  await shot('09c-honor-confirm');
  await tap(246, 420, 400); // 点「继续对局」
  const honorKeep = await page.evaluate(() => ({
    confirmType: window.__GAME__.scene.debug.honorInfo().confirmType,
    moveCount: window.__GAME__.scene.debug.status().moveCount,
    restarts: window.__APP__.progress.stats.restarts,
  }));
  console.log('继续对局:', JSON.stringify(honorKeep));
  if (honorKeep.confirmType) errors.push('点「继续对局」后确认框未关闭: ' + JSON.stringify(honorKeep));
  if (honorKeep.moveCount !== honorBase.moveCount) errors.push('点「继续对局」不应改变手数: ' + JSON.stringify(honorKeep));
  if (honorKeep.restarts !== honorBase.honor.restarts) errors.push('未确认重开不应记录 restarts: ' + JSON.stringify(honorKeep));
  await tap(57, 566, 300); // 再次点悔棋
  await tap(114, 420, 500); // 点「确认重开」
  const honorRestart = await page.evaluate(() => ({ moveCount: window.__GAME__.scene.debug.status().moveCount, restarts: window.__APP__.progress.stats.restarts, levelId: window.__GAME__.scene.debug.status().levelId }));
  console.log('确认重开:', JSON.stringify(honorRestart));
  if (honorRestart.moveCount !== 0) errors.push('确认重开后手数应归零: ' + JSON.stringify(honorRestart));
  if (honorRestart.levelId !== 3) errors.push('确认重开后应仍停在第 3 阶: ' + JSON.stringify(honorRestart));
  if (honorRestart.restarts !== honorBase.honor.restarts + 1) errors.push('确认重开后 restarts 应 +1: ' + JSON.stringify(honorRestart));

  // (3) 和棋原因 +「本局棋谱」：三次重复局面 / 自然限着已满都要写明原因，棋谱入口可开可关
  await page.evaluate((fen) => {
    const scene = window.__GAME__.scene;
    scene.debug.setLevel(3);
    scene.debug.loadFen(fen);
    scene.debug.playUserMove(64, 67);
    scene.debug.playUserMove(1, 20);
    scene.debug.finish('draw', true, 'repetition');
    scene.debug.setAutoRewards(false);
  }, INITIAL_FEN);
  await page.waitForTimeout(1500); // 结算仪式：按钮 0.9s 后淡入
  const drawInfo = await page.evaluate(() => window.__GAME__.scene.debug.resultInfo());
  console.log('和棋结算（三次重复）:', JSON.stringify({ kind: drawInfo.kind, reasonTitle: drawInfo.reasonTitle, reasonText: drawInfo.reasonText, buttons: (drawInfo.buttons || []).map((b) => b.id) }));
  if (drawInfo.kind !== 'draw') errors.push('和棋结算 kind 应为 draw: ' + JSON.stringify(drawInfo));
  if (drawInfo.reasonTitle !== '三次重复局面') errors.push('三次重复局面原因文案缺失: ' + JSON.stringify(drawInfo.reasonTitle));
  const recordBtn = (drawInfo.buttons || []).find((b) => b.id === 'record');
  if (!recordBtn) errors.push('和棋结算缺少「本局棋谱」按钮: ' + JSON.stringify((drawInfo.buttons || []).map((b) => b.id)));
  await shot('09d-result-draw-repetition');
  if (recordBtn) await tap(recordBtn.rect.x + recordBtn.rect.w / 2, recordBtn.rect.y + recordBtn.rect.h / 2, 400);
  const recordInfo = await page.evaluate(() => window.__GAME__.scene.debug.recordInfo());
  console.log('本局棋谱:', JSON.stringify({ open: recordInfo.open, total: recordInfo.total, pages: recordInfo.pages, front: recordInfo.front }));
  if (!recordInfo.open) errors.push('点「本局棋谱」未打开棋谱面板: ' + JSON.stringify(recordInfo));
  if (recordInfo.total < 2) errors.push('棋谱面板应含逐手记录: ' + JSON.stringify(recordInfo));
  await shot('09e-record-panel');
  if (recordInfo.close) await tap(recordInfo.close.x + recordInfo.close.w / 2, recordInfo.close.y + recordInfo.close.h / 2, 300);
  const recordClosed = await page.evaluate(() => window.__GAME__.scene.debug.recordInfo().open);
  if (recordClosed) errors.push('点「收起棋谱」未关闭棋谱面板');
  const move50 = await page.evaluate((fen) => {
    const scene = window.__GAME__.scene;
    scene.debug.setLevel(3);
    scene.debug.loadFen(fen);
    scene.debug.playUserMove(64, 67);
    scene.debug.finish('draw', true, 'move50');
    scene.debug.setAutoRewards(false);
    return scene.debug.resultInfo();
  }, INITIAL_FEN);
  console.log('和棋结算（自然限着）:', JSON.stringify({ kind: move50.kind, reasonTitle: move50.reasonTitle }));
  if (move50.reasonTitle !== '自然限着已满') errors.push('自然限着原因文案缺失: ' + JSON.stringify(move50.reasonTitle));

  // (3b) 长将判负：真实长将 9 手触发，结算大字「长将判负」，负局按钮不应有「本局棋谱」
  const longcheck = await page.evaluate((fen) => {
    const scene = window.__GAME__.scene;
    scene.debug.setLevel(3);
    scene.debug.loadFen(fen);
    const seq = [[45, 49], [4, 5], [49, 50], [5, 4], [50, 49], [4, 5], [49, 50], [5, 4], [50, 49]];
    for (const [from, to] of seq) scene.debug.playUserMove(from, to);
    const info = scene.debug.resultInfo();
    return { kind: info.kind, reason: info.reason, reasonTitle: info.reasonTitle, reasonText: info.reasonText, buttons: (info.buttons || []).map((b) => b.id) };
  }, CHECK_GIVE_FEN);
  console.log('长将判负:', JSON.stringify(longcheck));
  if (longcheck.reason !== 'longcheck' || longcheck.kind !== 'lose') errors.push('长将判负结算异常: ' + JSON.stringify(longcheck));
  if (longcheck.reasonTitle !== '长将判负') errors.push('长将判负原因文案缺失: ' + JSON.stringify(longcheck.reasonTitle));
  if ((longcheck.buttons || []).includes('record')) errors.push('长将判负（负局）不应出现「本局棋谱」按钮: ' + JSON.stringify(longcheck.buttons));

  // (4) 导出含 moves：走 2 手后结算，导出数据最近一局应带中文逐手棋谱
  const exported = await page.evaluate((fen) => {
    const scene = window.__GAME__.scene;
    scene.debug.setLevel(3);
    scene.debug.loadFen(fen);
    scene.debug.playUserMove(64, 67);
    scene.debug.playUserMove(1, 20);
    scene.debug.finish('win', true);
    const data = window.__APP__.progress.exportData();
    const last = data.matchHistory[data.matchHistory.length - 1] || {};
    return { moves: last.moves, kind: last.kind, reason: last.reason };
  }, INITIAL_FEN);
  console.log('导出最近一局 moves:', JSON.stringify(exported));
  if (!Array.isArray(exported.moves) || exported.moves.length !== 2) errors.push('导出数据最近一局 moves 长度应为 2: ' + JSON.stringify(exported));
  else if (!exported.moves.some((m) => /[炮马兵车相仕帅]/.test(String(m)))) errors.push('导出 moves 应为中文记谱: ' + JSON.stringify(exported.moves));

  const workerOk = await page.evaluate(() => !!(window.__APP__ && window.__APP__.ai && window.__APP__.ai.isWorker));
  if (winState.unlocked !== 4) errors.push('解锁异常：期望 4，实际 ' + winState.unlocked);
  if (afterNext.scene !== 'play' || afterNext.level !== 4) errors.push('挑战下一阶失败: ' + JSON.stringify(afterNext));
  console.log(workerOk ? '✓ 浏览器 Worker 模式' : '⚠ 浏览器未使用 Worker（会退化同步搜索）');
  console.log(errors.length ? '✗ 页面错误 ' + errors.length + ' 条:\n' + errors.slice(0, 10).join('\n') : '✓ 无页面脚本错误');
  await browser.close();
  process.exit(errors.length ? 1 : 0);
}

main().catch((error) => { console.error('BROWSER VERIFY FAILED:', error && error.stack || error); process.exit(1); });