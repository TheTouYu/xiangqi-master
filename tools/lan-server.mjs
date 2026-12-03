#!/usr/bin/env node
// 局域网部署服务器：把 dist/（生产构建）提供给同一 Wi-Fi 下的手机/平板/电脑。
//
//   node tools/lan-server.mjs              # 默认 0.0.0.0:8080，root=dist/
//   PORT=8090 ROOT=dist node tools/lan-server.mjs
//
// 特性：安全路径拼接、正确 MIME、index 目录、HTML no-store / 静态资源缓存、
//       IPv4 局域网地址自动打印、/__health 探活。
// v1.3 数据通道：POST /api/feedback 接收匿名对局快照（JSON Lines 追加落盘），
//       供 tools/tuning-report.mjs 汇总玩家真实数据；只在本机局域网服务上可用，不联网。
import { createServer } from 'node:http';
import { appendFileSync, createReadStream, existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { networkInterfaces } from 'node:os';

const ROOT = resolve(process.env.ROOT || 'dist');
const HOST = process.env.HOST || '0.0.0.0';
const PORT = Number(process.env.PORT || 8080);
const STARTED = Date.now();
const NAME = 'xiangqi-lan-server';
// 玩家导出的匿名对局快照落盘位置（JSON Lines，一行一份快照）；只写本地文件，绝不外发。
const FEEDBACK_FILE = resolve(process.env.FEEDBACK_FILE || 'data/feedback.jsonl');
const FEEDBACK_MAX_BYTES = 512 * 1024;
let feedbackCount = 0;
try {
  if (existsSync(FEEDBACK_FILE)) {
    feedbackCount = readFileSync(FEEDBACK_FILE, 'utf8').split('\n').filter((line) => line.trim()).length;
  }
} catch (err) { feedbackCount = 0; }

/** 校验匿名对局快照（progress.exportData() 的字段面）；返回错误文案或 null。 */
function validateFeedback(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return 'payload 必须是 JSON 对象';
  if (payload.app !== 'xiangqi-master') return 'app 字段必须为 "xiangqi-master"';
  if (!Number.isFinite(Number(payload.schemaVersion))) return '缺少 schemaVersion';
  if (typeof payload.exportedAt !== 'string' || !payload.exportedAt) return '缺少 exportedAt';
  if (!Array.isArray(payload.matchHistory)) return '缺少 matchHistory 数组';
  return null;
}

function storeFeedback(payload) {
  mkdirSync(resolve(FEEDBACK_FILE, '..'), { recursive: true });
  const line = JSON.stringify({ receivedAt: new Date().toISOString(), payload }) + '\n';
  appendFileSync(FEEDBACK_FILE, line, 'utf8');
  feedbackCount += 1;
}


const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
};

function safeJoin(base, urlPath) {
  if (typeof urlPath !== 'string' || urlPath.includes('\0')) return null;
  let decoded;
  try { decoded = decodeURIComponent(urlPath.split('?')[0].split('#')[0]); } catch (err) { return null; }
  if (!decoded.startsWith('/')) decoded = '/' + decoded;
  const target = normalize(join(base, decoded));
  if (target === base || target.startsWith(base + sep)) return target;
  return null;
}

function lanUrls(port) {
  const urls = [];
  const nets = networkInterfaces();
  for (const [name, list] of Object.entries(nets)) {
    for (const info of list || []) {
      if (info.family !== 'IPv4' || info.internal) continue;
      if (/^169\.254\./.test(info.address)) continue;
      urls.push({ name, address: info.address, url: 'http://' + info.address + ':' + port + '/' });
    }
  }
  // 常见家用网段优先展示
  urls.sort((a, b) => {
    const rank = (u) => (/^192\.168\./.test(u.address) ? 0 : /^10\./.test(u.address) ? 1 : /^172\.(1[6-9]|2\d|3[01])\./.test(u.address) ? 2 : 3);
    return rank(a) - rank(b);
  });
  return urls;
}

const server = createServer((req, res) => {
  const pathname = (req.url || '/').split('?')[0];
  // ---- v1.3 数据通道：匿名对局快照上传（仅 POST /api/feedback） ----
  if (pathname === '/api/feedback' && req.method === 'POST') {
    const chunks = [];
    let size = 0;
    let oversize = false;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > FEEDBACK_MAX_BYTES) {
        if (!oversize) {
          oversize = true;
          res.writeHead(413, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
          res.end(JSON.stringify({ ok: false, error: '快照过大（上限 ' + FEEDBACK_MAX_BYTES + ' 字节）' }));
        }
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (oversize) return;
      let payload = null;
      try { payload = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
      catch (err) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ ok: false, error: 'JSON 解析失败' }));
        return;
      }
      const invalid = validateFeedback(payload);
      if (invalid) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ ok: false, error: invalid }));
        return;
      }
      try { storeFeedback(payload); }
      catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ ok: false, error: '落盘失败' }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ ok: true, stored: true, count: feedbackCount }));
    });
    req.on('error', () => { try { res.destroy(); } catch (err) {} });
    return;
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Method Not Allowed');
    return;
  }
  if (pathname === '/__health') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ ok: true, name: NAME, root: ROOT, port: PORT, uptimeMs: Date.now() - STARTED, now: new Date().toISOString(), feedbackCount }, null, 2));
    return;
  }
  let filePath = safeJoin(ROOT, pathname);
  if (!filePath) { res.writeHead(403).end('Forbidden'); return; }
  let info = null;
  try { info = statSync(filePath); } catch (err) { info = null; }
  if (info && info.isDirectory()) {
    filePath = join(filePath, 'index.html');
    try { info = statSync(filePath); } catch (err) { info = null; }
  }
  if (!info || !info.isFile()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end('404 Not Found: ' + pathname + '\n提示: 确保已 npm run build 生成 dist/');
    return;
  }
  const ext = extname(filePath).toLowerCase();
  const isHtml = ext === '.html';
  // 应用代码不做强缓存（文件名无内容哈希），用 ETag 低成本重验证；图片/字体可长缓存。
  const revalidate = isHtml || ext === '.js' || ext === '.mjs' || ext === '.css' || ext === '.webmanifest' || ext === '.json';
  const etag = 'W/"' + info.size.toString(16) + '-' + Math.floor(info.mtimeMs).toString(16) + '"';
  const headers = {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Content-Length': info.size,
    'Cache-Control': revalidate ? 'no-cache' : 'public, max-age=86400',
    'ETag': etag,
    'X-Content-Type-Options': 'nosniff',
  };
  if (req.headers['if-none-match'] === etag) {
    res.writeHead(304, { 'Cache-Control': headers['Cache-Control'], 'ETag': etag });
    res.end();
    return;
  }
  if (ext === '.html') headers['Content-Security-Policy'] = "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'";
  res.writeHead(200, headers);
  if (req.method === 'HEAD') { res.end(); return; }
  const stream = createReadStream(filePath);
  stream.on('error', () => res.destroy());
  stream.pipe(res);
});

server.on('error', (err) => {
  if (err && err.code === 'EADDRINUSE') {
    console.error('端口 ' + PORT + ' 已被占用，换一个：PORT=' + (PORT + 1) + ' node tools/lan-server.mjs');
  } else {
    console.error('服务器错误:', err && err.message || err);
  }
  process.exit(1);
});

if (!existsSync(join(ROOT, 'index.html'))) {
  console.error('找不到 ' + join(ROOT, 'index.html') + '，请先运行 npm run build');
  process.exit(1);
}

server.listen(PORT, HOST, () => {
  const urls = lanUrls(PORT);
  console.log('弈境·中国象棋 · 局域网部署已启动');
  console.log('  本机:   http://127.0.0.1:' + PORT + '/');
  for (const u of urls) console.log('  局域网: ' + u.url + '  (' + u.name + ')');
  console.log('  根目录: ' + ROOT);
  console.log('  探活:   http://127.0.0.1:' + PORT + '/__health');
  console.log('  数据通道: POST /api/feedback（匿名对局快照 → ' + FEEDBACK_FILE + '，已有 ' + feedbackCount + ' 份）');
  console.log('  同一 Wi-Fi 下的设备打开上面的局域网地址即可对战；Ctrl+C 停止。');
});