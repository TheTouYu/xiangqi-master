import { findBestMove } from '../ai/index.js';
import { toFen, clonePosition } from '../rules/index.js';

// 军师点拨可选 ply（半回合数）：只接受有限非负数，供 analyzeHint 判开局/中局/残局。
// 脏数据/负数/NaN 一律忽略（回退 fullmove/子力估算），绝不把非法值透传下去。
function normalizePly(value) {
  if (value === undefined || value === null) return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.floor(n);
}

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
        else entry.resolve({
          move: data.move || null,
          lesson: data.lesson || null,
          stats: data.stats || null,
          cancelled: false,
        });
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

  // v1.4 军师点拨：Node/无 Worker 时用 ai/coach.js 的同步 analyzeHint 兜底。
  // 用动态 import 是为了让 AI 侧模块晚于本文件落地时应用仍能启动（集成期解耦）。
  let coachModule = null;
  function loadCoachModule() {
    if (!coachModule) {
      coachModule = import('../ai/coach.js').catch(() => null);
    }
    return coachModule;
  }
  function coachFallback(snapshot, options) {
    return loadCoachModule().then((mod) => {
      if (!mod || typeof mod.analyzeHint !== 'function') {
        return { move: null, lesson: null, stats: null, cancelled: false, error: 'coach module unavailable' };
      }
      try {
        // v1.5-A：ply 透传给 analyzeHint（阶段文案按真实手数判断，不再只看子力）。
        const ply = normalizePly(options && options.ply);
        const hintOptions = { keys: (options && options.keys) || [] };
        if (ply !== null) hintOptions.ply = ply;
        const r = mod.analyzeHint(snapshot, hintOptions);
        return Object.assign({ move: null, lesson: null, stats: null, cancelled: false }, r || {});
      } catch (err) {
        return { move: null, lesson: null, stats: null, cancelled: false, error: String(err && err.message || err) };
      }
    });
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
    /** 提示：用固定中高等级引擎给一手好棋（v1.4 对局已改用 coach；保留兼容旧调用）。 */
    hint(pos, levelId = 5, options = {}) {
      return api.think(pos, levelId, options);
    },
    /**
     * 军师点拨（契约 §14.1）：最强棋力（ai/coach.js 的 HINT_LEVEL_ID=10）分析一手，
     * 并返回结构化中文教学 lesson。浏览器走 module Worker（type:'coach'）；Node/无 Worker 同步兜底。
     * @param {{keys?:string[], ply?:number, timeoutMs?:number}} [options]
     *   ply：已走半回合数（v1.5-A 透传给 analyzeHint 判开局/中局/残局文案；非法值忽略）。
     * @returns Promise<{move, lesson, stats, cancelled, error?}>
     */
    coach(pos, options = {}) {
      const ply = normalizePly(options.ply);
      const snapshot = clonePosition(pos);
      const w = ensureWorker();
      if (!w) return coachFallback(snapshot, options);
      const id = ++seq;
      const timeoutMs = Math.max(4000, Number(options.timeoutMs) || 30000);
      return new Promise((resolve) => {
        const entry = {
          resolve,
          reject: resolve,
          fallback: () => { coachFallback(snapshot, options).then(resolve); },
          timer: null,
        };
        entry.timer = setTimeout(() => {
          if (!pending.has(id)) return;
          pending.delete(id);
          // Worker 长时间无响应：放弃它，走同步兜底（不重试、不阻塞玩家）
          try { if (worker) worker.terminate(); } catch (err) {}
          worker = null;
          workerBroken = true;
          coachFallback(snapshot, options).then(resolve);
        }, timeoutMs);
        pending.set(id, entry);
        try {
          // v1.5-A：ply 一并下发 worker（worker 再透传给 analyzeHint）。
          const message = { id, type: 'coach', fen: toFen(snapshot), keys: options.keys || [] };
          if (ply !== null) message.ply = ply;
          w.postMessage(message);
        } catch (err) {
          pending.delete(id);
          clearTimeout(entry.timer);
          coachFallback(snapshot, options).then(resolve);
        }
      });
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
