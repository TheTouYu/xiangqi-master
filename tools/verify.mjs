#!/usr/bin/env node
// 交付自检：文件/引擎导出/AI 合法着法/规则 perft/无头截图，汇总 shots/verify.json。
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { nowIso, gitShortHash } from './lib/common.mjs';

const ROOT = resolve(process.cwd());
const OUT = join(ROOT, 'shots');
const results = [];
const checks = [];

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

async function main() {
  mkdirSync(OUT, { recursive: true });
  console.log('弈境·中国象棋 verify');

  console.log('[1/4] 文件结构');
  const required = [
    'index.html', 'styles.css', 'docs/CONTRACT.md',
    'src/config.js', 'src/main.js', 'src/app.js',
    'src/rules/index.js', 'src/ai/index.js',
    'src/scenes/menu.js', 'src/scenes/levels.js', 'src/scenes/play.js', 'src/scenes/collection.js',
    'src/render/frame.js', 'src/render/skins.js',
    'src/game/cosmetics.js', 'src/game/player-model.js',
    'src/ai/persona.js', 'src/ai/growth.js',
    'docs/ROADMAP-v1.1.md', 'docs/CONTRACT.md',
    'tools/dev-server.mjs', 'tools/snapshot.mjs',
    'tools/calibrate.mjs', 'tools/aibench.mjs',
    'test/rules.test.js', 'test/ai.test.js', 'test/app.test.js',
  ];
  for (const file of required) check('文件 ' + file, existsSync(join(ROOT, file)));

  console.log('[2/4] 引擎导出面');
  try {
    const rules = await import(join(ROOT, 'src/rules/index.js'));
    const need = ['createPosition', 'parseFen', 'toFen', 'generateMoves', 'isLegalMove', 'applyMove', 'makeMove', 'unmakeMove', 'getGameStatus', 'positionKey', 'detectDraw', 'moveToChinese', 'pieceLabel', 'isInCheck', 'isSquareAttacked', 'findKing', 'clonePosition'];
    for (const name of need) check('rules.' + name, typeof rules[name] === 'function');
    const start = rules.createPosition();
    const legal = rules.generateMoves(start);
    check('规则: 起始局面合法着法 = 44', legal.length === 44, '实际 ' + legal.length);
    const ai = await import(join(ROOT, 'src/ai/index.js'));
    for (const name of ['findBestMove', 'getLevel', 'evaluate']) check('ai.' + name, typeof ai[name] === 'function');
    check('ai.LEVELS 长度 = 10', Array.isArray(ai.LEVELS) && ai.LEVELS.length === 10, '实际 ' + (ai.LEVELS && ai.LEVELS.length));
    const pick = ai.findBestMove(start, 2, { seed: 7 });
    const legalCheck = pick && pick.move && legal.some((m) => m.from === pick.move.from && m.to === pick.move.to);
    check('AI: 起始局面返回合法着法', legalCheck, JSON.stringify(pick && pick.move));
    check('ai: levels 身份/评分带', Array.isArray(ai.LEVELS) && ai.LEVELS.every((l) => typeof l.master === 'string' && Array.isArray(l.band)));
    const persona = await import(join(ROOT, 'src/ai/persona.js'));
    check('ai.persona: buildProfile', typeof persona.buildProfile === 'function');
    const growth = await import(join(ROOT, 'src/ai/growth.js'));
    check('ai.growth: learnFromLoss/summary', typeof growth.learnFromLoss === 'function' && typeof growth.summary === 'function');
    const aiLevels = await import(join(ROOT, 'src/ai/levels.js'));
    check('ai.levels: configVersion ≥ 3（v1.2 重调）', aiLevels.LEVELS_CONFIG_VERSION >= 3, '实际 ' + aiLevels.LEVELS_CONFIG_VERSION);
    const cosmetics = await import(join(ROOT, 'src/game/cosmetics.js'));
    check('game.cosmetics: 6 棋盘/5 棋子/20 成就/6 称号',
      cosmetics.BOARDS.length === 6 && cosmetics.PIECES.length === 5 && cosmetics.ACHIEVEMENTS.length === 20 && cosmetics.TITLES.length === 6);
    const skins = await import(join(ROOT, 'src/render/skins.js'));
    check('render.skins: 皮肤 token', typeof skins.getBoardSkin === 'function' && typeof skins.getPieceSkin === 'function');
    const progressModule = await import(join(ROOT, 'src/game/progress.js'));
    check('game.progress: v2 存档工厂', typeof progressModule.createProgress === 'function');
  } catch (error) {
    check('引擎导出面可加载', false, String(error && error.message || error));
  }

  console.log('[3/4] 测试套件');
  run('npm test', 'bash', ['-lc', 'node --test test/*.test.js'], { timeout: 300000 });

  console.log('[4/4] 无头截图');
  run('node tools/snapshot.mjs --dpr 1', 'node', ['tools/snapshot.mjs', '--dpr', '1'], { timeout: 180000 });

  const ok = results.every((r) => r.ok) && checks.every((c) => c.ok);
  for (const c of checks) results.push({ name: c.name, ok: c.ok, detail: c.detail });
  const report = { ok, now: nowIso(), git: gitShortHash(), checks: checks.length, checksFailed: checks.filter((c) => !c.ok).map((c) => c.name), commands: results };
  writeFileSync(join(OUT, 'verify.json'), JSON.stringify(report, null, 2));
  console.log(ok ? '验证通过 ✓ → shots/verify.json' : '验证失败 ✗ → shots/verify.json');
  process.exit(ok ? 0 : 1);
}

main().catch((error) => { console.error(error); process.exit(1); });
