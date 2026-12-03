#!/usr/bin/env node
// 原子发布：构建到 .releases/<版本>，再切换 dist 符号链接（内核级 rename，零窗口）。
// 正在对局的页面继续使用已加载的旧资源；新页面/刷新才进入新版本。旧版本保留可回滚。
//
//   npm run deploy                # 构建 + 原子切换
//   npm run deploy -- --dry-run   # 只构建并校验，不切换
//   npm run deploy -- --keep=3    # 保留最近 3 个版本（默认 2）
//
// 首次迁移（dist 还是真实目录时）有毫秒级窗口；之后切换为原子 rename，零窗口。
import { spawnSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, readdirSync, readlinkSync, renameSync, rmSync, symlinkSync, unlinkSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { ROOT } from './lib/common.mjs';

const argv = process.argv.slice(2);
const dryRun = argv.includes('--dry-run');
const keepArg = argv.find((a) => a.startsWith('--keep='));
const keep = Math.max(1, Number(keepArg ? keepArg.split('=')[1] : 2) || 2);

const DIST = resolve(process.env.DIST_DIR || join(ROOT, 'dist'));
const RELEASES = resolve(process.env.RELEASES_DIR || join(ROOT, '.releases'));
const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 23);
const release = join(RELEASES, 'v-' + stamp);

function fail(message) { console.error('✗ 发布失败：' + message); process.exit(1); }
function linkTarget() { try { return readlinkSync(DIST); } catch (err) { return null; } }
function isSymlink() { try { return lstatSync(DIST).isSymbolicLink(); } catch (err) { return false; } }

mkdirSync(RELEASES, { recursive: true });

// 1) 构建到独立 release 目录（不影响正在服务的 dist）
console.log('1/3 构建到 ' + relative(ROOT, release));
const build = spawnSync(process.execPath, [join(ROOT, 'tools/build.mjs')], {
  cwd: ROOT,
  stdio: 'inherit',
  env: { ...process.env, BUILD_OUT: release },
});
if (build.status !== 0) fail('构建失败（exit ' + build.status + '）');

// 2) 校验产物
console.log('2/3 校验发布产物');
const must = ['index.html', 'styles.css', 'src/main.js', 'src/ai/worker.js', 'vendor/engine/index.js', 'public/manifest.webmanifest'];
for (const file of must) if (!existsSync(join(release, file))) fail('缺少 ' + file);
console.log('  ✓ ' + must.length + ' 个关键文件齐全');

if (dryRun) {
  console.log('3/3 --dry-run：产物保留在 ' + relative(ROOT, release) + '，未切换 dist');
  process.exit(0);
}

// 3) 原子切换 dist 符号链接
console.log('3/3 切换 dist 符号链接');
const previous = isSymlink() ? linkTarget() : null;
try {
  const info = lstatSync(DIST);
  if (info.isSymbolicLink()) {
    const tmpLink = join(ROOT, '.dist.tmp-' + process.pid);
    try { unlinkSync(tmpLink); } catch (err) {}
    symlinkSync(relative(ROOT, release), tmpLink);
    renameSync(tmpLink, DIST); // 原子替换
  } else if (info.isDirectory()) {
    // 首次迁移：当前真实目录挪进 releases 保留，再挂符号链接（毫秒级窗口）
    const legacy = join(RELEASES, 'legacy-' + stamp);
    renameSync(DIST, legacy);
    symlinkSync(relative(ROOT, release), DIST);
    console.log('  （首次迁移：旧 dist → ' + relative(ROOT, legacy) + '）');
  } else {
    fail('dist 既不是目录也不是符号链接');
  }
} catch (err) {
  if (err && err.code === 'ENOENT') symlinkSync(relative(ROOT, release), DIST);
  else fail(err && err.message || String(err));
}

// 4) 清理超出保留数的旧版本
const entries = readdirSync(RELEASES).filter((n) => n.startsWith('v-') || n.startsWith('legacy-')).sort();
const keepSet = new Set(entries.slice(-keep));
for (const name of entries) {
  if (keepSet.has(name)) continue;
  try { rmSync(join(RELEASES, name), { recursive: true, force: true }); } catch (err) {}
}

const currentTarget = isSymlink() ? linkTarget() : release;
console.log('✓ 发布完成：' + relative(ROOT, release));
console.log('  当前 dist → ' + currentTarget);
console.log('  回滚：ln -sfn ' + (previous || relative(ROOT, RELEASES) + '/<旧版本>') + ' ' + join(ROOT, '.dist.tmp') + ' && mv -T ' + join(ROOT, '.dist.tmp') + ' ' + DIST);
console.log('  提示：已打开的页面不受影响，刷新后进入新版本；建议玩家少时发布。');
