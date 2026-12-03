import { findBestMove } from '../ai/index.js';
import { toFen, clonePosition } from '../rules/index.js';

/**
 * AI 控制器：浏览器里用 module Worker 非阻塞搜索；Node/无 Worker 回退同步搜索。
 * 接口见 docs/CONTRACT.md §6。
 */
export function createAiController(game) {
  let worker = null;
  let workerBroken = false;
  let seq = 0;
  const pending = new Map();

  function retireWorker() {
    workerBroken = true;
    try { if (worker) worker.terminate(); } catch (err) {}
    worker = null;
    for (const entry of pending.values()) entry.fallback();
    pending.clear();
  }

  function ensureWorker() {
    if (worker || workerBroken || typeof Worker === 'undefined') return worker;
    try {
      worker = new Worker(new URL('../ai/worker.js', import.meta.url), { type: 'module' });
      worker.onmessage = (event) => {
        const data = event.data || {};
        const entry = pending.get(data.id);
        if (!entry) return;
        pending.delete(data.id);
        if (entry.timer) clearTimeout(entry.timer);
        if (data.type === 'error') entry.reject(new Error(data.message || 'AI error'));
        else entry.resolve({ move: data.move || null, stats: data.stats || null, cancelled: false });
      };
      worker.onerror = () => retireWorker();
    } catch (err) {
      worker = null;
    }
    return worker;
  }

  function syncMove(pos, levelId, options) {
    try {
      const result = findBestMove(pos, levelId, options);
      return { move: result && result.move ? { from: result.move.from, to: result.move.to } : null, stats: result, cancelled: false };
    } catch (err) {
      console.error('[ai] search failed', err);
      return { move: null, stats: null, cancelled: false, error: String(err && err.message || err) };
    }
  }

  const api = {
    get isWorker() { return !!worker; },
    /** think(pos, levelId, {keys, timeoutMs}) -> Promise<{move,stats,cancelled}> */
    think(pos, levelId, options = {}) {
      const level = options.level || null;
      const persona = options.persona || null;
      const baseTime = persona && persona.timeMs ? persona.timeMs : (level && level.timeMs ? level.timeMs : 900);
      const timeoutMs = options.timeoutMs || baseTime + 5000;
      const w = ensureWorker();
      if (!w) return Promise.resolve().then(() => syncMove(clonePosition(pos), levelId, options));
      const id = ++seq;
      const snapshot = clonePosition(pos);
      return new Promise((resolve, reject) => {
        const entry = {
          resolve,
          reject,
          fallback: () => resolve(syncMove(snapshot, levelId, options)),
          timer: null,
        };
        entry.timer = setTimeout(() => {
          if (!pending.has(id)) return;
          pending.delete(id);
          // Worker 长时间无响应：放弃它，走同步兜底。
          try { if (worker) worker.terminate(); } catch (err) {}
          worker = null;
          workerBroken = true;
          resolve(syncMove(snapshot, levelId, options));
        }, timeoutMs);
        pending.set(id, entry);
        try {
          w.postMessage({
            id,
            type: 'search',
            fen: toFen(pos),
            levelId,
            keys: options.keys || [],
            persona: options.persona || null,
          });
        } catch (err) {
          pending.delete(id);
          clearTimeout(entry.timer);
          resolve(syncMove(snapshot, levelId, options));
        }
      });
    },
    /** 提示：用固定中高等级引擎给一手好棋。 */
    hint(pos, levelId = 5, options = {}) {
      return api.think(pos, levelId, options);
    },
    cancel() {
      for (const [id, entry] of pending.entries()) {
        if (entry.timer) clearTimeout(entry.timer);
        entry.resolve({ move: null, stats: null, cancelled: true });
        pending.delete(id);
      }
      if (worker) {
        try { worker.postMessage({ id: 0, type: 'cancel' }); } catch (err) {}
      }
    },
  };
  return api;
}
