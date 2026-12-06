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
  // v1.5-B（契约 §16.4）：条件曲线拉长后第 3 局胜利才解锁第一件外观（水墨宣纸）—— 先补 2 局胜，
  // 并把前置两局的未读标为已看，保证「本局收获」只统计本局、看完后未读归零。
  await page.evaluate(() => {
    const p = window.__APP__.progress;
    // v1.7-C：先通关 1、2 阶，并把第 3 阶打到 III 段（两次快棋胜 300 分）；
    // 本局胜利 = 「在 III 段击败」→ 通关第 3 阶并解锁第 4 阶。
    p.recordWin(1);
    p.recordWin(2);
    // 标准档两次胜 ≈ 235 分（III 段未满 300），本局标准胜再 +60 左右 → 通关且本局有正积分
    p.recordMatch({ levelId: 3, kind: 'win', plies: 20, seconds: 60, day: '2026-12-03', timeControl: 'standard' });
    p.recordMatch({ levelId: 3, kind: 'win', plies: 20, seconds: 60, day: '2026-12-03', timeControl: 'standard' });
    p.markAllSeen();
  });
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
      points: info.points,
      segment: info.segment,
      timeControl: info.timeControl,
      buttons: info.buttons,
      feedbackChips: info.feedbackChips,
    };
  });
  console.log('胜利结算:', JSON.stringify({ kind: winState.kind, unlocked: winState.unlocked, ach: winState.achievements, titleUp: winState.titleUp, ratingDelta: winState.ratingDelta, points: winState.points, segment: winState.segment }), '（战前 unlock=' + beforeUnlock + '）');
  if (!winState.points || !(winState.points.gained > 0)) errors.push('v1.7-C 结算缺少段位积分信息: ' + JSON.stringify(winState.points));
  if (!winState.points || winState.points.clearedNow !== true) errors.push('v1.7-C III 段击败应触发通关: ' + JSON.stringify(winState.points));
  if (winState.points && winState.points.segmentAfter !== 3) errors.push('v1.7-C 通关时应在 III 段: ' + JSON.stringify(winState.points));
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
    // v1.5-B（契约 §16.4）：单局最多解锁 1 件外观 + 条件曲线拉长 —— 继续多打几局把更高稀有度的鎏金蟠龙补出来
    for (let i = 0; i < 20 && !app.progress.cosmetics.owned.includes('frame.gold'); i += 1) {
      app.progress.recordMatch({ levelId: 1 + (i % 6), kind: 'win', plies: 30, seconds: 60, undo: 0, hint: 0, day: '2026-12-03' });
    }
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

  // (2) v1.9 悔棋修复：1-3 阶点「悔棋」只回退一手（即使已达成一子定乾坤，也不再变重开）
  await page.evaluate(() => {
    const app = window.__APP__;
    app.progress.reset('all');
    app.progress.recordMatch({ levelId: 5, kind: 'win', plies: 44, seconds: 120, undo: 0, hint: 0, day: '2026-12-03' }); // clean5 = 一子定乾坤
    app.startMatch(3);
  });
  await page.waitForTimeout(700);
  // F-20261205-08 回归：必须摆 2 个回合再点悔棋——只摆 1 回合时 buggy（整局弹回开局）与正确行为重合，
  // 旧 E2E 正是因为只摆 1 回合而一直全绿。这里断言「回退一个回合 + FEN 精确回到上一回合自己行棋前」。
  const undoBase = await page.evaluate((fen) => {
    const scene = window.__GAME__.scene;
    scene.debug.setAutoAi(false);
    scene.debug.setGuideSeen(true);
    scene.debug.loadFen(fen);
    const play = (from, to) => { if (!scene.debug.playUserMove(from, to)) throw new Error('非法着法 ' + from + '->' + to); };
    play(54, 45); play(0, 9); // 第 1 回合
    const fenAfterRound1 = scene.debug.status().fen;
    play(45, 36); play(1, 18); // 第 2 回合
    return { undo: scene.debug.undoInfo(), moveCount: scene.debug.status().moveCount, fenAfterRound1 };
  }, INITIAL_FEN);
  console.log('悔棋基线:', JSON.stringify(undoBase));
  if (undoBase.undo.label !== '悔棋') errors.push('1-3 阶按钮应为「悔棋」: ' + JSON.stringify(undoBase.undo));
  if (undoBase.undo.available !== true) errors.push('1-3 阶悔棋应可用: ' + JSON.stringify(undoBase.undo));
  if (undoBase.moveCount !== 4) errors.push('悔棋基线应为 2 个回合（4 手）: ' + JSON.stringify(undoBase));
  await tap(57, 566, 400); // 点悔棋
  const undoAfter = await page.evaluate(() => ({
    undo: window.__GAME__.scene.debug.undoInfo(),
    moveCount: window.__GAME__.scene.debug.status().moveCount,
    turn: window.__GAME__.scene.debug.status().turn,
    fen: window.__GAME__.scene.debug.status().fen,
    restarts: window.__APP__.progress.stats.restarts,
  }));
  console.log('点悔棋:', JSON.stringify(undoAfter));
  if (undoAfter.undo.confirmType) errors.push('点悔棋不应弹重开确认: ' + JSON.stringify(undoAfter.undo));
  if (undoAfter.moveCount !== 2) errors.push('悔棋应只回退一个回合（4 手 → 2 手），不得整局回开局: ' + JSON.stringify(undoAfter));
  if (undoAfter.fen !== undoBase.fenAfterRound1) errors.push('悔棋后 FEN 应等于上一回合自己行棋前: ' + undoAfter.fen + ' vs ' + undoBase.fenAfterRound1);
  if (undoAfter.turn !== 'red') errors.push('悔棋后应轮到红方: ' + JSON.stringify(undoAfter));
  if (undoAfter.restarts !== 0) errors.push('悔棋不得记录重开: ' + undoAfter.restarts);
  await shot('09c-undo-low-level');
  // 连续悔棋：再点一次才回到开局
  await tap(57, 566, 400);
  const undoTwice = await page.evaluate(() => ({
    moveCount: window.__GAME__.scene.debug.status().moveCount,
    fen: window.__GAME__.scene.debug.status().fen,
  }));
  if (undoTwice.moveCount !== 0) errors.push('连续第二次悔棋应回到开局: ' + JSON.stringify(undoTwice));
  await shot('09c2-undo-twice');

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

  // ===========================================================================
  // v1.5-B 批次 B（契约 §16.7）：军师 3 步推演 / 战报大字 / 对局动效 / 特效皮肤 /
  // 收藏「特效」分类 + 设置第 5 行 / 结算单局最多 1 件外观 + 下一件外观进度。
  // 坐标一律由 debug 钩子给出（重播/收起热区、分类/卡片/开关 rect），不硬编码易碎布局坐标。
  // ===========================================================================
  const B_CHECK_GIVE_FEN = '4k4/9/9/9/9/R8/9/9/9/3K5 w - - 0 1';
  const B_CHECK_TAKE_FEN = '4k4/9/9/9/9/9/9/9/r8/4K4 b - - 0 1';
  const B_CAPTURE_FEN = '3k5/9/9/9/9/R3n4/9/9/9/4K4 w - - 0 1';
  const B_MATE_FEN = '3k5/9/2R1R4/9/9/9/9/9/9/4K4 w - - 0 1';
  const B_RESULT_MATE_FEN = '4k4/3RR4/5R3/9/9/9/9/9/9/4K4 b - - 0 1';
  // 3 步双方推演 lesson（与 src/ai/coach.js 的 Lesson 形状一致；①炮二平五 ②马8进7 ③马二进三）
  const B_COACH_LESSON = {
    from: 70, to: 67, notation: '炮二平五', verdict: '抢占中路，先手在握',
    tags: ['制中', '先手'],
    reasons: [
      { icon: '攻', text: '炮镇中路，遥指中军' },
      { icon: '理', text: '引擎推演 9 层，此手最稳' },
    ],
    line: [{ side: 'black', notation: '马8进7' }],
    tip: '车炮占要道，威力才发挥',
    phase: 'opening', mate: null, score: 40,
    steps: [
      { side: 'red', from: 70, to: 67, notation: '炮二平五', captured: null, capturedLabel: null, check: false, mate: false },
      { side: 'black', from: 7, to: 24, notation: '马8进7', captured: null, capturedLabel: null, check: false, mate: false },
      { side: 'red', from: 88, to: 69, notation: '马二进三', captured: null, capturedLabel: null, check: false, mate: false },
    ],
  };

  // 进入干净的第 3 阶对局（当前可能停在上一步的结算态；startMatch 会重新 enter）
  await page.evaluate(() => window.__APP__.startMatch(3));
  await page.waitForTimeout(900);
  let bScene = await page.evaluate(() => window.__GAME__.sceneName);
  if (bScene !== 'play') {
    await page.evaluate(() => window.__APP__.go('play'));
    await page.waitForTimeout(800);
    bScene = await page.evaluate(() => window.__GAME__.sceneName);
  }
  if (bScene !== 'play') throw new Error('v1.5-B 无法进入对局场景: ' + bScene);
  const bLevel = await page.evaluate(() => {
    const scene = window.__GAME__.scene;
    scene.debug.setAutoAi(false);
    scene.debug.setAnimating(false);
    scene.debug.setGuideSeen(true);
    scene.debug.setLevel(3);
    return scene.debug.status().levelId;
  });
  if (bLevel !== 3) errors.push('v1.5-B 对局应停在第 3 阶，实际 ' + bLevel);

  // (1) 军师推演：lesson.steps=3 → 固定揭示 ①②③ → 重播热区可重播 → 点面板收起
  const forecast0 = await page.evaluate((lesson) => {
    const dbg = window.__GAME__.scene.debug;
    dbg.loadFen('rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w - - 0 1');
    dbg.playUserMove(70, 67); // 炮二平五
    dbg.playUserMove(7, 24);  // 马8进7
    dbg.setCoach(lesson, 2);
    const info = dbg.forecastInfo();
    return {
      steps: info.steps, reveal: info.reveal, forced: info.forced, title: info.title,
      replay: info.replay, dismiss: info.dismiss,
      stepsData: info.stepsData.map((s) => s.side + ':' + s.notation),
      coachOpen: dbg.rulesInfo().coachOpen,
    };
  }, B_COACH_LESSON);
  console.log('v1.5-B 军师推演:', JSON.stringify({ steps: forecast0.steps, title: forecast0.title, replay: forecast0.replay, dismiss: forecast0.dismiss, stepsData: forecast0.stepsData }));
  if (forecast0.steps !== 3) errors.push('军师推演层未识别 3 步 steps: ' + JSON.stringify(forecast0.stepsData));
  if (!forecast0.coachOpen) errors.push('setCoach(lesson) 后底部面板未打开');
  if (forecast0.title !== '军师推演 · 3 步') errors.push('推演层标题异常: ' + forecast0.title);
  if (!forecast0.replay || forecast0.replay.w < 30) errors.push('推演层缺少可点「重播推演」热区: ' + JSON.stringify(forecast0.replay));
  const bReveals = await page.evaluate(() => {
    const dbg = window.__GAME__.scene.debug;
    const out = [];
    for (const n of [1, 2, 3]) { dbg.setForecastReveal(n); out.push(dbg.forecastInfo().reveal); }
    return out;
  });
  console.log('推演揭示步数:', JSON.stringify(bReveals));
  if (bReveals[0] !== 1 || bReveals[1] !== 2 || bReveals[2] !== 3) errors.push('setForecastReveal 1/2/3 揭示步数异常: ' + JSON.stringify(bReveals));
  await tap(forecast0.replay.x + forecast0.replay.w / 2, forecast0.replay.y + forecast0.replay.h / 2, 150); // 点「重播推演」
  const bReplay = await page.evaluate(() => {
    const dbg = window.__GAME__.scene.debug;
    const info = dbg.forecastInfo();
    return { forced: info.forced, reveal: info.reveal, steps: info.steps, coachOpen: dbg.rulesInfo().coachOpen };
  });
  console.log('推演重播:', JSON.stringify(bReplay));
  if (bReplay.forced !== null) errors.push('点「重播推演」后 forced 应恢复 null（时间驱动）: ' + JSON.stringify(bReplay));
  if (!bReplay.coachOpen || bReplay.steps !== 3) errors.push('重播后军师推演不应关闭: ' + JSON.stringify(bReplay));
  if (bReplay.reveal >= 3) errors.push('点「重播推演」后揭示应从 ① 重新开始（reveal<3）: ' + JSON.stringify(bReplay));
  await page.evaluate(() => window.__GAME__.scene.debug.setForecastReveal(3)); // 截图固定为 3 步全亮
  await page.waitForTimeout(120);
  await shot('10-forecast-step3');
  const forecastDismiss = await page.evaluate(() => {
    const dbg = window.__GAME__.scene.debug;
    return { dismiss: dbg.forecastInfo().dismiss, coachOpen: dbg.rulesInfo().coachOpen };
  });
  if (forecastDismiss.dismiss) await tap(forecastDismiss.dismiss.x + forecastDismiss.dismiss.w / 2, forecastDismiss.dismiss.y + forecastDismiss.dismiss.h / 2, 250);
  const bForecastClosed = await page.evaluate(() => ({
    coachOpen: window.__GAME__.scene.debug.rulesInfo().coachOpen,
    steps: window.__GAME__.scene.debug.forecastInfo().steps,
  }));
  console.log('推演收起:', JSON.stringify(bForecastClosed));
  if (bForecastClosed.coachOpen || bForecastClosed.steps !== 0) errors.push('点面板收起后军师推演未关闭: ' + JSON.stringify(bForecastClosed));

  // (2) 战报大字：真实走子触发 将军「将！」/ 被将「解将！」/ 吃大子「吃！」/ 绝杀「绝杀！」
  const B_BATTLES = [
    { key: 'check-give', fen: B_CHECK_GIVE_FEN, from: 45, to: 49, kind: 'check-give', big: '将！' },
    { key: 'check-take', fen: B_CHECK_TAKE_FEN, from: 72, to: 76, kind: 'check-take', big: '解将！' },
    { key: 'capture', fen: B_CAPTURE_FEN, from: 45, to: 49, kind: 'capture', big: '吃！' },
    { key: 'mate', fen: B_MATE_FEN, from: 20, to: 21, kind: 'mate', big: '绝杀！' },
  ];
  for (const cs of B_BATTLES) {
    const b = await page.evaluate((c) => {
      const dbg = window.__GAME__.scene.debug;
      dbg.setAutoAi(false);
      dbg.setAnimating(false);
      dbg.loadFen(c.fen);
      dbg.battleClear();
      const ok = dbg.playUserMove(c.from, c.to);
      const info = dbg.battleInfo();
      return {
        ok,
        kind: info.active ? info.active.kind : null,
        big: info.active ? info.active.big : null,
        small: info.active ? info.active.small : null,
        reduced: info.reduced,
        effect: info.effect,
        shake: info.shake,
        result: dbg.status().result,
      };
    }, cs);
    console.log('战报[' + cs.key + ']:', JSON.stringify({ ok: b.ok, kind: b.kind, big: b.big, small: b.small, reduced: b.reduced, shake: b.shake }));
    if (!b.ok) errors.push('战报用例 ' + cs.key + ' 真实走子被拒绝');
    if (b.kind !== cs.kind || b.big !== cs.big) errors.push('战报用例 ' + cs.key + ' 大字/类型异常: ' + JSON.stringify({ kind: b.kind, big: b.big }));
    if (b.reduced !== false) errors.push('默认开动效时 battleInfo().reduced 应为 false: ' + JSON.stringify(b));
    if (!b.shake || ['x', 'y', 'rot'].some((k) => typeof b.shake[k] !== 'number')) errors.push('战报抖动应含数值 x/y/rot: ' + JSON.stringify(b.shake));
    else if (Math.abs(b.shake.x) + Math.abs(b.shake.y) + Math.abs(b.shake.rot) === 0) errors.push('默认动效下战报抖动不应恒为 0: ' + JSON.stringify(b.shake));
    if (cs.key === 'mate' && (!b.result || b.result.kind !== 'win')) errors.push('绝杀后结算 kind 应为 win: ' + JSON.stringify(b.result));
    await page.waitForTimeout(80);
    await shot('10-battle-' + cs.key);
  }

  // (3) 对局动效开关：关闭 → reduced=true、shake 恒 0、effectInfo().motion=false；再开回 true
  const bMotionOff = await page.evaluate(() => {
    const scene = window.__GAME__.scene;
    const dbg = scene.debug;
    window.__APP__.settings.setMotion(false);
    dbg.setLevel(3);
    dbg.battleClear();
    dbg.battleFx('check-give'); // 确定性注入一条战报（不依赖对局时序）
    const bi = dbg.battleInfo();
    return {
      reduced: bi.reduced, shake: bi.shake, kind: bi.active ? bi.active.kind : null,
      effect: dbg.effectInfo(), hudMotion: dbg.hudInfo().motion,
    };
  });
  console.log('关闭对局动效:', JSON.stringify(bMotionOff));
  if (bMotionOff.reduced !== true) errors.push('关闭「对局动效」后 battleInfo().reduced 应为 true: ' + JSON.stringify(bMotionOff));
  if (!bMotionOff.shake || bMotionOff.shake.x !== 0 || bMotionOff.shake.y !== 0 || bMotionOff.shake.rot !== 0) errors.push('关闭「对局动效」后抖动应恒为 {0,0,0}: ' + JSON.stringify(bMotionOff.shake));
  if (!bMotionOff.effect || bMotionOff.effect.motion !== false) errors.push('关闭「对局动效」后 effectInfo().motion 应为 false: ' + JSON.stringify(bMotionOff.effect));
  if (bMotionOff.hudMotion !== false) errors.push('关闭「对局动效」后 hudInfo().motion 应为 false: ' + JSON.stringify(bMotionOff.hudMotion));
  if (bMotionOff.kind !== 'check-give') errors.push('关闭动效时注入的战报未生效: ' + JSON.stringify(bMotionOff.kind));
  await shot('10-battle-reduced');
  const bMotionOn = await page.evaluate(() => {
    const scene = window.__GAME__.scene;
    const dbg = scene.debug;
    window.__APP__.settings.setMotion(true);
    dbg.battleClear();
    dbg.battleFx('mate');
    const bi = dbg.battleInfo();
    return { reduced: bi.reduced, motion: dbg.effectInfo().motion, kind: bi.active ? bi.active.kind : null };
  });
  console.log('恢复对局动效:', JSON.stringify(bMotionOn));
  if (bMotionOn.reduced !== false || bMotionOn.motion !== true) errors.push('重新开启「对局动效」后 reduced/motion 未恢复: ' + JSON.stringify(bMotionOn));

  // (4) 特效皮肤：累计吃子 20 解锁「墨溅」fx.ink → 装备 → 真实战报 effectInfo().applied 生效 → 换回「闪击」
  const bInk = await page.evaluate(() => {
    const app = window.__APP__;
    app.progress.reset('all');
    app.progress.recordMatch({ levelId: 1, kind: 'win', reason: 'checkmate', plies: 30, seconds: 60, captures: 20, mateDelivered: false, checked: 0, day: '2026-12-01' });
    const owned = app.progress.cosmetics.owned.includes('fx.ink');
    const equipOk = app.progress.equipCosmetic('fx.ink');
    return { owned, equipOk, equipped: app.progress.cosmetics.equipped.effect };
  });
  console.log('解锁/装备特效皮肤:', JSON.stringify(bInk));
  if (!bInk.owned) errors.push('累计吃子 20 未解锁「墨溅」fx.ink');
  if (!bInk.equipOk || bInk.equipped !== 'fx.ink') errors.push('装备 fx.ink 失败: ' + JSON.stringify(bInk));
  const bInkApplied = await page.evaluate((fen) => {
    const dbg = window.__GAME__.scene.debug;
    dbg.setLevel(3);
    dbg.loadFen(fen);
    dbg.battleClear();
    const ok = dbg.playUserMove(45, 49);
    const bi = dbg.battleInfo();
    return { ok, kind: bi.active ? bi.active.kind : null, effect: bi.effect, applied: dbg.effectInfo().applied, equipped: dbg.effectInfo().equipped };
  }, B_CHECK_GIVE_FEN);
  console.log('特效皮肤生效:', JSON.stringify(bInkApplied));
  if (!bInkApplied.ok) errors.push('特效皮肤用例真实走子被拒绝');
  if (bInkApplied.applied !== 'fx.ink' || bInkApplied.effect !== 'fx.ink') errors.push('战报未使用已装备特效皮肤 fx.ink: ' + JSON.stringify(bInkApplied));
  await shot('10-battle-ink');
  const bFlash = await page.evaluate(() => {
    const app = window.__APP__;
    const ok = app.progress.equipCosmetic('fx.flash');
    const dbg = window.__GAME__.scene.debug;
    dbg.battleClear();
    dbg.battleFx('check-give');
    return { ok, applied: dbg.effectInfo().applied, battleEffect: dbg.battleInfo().effect, hudEffect: dbg.hudInfo().effect };
  });
  console.log('切回默认特效:', JSON.stringify(bFlash));
  if (!bFlash.ok || bFlash.applied !== 'fx.flash' || bFlash.battleEffect !== 'fx.flash') errors.push('切回默认特效 fx.flash 后未生效: ' + JSON.stringify(bFlash));

  // (5) 收藏页：第 4 类「特效」可点可装备；棋力档案设置第 5 行「对局动效」存在且可点
  await page.evaluate(() => {
    const app = window.__APP__;
    app.progress.reset('all');
    app.progress.recordMatch({ levelId: 1, kind: 'win', reason: 'checkmate', plies: 30, seconds: 60, captures: 20, mateDelivered: false, checked: 0, day: '2026-12-01' }); // 解锁 fx.ink
    app.openCollection('skins');
  });
  await page.waitForTimeout(900);
  const bColl0 = await page.evaluate(() => {
    const dbg = window.__GAME__.scene.debug;
    return {
      scene: window.__GAME__.sceneName,
      cats: dbg.categoryRects().map((c) => ({ id: c.id, label: c.label, x: c.x, y: c.y, w: c.w, h: c.h })),
      category: dbg.getCategory(),
    };
  });
  console.log('收藏页分类:', JSON.stringify({ scene: bColl0.scene, category: bColl0.category, cats: bColl0.cats.map((c) => c.id + ':' + c.label) }));
  if (bColl0.scene !== 'collection') errors.push('v1.5-B 收藏页无法进入: ' + bColl0.scene);
  const effectCat = (bColl0.cats || []).find((c) => c.id === 'effect');
  if (!effectCat || !effectCat.w || !effectCat.h) errors.push('收藏页缺少第 4 类「特效」分类热区: ' + JSON.stringify(bColl0.cats));
  if (effectCat) await tap(effectCat.x + effectCat.w / 2, effectCat.y + effectCat.h / 2, 350); // 真实点按分类
  const bColl1 = await page.evaluate(() => {
    const dbg = window.__GAME__.scene.debug;
    return {
      category: dbg.getCategory(),
      cards: dbg.cardRects().map((c) => ({ id: c.id, type: c.type, unlocked: c.unlocked, equipped: c.equipped, x: c.x, y: c.y, w: c.w, h: c.h })),
    };
  });
  console.log('收藏「特效」分类:', JSON.stringify({ category: bColl1.category, cards: bColl1.cards.map((c) => c.id + (c.unlocked ? '(已解锁)' : '(锁)')) }));
  if (bColl1.category !== 'effect') errors.push('点按第 4 类「特效」后分类未切换: ' + bColl1.category);
  const effectCards = bColl1.cards || [];
  const needEffects = ['fx.flash', 'fx.ink', 'fx.seal', 'fx.ripple'];
  if (effectCards.length !== needEffects.length) errors.push('特效分类卡片数应为 4: ' + JSON.stringify(effectCards.map((c) => c.id)));
  for (const id of needEffects) {
    const card = effectCards.find((c) => c.id === id);
    if (!card) errors.push('特效分类缺少卡片 ' + id);
    else if (!card.w || !card.h) errors.push('特效卡片 ' + id + ' 热区无效: ' + JSON.stringify(card));
  }
  const inkCard = effectCards.find((c) => c.id === 'fx.ink');
  if (!inkCard || !inkCard.unlocked) errors.push('累计吃子 20 后「墨溅」卡片应已解锁: ' + JSON.stringify(inkCard));
  if (inkCard && inkCard.unlocked) {
    await tap(inkCard.x + inkCard.w / 2, inkCard.y + inkCard.h / 2, 350); // 点按已解锁特效 = 装备
    const bEquip = await page.evaluate(() => ({ effect: window.__APP__.progress.cosmetics.equipped.effect, category: window.__GAME__.scene.debug.getCategory() }));
    console.log('点按特效卡片装备:', JSON.stringify(bEquip));
    if (bEquip.effect !== 'fx.ink') errors.push('点按已解锁「墨溅」卡片未装备: ' + JSON.stringify(bEquip));
  }
  await shot('10-collection-effects');
  await page.evaluate(() => window.__GAME__.scene.debug.setTab('profile'));
  await page.waitForTimeout(400);
  const bSettings = await page.evaluate(() => {
    const dbg = window.__GAME__.scene.debug;
    const info = dbg.settingsInfo();
    return { motion: info.motion, toggles: info.toggles, tab: dbg.getTab() };
  });
  console.log('设置面板:', JSON.stringify({ tab: bSettings.tab, motion: bSettings.motion, toggles: Object.keys(bSettings.toggles || {}) }));
  if (typeof bSettings.motion !== 'boolean') errors.push('collection.debug.settingsInfo() 缺少 motion 字段: ' + JSON.stringify(bSettings));
  const motionToggle = bSettings.toggles && bSettings.toggles.motion;
  if (!motionToggle || !motionToggle.w || !motionToggle.h) errors.push('设置面板缺少第 5 行「对局动效」开关热区: ' + JSON.stringify(bSettings.toggles));
  else {
    await shot('10-settings-motion');
    await tap(motionToggle.x + motionToggle.w / 2, motionToggle.y + motionToggle.h / 2, 300); // 真实点按第 5 行开关
    const bToggleOff = await page.evaluate(() => ({ motion: window.__APP__.settings.motion, ui: window.__GAME__.scene.debug.settingsInfo().motion }));
    console.log('点按第 5 行「对局动效」:', JSON.stringify(bToggleOff));
    if (bToggleOff.motion !== false || bToggleOff.ui !== false) errors.push('点按设置第 5 行「对局动效」未关闭动效: ' + JSON.stringify(bToggleOff));
    await tap(motionToggle.x + motionToggle.w / 2, motionToggle.y + motionToggle.h / 2, 300);
    const bToggleOn = await page.evaluate(() => ({ motion: window.__APP__.settings.motion, ui: window.__GAME__.scene.debug.settingsInfo().motion }));
    if (bToggleOn.motion !== true || bToggleOn.ui !== true) errors.push('再次点按设置第 5 行「对局动效」未恢复: ' + JSON.stringify(bToggleOn));
  }
  await page.evaluate(() => { try { window.__APP__.settings.setMotion(true); } catch (err) { /* 恢复默认 */ } });

  // (5c) v1.9 背景音乐：设置面板「背景音乐」开关 + 用户手势后 BGM 调度运行
  const bMusic = await page.evaluate(() => {
    const dbg = window.__GAME__.scene.debug;
    const info = dbg.settingsInfo();
    const app = window.__APP__;
    return {
      ui: info.music,
      toggle: info.toggles && info.toggles.music,
      settings: app.settings.music,
      music: app.music && typeof app.music.debugInfo === 'function' ? app.music.debugInfo() : null,
    };
  });
  console.log('背景音乐:', JSON.stringify(bMusic));
  if (typeof bMusic.ui !== 'boolean') errors.push('settingsInfo 缺少背景音乐字段: ' + JSON.stringify(bMusic));
  if (bMusic.ui !== (bMusic.settings !== false)) errors.push('设置面板背景音乐状态不一致: ' + JSON.stringify(bMusic));
  if (!bMusic.toggle || !bMusic.toggle.w || !bMusic.toggle.h) errors.push('设置面板缺少背景音乐开关热区: ' + JSON.stringify(bMusic));
  if (!bMusic.music) errors.push('app.music 未集成（debugInfo 不可用）: ' + JSON.stringify(bMusic));
  else {
    if (bMusic.music.enabled !== true) errors.push('背景音乐默认应开启: ' + JSON.stringify(bMusic.music));
    if (bMusic.music.ctxState === 'running' && !bMusic.music.running) errors.push('音频已解锁但 BGM 未运行: ' + JSON.stringify(bMusic.music));
  }
  await shot('10b-settings-music');
  if (bMusic.toggle) {
    await tap(bMusic.toggle.x + bMusic.toggle.w / 2, bMusic.toggle.y + bMusic.toggle.h / 2, 350);
    const bMusicOff = await page.evaluate(() => ({ settings: window.__APP__.settings.music, debug: window.__APP__.music.debugInfo(), ui: window.__GAME__.scene.debug.settingsInfo().music }));
    console.log('关闭背景音乐:', JSON.stringify(bMusicOff));
    if (bMusicOff.settings !== false || bMusicOff.ui !== false) errors.push('点按背景音乐未关闭: ' + JSON.stringify(bMusicOff));
    if (bMusicOff.debug && bMusicOff.debug.running) errors.push('背景音乐关闭后不应继续调度: ' + JSON.stringify(bMusicOff.debug));
    await tap(bMusic.toggle.x + bMusic.toggle.w / 2, bMusic.toggle.y + bMusic.toggle.h / 2, 350);
    const bMusicOn = await page.evaluate(() => ({ settings: window.__APP__.settings.music, ui: window.__GAME__.scene.debug.settingsInfo().music }));
    console.log('再次开启背景音乐:', JSON.stringify(bMusicOn));
    if (bMusicOn.settings !== true || bMusicOn.ui !== true) errors.push('再次点按背景音乐未恢复: ' + JSON.stringify(bMusicOn));
  }

  // (6) 结算：先播 2 局胜，第 3 阶 finish('win') → 单局最多 1 件外观 + 下一件外观进度（结算/收获弹层）
  await page.evaluate(() => {
    const app = window.__APP__;
    app.progress.reset('all');
    app.progress.recordMatch({ levelId: 1, kind: 'win', plies: 30, seconds: 60, undo: 0, hint: 0, day: '2026-12-01' });
    app.progress.recordMatch({ levelId: 2, kind: 'win', plies: 30, seconds: 60, undo: 0, hint: 0, day: '2026-12-01' });
    app.startMatch(3);
  });
  await page.waitForTimeout(900);
  let bResultScene = await page.evaluate(() => window.__GAME__.sceneName);
  if (bResultScene !== 'play') {
    await page.evaluate(() => window.__APP__.go('play'));
    await page.waitForTimeout(800);
    bResultScene = await page.evaluate(() => window.__GAME__.sceneName);
  }
  if (bResultScene !== 'play') throw new Error('v1.5-B 结算场景无法进入对局: ' + bResultScene);
  const bResult = await page.evaluate((fen) => {
    const dbg = window.__GAME__.scene.debug;
    dbg.setAutoAi(false);
    dbg.setAnimating(false);
    dbg.setLevel(3);
    dbg.loadFen(fen);
    dbg.finish('win', true, 'checkmate');
    dbg.setAutoRewards(false);
    const info = dbg.resultInfo();
    const ri = dbg.rewardInfo();
    return {
      kind: info.kind, cosmetics: info.cosmetics,
      nextCosmetic: info.nextCosmetic, cosmeticsQueued: info.cosmeticsQueued,
      rewardNextCosmetic: ri.nextCosmetic, rewardOpen: ri.open,
    };
  }, B_RESULT_MATE_FEN);
  console.log('v1.5-B 结算:', JSON.stringify(bResult));
  if (bResult.kind !== 'win') errors.push('v1.5-B 结算 kind 应为 win: ' + JSON.stringify(bResult.kind));
  if (!Array.isArray(bResult.cosmetics) || bResult.cosmetics.length !== 1) errors.push('单局最多 1 件外观断言失败: ' + JSON.stringify(bResult.cosmetics));
  if (!bResult.nextCosmetic || !bResult.nextCosmetic.id) errors.push('结算缺少「下一件外观」进度: ' + JSON.stringify(bResult.nextCosmetic));
  if (!bResult.rewardNextCosmetic || !bResult.rewardNextCosmetic.id) errors.push('收获弹层缺少「下一件外观」进度: ' + JSON.stringify(bResult.rewardNextCosmetic));
  await page.waitForTimeout(700); // 结算仪式淡入
  await shot('10-result-unlock-next');
  const bRewards = await page.evaluate(() => {
    const dbg = window.__GAME__.scene.debug;
    dbg.openRewards();
    const ri = dbg.rewardInfo();
    return { open: ri.open, nextCosmetic: ri.nextCosmetic, items: ri.items.map((it) => it.type + ':' + it.id) };
  });
  await page.waitForTimeout(400);
  console.log('本局收获（v1.5-B）:', JSON.stringify({ open: bRewards.open, next: bRewards.nextCosmetic && bRewards.nextCosmetic.id, items: bRewards.items }));
  if (!bRewards.open) errors.push('结算后「本局收获」弹层未打开: ' + JSON.stringify(bRewards));
  if (!bRewards.nextCosmetic || !bRewards.nextCosmetic.id) errors.push('收获弹层「下一件外观」进度缺失: ' + JSON.stringify(bRewards));
  await shot('10-result-rewards-next');
  await page.evaluate(() => window.__GAME__.scene.debug.closeRewards());
  console.log('v1.5-B 步骤完成: 军师推演 / 战报大字 / 对局动效 / 特效皮肤 / 收藏特效 / 结算单局 1 件外观');



  // ---- v1.7-C/B 选关页：三段进度 + 时间档 segmented 控件（真实点击） ----
  await page.evaluate(() => {
    const app = window.__APP__;
    app.progress.reset('all');
    app.progress.recordWin(1);
    app.progress.recordWin(2);
    app.progress.recordMatch({ levelId: 3, kind: 'win', reason: 'checkmate', plies: 30, seconds: 60, timeControl: 'fast', day: '2026-12-01' });
    app.settings.setTimeControl('fast');
    app.go('levels');
  });
  await page.waitForTimeout(900);
  const lvInfo = await page.evaluate(() => {
    const dbg = window.__GAME__.scene.debug;
    return { levels: dbg.levelsInfo(), tc: dbg.timeControlInfo() };
  });
  console.log('选关页段位/时间档:', JSON.stringify({ rows: lvInfo.levels.rows.map((r) => [r.levelId, r.status, r.segment, r.points, r.lockHint || '']), tc: lvInfo.tc.current.id }));
  if (!lvInfo.levels || lvInfo.levels.rows.length !== 10) errors.push('选关页应暴露 10 阶段位行: ' + JSON.stringify(lvInfo.levels && lvInfo.levels.rows.length));
  const row3 = lvInfo.levels.rows.find((r) => r.levelId === 3);
  const row4 = lvInfo.levels.rows.find((r) => r.levelId === 4);
  if (!row3 || row3.status !== 'challenge' || row3.points <= 100 || row3.points >= 300) errors.push('第 3 阶应为进行中（100<points<300）: ' + JSON.stringify(row3));
  if (!row4 || row4.status !== 'locked' || !row4.lockHint) errors.push('第 4 阶应锁定并给出解锁条件: ' + JSON.stringify(row4));
  if (lvInfo.tc.current.id !== 'fast') errors.push('时间档应持久化为快棋: ' + lvInfo.tc.current.id);
  const longOpt = lvInfo.tc.options.find((o) => o.id === 'long');
  if (!longOpt || !longOpt.rect || !longOpt.rect.w) errors.push('时间档缺少长考选项热区');
  else {
    await tap(longOpt.rect.x + longOpt.rect.w / 2, longOpt.rect.y + longOpt.rect.h / 2, 350);
    const tcAfter = await page.evaluate(() => ({ stored: window.__APP__.settings.timeControl, scene: window.__GAME__.sceneName, tc: window.__GAME__.scene.debug.timeControlInfo().current.id }));
    console.log('点选长考:', JSON.stringify(tcAfter));
    if (tcAfter.stored !== 'long' || tcAfter.tc !== 'long') errors.push('点按时间档未持久化为长考: ' + JSON.stringify(tcAfter));
    if (tcAfter.scene !== 'levels') errors.push('点时间档不应离开选关页: ' + tcAfter.scene);
  }
  const row3Tap = lvInfo.levels.rows.find((r) => r.levelId === 3);
  await tap(row3Tap.rect.x + row3Tap.rect.w / 2, row3Tap.rect.y + row3Tap.rect.h / 2, 900);
  const lvStart = await page.evaluate(() => ({ scene: window.__GAME__.sceneName, level: window.__APP__.match && window.__APP__.match.levelId, tc: window.__APP__.match && window.__APP__.match.timeControl }));
  console.log('点棋阶行开局:', JSON.stringify(lvStart));
  if (lvStart.scene !== 'play' || lvStart.level !== 3 || lvStart.tc !== 'long') errors.push('点第 3 阶应用当前时间档开局失败: ' + JSON.stringify(lvStart));
  await shot('11-levels-segments');
  await page.evaluate(() => { window.__APP__.settings.setTimeControl('standard'); });

  // ---- v1.9.2 时间档：快棋 5 分包干 → 总时间用尽转每步保底 30s → 单步超时判负 ----
  await page.evaluate(() => {
    const app = window.__APP__;
    app.progress.reset('all');
    app.settings.setTimeControl('fast');
    app.startMatch(2);
  });
  await page.waitForTimeout(900);
  const tInfo = await page.evaluate(() => {
    const dbg = window.__GAME__.scene.debug;
    dbg.setAutoAi(false);
    dbg.setAnimating(false);
    dbg.loadFen('rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w - - 0 1');
    return { ti: dbg.timeInfo(), hud: dbg.hudInfo() };
  });
  console.log('时间档（快棋）:', JSON.stringify({ control: tInfo.ti.control, move: tInfo.ti.move, clockRed: tInfo.hud.clockRed, timeControl: tInfo.hud.timeControl }));
  if (!tInfo.ti || !tInfo.ti.control || tInfo.ti.control.id !== 'fast') errors.push('快棋时间档未生效: ' + JSON.stringify(tInfo.ti && tInfo.ti.control));
  if (tInfo.ti.control.main !== 300 || tInfo.ti.control.moveLimit !== 60) errors.push('快棋参数应为总时间 300s / 每步 60s: ' + JSON.stringify(tInfo.ti.control));
  if (tInfo.ti.control.openingMoveLimit !== 30 || tInfo.ti.control.floorLimit !== 30) errors.push('快棋开局/保底应为 30 秒: ' + JSON.stringify(tInfo.ti.control));
  if (!tInfo.ti.move || tInfo.ti.move.limit !== 30 || tInfo.ti.move.active !== true) errors.push('快棋开局每步倒计时应为 30 秒: ' + JSON.stringify(tInfo.ti.move));
  if (tInfo.hud.moveLimit !== 30 || tInfo.hud.moveActive !== true) errors.push('HUD 每步倒计时字段异常: ' + JSON.stringify({ limit: tInfo.hud.moveLimit, left: tInfo.hud.moveLeft, active: tInfo.hud.moveActive }));
  if (!/^0[45]:\d{2}$/.test(tInfo.hud.clockRed)) errors.push('快棋 HUD 时钟应为 05:xx/04:xx: ' + tInfo.hud.clockRed);
  if (tInfo.ti.red.main < 295 || tInfo.ti.red.main > 300) errors.push('快棋初始剩余时间应≈300s: ' + tInfo.ti.red.main);
  const tAdd = await page.evaluate(() => {
    const dbg = window.__GAME__.scene.debug;
    dbg.setClock(300, 300);
    dbg.playUserMove(64, 67);
    const afterRed = dbg.timeInfo();
    dbg.playUserMove(1, 20); // 黑方走一步，让红方行棋（随后扣红方总时间验证保底）
    return { red: afterRed.red.main, turn: afterRed.active };
  });
  console.log('走子计时（无加秒）:', JSON.stringify({ red: tAdd.red, turn: tAdd.turn }));
  if (!(tAdd.red > 295 && tAdd.red <= 300)) errors.push('走子不应回补时间（期望 ≈300）: ' + tAdd.red);
  await page.evaluate(() => { window.__GAME__.scene.debug.setClock(0.01, 100); });
  await page.waitForTimeout(800);
  const tFloor = await page.evaluate(() => {
    const dbg = window.__GAME__.scene.debug;
    return { info: dbg.resultInfo(), ti: dbg.timeInfo(), move: dbg.moveClockInfo(), hud: dbg.hudInfo() };
  });
  console.log('总时间用尽（保底）:', JSON.stringify({ kind: tFloor.info.kind, red: tFloor.ti.red, move: tFloor.move, timeFloor: tFloor.hud.timeFloor }));
  if (tFloor.info.kind !== null) errors.push('总时间用尽不应判负: ' + JSON.stringify(tFloor.info));
  if (!tFloor.ti.red.floor || tFloor.ti.move.limit !== 30 || tFloor.move.floor !== true) errors.push('总时间用尽后未进入每步保底 30 秒: ' + JSON.stringify({ red: tFloor.ti.red, move: tFloor.move }));
  await shot('11-time-floor');
  await page.evaluate(() => { window.__GAME__.scene.debug.setMoveClock(0.05); });
  await page.waitForFunction(() => window.__GAME__.scene.debug.resultInfo().reason === 'moveTimeout', { timeout: 4000 }).catch(() => errors.push('保底时间耗尽未触发每步超时判负'));
  const tTimeout = await page.evaluate(() => ({ info: window.__GAME__.scene.debug.resultInfo(), last: window.__APP__.progress.matchHistory.slice(-1)[0] }));
  console.log('保底超时结算:', JSON.stringify({ kind: tTimeout.info.kind, reason: tTimeout.info.reason, tc: tTimeout.last && tTimeout.last.tc }));
  if (tTimeout.info.kind !== 'lose' || tTimeout.info.reason !== 'moveTimeout') errors.push('保底超时判负异常: ' + JSON.stringify(tTimeout.info));
  if (!tTimeout.last || tTimeout.last.tc !== 'fast') errors.push('对局历史未记录 timeControl: ' + JSON.stringify(tTimeout.last));
  await shot('11-time-timeout');
  await page.evaluate(() => { window.__APP__.settings.setTimeControl('standard'); });

  // ---- v1.9.2 每步上限：HUD 倒计时（开局 30s / 档位 120s）→ 耗尽 → 每步超时判负 ----
  await page.evaluate(() => {
    const app = window.__APP__;
    app.settings.setTimeControl('standard');
    app.startMatch(3);
  });
  await page.waitForTimeout(800);
  const moveBase = await page.evaluate((fen) => {
    const dbg = window.__GAME__.scene.debug;
    dbg.setAutoAi(false);
    dbg.setAnimating(false);
    dbg.loadFen(fen);
    return { move: dbg.moveClockInfo(), hud: dbg.hudInfo(), ti: dbg.timeInfo() };
  }, 'rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w - - 0 1');
  console.log('每步上限基线:', JSON.stringify({ move: moveBase.move, control: moveBase.ti && moveBase.ti.control }));
  if (moveBase.ti.control.moveLimit !== 120) errors.push('标准档常规每步上限应为 120 秒: ' + JSON.stringify(moveBase.ti.control));
  if (moveBase.move.limit !== 30 || moveBase.move.left > 30) errors.push('标准档开局每步应为 30 秒: ' + JSON.stringify(moveBase.move));
  if (moveBase.move.active !== true) errors.push('红方行棋时每步倒计时应生效: ' + JSON.stringify(moveBase.move));
  if (moveBase.hud.moveLimit !== 30 || moveBase.hud.moveActive !== true) errors.push('HUD 缺少每步倒计时字段: ' + JSON.stringify({ limit: moveBase.hud.moveLimit, active: moveBase.hud.moveActive }));
  await page.evaluate(() => { window.__GAME__.scene.debug.setMoveClock(0.05); });
  await page.waitForFunction(() => window.__GAME__.scene.debug.resultInfo().reason === 'moveTimeout', { timeout: 4000 }).catch(() => errors.push('每步倒计时耗尽未触发判负'));
  const moveTimeoutInfo = await page.evaluate(() => window.__GAME__.scene.debug.resultInfo());
  console.log('每步超时结算:', JSON.stringify({ kind: moveTimeoutInfo.kind, reason: moveTimeoutInfo.reason, title: moveTimeoutInfo.reasonTitle }));
  if (moveTimeoutInfo.kind !== 'lose' || moveTimeoutInfo.reason !== 'moveTimeout') errors.push('每步超时判负异常: ' + JSON.stringify(moveTimeoutInfo));
  if (moveTimeoutInfo.reasonTitle !== '每步超时') errors.push('每步超时原因文案缺失: ' + JSON.stringify(moveTimeoutInfo.reasonTitle));
  await shot('11b-move-timeout');

  // ---- v1.7-C 段位积分：快棋 3 胜通关第 3 阶；标准/长考倍率与不降段（单元已覆盖，这里验证真实存档链路） ----
  const segRes = await page.evaluate(() => {
    const p = window.__APP__.progress;
    p.reset('all');
    const wins = [];
    for (let i = 0; i < 3; i += 1) {
      const r = p.recordMatch({ levelId: 3, kind: 'win', plies: 20, seconds: 60, day: '2026-12-05', timeControl: 'fast' });
      wins.push({ gained: r.points.gained, segBefore: r.points.segmentBefore, segAfter: r.points.segmentAfter, cleared: r.levelCleared });
    }
    const beforeLose = p.levelPoints(3);
    p.recordMatch({ levelId: 3, kind: 'lose', plies: 30, seconds: 60, day: '2026-12-05', timeControl: 'standard' });
    return {
      wins,
      unlocked: p.unlocked,
      points: p.levelPoints(3),
      segment: p.segment(3),
      cleared: p.isCleared(3),
      beforeLose,
      afterLose: p.levelPoints(3),
      history: p.matchHistory.slice(-2).map((m) => ({ tc: m.tc, pts: m.pts })),
    };
  });
  console.log('段位积分（快棋 ×3）:', JSON.stringify(segRes));
  if (segRes.unlocked !== 4 || segRes.cleared !== true) errors.push('快棋 3 胜应通关第 3 阶并解锁第 4 阶: ' + JSON.stringify(segRes));
  if (segRes.wins.slice(0, 2).some((w) => !(w.gained > 100))) errors.push('快棋前两胜单局积分应 >100（倍率 1.3）: ' + JSON.stringify(segRes.wins));
  if (segRes.wins.some((w) => w.gained < 0)) errors.push('胜局积分不应为负: ' + JSON.stringify(segRes.wins));
  if (segRes.afterLose >= segRes.beforeLose) errors.push('失败应扣 20 分进度: ' + JSON.stringify(segRes));
  if (!segRes.history.every((m) => m.tc)) errors.push('对局历史应记录时间档: ' + JSON.stringify(segRes.history));

  // ---- v1.7-A 战败复盘：真实点击入口 → 下一步 → 胜负手 chip → 军师指点（worker）→ 关闭 ----
  await page.evaluate(() => {
    const app = window.__APP__;
    app.progress.reset('all');
    app.settings.setTimeControl('standard');
    app.startMatch(3);
  });
  await page.waitForTimeout(900);
  const rvBase = await page.evaluate(() => {
    const dbg = window.__GAME__.scene.debug;
    dbg.setAutoAi(false);
    dbg.setAnimating(false);
    const seq = [[85, 76], [19, 82], [64, 67], [1, 20], [88, 69], [0, 1], [89, 88], [33, 42]];
    for (const [from, to] of seq) dbg.playUserMove(from, to);
    dbg.finish('lose', true, 'checkmate');
    dbg.setAutoRewards(false);
    return dbg.reviewInfo();
  });
  console.log('复盘入口:', JSON.stringify({ total: rvBase.total, open: rvBase.open, moments: rvBase.keyMoments.map((m) => m.kind + '@' + m.ply) }));
  if (rvBase.total !== 8) errors.push('复盘总手数应为 8: ' + rvBase.total);
  if (!rvBase.keyMoments.some((m) => m.kind === 'blunder')) errors.push('复盘应识别第 1 手为败着: ' + JSON.stringify(rvBase.keyMoments));
  await page.waitForTimeout(900);
  await tap(rvBase.entryRect.x + rvBase.entryRect.w / 2, rvBase.entryRect.y + rvBase.entryRect.h / 2, 500);
  const rvOpen = await page.evaluate(() => window.__GAME__.scene.debug.reviewInfo());
  console.log('复盘打开:', JSON.stringify({ open: rvOpen.open, step: rvOpen.step, total: rvOpen.total }));
  if (!rvOpen.open || rvOpen.step !== 0) errors.push('点「复盘本局」未打开复盘: ' + JSON.stringify({ open: rvOpen.open, step: rvOpen.step }));
  await shot('12-review-open');
  await tap(rvOpen.buttons.next.x + rvOpen.buttons.next.w / 2, rvOpen.buttons.next.y + rvOpen.buttons.next.h / 2, 350);
  const rvNext = await page.evaluate(() => window.__GAME__.scene.debug.reviewInfo());
  if (rvNext.step !== 1) errors.push('复盘「下一步」未推进到第 1 手: ' + rvNext.step);
  const blunderChip = rvNext.buttons.chips.find((c) => c.kind === 'blunder');
  if (!blunderChip) errors.push('复盘缺少败着 chip');
  else {
    await tap(blunderChip.x + blunderChip.w / 2, blunderChip.y + blunderChip.h / 2, 350);
    const rvJump = await page.evaluate(() => window.__GAME__.scene.debug.reviewInfo());
    console.log('跳转胜负手:', JSON.stringify({ step: rvJump.step, notation: rvJump.notation }));
    if (rvJump.step !== blunderChip.ply) errors.push('点胜负手 chip 未跳转: ' + JSON.stringify({ want: blunderChip.ply, got: rvJump.step }));
    // 军师指点（真实 worker，等待 hint 出现或失败收起）
    const hintBtn = rvJump.buttons.hint;
    if (!hintBtn) errors.push('玩家手复盘缺少「军师指点」按钮');
    else {
      await tap(hintBtn.x + hintBtn.w / 2, hintBtn.y + hintBtn.h / 2, 300);
      await page.waitForFunction(() => {
        const r = window.__GAME__.scene.debug.reviewInfo();
        return (r.hint && r.hint.from !== undefined) || r.hintLoading === false;
      }, { timeout: 12000 }).catch(() => errors.push('复盘军师指点 12s 内未返回'));
      await page.waitForTimeout(200);
      const rvHint = await page.evaluate(() => window.__GAME__.scene.debug.reviewInfo());
      console.log('复盘军师指点:', JSON.stringify({ hint: rvHint.hint, loading: rvHint.hintLoading }));
      await shot('12-review-hint');
    }
  }
  const rvForClose = await page.evaluate(() => window.__GAME__.scene.debug.reviewInfo());
  const closeRect = rvForClose.buttons && rvForClose.buttons.close;
  if (closeRect) await tap(closeRect.x + closeRect.w / 2, closeRect.y + closeRect.h / 2, 350);
  const rvClosed = await page.evaluate(() => ({ open: window.__GAME__.scene.debug.reviewInfo().open, kind: window.__GAME__.scene.debug.resultInfo().kind, unlocked: window.__APP__.progress.unlocked }));
  console.log('复盘关闭:', JSON.stringify(rvClosed));
  if (rvClosed.open) errors.push('点「关闭」后复盘未关闭');
  if (rvClosed.kind !== 'lose') errors.push('复盘不应改变结算结果: ' + rvClosed.kind);

  const workerOk = await page.evaluate(() => !!(window.__APP__ && window.__APP__.ai && window.__APP__.ai.isWorker));
  if (winState.unlocked !== 4) errors.push('解锁异常：期望 4，实际 ' + winState.unlocked);
  if (afterNext.scene !== 'play' || afterNext.level !== 4) errors.push('挑战下一阶失败: ' + JSON.stringify(afterNext));
  console.log(workerOk ? '✓ 浏览器 Worker 模式' : '⚠ 浏览器未使用 Worker（会退化同步搜索）');
  console.log(errors.length ? '✗ 页面错误 ' + errors.length + ' 条:\n' + errors.slice(0, 10).join('\n') : '✓ 无页面脚本错误');
  await browser.close();
  process.exit(errors.length ? 1 : 0);
}

main().catch((error) => { console.error('BROWSER VERIFY FAILED:', error && error.stack || error); process.exit(1); });