#!/usr/bin/env node
// 弈境·中国象棋 dev server — static game + game-forge engine mount + live reload.
//
//   npm run dev            -> http://127.0.0.1:5175/
//   PORT=5176 npm run dev
//
// Endpoints:
//   /                 game (repo root)
//   /forge/*          game-forge static mount (engine + assets + studio)
//   /studio           game-forge asset studio
//   /__live           SSE live reload (browser reloads on src/assets change)
//   /__health         JSON health probe (uptime, paths, asset/studio availability)
//
// Hardening: no-store on everything, GET/HEAD only, safe path joins, JSON/text
// errors with hints, SSE heartbeat + cleanup, watch errors never crash the server.
// This module never listens unless executed directly (tools/verify.mjs imports it).

import { createServer } from 'node:http';
import { createReadStream, existsSync, watch } from 'node:fs';
import { stat } from 'node:fs/promises';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const VERSION = '1.0';
const ROOT = process.cwd();
const FORGE = resolve(process.env.FORGE_DIR || join(ROOT, '..', 'game-forge'));
const PORT = Number(process.env.PORT || 5175);
const HOST = process.env.HOST || '0.0.0.0';
const HEARTBEAT_MS = 15000;
const WATCH_IGNORE = /(^|[\\/])(node_modules|\.git|shots|dist)([\\/]|$)/;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

/** Join a URL path under base, rejecting traversal and malformed escapes. */
export function safeJoin(base, urlPath) {
  if (typeof urlPath !== 'string' || urlPath.includes('\0')) return null;
  let decoded;
  try {
    decoded = decodeURIComponent(urlPath.split('?')[0].split('#')[0]);
  } catch (error) {
    return null;
  }
  if (decoded.includes('\0')) return null;
  if (!decoded.startsWith('/')) decoded = '/' + decoded;
  const target = normalize(join(base, decoded));
  if (target === base || target.startsWith(base + sep)) return target;
  return null;
}

/** Fresh health payload factory; call the returned function for each request. */
export function buildHealth({ root = ROOT, forge = FORGE, startedAt = Date.now(), version = VERSION } = {}) {
  return () => ({
    ok: true,
    name: 'xiangqi-master-dev-server',
    version,
    pid: process.pid,
    node: process.version,
    uptimeMs: Date.now() - startedAt,
    now: new Date().toISOString(),
    root,
    forge,
    game: existsSync(join(root, 'index.html')),
    assets: existsSync(join(forge, 'assets', 'dist', 'atlas.json')),
    studio: existsSync(join(forge, 'studio', 'index.html')),
    dist: existsSync(join(root, 'dist', 'index.html')),
    shots: existsSync(join(root, 'shots', 'contact.png')),
  });
}

function sendJson(res, status, value, extraHeaders = {}) {
  const body = JSON.stringify(value, null, 2);
  res.writeHead(status, Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, extraHeaders));
  res.end(body);
}

function sendText(res, status, text, extraHeaders = {}) {
  res.writeHead(status, Object.assign({ 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }, extraHeaders));
  res.end(text);
}

async function tryFile(req, res, filePath) {
  let info = await stat(filePath).catch(() => null);
  if (!info) return false;
  if (info.isDirectory()) return tryFile(req, res, join(filePath, 'index.html'));
  if (!info.isFile()) return false;
  res.writeHead(200, {
    'Content-Type': MIME[extname(filePath).toLowerCase()] || 'application/octet-stream',
    'Cache-Control': 'no-store, no-cache, must-revalidate',
    'X-Content-Type-Options': 'nosniff',
    'Content-Length': info.size,
  });
  if (req.method === 'HEAD') {
    res.end();
    return true;
  }
  await new Promise((done) => {
    const stream = createReadStream(filePath);
    stream.on('error', (error) => {
      res.destroy(error);
      done();
    });
    res.on('close', done);
    stream.pipe(res);
  });
  return true;
}

function notFound(req, res, urlPath) {
  const hints = [];
  if (urlPath.startsWith('/assets') || urlPath.startsWith('/dist')) {
    hints.push('构建产物从 dist/ 访问：npm run build 后把 dist/ 作为静态根，或 npm run verify 自检。');
  } else if (urlPath.startsWith('/__')) {
    hints.push('未知的调试端点。可用: /__health, /__live。');
  } else {
    hints.push('静态文件不存在。游戏入口是 / ，资产在 /forge/assets/dist/ ，工作室在 /studio/ 。');
  }
  sendText(res, 404, '404 not found: ' + urlPath + '\n\n' + hints.join('\n') + '\n');
}

function openLive(req, res, clients) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-store',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.write('retry: 3000\n: connected\n\n');
  clients.add(res);
  const cleanup = () => clients.delete(res);
  req.on('close', cleanup);
  req.on('error', cleanup);
  res.on('close', cleanup);
}

/** Request handler factory (exported for tests; no socket involved). */
export function createHandler({ root = ROOT, forge = FORGE, clients = new Set(), startedAt = Date.now(), version = VERSION } = {}) {
  const health = buildHealth({ root, forge, startedAt, version });
  return async function handler(req, res) {
    const method = req.method || 'GET';
    if (method !== 'GET' && method !== 'HEAD') {
      sendText(res, 405, '405 method not allowed: ' + method + '\n', { Allow: 'GET, HEAD' });
      return;
    }
    let url;
    try {
      url = new URL(req.url || '/', 'http://localhost');
    } catch (error) {
      sendText(res, 400, '400 malformed URL\n');
      return;
    }
    const pathname = url.pathname;
    if (pathname === '/__health' || pathname === '/__health/') {
      sendJson(res, 200, health());
      return;
    }
    if (pathname === '/__live') {
      openLive(req, res, clients);
      return;
    }
    if (pathname === '/studio') {
      res.writeHead(302, { Location: '/studio/', 'Cache-Control': 'no-store' });
      res.end();
      return;
    }
    if (pathname === '/studio/') {
      if (await tryFile(req, res, join(forge, 'studio', 'index.html'))) return;
      notFound(req, res, pathname);
      return;
    }
    if (pathname.startsWith('/forge/')) {
      const target = safeJoin(forge, pathname.slice('/forge'.length));
      if (target && (await tryFile(req, res, target))) return;
      notFound(req, res, pathname);
      return;
    }
    const filePath = pathname === '/' ? '/index.html' : pathname;
    const target = safeJoin(root, filePath);
    if (target && (await tryFile(req, res, target))) return;
    notFound(req, res, pathname);
  };
}

/**
 * Create (but do not listen on) the dev HTTP server.
 * Live reload watchers + SSE heartbeat start on "listening" and stop on "close".
 */
export function createDevServer({ root = ROOT, forge = FORGE, watchFiles = true, version = VERSION } = {}) {
  const clients = new Set();
  const startedAt = Date.now();
  const handler = createHandler({ root, forge, clients, startedAt, version });
  const server = createServer((req, res) => {
    handler(req, res).catch((error) => {
      if (res.headersSent) {
        res.destroy();
        return;
      }
      sendText(res, 500, '500 dev server error\n\n' + (error && error.stack ? error.stack : String(error)) + '\n');
    });
  });

  let watchers = [];
  let heartbeat = null;
  let reloadTimer = null;
  const broadcast = (payload) => {
    for (const client of clients) {
      try {
        client.write(payload);
      } catch (error) {
        clients.delete(client);
      }
    }
  };
  const scheduleReload = (file) => {
    if (file && WATCH_IGNORE.test(file)) return;
    clearTimeout(reloadTimer);
    reloadTimer = setTimeout(() => broadcast('data: reload\n\n'), 120);
    reloadTimer.unref?.();
  };
  const startWatching = () => {
    if (!watchFiles) return;
    for (const dir of [root, forge]) {
      try {
        const watcher = watch(dir, { recursive: true }, (event, file) => scheduleReload(file || ''));
        watcher.on('error', (error) => console.warn('watch error for ' + dir + ': ' + error.message));
        watchers.push(watcher);
      } catch (error) {
        console.warn('watch unavailable for ' + dir + ': ' + error.message);
      }
    }
    heartbeat = setInterval(() => broadcast(': ping\n\n'), HEARTBEAT_MS);
    heartbeat.unref?.();
  };
  const cleanup = () => {
    clearTimeout(reloadTimer);
    if (heartbeat) clearInterval(heartbeat);
    heartbeat = null;
    for (const watcher of watchers) {
      try {
        watcher.close();
      } catch (error) {
        // ignore
      }
    }
    watchers = [];
    clients.clear();
  };
  server.on('listening', startWatching);
  server.on('close', cleanup);
  server.clients = clients;
  return server;
}

function isMain() {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return resolve(entry) === fileURLToPath(import.meta.url);
  } catch (error) {
    return false;
  }
}

if (isMain()) {
  // 验收/自动化场景：DEV_WATCH=0 关闭 live-reload 文件监听，避免截图/测试产物写入触发页面重载，
  // 让 browser E2E 与 snapshot 全量渲染可以并行执行（默认仍开启）。
  const watchFiles = process.env.DEV_WATCH !== '0';
  const server = createDevServer({ watchFiles });
  server.on('error', (error) => {
    if (error && error.code === 'EADDRINUSE') {
      console.error('端口 ' + PORT + ' 已被占用，换端口：PORT=' + (PORT + 1) + ' npm run dev');
    } else {
      console.error('dev server 启动失败: ' + (error && error.message ? error.message : error));
    }
    process.exit(1);
  });
  server.listen(PORT, HOST, () => {
    console.log('弈境·中国象棋 dev server v' + VERSION);
    console.log('  游戏:   http://127.0.0.1:' + PORT + '/');
    console.log('  工作室: http://127.0.0.1:' + PORT + '/studio/');
    console.log('  健康:   http://127.0.0.1:' + PORT + '/__health');
    console.log('  引擎:   ' + FORGE);
    console.log('  监听:   ' + (watchFiles ? '开启（live-reload）' : '已关闭（DEV_WATCH=0，验收模式）'));
  });
}
