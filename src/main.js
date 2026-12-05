import { createApp } from './app.js';

const canvas = document.getElementById('game');
const boot = document.getElementById('boot');
let app = null;

// 保持 360×640 逻辑比例，手机竖屏铺满、横屏或桌面居中留边。
function fitCanvas() {
  if (!canvas) return;
  const pad = 8;
  const vw = Math.max(240, window.innerWidth - pad * 2);
  const vh = Math.max(320, window.innerHeight - pad * 2);
  const ratio = 360 / 640;
  let width = vw;
  let height = width / ratio;
  if (height > vh) { height = vh; width = height * ratio; }
  canvas.style.width = Math.round(width) + 'px';
  canvas.style.height = Math.round(height) + 'px';
}

window.addEventListener('resize', fitCanvas);
if (window.visualViewport) window.visualViewport.addEventListener('resize', fitCanvas);

async function bootGame() {
  try {
    const created = await createApp({ canvas });
    app = created.app;
    window.__APP__ = app;
    window.__GAME__ = created.game;
    fitCanvas();
    created.game.startLoop();
    created.game.audio.attachUnlock(canvas);
    // v1.9：背景音乐等首次手势解锁 AudioContext 后由内部调度器自动开始
    if (created.app && created.app.music) created.app.music.start();
    if (boot) boot.classList.add('boot-done');
    setTimeout(() => { if (boot && boot.parentNode) boot.remove(); }, 420);

    // 仅当由仓库 dev server 提供页面时启用实时刷新；静态部署（build 置 null）下不发请求、无 404 噪音。
    const probe = window.__LIVE_RELOAD_PROBE__;
    if (probe) {
      fetch(probe, { cache: 'no-store' })
        .then((res) => (res.ok ? res.json() : null))
        .then((health) => {
          if (!health || !/xiangqi/.test(String(health.name || ''))) return;
          const events = new EventSource('/__live');
          events.onmessage = () => window.location.reload();
        })
        .catch(() => {});
    }
  } catch (error) {
    console.error('[xiangqi] boot failed', error);
    if (boot) boot.querySelector('.boot-text').textContent = '启动失败：' + (error && error.message ? error.message : String(error));
  }
}

fitCanvas();
bootGame();
