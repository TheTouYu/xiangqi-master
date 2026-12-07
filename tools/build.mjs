#!/usr/bin/env node
// 生产构建：dist/ = 可独立静态部署的完整游戏（内置引擎副本，不依赖 /forge/ 挂载）。
//   node tools/build.mjs
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { FORGE, ROOT, nowIso } from './lib/common.mjs';
import { copyTree } from './lib/copy.mjs';

const OUT = resolve(process.env.BUILD_OUT || join(ROOT, 'dist'));
const VENDOR = join(OUT, 'vendor', 'engine');

function copy(from, to) {
  if (!existsSync(from)) { console.warn('跳过（不存在）: ' + from); return; }
  const copied = copyTree(from, to);
  if (copied === 0) console.warn('空目录: ' + from);
}

function main() {
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });
  copy(join(ROOT, 'index.html'), join(OUT, 'index.html'));
  copy(join(ROOT, 'styles.css'), join(OUT, 'styles.css'));
  copy(join(ROOT, 'src'), join(OUT, 'src'));
  copy(join(ROOT, 'public'), join(OUT, 'public'));
  copy(join(FORGE, 'engine'), VENDOR);

  // 改写 importmap：/forge/engine → ./vendor/engine
  const indexFile = join(OUT, 'index.html');
  const html = readFileSync(indexFile, 'utf8');
  let patched = html.replace('/forge/engine/index.js', './vendor/engine/index.js');
  patched = patched.replace("window.__LIVE_RELOAD_PROBE__ = '/__health';", 'window.__LIVE_RELOAD_PROBE__ = null;');
  writeFileSync(indexFile, patched);

  // 构建信息
  writeFileSync(join(OUT, 'build.json'), JSON.stringify({
    name: '弈境·中国象棋',
    version: JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version,
    builtAt: nowIso(),
    entry: 'index.html',
    engine: 'game-forge (vendored)',
  }, null, 2));

  console.log('构建完成: ' + OUT);
  console.log('自测: cd dist && python3 -m http.server 5180 → http://127.0.0.1:5180/');
}

main();
