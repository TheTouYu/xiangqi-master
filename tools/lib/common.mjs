// Shared helpers for stardust-survivors QA tooling.
//
// Keep this file browser-agnostic and Node-24 friendly: it only loads src/app.js
// (which itself must stay headless-safe) and @napi-rs/canvas, a devDependency.
// Tools read gameplay state exclusively through public debug hooks (docs/CONTRACT.md §6).

import { createCanvas, GlobalFonts, loadImage } from '@napi-rs/canvas';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from '../../src/app.js';

export const LIB_DIR = dirname(fileURLToPath(import.meta.url));
export const ROOT = dirname(dirname(LIB_DIR));
export const DEFAULT_WIDTH = 360;
export const DEFAULT_HEIGHT = 640;
export const FRAME_MS = 1000 / 60;

export const FORGE = resolve(process.env.FORGE_DIR || join(ROOT, '..', 'game-forge'));
export const ASSETS = (() => {
  const raw = process.env.ASSETS_DIR || join(FORGE, 'assets', 'dist');
  const dir = resolve(raw);
  return dir.endsWith('/') ? dir : dir + '/';
})();

// Fonts tried in order. @napi-rs/canvas needs an explicit CJK font or the headless
// screenshots render tofu boxes; browsers use their own font stack.
export const FONT_CANDIDATES = [
  '/system/fonts/NotoSerifCJK-Regular.ttc',
  '/usr/share/fonts/opentype/noto/NotoSerifCJK-Regular.ttc',
  '/system/fonts/NotoSansCJK-Regular.ttc',
  '/system/fonts/NotoSansCJK-Bold.ttc',
  '/system/fonts/DroidSansChinese.ttf',
  '/system/fonts/NotoSansSC-Regular.otf',
  '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc',
  '/usr/share/fonts/truetype/noto/NotoSansCJK-Regular.ttc',
  '/usr/share/fonts/truetype/wqy/wqy-microhei.ttc',
  '/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc',
  '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
];

let fontInfo = null;

/** Register the first available CJK font as "CJK". Cached; safe to call repeatedly. */
export function registerFonts({ quiet = false } = {}) {
  if (fontInfo) return fontInfo;
  for (const path of FONT_CANDIDATES) {
    if (!existsSync(path)) continue;
    try {
      GlobalFonts.registerFromPath(path, 'CJK');
      const registered = typeof GlobalFonts.has === 'function' ? GlobalFonts.has('CJK') : true;
      if (!registered) continue;
      fontInfo = { family: 'CJK, sans-serif', path, registered };
      if (!quiet) console.log('font: ' + path);
      return fontInfo;
    } catch (error) {
      if (!quiet) console.warn('font: failed to load ' + path + ': ' + error.message);
    }
  }
  fontInfo = { family: null, path: null, registered: false };
  if (!quiet) console.warn('font: no CJK font found; Chinese text may render as tofu');
  return fontInfo;
}

export const loaders = {
  fetchJson: async (url) => JSON.parse(readFileSync(url, 'utf8')),
  loadImage: async (url) => loadImage(url),
};

/**
 * Boot the game headlessly (Node + @napi-rs/canvas).
 * Returns { app, game, play, canvas } with play === scene (PlayScene).
 */
export async function createHeadlessApp({
  seed = 20241203,
  dpr = 1,
  width = DEFAULT_WIDTH,
  height = DEFAULT_HEIGHT,
  font = undefined,
} = {}) {
  const canvas = createCanvas(Math.round(width * dpr), Math.round(height * dpr));
  const family = font === undefined ? registerFonts({ quiet: true }).family : font;
  const app = await createApp({ canvas, assetsBase: ASSETS, loaders, headless: true, seed, width, height, dpr, font: family });
  return { app, game: app.game, play: app.play, canvas };
}

/** Advance the game by N fixed 60Hz frames; onFrame(i) runs before each step. */
export function step(game, frames = 1, onFrame = null) {
  for (let i = 0; i < frames; i += 1) {
    if (onFrame) onFrame(i);
    game.step(1 / 60);
  }
  return frames;
}

/** Advance by wall-clock seconds, rounded to whole frames. */
export function stepSeconds(game, seconds, onFrame = null) {
  const frames = Math.max(1, Math.round(seconds * 60));
  return step(game, frames, onFrame);
}

// Bot upgrade priority: survivability first, then offense. Unknown/新 ids fall back
// to the last slot so future content still works without touching the tools.
export const UPGRADE_PRIORITY = ['power', 'haste', 'vitality', 'boots', 'magnet', 'regen'];

/** Pick the best index in a level-up choice list. */
export function pickUpgradeIndex(choices, priority = UPGRADE_PRIORITY) {
  let best = 0;
  let bestRank = Infinity;
  const list = Array.isArray(choices) ? choices : [];
  list.forEach((choice, index) => {
    const found = priority.indexOf(choice && choice.id);
    const rank = found === -1 ? priority.length : found;
    if (rank < bestRank) {
      bestRank = rank;
      best = index;
    }
  });
  return best;
}

/** Auto-choose upgrades until the level-up overlay closes. Returns picked ids. */
export function resolveLevelUps(play, { priority = UPGRADE_PRIORITY, max = 12 } = {}) {
  const picked = [];
  let guard = 0;
  while (play.state.mode === 'levelup' && guard < max) {
    const index = pickUpgradeIndex(play.state.choices, priority);
    const choice = play.state.choices[index];
    play.debug.chooseUpgrade(index);
    picked.push(choice && choice.id ? choice.id : 'index:' + index);
    guard += 1;
  }
  return picked;
}

/** Feature-detect optional debug hooks without crashing on the v0.1 baseline. */
export function findDebugHook(play, names) {
  if (!play || !play.debug) return null;
  for (const name of names) {
    if (typeof play.debug[name] === 'function') return name;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Tiny CLI argument parser: --flag value | --flag=value | --bool | --no-bool
// Spec: { name: { type: 'string'|'number'|'boolean'|'list', default?, alias? } }
// ---------------------------------------------------------------------------

export function resolveSpecKey(spec, name) {
  if (Object.prototype.hasOwnProperty.call(spec, name)) return name;
  for (const [key, meta] of Object.entries(spec)) {
    const aliases = meta && meta.alias ? (Array.isArray(meta.alias) ? meta.alias : [meta.alias]) : [];
    if (aliases.includes(name)) return key;
  }
  return null;
}

export function parseArgs(argv, spec, usage = '') {
  const values = {};
  for (const [key, meta] of Object.entries(spec)) {
    if (meta && 'default' in meta) values[key] = meta.default;
  }
  const unknown = [];
  for (let i = 0; i < argv.length; i += 1) {
    const raw = argv[i];
    if (raw === '--help' || raw === '-h') {
      console.log(usage);
      process.exit(0);
    }
    if (!raw.startsWith('--')) {
      unknown.push(raw);
      continue;
    }
    const eq = raw.indexOf('=');
    let name = eq === -1 ? raw.slice(2) : raw.slice(2, eq);
    let inline = eq === -1 ? undefined : raw.slice(eq + 1);
    let forced = null;
    if (name.startsWith('no-')) {
      name = name.slice(3);
      forced = false;
    }
    const key = resolveSpecKey(spec, name);
    if (!key) {
      unknown.push(raw);
      continue;
    }
    const meta = spec[key] || {};
    const type = meta.type || 'string';
    if (type === 'boolean') {
      if (forced === false) values[key] = false;
      else if (inline !== undefined) values[key] = !(inline === 'false' || inline === '0' || inline === 'no');
      else values[key] = true;
      continue;
    }
    if (inline === undefined) {
      inline = argv[i + 1];
      if (inline === undefined || inline.startsWith('--')) throw new Error('missing value for --' + name);
      i += 1;
    }
    if (type === 'number') {
      const value = Number(inline);
      if (!Number.isFinite(value)) throw new Error('--' + name + ' expects a finite number, got "' + inline + '"');
      values[key] = value;
    } else if (type === 'list') {
      values[key] = String(inline)
        .split(',')
        .map((part) => part.trim())
        .filter(Boolean);
    } else {
      values[key] = String(inline);
    }
  }
  if (unknown.length) console.warn('warning: ignoring unknown arguments: ' + unknown.join(' '));
  return values;
}

// ---------------------------------------------------------------------------
// Small utilities
// ---------------------------------------------------------------------------

export function isMain(metaUrl) {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return resolve(entry) === fileURLToPath(metaUrl);
  } catch (error) {
    return false;
  }
}

export function fail(message, code = 1) {
  console.error('✖ ' + message);
  process.exit(code);
}

export function formatDuration(ms) {
  if (!Number.isFinite(ms) || ms < 0) return 'n/a';
  if (ms < 1000) return Math.round(ms) + 'ms';
  return (ms / 1000).toFixed(2) + 's';
}

export function formatMs(ms) {
  return (Math.round(ms * 100) / 100).toFixed(2) + 'ms';
}

export function nowIso() {
  return new Date().toISOString();
}

export function writeJsonFile(file, value) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(value, null, 2) + '\n');
}

export function gitShortHash() {
  try {
    const result = spawnSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: ROOT, encoding: 'utf8' });
    return result.status === 0 ? String(result.stdout).trim() : null;
  } catch (error) {
    return null;
  }
}

/** Renders just the state bits QA cares about (safe to JSON-dump). */
export function snapshotState(play) {
  const state = play.state;
  return {
    mode: state.mode,
    elapsed: Number(state.elapsed.toFixed(3)),
    level: state.level,
    kills: state.kills,
    hp: Number(state.player.hp.toFixed(2)),
    maxHp: state.player.maxHp,
    xp: state.xp,
    xpNext: state.xpNext,
    enemies: state.enemies.length,
    bullets: state.bullets.length,
    gems: state.gems.length,
  };
}

export function assertFinitePlayer(play) {
  const player = play.state.player;
  if (!Number.isFinite(player.x) || !Number.isFinite(player.y) || !Number.isFinite(player.hp)) {
    throw new Error('player state is not finite: x=' + player.x + ' y=' + player.y + ' hp=' + player.hp);
  }
}

export function pngMagic(buffer) {
  return Boolean(buffer && buffer.length > 8 && buffer.subarray(1, 4).toString('ascii') === 'PNG');
}
