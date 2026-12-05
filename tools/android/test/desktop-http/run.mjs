#!/usr/bin/env node
/**
 * 桌面 JVM 对拍：本地 HTTP 服务（不需要 Android 设备）。
 *
 * 为什么需要：APK 能否离线玩的关键是 WebView 通过 http://127.0.0.1:18765 从 assets/www
 * 正确加载 ES Module / Worker。真机无法在本环境跑，这里用最小 android.content.res.AssetManager +
 * android.util.Log 替身，把 LocalAssetServer 跑在桌面 JVM 上，发真实 socket 请求验证：
 *   basic      固定端口 18765 + /→index.html、去 query、MIME、404、目录穿越 403、HEAD
 *   fallback   18765 被占用时回退 18766 且标记 usedFallbackPort（固定端口 P0 的兜底）
 *   exhausted  18765-18770 全被占用时抛 IOException（不静默白屏）
 *
 * 每个 mode 起独立 JVM（端口在进程退出时释放，避免同进程 close/rebind 的环境差异）。
 *
 * 前置：先跑一次 node tools/build-apk.mjs（生成 .apk/build/assets/）。
 * 用法：node tools/android/test/desktop-http/run.mjs
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import net from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..', '..', '..', '..');
const OUT = join(ROOT, '.apk', 'build', 'http-test-classes');
const ASSETS = join(ROOT, '.apk', 'build', 'assets');
const HOST = '127.0.0.1';
const PREFERRED_PORT = 18765;
const PORT_ATTEMPTS = 6;

if (!existsSync(join(ASSETS, 'www', 'index.html'))) {
  console.error('缺少 ' + ASSETS + '：先执行 node tools/build-apk.mjs 生成 assets/www');
  process.exit(1);
}

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
const sources = [
  join(HERE, 'android', 'content', 'res', 'AssetManager.java'),
  join(HERE, 'android', 'util', 'Log.java'),
  join(ROOT, 'tools', 'android', 'java', 'com', 'xiangqi', 'master', 'AssetPaths.java'),
  join(ROOT, 'tools', 'android', 'java', 'com', 'xiangqi', 'master', 'LocalAssetServer.java'),
  join(HERE, 'com', 'xiangqi', 'master', 'HttpServerDesktopCheck.java'),
];
console.log('编译对拍程序 → ' + OUT);
const javac = spawnSync('javac', ['-encoding', 'UTF-8', '-d', OUT].concat(sources), { encoding: 'utf8' });
if (javac.status !== 0) {
  console.error(javac.stdout || '');
  console.error(javac.stderr || '');
  process.exit(1);
}

function listen(port) {
  return new Promise((resolveListen, rejectListen) => {
    const server = net.createServer();
    server.once('error', rejectListen);
    server.listen({ host: HOST, port: port }, () => resolveListen(server));
  });
}

function close(server) {
  return new Promise((resolveClose) => server.close(() => resolveClose()));
}

function run(mode) {
  console.log('');
  console.log('===== ' + mode + ' =====');
  const result = spawnSync('java', ['-cp', OUT, 'com.xiangqi.master.HttpServerDesktopCheck', mode, ASSETS], {
    encoding: 'utf8',
  });
  if (result.stdout) console.log(result.stdout.trimEnd());
  if (result.stderr && result.stderr.trim()) console.log('stderr: ' + result.stderr.trim());
  return result.status === 0;
}

const results = [];
results.push(['basic', run('basic')]);

// fallback：18765 由本进程占用（在 JVM 外），JVM 内服务应回退 18766
const blocker = await listen(PREFERRED_PORT);
results.push(['fallback', run('fallback')]);
await close(blocker);

// exhausted：18765-18770 全部由本进程占用，JVM 内服务应抛 IOException
const blockers = [];
for (let i = 0; i < PORT_ATTEMPTS; i += 1) blockers.push(await listen(PREFERRED_PORT + i));
results.push(['exhausted', run('exhausted')]);
for (const server of blockers) await close(server);

const failed = results.filter((item) => !item[1]).map((item) => item[0]);
console.log('');
if (failed.length === 0) {
  console.log('桌面 HTTP 服务对拍：basic + fallback + exhausted 全部通过');
  process.exit(0);
}
console.error('桌面 HTTP 服务对拍失败：' + failed.join(', '));
process.exit(1);
