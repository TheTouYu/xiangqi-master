#!/usr/bin/env node
// 交付自检：文件/引擎导出/AI 合法着法/规则 perft/无头截图，汇总 shots/verify.json。
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { nowIso, gitShortHash } from './lib/common.mjs';
import { renderInputs, testInputs } from './lib/evidence.mjs';
import { validateSnapshotEvidence, validateTestEvidence } from './lib/evidence-check.mjs';

const ROOT = resolve(process.cwd());
const OUT = join(ROOT, 'shots');
const results = [];
const checks = [];

/** Windows 下 ESM 动态 import 必须走 file:// URL；盘符绝对路径会报 protocol 'c:'。 */
function load(modulePath) {
  return import(pathToFileURL(modulePath).href);
}

function check(name, ok, detail = '') {
  checks.push({ name, ok: !!ok, detail });
  console.log((ok ? '  ✓ ' : '  ✗ ') + name + (detail ? ' — ' + detail : ''));
}

function run(name, command, args = [], { timeout = 240000 } = {}) {
  const started = Date.now();
  const res = spawnSync(command, args, { cwd: ROOT, encoding: 'utf8', timeout, env: { ...process.env } });
  const ms = Date.now() - started;
  const ok = res.status === 0;
  results.push({ name, ok, ms, status: res.status, stdout: (res.stdout || '').slice(-4000), stderr: (res.stderr || '').slice(-4000) });
  console.log((ok ? '  ✓ ' : '  ✗ ') + name + ' (' + ms + 'ms)');
  if (!ok) {
    const tail = ((res.stderr || '') + (res.stdout || '')).trim().split('\n').slice(-12).join('\n');
    if (tail) console.log(tail);
  }
  return ok;
}

/** 起一个临时 lan-server，POST 匿名快照并核对落盘/校验，最后杀掉子进程。 */
async function checkLanFeedback() {
  const { spawn, spawnSync } = await import('node:child_process');
  const { mkdtempSync, readFileSync, rmSync } = await import('node:fs');
  const os = await import('node:os');
  const dir = mkdtempSync(join(os.tmpdir(), 'xiangqi-feedback-'));
  const file = join(dir, 'feedback.jsonl');
  let child = null;
  let port = 0;
  try {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const candidate = 18090 + attempt;
      child = spawn(process.execPath, ['tools/lan-server.mjs'], {
        cwd: ROOT,
        env: { ...process.env, PORT: String(candidate), FEEDBACK_FILE: file },
        stdio: 'ignore',
      });
      const ready = await waitFor(async () => {
        try { const r = await fetch('http://127.0.0.1:' + candidate + '/__health'); return r.ok; }
        catch (err) { return false; }
      }, 5000);
      if (ready) { port = candidate; break; }
      try { child.kill(); } catch (err) {}
      child = null;
    }
    if (!child || !port) return { ok: false, detail: '临时 lan-server 未能启动（端口被占用？）' };
    const payload = {
      app: 'xiangqi-master', schemaVersion: 2, exportedAt: new Date().toISOString(),
      matchHistory: [{ t: Date.now(), l: 6, k: 'win', reason: 'checkmate', p: 40, s: 160, u: 0, h: 0, fb: 'justRight', rt: 0 }],
      aiMemory: {},
    };
    const res = await fetch('http://127.0.0.1:' + port + '/api/feedback', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
    });
    const body = await res.json();
    const invalid = await fetch('http://127.0.0.1:' + port + '/api/feedback', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ hello: 1 }),
    });
    const text = existsSync(file) ? readFileSync(file, 'utf8').trim() : '';
    const line = text ? JSON.parse(text.split('\n').pop()) : null;
    const stored = !!(line && line.payload && Array.isArray(line.payload.matchHistory) && line.payload.matchHistory[0].l === 6);
    const report = spawnSync(process.execPath, ['tools/tuning-report.mjs', '--file', file, '--json'], { cwd: ROOT, encoding: 'utf8', timeout: 30000 });
    let tuningOk = false;
    try {
      const parsed = JSON.parse(String(report.stdout || '{}'));
      tuningOk = parsed.snapshots === 1 && parsed.latest && parsed.latest.matches === 1;
    } catch (err) { tuningOk = false; }
    return {
      ok: body.ok === true && body.stored === true && stored && invalid.status === 400 && tuningOk,
      detail: 'POST ok=' + body.ok + ' count=' + body.count + ' · 落盘=' + (stored ? 'yes' : 'no')
        + ' · 非法请求=' + invalid.status + ' · tuning-report=' + (tuningOk ? 'ok' : 'FAIL'),
    };
  } finally {
    if (child) { try { child.kill(); } catch (err) {} }
    try { rmSync(dir, { recursive: true, force: true }); } catch (err) {}
  }
}

async function waitFor(fn, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await fn()) return true;
    await new Promise((done) => setTimeout(done, 120));
  }
  return false;
}

/** 造一份含 moves 的临时 JSONL，跑 feedback-report --json，断言快照数/棋谱保留，最后删除临时文件。 */
async function checkFeedbackReport() {
  const { mkdtempSync, writeFileSync, rmSync } = await import('node:fs');
  const os = await import('node:os');
  const dir = mkdtempSync(join(os.tmpdir(), 'xiangqi-fbreport-'));
  const file = join(dir, 'feedback.jsonl');
  try {
    const payload = {
      app: 'xiangqi-master', schemaVersion: 3, exportedAt: new Date().toISOString(),
      matchHistory: [{
        t: Date.now(), l: 6, k: 'win', reason: 'checkmate', p: 40, s: 160, u: 0, h: 0, fb: 'justRight', rt: 12,
        moves: ['炮二平五', '马8进7'],
      }],
    };
    writeFileSync(file, JSON.stringify({ receivedAt: new Date().toISOString(), payload }) + '\n', 'utf8');
    const res = spawnSync(process.execPath, ['tools/feedback-report.mjs', '--file', file, '--json'], { cwd: ROOT, encoding: 'utf8', timeout: 30000 });
    let ok = false;
    let detail = 'exit=' + res.status;
    try {
      const parsed = JSON.parse(String(res.stdout || '{}'));
      const snapshot = parsed.perSnapshot && parsed.perSnapshot[0];
      const match = snapshot && snapshot.matchList && snapshot.matchList[0];
      const moves = match && Array.isArray(match.moves) ? match.moves : [];
      ok = res.status === 0 && parsed.snapshots === 1 && moves.length === 2 && moves[0] === '炮二平五' && moves[1] === '马8进7';
      detail = 'exit=' + res.status + ' · snapshots=' + parsed.snapshots + ' · moves=' + (moves.length ? moves.join('/') : '无');
    } catch (error) {
      detail = 'exit=' + res.status + ' · JSON 解析失败: ' + String(error && error.message || error);
    }
    return { ok, detail };
  } finally {
    try { rmSync(dir, { recursive: true, force: true }); } catch (err) {}
  }
}

function readJsonFile(file) {
  try { return JSON.parse(readFileSync(file, 'utf8')); } catch (error) { return null; }
}

/** 测试证据：只校验 npm run test:report 的产物（TAP + JSON 摘要），不重跑测试。 */
function checkTestEvidence() {
  const report = readJsonFile(join(OUT, 'test-report.json'));
  const items = validateTestEvidence(report, testInputs(ROOT).hash, { tapPath: join(OUT, 'test-report.tap') });
  for (const item of items) check(item.name, item.ok, item.detail);
}

/** 快照证据：只校验 shots/meta.json 的场景清单 + sha256 + 输入指纹，不重跑渲染。 */
function checkSnapshotEvidence() {
  const meta = readJsonFile(join(OUT, 'meta.json'));
  const items = validateSnapshotEvidence(meta, renderInputs(ROOT).hash, { outDir: OUT });
  for (const item of items) check(item.name, item.ok, item.detail);
}

async function main() {
  mkdirSync(OUT, { recursive: true });
  console.log('弈境·中国象棋 verify');

  console.log('[1/6] 文件结构');
  const required = [
    'index.html', 'styles.css', 'docs/CONTRACT.md',
    'src/config.js', 'src/main.js', 'src/app.js',
    'src/rules/index.js', 'src/ai/index.js',
    'src/scenes/menu.js', 'src/scenes/levels.js', 'src/scenes/play.js', 'src/scenes/collection.js',
    'src/render/frame.js', 'src/render/skins.js', 'src/render/coach-panel.js', 'src/render/avatar-frames.js',
    'src/game/cosmetics.js', 'src/game/player-model.js', 'src/game/ai-growth-view.js',
    'src/ai/persona.js', 'src/ai/growth.js', 'src/ai/coach.js',
    'docs/ROADMAP-v1.1.md', 'docs/CONTRACT.md', 'docs/EXPERIENCE-ACCEPTANCE.md',
    'tools/dev-server.mjs', 'tools/snapshot.mjs',
    'tools/calibrate.mjs', 'tools/aibench.mjs', 'tools/playoff.mjs', 'tools/tuning-report.mjs', 'tools/feedback-report.mjs',
    // v1.8 APK：壳源码 / 一键构建 / 玩家回传合并 / 契约与文档
    'tools/android/AndroidManifest.xml', 'tools/android/java/com/xiangqi/master/MainActivity.java',
    'tools/build-apk.mjs', 'tools/import-player-data.mjs',
    'docs/ANDROID-APK.md', 'test/pack.test.js', 'test/apk-native.test.js',
    'tools/baselines/ai-v1.2.0/index.js', 'tools/baselines/README.md',
    'test/rules.test.js', 'test/ai.test.js', 'test/app.test.js', 'test/growth-view.test.js',
    'test/ui.test.js', 'test/coach.test.js',
  ];
  for (const file of required) check('文件 ' + file, existsSync(join(ROOT, file)));

  console.log('[2/6] 引擎导出面');
  try {
    const rules = await load(join(ROOT, 'src/rules/index.js'));
    const need = ['createPosition', 'parseFen', 'toFen', 'generateMoves', 'isLegalMove', 'applyMove', 'makeMove', 'unmakeMove', 'getGameStatus', 'positionKey', 'detectDraw', 'moveToChinese', 'pieceLabel', 'isInCheck', 'isSquareAttacked', 'findKing', 'clonePosition'];
    for (const name of need) check('rules.' + name, typeof rules[name] === 'function');
    const start = rules.createPosition();
    const legal = rules.generateMoves(start);
    check('规则: 起始局面合法着法 = 44', legal.length === 44, '实际 ' + legal.length);
    const ai = await load(join(ROOT, 'src/ai/index.js'));
    for (const name of ['findBestMove', 'getLevel', 'evaluate']) check('ai.' + name, typeof ai[name] === 'function');
    check('ai.LEVELS 长度 = 10', Array.isArray(ai.LEVELS) && ai.LEVELS.length === 10, '实际 ' + (ai.LEVELS && ai.LEVELS.length));
    const pick = ai.findBestMove(start, 2, { seed: 7 });
    const legalCheck = pick && pick.move && legal.some((m) => m.from === pick.move.from && m.to === pick.move.to);
    check('AI: 起始局面返回合法着法', legalCheck, JSON.stringify(pick && pick.move));
    check('ai: levels 身份/评分带', Array.isArray(ai.LEVELS) && ai.LEVELS.every((l) => typeof l.master === 'string' && Array.isArray(l.band)));
    const persona = await load(join(ROOT, 'src/ai/persona.js'));
    check('ai.persona: buildProfile', typeof persona.buildProfile === 'function');
    const growth = await load(join(ROOT, 'src/ai/growth.js'));
    check('ai.growth: learnFromLoss/summary', typeof growth.learnFromLoss === 'function' && typeof growth.summary === 'function');
    const aiLevels = await load(join(ROOT, 'src/ai/levels.js'));
    check('ai.levels: configVersion ≥ 3（v1.2 起版本化调参）', aiLevels.LEVELS_CONFIG_VERSION >= 3, '实际 ' + aiLevels.LEVELS_CONFIG_VERSION);
    check('ai.levels: HINT_LEVEL_ID = 10（提示固定最强棋力）', aiLevels.HINT_LEVEL_ID === 10, '实际 ' + aiLevels.HINT_LEVEL_ID);
    const aiCoach = await load(join(ROOT, 'src/ai/coach.js'));
    check('ai.coach: buildHintLesson/analyzeHint 可教学讲解', typeof aiCoach.buildHintLesson === 'function' && typeof aiCoach.analyzeHint === 'function');
    const configModule = await load(join(ROOT, 'src/config.js'));
    check('config: NO_UNDO_FROM_LEVEL = 4（第 4 阶起落子无悔）', configModule.NO_UNDO_FROM_LEVEL === 4, '实际 ' + configModule.NO_UNDO_FROM_LEVEL);
    const growthView = await load(join(ROOT, 'src/game/ai-growth-view.js'));
    check('game.ai-growth-view: buildGrowthView/growthStage/summarizeGrowth',
      typeof growthView.buildGrowthView === 'function' && typeof growthView.growthStage === 'function' && typeof growthView.summarizeGrowth === 'function');
    const gv6 = growthView.buildGrowthView({ levelId: 6, day: '2026-12-03', deviceId: 'verify' });
    check('成长视图: L6 评级不越过下一阶下界', gv6 && gv6.rating.current < gv6.rating.nextBandMin, JSON.stringify(gv6 && gv6.rating));
    const cosmetics = await load(join(ROOT, 'src/game/cosmetics.js'));
    check('game.cosmetics: 8 棋盘/8 棋子/6 头像框/20 成就/6 称号',
      cosmetics.BOARDS.length === 8 && cosmetics.PIECES.length === 8 && cosmetics.FRAMES.length === 6
      && cosmetics.ACHIEVEMENTS.length === 20 && cosmetics.TITLES.length === 6);
    check('game.cosmetics: frame 类别接入 cosmeticDef/COSMETIC_TYPES',
      Array.isArray(cosmetics.COSMETIC_TYPES) && cosmetics.COSMETIC_TYPES.indexOf('frame') >= 0
      && !!cosmetics.cosmeticDef('frame.gold') && cosmetics.cosmeticDef('frame.gold').type === 'frame');
    const skins = await load(join(ROOT, 'src/render/skins.js'));
    check('render.skins: 皮肤 token', typeof skins.getBoardSkin === 'function' && typeof skins.getPieceSkin === 'function');
    check('render.skins: 可读性对比度门禁工具', typeof skins.contrastRatio === 'function' && typeof skins.pieceLabelContrast === 'function');
    const coachPanel = await load(join(ROOT, 'src/render/coach-panel.js'));
    check('render.coach-panel: drawCoachPanel/layoutCoachPanel', typeof coachPanel.drawCoachPanel === 'function' && typeof coachPanel.layoutCoachPanel === 'function');
    const avatarFrames = await load(join(ROOT, 'src/render/avatar-frames.js'));
    check('render.avatar-frames: 6 头像框 + drawAvatarFrame',
      Array.isArray(avatarFrames.FRAME_TOKENS) && avatarFrames.FRAME_TOKENS.length === 6
      && typeof avatarFrames.drawAvatarFrame === 'function' && typeof avatarFrames.frameTokenById === 'function');
    const progressModule = await load(join(ROOT, 'src/game/progress.js'));
    check('game.progress: v2 存档工厂', typeof progressModule.createProgress === 'function');
  } catch (error) {
    check('引擎导出面可加载', false, String(error && error.message || error));
  }

  console.log('[3/6] 测试证据（npm run test:report 产出，不重跑）');
  checkTestEvidence();

  console.log('[4/6] 快照证据（node tools/snapshot.mjs --scenario all --dpr 2 产出，不重跑）');
  checkSnapshotEvidence();

  console.log('[5/6] 数据通道（LAN POST /api/feedback）');
  if (!existsSync(join(ROOT, 'dist', 'index.html'))) {
    check('LAN 数据通道: 需要 dist/index.html', false, '缺少 dist/index.html：先运行 npm run build（full gate 含构建）');
  } else {
    try {
      const fb = await checkLanFeedback();
      check('LAN 数据通道: POST /api/feedback 落盘 + 非法请求拒绝', fb.ok, fb.detail);
    } catch (error) {
      check('LAN 数据通道: POST /api/feedback', false, String(error && error.message || error));
    }
  }

  console.log('[6/6] 数据工具（feedback-report）');
  try {
    const fr = await checkFeedbackReport();
    check('feedback-report: 含 moves 快照 JSON 可解析且 moves 保留', fr.ok, fr.detail);
  } catch (error) {
    check('feedback-report: 含 moves 快照', false, String(error && error.message || error));
  }

  const ok = results.every((r) => r.ok) && checks.every((c) => c.ok);
  for (const c of checks) results.push({ name: c.name, ok: c.ok, detail: c.detail });
  const report = { ok, now: nowIso(), git: gitShortHash(), checks: checks.length, checksFailed: checks.filter((c) => !c.ok).map((c) => c.name), commands: results };
  writeFileSync(join(OUT, 'verify.json'), JSON.stringify(report, null, 2));
  console.log(ok ? '验证通过 ✓ → shots/verify.json' : '验证失败 ✗ → shots/verify.json');
  process.exit(ok ? 0 : 1);
}

main().catch((error) => { console.error(error); process.exit(1); });