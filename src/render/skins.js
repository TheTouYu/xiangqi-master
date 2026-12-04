// src/render/skins.js — 皮肤 token（棋盘 8 套 / 棋子 8 套；v1.4 扩充）。
// 只影响展示：不动规则、不动棋子阵营信息，纯 Canvas 2D + 静态数据，Node / 浏览器双端安全。
// 默认 token（board.wood / piece.ivory）与 v1.0 观感 1:1；其余套皮只覆盖差异字段。
// 当前装备读取 app.progress.cosmetics.equipped（缺失/旧档时回退默认），由 board/pieces/frame 每帧校验 id：
// 换皮肤后缓存自动失效并重建，无需场景主动 invalidate。
import { BOARDS as BOARD_DEFS, PIECES as PIECE_DEFS } from '../game/cosmetics.js';

export const DEFAULT_BOARD_ID = 'board.wood';
export const DEFAULT_PIECES_ID = 'piece.ivory';

/** 深合并（数组整体替换），用于在默认 token 上叠加差异字段。 */
function merge(base, over) {
  const out = {};
  for (const key of Object.keys(base)) {
    const bv = base[key];
    const ov = over ? over[key] : undefined;
    if (ov === undefined) {
      out[key] = bv && typeof bv === 'object' && !Array.isArray(bv) ? merge(bv, null) : Array.isArray(bv) ? bv.slice() : bv;
    } else if (ov && typeof ov === 'object' && !Array.isArray(ov) && bv && typeof bv === 'object' && !Array.isArray(bv)) {
      out[key] = merge(bv, ov);
    } else {
      out[key] = ov;
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// 默认棋盘 token：逐项等于 v1.0 board.js 中的写死色值（1:1 观感）。
// ---------------------------------------------------------------------------
const WOOD = {
  id: 'board.wood',
  name: '檀木经典',
  frame: {
    shadow: 'rgba(8,5,3,0.55)',
    grad: ['#8a5f36', '#6d4728', '#55361d', '#3d2613', '#2a190b'],
    grainDark: 'rgba(30,17,7,0.22)',
    grainLight: 'rgba(196,142,82,0.07)',
    knot: 'rgba(28,15,6,0.28)',
    edge: 'rgba(6,3,2,0.62)',
    goldEdge: 'rgba(217,164,65,0.34)',
    rimTop: 'rgba(255,224,170,0.28)',
    rimLeft: 'rgba(255,224,170,0.18)',
    rimBottom: 'rgba(0,0,0,0.42)',
    seam: 'rgba(24,13,5,0.5)',
    innerTop: 'rgba(255,222,168,0.25)',
    innerBottom: 'rgba(0,0,0,0.45)',
    plate: {
      on: true,
      shadow: 'rgba(0,0,0,0.35)',
      grad: ['#f0d49a', '#d2a862', '#a87c3c', '#7d5a26'],
      hi: 'rgba(255,246,216,0.42)',
      edge: 'rgba(54,32,10,0.5)',
      rivet: 'rgba(64,40,14,0.55)',
      rivetHi: 'rgba(255,242,205,0.5)',
    },
  },
  surface: {
    grad: ['#f4e5c0', '#ecd6a9', '#e4cb98', '#d3b27c'],
    washLight: 'rgba(255,248,224,0.20)',
    washDark: 'rgba(146,98,42,0.07)',
    washDeep: 'rgba(120,78,34,0.05)',
    grainDark: 'rgba(138,90,38,',
    grainLight: 'rgba(255,246,220,',
    fiberLight: 'rgba(255,248,226,0.13)',
    fiberDark: 'rgba(120,80,34,0.08)',
    edgeShadow: 'rgba(92,56,22,0.20)',
    edgeShadowDeep: 'rgba(70,40,14,0.24)',
    edgeShadowSide: 'rgba(92,56,22,0.17)',
    edgeShadowRight: 'rgba(70,40,14,0.2)',
    vignette: 'rgba(96,58,20,0.16)',
    border: 'rgba(58,34,14,0.45)',
    goldBorder: 'rgba(217,164,65,0.22)',
    deco: 'rgba(104,66,28,0.30)',
    decoDot: 'rgba(104,66,28,0.4)',
    pattern: { kind: 'none', colors: [] },
  },
  grid: {
    hi: 'rgba(255,242,214,0.30)',
    line: 'rgba(88,55,24,0.82)',
    outer: 'rgba(84,52,22,0.9)',
    mark: 'rgba(88,55,24,0.5)',
    riverTop: 'rgba(255,244,218,0.10)',
    riverBottom: 'rgba(120,78,34,0.06)',
    riverText: 'rgba(96,62,28,0.88)',
    riverTextHi: 'rgba(255,248,224,0.5)',
    diamondGold: 'rgba(217,164,65,0.26)',
    diamondVerm: 'rgba(179,53,31,0.30)',
    water: 'rgba(104,66,28,0.13)',
  },
  wear: {
    light: 'rgba(255,250,232,0.10)',
    dark: 'rgba(92,58,22,0.10)',
    stain: 'rgba(96,58,22,',
  },
  // frame.js 的动态标记色（最后一步 / 可走点 / 选中 / 将军）
  fx: {
    lastFromFill: 'rgba(217,164,65,0.055)',
    lastFromLine: 'rgba(217,164,65,0.34)',
    lastToFill: 'rgba(233,186,104,0.10)',
    lastToLine: 'rgba(240,198,116,0.85)',
    targetFill: 'rgba(196,60,36,0.10)',
    targetRing: 'rgba(214,74,46,0.92)',
    targetTicks: 'rgba(214,74,46,0.7)',
    emptyHalo: 'rgba(242,199,110,ALPHA)',
    emptyShadow: 'rgba(74,48,20,0.34)',
    emptyDot: 'rgba(235,184,88,0.92)',
    emptyHi: 'rgba(255,244,212,0.95)',
    selectGlow: 'rgba(240,196,106,ALPHA)',
    selectRing: 'rgba(245,205,120,0.95)',
    selectDash: 'rgba(245,212,140,0.8)',
    selectFlash: 'rgba(255,224,160,0.9)',
    checkGlow: 'rgba(198,48,28,ALPHA)',
    checkRing: 'rgba(214,70,44,0.9)',
    checkFlash: 'rgba(255,180,130,0.9)',
  },
  preview: {
    surface: '#ecd6a9',
    frame: '#4d2f18',
    line: 'rgba(88,55,24,0.82)',
    river: 'rgba(96,62,28,0.88)',
    label: '#8a5f36',
  },
};

/** 水墨宣纸：素白纸面 + 淡墨棋路 + 墨漆框（无铜包角）。 */
const INK = merge(WOOD, {
  id: 'board.ink',
  name: '水墨宣纸',
  frame: {
    grad: ['#514a3f', '#3d372e', '#2c2721', '#1d1915', '#100e0c'],
    grainDark: 'rgba(10,8,6,0.30)',
    grainLight: 'rgba(198,190,172,0.06)',
    knot: 'rgba(8,6,4,0.32)',
    edge: 'rgba(3,2,1,0.66)',
    goldEdge: 'rgba(190,184,162,0.24)',
    rimTop: 'rgba(238,234,220,0.16)',
    rimLeft: 'rgba(238,234,220,0.10)',
    rimBottom: 'rgba(0,0,0,0.46)',
    seam: 'rgba(8,7,6,0.55)',
    innerTop: 'rgba(238,234,220,0.18)',
    innerBottom: 'rgba(0,0,0,0.42)',
    plate: { on: false },
  },
  surface: {
    grad: ['#f8f4e9', '#f1eadb', '#e9dfcc', '#d9cab0'],
    washLight: 'rgba(255,255,252,0.24)',
    washDark: 'rgba(74,82,88,0.05)',
    washDeep: 'rgba(54,62,70,0.045)',
    grainDark: 'rgba(72,78,84,',
    grainLight: 'rgba(255,255,252,',
    fiberLight: 'rgba(255,255,250,0.16)',
    fiberDark: 'rgba(74,82,88,0.08)',
    edgeShadow: 'rgba(66,64,58,0.18)',
    edgeShadowDeep: 'rgba(44,44,42,0.22)',
    edgeShadowSide: 'rgba(66,64,58,0.15)',
    vignette: 'rgba(58,62,66,0.13)',
    border: 'rgba(36,34,30,0.5)',
    goldBorder: 'rgba(150,148,138,0.3)',
    deco: 'rgba(64,64,60,0.3)',
    decoDot: 'rgba(64,64,60,0.42)',
    pattern: { kind: 'ink', colors: ['rgba(52,60,68,0.06)', 'rgba(38,46,54,0.05)'] },
  },
  grid: {
    hi: 'rgba(255,255,255,0.55)',
    line: 'rgba(40,42,44,0.86)',
    outer: 'rgba(26,28,30,0.9)',
    mark: 'rgba(48,50,52,0.55)',
    riverTop: 'rgba(255,255,255,0.25)',
    riverBottom: 'rgba(70,74,78,0.06)',
    riverText: 'rgba(28,30,32,0.9)',
    riverTextHi: 'rgba(255,255,255,0.65)',
    diamondGold: 'rgba(128,116,92,0.32)',
    diamondVerm: 'rgba(150,44,32,0.5)',
    water: 'rgba(50,54,58,0.16)',
  },
  wear: {
    light: 'rgba(255,255,255,0.18)',
    dark: 'rgba(60,62,66,0.10)',
    stain: 'rgba(58,60,64,',
  },
  fx: {
    lastFromFill: 'rgba(132,98,44,0.06)',
    lastFromLine: 'rgba(132,98,44,0.5)',
    lastToFill: 'rgba(168,118,48,0.12)',
    lastToLine: 'rgba(158,104,40,0.9)',
    targetFill: 'rgba(168,40,28,0.10)',
    targetRing: 'rgba(176,48,32,0.92)',
    targetTicks: 'rgba(176,48,32,0.7)',
    emptyHalo: 'rgba(150,100,40,ALPHA)',
    emptyShadow: 'rgba(92,62,22,0.3)',
    emptyDot: 'rgba(154,104,40,0.92)',
    emptyHi: 'rgba(255,246,222,0.95)',
    selectGlow: 'rgba(168,120,52,ALPHA)',
    selectRing: 'rgba(150,102,38,0.95)',
    selectDash: 'rgba(160,112,44,0.85)',
    selectFlash: 'rgba(188,138,66,0.9)',
    checkGlow: 'rgba(168,40,28,ALPHA)',
    checkRing: 'rgba(176,48,32,0.9)',
    checkFlash: 'rgba(214,116,88,0.9)',
  },
  preview: {
    surface: '#f1eadb',
    frame: '#3d372e',
    line: 'rgba(40,42,44,0.86)',
    river: 'rgba(28,30,32,0.9)',
    label: '#3d372e',
  },
});

/** 青绿山水：青绿设色纸面 + 松墨棋路 + 松绿漆框。 */
const JADE = merge(WOOD, {
  id: 'board.jade',
  name: '青绿山水',
  frame: {
    grad: ['#5a7861', '#43604c', '#30493a', '#1f3126', '#101c15'],
    grainDark: 'rgba(6,14,9,0.30)',
    grainLight: 'rgba(170,208,178,0.06)',
    knot: 'rgba(6,12,8,0.32)',
    edge: 'rgba(3,7,4,0.66)',
    goldEdge: 'rgba(206,178,112,0.4)',
    rimTop: 'rgba(212,236,206,0.20)',
    rimLeft: 'rgba(206,232,202,0.12)',
    rimBottom: 'rgba(0,0,0,0.44)',
    seam: 'rgba(8,16,11,0.52)',
    innerTop: 'rgba(212,238,206,0.22)',
    innerBottom: 'rgba(0,0,0,0.44)',
    plate: { grad: ['#f4dca2', '#d8b06a', '#ad8140', '#7f5c28'] },
  },
  surface: {
    grad: ['#ecf3e5', '#dfebd6', '#cfe1c5', '#b5cea9'],
    washLight: 'rgba(255,255,248,0.2)',
    washDark: 'rgba(66,108,76,0.06)',
    washDeep: 'rgba(46,88,58,0.05)',
    grainDark: 'rgba(94,126,90,',
    grainLight: 'rgba(255,255,242,',
    fiberLight: 'rgba(255,255,244,0.14)',
    fiberDark: 'rgba(78,110,82,0.08)',
    edgeShadow: 'rgba(44,72,50,0.20)',
    edgeShadowDeep: 'rgba(32,56,38,0.23)',
    edgeShadowSide: 'rgba(44,72,50,0.17)',
    vignette: 'rgba(42,70,48,0.14)',
    border: 'rgba(28,50,34,0.46)',
    goldBorder: 'rgba(178,158,100,0.28)',
    deco: 'rgba(50,76,56,0.32)',
    decoDot: 'rgba(50,76,56,0.42)',
    pattern: { kind: 'mountains', colors: ['rgba(64,104,74,0.07)', 'rgba(46,88,58,0.055)', 'rgba(124,160,110,0.06)'] },
  },
  grid: {
    hi: 'rgba(252,255,244,0.34)',
    line: 'rgba(36,60,42,0.85)',
    outer: 'rgba(28,48,34,0.9)',
    mark: 'rgba(38,62,44,0.55)',
    riverTop: 'rgba(250,255,242,0.16)',
    riverBottom: 'rgba(40,70,48,0.06)',
    riverText: 'rgba(32,56,38,0.9)',
    riverTextHi: 'rgba(255,255,242,0.5)',
    diamondGold: 'rgba(190,160,80,0.34)',
    diamondVerm: 'rgba(168,58,38,0.4)',
    water: 'rgba(48,80,56,0.14)',
  },
  wear: {
    light: 'rgba(255,255,246,0.12)',
    dark: 'rgba(48,76,54,0.10)',
    stain: 'rgba(48,76,54,',
  },
  fx: {
    lastFromFill: 'rgba(146,116,52,0.06)',
    lastFromLine: 'rgba(146,116,52,0.5)',
    lastToFill: 'rgba(178,132,60,0.12)',
    lastToLine: 'rgba(158,112,44,0.9)',
    targetFill: 'rgba(168,42,30,0.10)',
    targetRing: 'rgba(176,48,32,0.92)',
    targetTicks: 'rgba(176,48,32,0.7)',
    emptyHalo: 'rgba(150,106,42,ALPHA)',
    emptyShadow: 'rgba(90,62,24,0.3)',
    emptyDot: 'rgba(154,108,42,0.92)',
    emptyHi: 'rgba(255,246,222,0.95)',
    selectGlow: 'rgba(172,126,54,ALPHA)',
    selectRing: 'rgba(152,106,40,0.95)',
    selectDash: 'rgba(162,116,46,0.85)',
    selectFlash: 'rgba(190,142,68,0.9)',
    checkGlow: 'rgba(168,42,30,ALPHA)',
    checkRing: 'rgba(176,48,32,0.9)',
    checkFlash: 'rgba(214,116,88,0.9)',
  },
  preview: {
    surface: '#dfebd6',
    frame: '#30493a',
    line: 'rgba(36,60,42,0.85)',
    river: 'rgba(32,56,38,0.9)',
    label: '#30493a',
  },
});

/** 夜弈星河：深蓝夜空纸面 + 银蓝棋路 + 星子。 */
const NIGHT = merge(WOOD, {
  id: 'board.night',
  name: '夜弈星河',
  frame: {
    grad: ['#435270', '#323d58', '#232b42', '#161c2c', '#0a0e17'],
    grainDark: 'rgba(3,5,10,0.36)',
    grainLight: 'rgba(152,174,214,0.06)',
    knot: 'rgba(3,5,10,0.34)',
    edge: 'rgba(1,2,4,0.7)',
    goldEdge: 'rgba(196,176,120,0.32)',
    rimTop: 'rgba(202,218,248,0.16)',
    rimLeft: 'rgba(202,218,248,0.10)',
    rimBottom: 'rgba(0,0,0,0.5)',
    seam: 'rgba(5,7,13,0.55)',
    innerTop: 'rgba(202,218,248,0.18)',
    innerBottom: 'rgba(0,0,0,0.5)',
    plate: {
      grad: ['#d4dfef', '#a3b0c7', '#72819a', '#4d5b74'],
      hi: 'rgba(242,248,255,0.42)',
      edge: 'rgba(18,24,36,0.6)',
      rivet: 'rgba(18,24,36,0.55)',
      rivetHi: 'rgba(232,242,255,0.5)',
    },
  },
  surface: {
    grad: ['#2a3750', '#202b40', '#172032', '#0d1322'],
    washLight: 'rgba(136,176,255,0.08)',
    washDark: 'rgba(0,0,0,0.14)',
    washDeep: 'rgba(0,0,0,0.12)',
    grainDark: 'rgba(0,0,0,',
    grainLight: 'rgba(160,190,240,',
    fiberLight: 'rgba(180,205,250,0.08)',
    fiberDark: 'rgba(0,0,0,0.16)',
    edgeShadow: 'rgba(0,0,0,0.30)',
    edgeShadowDeep: 'rgba(0,0,0,0.40)',
    edgeShadowSide: 'rgba(0,0,0,0.26)',
    vignette: 'rgba(0,0,0,0.32)',
    border: 'rgba(0,0,0,0.5)',
    goldBorder: 'rgba(140,170,220,0.22)',
    deco: 'rgba(140,170,220,0.28)',
    decoDot: 'rgba(170,198,236,0.4)',
    pattern: { kind: 'stars', colors: ['rgba(198,220,252,', 'rgba(150,186,240,'] },
  },
  grid: {
    hi: 'rgba(128,170,232,0.12)',
    line: 'rgba(150,185,235,0.72)',
    outer: 'rgba(182,208,248,0.85)',
    mark: 'rgba(140,176,226,0.5)',
    riverTop: 'rgba(120,160,230,0.10)',
    riverBottom: 'rgba(0,0,0,0.28)',
    riverText: 'rgba(198,222,252,0.92)',
    riverTextHi: 'rgba(4,8,16,0.7)',
    diamondGold: 'rgba(217,164,65,0.35)',
    diamondVerm: 'rgba(206,92,62,0.4)',
    water: 'rgba(124,162,232,0.10)',
  },
  wear: {
    light: 'rgba(180,205,250,0.08)',
    dark: 'rgba(0,0,0,0.18)',
    stain: 'rgba(0,0,0,',
  },
  fx: {
    lastFromFill: 'rgba(240,198,116,0.06)',
    lastFromLine: 'rgba(240,198,116,0.42)',
    lastToFill: 'rgba(255,222,142,0.12)',
    lastToLine: 'rgba(255,220,142,0.9)',
    targetFill: 'rgba(240,110,80,0.12)',
    targetRing: 'rgba(246,120,88,0.95)',
    targetTicks: 'rgba(246,120,88,0.75)',
    emptyHalo: 'rgba(255,222,140,ALPHA)',
    emptyShadow: 'rgba(0,0,0,0.42)',
    emptyDot: 'rgba(255,216,132,0.95)',
    emptyHi: 'rgba(255,252,236,0.95)',
    selectGlow: 'rgba(255,216,132,ALPHA)',
    selectRing: 'rgba(255,226,152,0.95)',
    selectDash: 'rgba(255,230,170,0.85)',
    selectFlash: 'rgba(255,242,202,0.9)',
    checkGlow: 'rgba(232,84,60,ALPHA)',
    checkRing: 'rgba(255,124,92,0.9)',
    checkFlash: 'rgba(255,184,152,0.9)',
  },
  preview: {
    surface: '#202b40',
    frame: '#232b42',
    line: 'rgba(150,185,235,0.72)',
    river: 'rgba(198,222,252,0.92)',
    label: '#a8c4ea',
  },
});

/** 金漆御盘：黑漆描金框 + 暗金漆面。 */
const GOLD = merge(WOOD, {
  id: 'board.gold',
  name: '金漆御盘',
  frame: {
    grad: ['#3c2b1a', '#2d2012', '#21160c', '#150f08', '#0a0705'],
    grainDark: 'rgba(0,0,0,0.32)',
    grainLight: 'rgba(228,178,96,0.06)',
    knot: 'rgba(0,0,0,0.34)',
    edge: 'rgba(0,0,0,0.7)',
    goldEdge: 'rgba(232,186,105,0.5)',
    rimTop: 'rgba(255,222,152,0.2)',
    rimLeft: 'rgba(255,222,152,0.12)',
    rimBottom: 'rgba(0,0,0,0.5)',
    seam: 'rgba(0,0,0,0.55)',
    innerTop: 'rgba(255,222,152,0.2)',
    innerBottom: 'rgba(0,0,0,0.5)',
    plate: { grad: ['#ffe6b0', '#e0b468', '#ac7c34', '#7a531c'] },
  },
  surface: {
    grad: ['#5f3f19', '#4d3214', '#3b260e', '#291908'],
    washLight: 'rgba(255,214,130,0.10)',
    washDark: 'rgba(0,0,0,0.16)',
    washDeep: 'rgba(0,0,0,0.12)',
    grainDark: 'rgba(0,0,0,',
    grainLight: 'rgba(255,206,120,',
    fiberLight: 'rgba(255,224,150,0.10)',
    fiberDark: 'rgba(0,0,0,0.14)',
    edgeShadow: 'rgba(0,0,0,0.28)',
    edgeShadowDeep: 'rgba(0,0,0,0.40)',
    edgeShadowSide: 'rgba(0,0,0,0.24)',
    vignette: 'rgba(0,0,0,0.28)',
    border: 'rgba(0,0,0,0.45)',
    goldBorder: 'rgba(240,196,110,0.4)',
    deco: 'rgba(232,186,105,0.35)',
    decoDot: 'rgba(240,196,110,0.45)',
    pattern: { kind: 'flakes', colors: ['rgba(255,214,130,0.07)', 'rgba(255,238,190,0.06)'] },
  },
  grid: {
    hi: 'rgba(255,228,160,0.10)',
    line: 'rgba(232,186,105,0.78)',
    outer: 'rgba(245,205,130,0.9)',
    mark: 'rgba(232,186,105,0.5)',
    riverTop: 'rgba(255,220,140,0.10)',
    riverBottom: 'rgba(0,0,0,0.28)',
    riverText: 'rgba(248,210,136,0.95)',
    riverTextHi: 'rgba(58,30,8,0.65)',
    diamondGold: 'rgba(255,214,130,0.4)',
    diamondVerm: 'rgba(210,92,52,0.4)',
    water: 'rgba(232,186,105,0.12)',
  },
  wear: {
    light: 'rgba(255,230,170,0.08)',
    dark: 'rgba(0,0,0,0.16)',
    stain: 'rgba(0,0,0,',
  },
  fx: {
    lastFromFill: 'rgba(255,214,130,0.06)',
    lastFromLine: 'rgba(255,214,130,0.42)',
    lastToFill: 'rgba(255,228,160,0.12)',
    lastToLine: 'rgba(255,226,150,0.9)',
    targetFill: 'rgba(255,120,92,0.12)',
    targetRing: 'rgba(255,138,104,0.95)',
    targetTicks: 'rgba(255,138,104,0.75)',
    emptyHalo: 'rgba(255,224,150,ALPHA)',
    emptyShadow: 'rgba(0,0,0,0.4)',
    emptyDot: 'rgba(255,222,144,0.95)',
    emptyHi: 'rgba(255,252,236,0.95)',
    selectGlow: 'rgba(255,222,146,ALPHA)',
    selectRing: 'rgba(255,230,160,0.95)',
    selectDash: 'rgba(255,236,180,0.85)',
    selectFlash: 'rgba(255,244,206,0.9)',
    checkGlow: 'rgba(236,92,64,ALPHA)',
    checkRing: 'rgba(255,132,98,0.9)',
    checkFlash: 'rgba(255,190,158,0.9)',
  },
  preview: {
    surface: '#4d3214',
    frame: '#2d2012',
    line: 'rgba(232,186,105,0.78)',
    river: 'rgba(248,210,136,0.95)',
    label: '#e8ba69',
  },
});

/** 雪梅寒局：冷白雪纸 + 石板棋路 + 银灰包角与红梅。 */
const SNOW = merge(WOOD, {
  id: 'board.snow',
  name: '雪梅寒局',
  frame: {
    grad: ['#5f6a79', '#4a5462', '#373f4b', '#242a32', '#12161b'],
    grainDark: 'rgba(6,8,12,0.30)',
    grainLight: 'rgba(206,216,230,0.06)',
    knot: 'rgba(6,8,12,0.32)',
    edge: 'rgba(2,4,6,0.68)',
    goldEdge: 'rgba(196,202,214,0.26)',
    rimTop: 'rgba(232,240,250,0.16)',
    rimLeft: 'rgba(232,240,250,0.10)',
    rimBottom: 'rgba(0,0,0,0.46)',
    seam: 'rgba(5,7,10,0.55)',
    innerTop: 'rgba(232,240,250,0.18)',
    innerBottom: 'rgba(0,0,0,0.46)',
    plate: {
      grad: ['#edf2f8', '#bfc9d6', '#8e9aa9', '#65707e'],
      hi: 'rgba(255,255,255,0.46)',
      edge: 'rgba(28,34,42,0.55)',
      rivet: 'rgba(28,34,42,0.55)',
      rivetHi: 'rgba(246,250,255,0.5)',
    },
  },
  surface: {
    grad: ['#f4f7fa', '#e9eff5', '#dce5ed', '#c7d4e0'],
    washLight: 'rgba(255,255,255,0.26)',
    washDark: 'rgba(112,134,158,0.05)',
    washDeep: 'rgba(86,108,132,0.045)',
    grainDark: 'rgba(118,138,160,',
    grainLight: 'rgba(255,255,255,',
    fiberLight: 'rgba(255,255,255,0.16)',
    fiberDark: 'rgba(108,130,152,0.07)',
    edgeShadow: 'rgba(84,102,124,0.18)',
    edgeShadowDeep: 'rgba(56,74,94,0.20)',
    edgeShadowSide: 'rgba(84,102,124,0.15)',
    vignette: 'rgba(74,96,118,0.12)',
    border: 'rgba(52,66,82,0.42)',
    goldBorder: 'rgba(150,160,176,0.3)',
    deco: 'rgba(88,108,130,0.3)',
    decoDot: 'rgba(88,108,130,0.4)',
    pattern: { kind: 'plum', colors: ['rgba(176,74,84,0.16)', 'rgba(120,138,160,0.10)'] },
  },
  grid: {
    hi: 'rgba(255,255,255,0.42)',
    line: 'rgba(50,66,84,0.85)',
    outer: 'rgba(42,56,72,0.9)',
    mark: 'rgba(50,66,84,0.5)',
    riverTop: 'rgba(255,255,255,0.22)',
    riverBottom: 'rgba(76,96,118,0.06)',
    riverText: 'rgba(42,56,74,0.9)',
    riverTextHi: 'rgba(255,255,255,0.6)',
    diamondGold: 'rgba(148,138,120,0.32)',
    diamondVerm: 'rgba(176,72,82,0.44)',
    water: 'rgba(66,86,108,0.14)',
  },
  wear: {
    light: 'rgba(255,255,255,0.16)',
    dark: 'rgba(70,90,112,0.09)',
    stain: 'rgba(70,90,112,',
  },
  fx: {
    lastFromFill: 'rgba(146,110,48,0.06)',
    lastFromLine: 'rgba(146,110,48,0.5)',
    lastToFill: 'rgba(180,126,54,0.12)',
    lastToLine: 'rgba(158,108,44,0.9)',
    targetFill: 'rgba(176,50,42,0.10)',
    targetRing: 'rgba(178,54,44,0.92)',
    targetTicks: 'rgba(178,54,44,0.7)',
    emptyHalo: 'rgba(150,108,44,ALPHA)',
    emptyShadow: 'rgba(88,62,26,0.3)',
    emptyDot: 'rgba(154,110,44,0.92)',
    emptyHi: 'rgba(255,250,232,0.95)',
    selectGlow: 'rgba(168,124,52,ALPHA)',
    selectRing: 'rgba(150,106,40,0.95)',
    selectDash: 'rgba(160,116,46,0.85)',
    selectFlash: 'rgba(190,146,72,0.9)',
    checkGlow: 'rgba(176,50,42,ALPHA)',
    checkRing: 'rgba(178,54,44,0.9)',
    checkFlash: 'rgba(218,120,96,0.9)',
  },
  preview: {
    surface: '#e9eff5',
    frame: '#373f4b',
    line: 'rgba(50,66,84,0.85)',
    river: 'rgba(42,56,74,0.9)',
    label: '#4a5462',
  },
});

/** 竹影清风：竹青格线 + 素宣底色，清透护目（v1.4）。 */
const BAMBOO = merge(WOOD, {
  id: 'board.bamboo',
  name: '竹影清风',
  frame: {
    grad: ['#7c8a52', '#61703d', '#48552b', '#313b1c', '#1b220f'],
    grainDark: 'rgba(20,28,10,0.26)',
    grainLight: 'rgba(212,228,158,0.07)',
    knot: 'rgba(22,30,12,0.28)',
    edge: 'rgba(9,13,4,0.6)',
    goldEdge: 'rgba(206,196,130,0.34)',
    rimTop: 'rgba(232,242,196,0.24)',
    rimLeft: 'rgba(232,242,196,0.15)',
    rimBottom: 'rgba(0,0,0,0.38)',
    seam: 'rgba(16,22,8,0.46)',
    innerTop: 'rgba(236,244,204,0.22)',
    innerBottom: 'rgba(0,0,0,0.4)',
    plate: { on: false },
  },
  surface: {
    grad: ['#f3f7e8', '#e9f0d8', '#dce7c4', '#c6d5aa'],
    washLight: 'rgba(255,255,240,0.22)',
    washDark: 'rgba(96,130,70,0.06)',
    washDeep: 'rgba(70,104,52,0.05)',
    grainDark: 'rgba(110,136,80,',
    grainLight: 'rgba(255,255,242,',
    fiberLight: 'rgba(255,255,244,0.15)',
    fiberDark: 'rgba(102,128,72,0.07)',
    edgeShadow: 'rgba(84,108,60,0.17)',
    edgeShadowDeep: 'rgba(64,86,44,0.2)',
    edgeShadowSide: 'rgba(84,108,60,0.15)',
    vignette: 'rgba(72,96,50,0.13)',
    border: 'rgba(48,68,34,0.44)',
    goldBorder: 'rgba(178,170,104,0.3)',
    deco: 'rgba(78,104,52,0.32)',
    decoDot: 'rgba(78,104,52,0.42)',
    pattern: { kind: 'ink', colors: ['rgba(92,128,64,0.055)', 'rgba(122,154,88,0.045)'] },
  },
  grid: {
    hi: 'rgba(255,255,240,0.35)',
    line: 'rgba(58,82,40,0.84)',
    outer: 'rgba(46,66,30,0.9)',
    mark: 'rgba(60,84,42,0.55)',
    riverTop: 'rgba(255,255,240,0.18)',
    riverBottom: 'rgba(70,96,50,0.06)',
    riverText: 'rgba(50,70,34,0.9)',
    riverTextHi: 'rgba(255,255,240,0.55)',
    diamondGold: 'rgba(180,158,92,0.3)',
    diamondVerm: 'rgba(168,54,36,0.4)',
    water: 'rgba(74,102,52,0.13)',
  },
  wear: {
    light: 'rgba(255,255,244,0.12)',
    dark: 'rgba(74,100,52,0.1)',
    stain: 'rgba(74,100,52,',
  },
  fx: {
    lastFromFill: 'rgba(146,116,52,0.06)',
    lastFromLine: 'rgba(146,116,52,0.5)',
    lastToFill: 'rgba(178,132,60,0.12)',
    lastToLine: 'rgba(158,112,44,0.9)',
    targetFill: 'rgba(168,44,30,0.10)',
    targetRing: 'rgba(176,50,34,0.92)',
    targetTicks: 'rgba(176,50,34,0.7)',
    emptyHalo: 'rgba(150,106,42,ALPHA)',
    emptyShadow: 'rgba(90,62,24,0.3)',
    emptyDot: 'rgba(154,108,42,0.92)',
    emptyHi: 'rgba(255,248,228,0.95)',
    selectGlow: 'rgba(172,126,54,ALPHA)',
    selectRing: 'rgba(152,106,40,0.95)',
    selectDash: 'rgba(162,116,46,0.85)',
    selectFlash: 'rgba(190,142,68,0.9)',
    checkGlow: 'rgba(168,44,30,ALPHA)',
    checkRing: 'rgba(176,50,34,0.9)',
    checkFlash: 'rgba(214,116,88,0.9)',
  },
  preview: {
    surface: '#e9f0d8',
    frame: '#48552b',
    line: 'rgba(58,82,40,0.84)',
    river: 'rgba(50,70,34,0.9)',
    label: '#61703d',
  },
});

/** 赤霞晚照：晚霞赤金纸面 + 暖橙棋路 + 赤檀框（v1.4）。 */
const DUSK = merge(WOOD, {
  id: 'board.dusk',
  name: '赤霞晚照',
  frame: {
    grad: ['#704233', '#573025', '#41231a', '#2b1510', '#170a07'],
    grainDark: 'rgba(24,8,4,0.30)',
    grainLight: 'rgba(236,190,148,0.07)',
    knot: 'rgba(22,8,4,0.30)',
    edge: 'rgba(8,3,2,0.64)',
    goldEdge: 'rgba(220,168,108,0.4)',
    rimTop: 'rgba(248,214,180,0.22)',
    rimLeft: 'rgba(248,214,180,0.13)',
    rimBottom: 'rgba(0,0,0,0.42)',
    seam: 'rgba(20,8,4,0.5)',
    innerTop: 'rgba(250,220,186,0.20)',
    innerBottom: 'rgba(0,0,0,0.42)',
    plate: { on: false },
  },
  surface: {
    grad: ['#fbe6cf', '#f5d5b6', '#eabf99', '#d6a279'],
    washLight: 'rgba(255,246,232,0.22)',
    washDark: 'rgba(196,104,62,0.06)',
    washDeep: 'rgba(160,74,40,0.05)',
    grainDark: 'rgba(176,104,66,',
    grainLight: 'rgba(255,248,236,',
    fiberLight: 'rgba(255,248,238,0.15)',
    fiberDark: 'rgba(168,102,64,0.07)',
    edgeShadow: 'rgba(130,72,40,0.17)',
    edgeShadowDeep: 'rgba(104,52,28,0.21)',
    edgeShadowSide: 'rgba(130,72,40,0.15)',
    vignette: 'rgba(120,58,30,0.14)',
    border: 'rgba(92,42,22,0.46)',
    goldBorder: 'rgba(206,152,86,0.3)',
    deco: 'rgba(126,60,32,0.32)',
    decoDot: 'rgba(126,60,32,0.42)',
    pattern: { kind: 'ink', colors: ['rgba(206,110,62,0.06)', 'rgba(240,168,104,0.05)'] },
  },
  grid: {
    hi: 'rgba(255,246,230,0.34)',
    line: 'rgba(104,48,28,0.84)',
    outer: 'rgba(88,38,22,0.9)',
    mark: 'rgba(108,52,30,0.55)',
    riverTop: 'rgba(255,246,230,0.18)',
    riverBottom: 'rgba(120,58,32,0.06)',
    riverText: 'rgba(96,40,22,0.9)',
    riverTextHi: 'rgba(255,246,232,0.5)',
    diamondGold: 'rgba(200,150,84,0.32)',
    diamondVerm: 'rgba(178,52,32,0.42)',
    water: 'rgba(132,64,36,0.13)',
  },
  wear: {
    light: 'rgba(255,246,232,0.12)',
    dark: 'rgba(132,64,36,0.1)',
    stain: 'rgba(132,64,36,',
  },
  fx: {
    lastFromFill: 'rgba(146,110,48,0.06)',
    lastFromLine: 'rgba(146,110,48,0.5)',
    lastToFill: 'rgba(182,128,52,0.12)',
    lastToLine: 'rgba(162,108,40,0.9)',
    targetFill: 'rgba(170,44,28,0.10)',
    targetRing: 'rgba(180,52,32,0.92)',
    targetTicks: 'rgba(180,52,32,0.7)',
    emptyHalo: 'rgba(152,106,42,ALPHA)',
    emptyShadow: 'rgba(92,60,22,0.3)',
    emptyDot: 'rgba(156,108,40,0.92)',
    emptyHi: 'rgba(255,248,230,0.95)',
    selectGlow: 'rgba(174,124,50,ALPHA)',
    selectRing: 'rgba(154,104,36,0.95)',
    selectDash: 'rgba(164,112,42,0.85)',
    selectFlash: 'rgba(192,140,64,0.9)',
    checkGlow: 'rgba(172,44,28,ALPHA)',
    checkRing: 'rgba(180,52,32,0.9)',
    checkFlash: 'rgba(218,118,90,0.9)',
  },
  preview: {
    surface: '#f5d5b6',
    frame: '#573025',
    line: 'rgba(104,48,28,0.84)',
    river: 'rgba(96,40,22,0.9)',
    label: '#704233',
  },
});

// ---------------------------------------------------------------------------
// 默认棋子 token：等于 v1.0 pieces.js 的写死色值（1:1）。
// ---------------------------------------------------------------------------
const IVORY = {
  id: 'piece.ivory',
  name: '象牙本色',
  faces: {
    red: ['#fcf1d4', '#f6e5bd', '#ecd2a0', '#d9b87e', '#bd9456'],
    black: ['#f9f1dc', '#f1e4c6', '#e5d0a6', '#d1b783', '#b8925a'],
  },
  side: { red: '#7d5226', black: '#6b4a28' },
  bottom: ['rgba(150,100,44,0)', 'rgba(140,90,38,0.06)', 'rgba(112,68,26,0.28)'],
  gloss: ['rgba(255,255,250,0.34)', 'rgba(255,255,248,0.08)', 'rgba(255,255,248,0)'],
  woodRing: 'rgba(132,86,34,0.055)',
  outerRing: 'rgba(84,50,19,0.68)',
  innerRing: { red: 'rgba(150,38,22,0.62)', black: 'rgba(58,42,24,0.62)' },
  hiArc: { red: 'rgba(255,252,240,0.55)', black: 'rgba(255,252,240,0.5)' },
  lowArc: 'rgba(90,54,20,0.16)',
  engraveHi: 'rgba(255,250,232,0.42)',
  label: { red: '#a3281a', black: '#272118' },
  labelStroke: { red: 'rgba(120,26,14,0.55)', black: 'rgba(28,22,15,0.5)' },
  shadowRGB: '30,17,6',
  glow: null,
  preview: { ring: '#7d5226', text: '#a3281a' },
};

/** 黑檀红玉：深黑檀底 + 亮字，红方朱砂字 / 黑方象牙字。 */
const EBONY = merge(IVORY, {
  id: 'piece.ebony',
  name: '黑檀红玉',
  faces: {
    red: ['#6b3a31', '#5b3028', '#4a261f', '#381b15', '#26110d'],
    black: ['#5e564e', '#504841', '#413a34', '#322c27', '#221e1a'],
  },
  side: { red: '#2a0f0b', black: '#151210' },
  bottom: ['rgba(0,0,0,0)', 'rgba(0,0,0,0.12)', 'rgba(0,0,0,0.42)'],
  gloss: ['rgba(255,236,212,0.22)', 'rgba(255,236,212,0.06)', 'rgba(255,236,212,0)'],
  woodRing: 'rgba(206,166,116,0.06)',
  outerRing: 'rgba(218,174,114,0.62)',
  innerRing: { red: 'rgba(224,96,64,0.62)', black: 'rgba(208,188,148,0.42)' },
  hiArc: { red: 'rgba(255,204,176,0.38)', black: 'rgba(238,228,204,0.32)' },
  lowArc: 'rgba(0,0,0,0.22)',
  engraveHi: 'rgba(255,220,190,0.12)',
  label: { red: '#ff8a68', black: '#f0e4c8' },
  labelStroke: { red: 'rgba(24,4,2,0.62)', black: 'rgba(8,6,4,0.5)' },
  labelStrokeWidth: 0.8,
  // 深色子面：字口周围压暗一档 + 暗色字晕，小屏也清楚（ivory 默认不启用，观感不变）
  labelPad: { red: '14,4,2', black: '6,4,2', alpha: 0.4 },
  labelHalo: { red: 'rgba(18,3,1,0.55)', black: 'rgba(4,3,2,0.5)' },
  shadowRGB: '0,0,0',
  preview: { ring: '#218a6a', text: '#ff8a68' },
});

/** 青玉描金：青玉底 + 描金外圈，红方朱砂字 / 黑方墨绿字。 */
const JADE_PIECE = merge(IVORY, {
  id: 'piece.jade',
  name: '青玉描金',
  faces: {
    red: ['#f1f8ea', '#e3efdc', '#d1e3c9', '#b8d0b3', '#96b296'],
    black: ['#ebf4e6', '#dbead5', '#c9ddc4', '#b0c9ae', '#8dab8e'],
  },
  side: { red: '#6f8f6a', black: '#5f7f60' },
  bottom: ['rgba(90,130,90,0)', 'rgba(80,120,80,0.08)', 'rgba(50,90,50,0.30)'],
  woodRing: 'rgba(90,130,80,0.05)',
  outerRing: 'rgba(150,116,52,0.72)',
  outerRingWidth: 1.35,
  innerRing: { red: 'rgba(170,50,30,0.6)', black: 'rgba(50,70,45,0.6)' },
  lowArc: 'rgba(60,90,55,0.18)',
  engraveHi: 'rgba(255,255,240,0.5)',
  label: { red: '#a3281a', black: '#1f3a24' },
  labelStroke: { red: 'rgba(120,26,14,0.5)', black: 'rgba(24,44,28,0.5)' },
  shadowRGB: '24,40,22',
  preview: { ring: '#a87c34', text: '#1f3a24' },
});

/** 朱砂金书：红方浅朱砂底朱字，黑方深朱砂底金字。 */
const CINNABAR = merge(IVORY, {
  id: 'piece.cinnabar',
  name: '朱砂金书',
  faces: {
    red: ['#fce6c8', '#f7d8b2', '#efc79c', '#e0aa7a', '#c98f5e'],
    black: ['#7e422e', '#6e3626', '#5b2a1c', '#461d12', '#32140c'],
  },
  side: { red: '#8a3a24', black: '#2e0f08' },
  bottom: ['rgba(160,80,40,0)', 'rgba(150,70,35,0.08)', 'rgba(120,50,25,0.30)'],
  gloss: ['rgba(255,240,210,0.3)', 'rgba(255,240,210,0.08)', 'rgba(255,240,210,0)'],
  woodRing: 'rgba(140,70,40,0.05)',
  outerRing: 'rgba(160,96,42,0.72)',
  innerRing: { red: 'rgba(160,40,20,0.62)', black: 'rgba(226,168,94,0.5)' },
  hiArc: { red: 'rgba(255,240,210,0.55)', black: 'rgba(255,222,172,0.36)' },
  lowArc: 'rgba(80,30,15,0.18)',
  engraveHi: 'rgba(255,250,230,0.22)',
  label: { red: '#8f2416', black: '#f2c374' },
  labelStroke: { red: 'rgba(120,26,14,0.5)', black: 'rgba(40,10,2,0.62)' },
  labelStrokeWidth: 0.7,
  // 黑方深朱砂底：金色字口下压一层更深的暖底衬，金字更亮
  labelPad: { red: null, black: '52,16,8', alpha: 0.44 },
  labelHalo: { black: 'rgba(38,10,2,0.5)' },
  shadowRGB: '40,16,6',
  preview: { ring: '#a0602a', text: '#8f2416' },
});

/** 琉璃夜光：青蓝透光底 + 冷光外圈。 */
const GLASS = merge(IVORY, {
  id: 'piece.glass',
  name: '琉璃夜光',
  faces: {
    red: ['#eef8f9', '#dcf0f3', '#c5e4ea', '#a3cfd8', '#7eb3bf'],
    black: ['#eaf4f5', '#d4eaee', '#b9dbe2', '#92c2cd', '#6ca0ae'],
  },
  side: { red: '#4f8a96', black: '#3f7684' },
  bottom: ['rgba(100,160,170,0)', 'rgba(80,140,150,0.08)', 'rgba(40,90,100,0.30)'],
  gloss: ['rgba(255,255,255,0.42)', 'rgba(255,255,255,0.1)', 'rgba(255,255,255,0)'],
  woodRing: 'rgba(120,180,190,0.06)',
  outerRing: 'rgba(64,112,124,0.7)',
  outerRingWidth: 1.35,
  innerRing: { red: 'rgba(170,50,30,0.55)', black: 'rgba(40,80,90,0.6)' },
  hiArc: { red: 'rgba(255,255,255,0.6)', black: 'rgba(255,255,255,0.56)' },
  lowArc: 'rgba(60,110,120,0.16)',
  engraveHi: 'rgba(255,255,255,0.5)',
  label: { red: '#a3281a', black: '#163a42' },
  labelStroke: { red: 'rgba(120,26,14,0.5)', black: 'rgba(14,42,50,0.55)' },
  shadowRGB: '24,50,56',
  glow: 'rgba(146,224,244,0.5)',
  preview: { ring: '#5a929e', text: '#163a42' },
});

/** 月白青瓷：月白釉底 + 深青字口，浅底深字最耐看（v1.4）。 */
const PORCELAIN = merge(IVORY, {
  id: 'piece.porcelain',
  name: '月白青瓷',
  faces: {
    red: ['#fcfefe', '#f4f9f9', '#e9f1f2', '#d7e2e5', '#c0cfd3'],
    black: ['#f9fcfc', '#eff5f6', '#e4edef', '#d0dee1', '#b8cace'],
  },
  side: { red: '#93b2b7', black: '#84a9af' },
  bottom: ['rgba(120,160,168,0)', 'rgba(100,140,150,0.07)', 'rgba(60,100,110,0.26)'],
  gloss: ['rgba(255,255,255,0.5)', 'rgba(255,255,255,0.12)', 'rgba(255,255,255,0)'],
  woodRing: 'rgba(110,150,158,0.05)',
  outerRing: 'rgba(70,102,110,0.74)',
  outerRingWidth: 1.35,
  innerRing: { red: 'rgba(150,46,28,0.5)', black: 'rgba(34,70,78,0.5)' },
  hiArc: { red: 'rgba(255,255,255,0.7)', black: 'rgba(255,255,255,0.66)' },
  lowArc: 'rgba(70,110,118,0.14)',
  engraveHi: 'rgba(255,255,255,0.62)',
  label: { red: '#8c2917', black: '#1d3d44' },
  labelStroke: { red: 'rgba(120,26,14,0.42)', black: 'rgba(14,42,48,0.42)' },
  shadowRGB: '20,36,40',
  glow: null,
  preview: { ring: '#5e8a92', text: '#8c2917' },
});

/** 玄铁银钩：玄铁沉底 + 银钩亮字，深色棋盘也清楚（v1.4）。 */
const IRON = merge(IVORY, {
  id: 'piece.iron',
  name: '玄铁银钩',
  faces: {
    red: ['#5e5654', '#4b4442', '#3b3533', '#2c2725', '#1d1918'],
    black: ['#5a5a60', '#45454b', '#37373c', '#2a2a2e', '#1c1c20'],
  },
  side: { red: '#251f1e', black: '#1f1f23' },
  bottom: ['rgba(0,0,0,0)', 'rgba(0,0,0,0.14)', 'rgba(0,0,0,0.48)'],
  gloss: ['rgba(240,244,250,0.26)', 'rgba(240,244,250,0.08)', 'rgba(240,244,250,0)'],
  woodRing: 'rgba(204,212,222,0.06)',
  outerRing: 'rgba(196,204,212,0.72)',
  innerRing: { red: 'rgba(236,168,144,0.5)', black: 'rgba(192,204,218,0.55)' },
  hiArc: { red: 'rgba(255,216,196,0.36)', black: 'rgba(240,246,252,0.42)' },
  lowArc: 'rgba(0,0,0,0.24)',
  engraveHi: 'rgba(255,240,230,0.14)',
  label: { red: '#ffb08e', black: '#eef3f8' },
  labelStroke: { red: 'rgba(22,6,2,0.72)', black: 'rgba(4,6,10,0.72)' },
  labelStrokeWidth: 0.85,
  // 玄铁深底：字口压暗 + 暗晕，银钩/暖橙字在铁面上更利
  labelPad: { red: '10,4,2', black: '6,8,12', alpha: 0.42 },
  labelHalo: { red: 'rgba(12,3,1,0.55)', black: 'rgba(4,6,10,0.55)' },
  shadowRGB: '0,0,0',
  glow: null,
  preview: { ring: '#aab4bc', text: '#eef3f8' },
});

/** 琥珀鎏金：琥珀暖光 + 深褐字口，温润不刺眼（v1.4）。 */
const AMBER = merge(IVORY, {
  id: 'piece.amber',
  name: '琥珀鎏金',
  faces: {
    red: ['#fce9bb', '#f5daa0', '#ecc882', '#dbb066', '#c08e4a'],
    black: ['#f9e2ad', '#efd194', '#e3bd76', '#d0a45a', '#b38644'],
  },
  side: { red: '#7c4f18', black: '#6d4514' },
  bottom: ['rgba(180,120,50,0)', 'rgba(160,100,40,0.08)', 'rgba(120,70,24,0.3)'],
  gloss: ['rgba(255,248,228,0.4)', 'rgba(255,248,228,0.1)', 'rgba(255,248,228,0)'],
  woodRing: 'rgba(170,120,60,0.05)',
  outerRing: 'rgba(126,78,26,0.66)',
  innerRing: { red: 'rgba(160,44,22,0.55)', black: 'rgba(74,42,12,0.6)' },
  hiArc: { red: 'rgba(255,250,230,0.55)', black: 'rgba(255,246,220,0.5)' },
  lowArc: 'rgba(110,64,20,0.16)',
  engraveHi: 'rgba(255,250,230,0.4)',
  label: { red: '#7c2410', black: '#38210c' },
  labelStroke: { red: 'rgba(90,24,10,0.45)', black: 'rgba(40,22,6,0.45)' },
  shadowRGB: '40,24,8',
  glow: null,
  preview: { ring: '#a87c3c', text: '#7c2410' },
});

// ---------------------------------------------------------------------------
// 导出：顺序与 src/game/cosmetics.js 完全一致（id 一一对应）。
// ---------------------------------------------------------------------------
export const BOARD_TOKENS = [WOOD, INK, JADE, NIGHT, SNOW, GOLD, BAMBOO, DUSK];
export const PIECE_TOKENS = [IVORY, EBONY, JADE_PIECE, CINNABAR, GLASS, PORCELAIN, IRON, AMBER];

// 启动期自检：id 必须与静态定义完全一致（多/少/改名都会在这里暴露）。
(function assertIds() {
  const boardIds = BOARD_DEFS.map((d) => d.id);
  const pieceIds = PIECE_DEFS.map((d) => d.id);
  const tokenBoardIds = BOARD_TOKENS.map((t) => t.id);
  const tokenPieceIds = PIECE_TOKENS.map((t) => t.id);
  const same = (a, b) => a.length === b.length && a.slice().sort().every((id, i) => id === b.slice().sort()[i]);
  if (!same(boardIds, tokenBoardIds)) throw new Error('[skins] board ids 与 cosmetics.js 不一致: ' + boardIds + ' vs ' + tokenBoardIds);
  if (!same(pieceIds, tokenPieceIds)) throw new Error('[skins] piece ids 与 cosmetics.js 不一致: ' + pieceIds + ' vs ' + tokenPieceIds);
})();

const BOARD_BY_ID = {};
for (const t of BOARD_TOKENS) BOARD_BY_ID[t.id] = t;
const PIECE_BY_ID = {};
for (const t of PIECE_TOKENS) PIECE_BY_ID[t.id] = t;

/** 读取当前装备（只读 progress；旧档/缺字段/异常时回退默认）。不缓存，调用方按 id 对比。 */
function equippedIds(game) {
  let board = DEFAULT_BOARD_ID;
  let pieces = DEFAULT_PIECES_ID;
  try {
    const progress = game && game.app && game.app.progress;
    const cos = progress && progress.cosmetics;
    if (cos && cos.equipped) {
      if (typeof cos.equipped.board === 'string' && BOARD_BY_ID[cos.equipped.board]) board = cos.equipped.board;
      if (typeof cos.equipped.pieces === 'string' && PIECE_BY_ID[cos.equipped.pieces]) pieces = cos.equipped.pieces;
    }
  } catch (err) {
    /* 存档异常时用默认外观，绝不影响对局 */
  }
  return { board, pieces };
}

/** getBoardSkin(game) -> 棋盘 token（含 id/name/色板/fx） */
export function getBoardSkin(game) {
  return BOARD_BY_ID[equippedIds(game).board];
}

/** getPieceSkin(game) -> 棋子 token */
export function getPieceSkin(game) {
  return PIECE_BY_ID[equippedIds(game).pieces];
}

export function boardSkinById(id) {
  return BOARD_BY_ID[id] || WOOD;
}

export function pieceSkinById(id) {
  return PIECE_BY_ID[id] || IVORY;
}

/** 供收藏页/调试用：全部 token（顺序与 cosmetics 一致）。 */
export function skinList() {
  return {
    boards: BOARD_TOKENS.slice(),
    pieces: PIECE_TOKENS.slice(),
  };
}

/** 装备小棋盘预览：返回 token 上的预览色（收藏页画简化棋盘用）。 */
export function skinPreview(id) {
  const token = BOARD_BY_ID[id];
  return token ? token.preview : WOOD.preview;
}

// ---------------------------------------------------------------------------
// WCAG 可读性纯函数（test/ui.test.js 硬门禁；零依赖、Node / 浏览器双端安全）。
// 约定：
//  - 「子面中位色」= faces[side][2]（5 档渐变的中间档，字口所在区域）；
//  - 「棋子外缘色」= outerRing 叠在 faces[side][4]（渐变最外档）上的实际色；
//  - 「棋盘中心区底色」= surface.grad[1] 与 grad[2] 的中点（纸面中部）。
// 全部只读 token 静态色值，不依赖 canvas，可在 Node 里纯函数断言。
// ---------------------------------------------------------------------------

/** 解析 '#rgb' / '#rrggbb' / 'rgb(r,g,b)' / 'rgba(r,g,b,a)'，无法识别返回 null。 */
export function parseColor(input) {
  if (input && typeof input === 'object' && typeof input.r === 'number') {
    return { r: input.r, g: input.g, b: input.b, a: input.a == null ? 1 : input.a };
  }
  if (typeof input !== 'string') return null;
  const str = input.trim();
  if (str[0] === '#') {
    const hex = str.slice(1);
    if (hex.length === 3 || hex.length === 4) {
      const vals = hex.split('').map((ch) => parseInt(ch + ch, 16));
      if (vals.some((v) => Number.isNaN(v))) return null;
      return { r: vals[0], g: vals[1], b: vals[2], a: vals.length > 3 ? vals[3] / 255 : 1 };
    }
    if (hex.length === 6 || hex.length === 8) {
      const r = parseInt(hex.slice(0, 2), 16);
      const g = parseInt(hex.slice(2, 4), 16);
      const b = parseInt(hex.slice(4, 6), 16);
      const a = hex.length === 8 ? parseInt(hex.slice(6, 8), 16) / 255 : 1;
      if ([r, g, b].some((v) => Number.isNaN(v))) return null;
      return { r, g, b, a };
    }
    return null;
  }
  const m = str.match(/^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+)\s*)?\)$/i);
  if (!m) return null;
  const a = m[4] == null ? 1 : Number(m[4]);
  return { r: Number(m[1]), g: Number(m[2]), b: Number(m[3]), a: Number.isFinite(a) ? a : 1 };
}

/** 前景色叠在背景色上的实际色（fg 可带 alpha；bg 视为不透明）。 */
export function compositeColor(fg, bg) {
  const f = parseColor(fg);
  const b = parseColor(bg);
  if (!f || !b) return b || f || null;
  const a = f.a == null ? 1 : Math.max(0, Math.min(1, f.a));
  if (a >= 1) return { r: f.r, g: f.g, b: f.b, a: 1 };
  return {
    r: f.r * a + b.r * (1 - a),
    g: f.g * a + b.g * (1 - a),
    b: f.b * a + b.b * (1 - a),
    a: 1,
  };
}

/** WCAG 2.x 相对亮度（sRGB 线性化）。 */
export function relativeLuminance(color) {
  const c = parseColor(color);
  if (!c) return 0;
  const lin = (v) => {
    const s = Math.max(0, Math.min(1, v / 255));
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
}

/** WCAG 对比度（1..21，前景/背景顺序无关）。 */
export function contrastRatio(a, b) {
  if (!a || !b) return 0;
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const hi = Math.max(la, lb);
  const lo = Math.min(la, lb);
  return (hi + 0.05) / (lo + 0.05);
}

/** 子面中位色（字口所在的中档色），side: 'red' | 'black'。 */
export function pieceFaceColor(token, side) {
  const faces = token && token.faces && token.faces[side === 'black' ? 'black' : 'red'];
  if (!Array.isArray(faces) || !faces.length) return null;
  return faces[Math.min(2, faces.length - 1)];
}

/** 棋子外缘实际色：outerRing 压在渐变最外档上的合成色。 */
export function pieceRimColor(token, side) {
  const faces = token && token.faces && token.faces[side === 'black' ? 'black' : 'red'];
  const edge = Array.isArray(faces) ? faces[faces.length - 1] : null;
  const base = parseColor(edge) || { r: 200, g: 180, b: 150, a: 1 };
  const ringCol = parseColor(token && token.outerRing);
  if (!ringCol) return base;
  return compositeColor(ringCol, base);
}

/** 棋盘中心区底色（surface.grad[1] / grad[2] 的中点）。 */
export function boardCenterColor(token) {
  const grad = token && token.surface && token.surface.grad;
  if (!Array.isArray(grad) || !grad.length) return null;
  const a = parseColor(grad[Math.min(1, grad.length - 1)]);
  const b = parseColor(grad[Math.min(2, grad.length - 1)]);
  if (!a) return b;
  if (!b) return a;
  return { r: (a.r + b.r) / 2, g: (a.g + b.g) / 2, b: (a.b + b.b) / 2, a: 1 };
}

/** 字色对子面对比度（门禁：≥ 4.0）。 */
export function pieceLabelContrast(token, side) {
  const label = token && token.label && token.label[side === 'black' ? 'black' : 'red'];
  return contrastRatio(label, pieceFaceColor(token, side));
}

/** 棋子外缘对棋盘中心区底色对比度（门禁：≥ 1.6）。 */
export function pieceRimContrast(pieceToken, side, boardToken) {
  return contrastRatio(pieceRimColor(pieceToken, side), boardCenterColor(boardToken));
}
