// src/game/cosmetics.js — 公平收藏与仪式感定义：称号 / 棋盘皮肤 / 棋子皮肤 / 头像框 / 特效皮肤 / 20 成就。
// 红线：外观、称号、成就只影响展示，不影响棋局规则、视野或信息量；条件全部确定性、无随机抽卡、无付费。
// 纯函数 + 静态数据，Node / 浏览器双端安全。
// v1.5-B（契约 §16.4）：新增第 4 类外观「特效」（战报播报特效）；条件曲线拉长（单局最多解锁 1 件、前 5 局 ≤3 件）；
// 每个定义增加 rarity（0=默认拥有，1-5 越稀有），evaluateCosmetics 默认按稀有度从低到高只解锁 1 件。

/** 棋盘皮肤：id 与 src/render/skins.js 的 token 一一对应（渲染方读 id）。 */
export const BOARDS = [
  { id: 'board.wood', name: '檀木经典', desc: '暖木宣纸，弈境原本的颜色', conditionText: '默认拥有', condition: { type: 'default' }, rarity: 0 },
  { id: 'board.ink', name: '水墨宣纸', desc: '素白宣纸、淡墨棋路，清冷如画', conditionText: '通关 3 阶', condition: { type: 'clear', count: 3 }, rarity: 1 },
  { id: 'board.jade', name: '青绿山水', desc: '青绿设色，山岚入局', conditionText: '累计胜 6 局', condition: { type: 'wins', count: 6 }, rarity: 2 },
  { id: 'board.night', name: '夜弈星河', desc: '深蓝夜空下的枰，星子落在棋路上', conditionText: '无提示、无悔棋累计胜 3 局', condition: { type: 'stat', key: 'cleanWins', count: 3 }, rarity: 3 },
  { id: 'board.snow', name: '雪梅寒局', desc: '雪地红梅，冷香入棋', conditionText: '连续 3 天每日首胜', condition: { type: 'stat', key: 'dailyStreak', count: 3 }, rarity: 3 },
  { id: 'board.gold', name: '金漆御盘', desc: '御用金漆，落子生辉', conditionText: '通关全部 10 阶', condition: { type: 'clear', count: 10 }, rarity: 5 },
  { id: 'board.bamboo', name: '竹影清风', desc: '竹青格线、素宣底色，清透护目', conditionText: '通关 5 阶', condition: { type: 'clear', count: 5 }, rarity: 2 },
  { id: 'board.dusk', name: '赤霞晚照', desc: '晚霞赤金，落子如残阳入局', conditionText: '累计胜 25 局', condition: { type: 'wins', count: 25 }, rarity: 4 },
];

/** 棋子皮肤：id 与 src/render/skins.js 的 token 一一对应。 */
export const PIECES = [
  { id: 'piece.ivory', name: '象牙本色', desc: '温润象牙木子，清楚耐看', conditionText: '默认拥有', condition: { type: 'default' }, rarity: 0 },
  { id: 'piece.ebony', name: '黑檀红玉', desc: '黑檀底、红玉字，沉稳华贵', conditionText: '达成三连胜', condition: { type: 'stat', key: 'maxWinStreak', count: 3 }, rarity: 1 },
  { id: 'piece.jade', name: '青玉描金', desc: '青玉子描金边，温润生光', conditionText: '累计胜 10 局', condition: { type: 'wins', count: 10 }, rarity: 3 },
  { id: 'piece.cinnabar', name: '朱砂金书', desc: '朱砂底金字，锋芒毕露', conditionText: '无提示、无悔棋赢下第 5 阶', condition: { type: 'achievement', id: 'clean5' }, rarity: 4 },
  { id: 'piece.glass', name: '琉璃夜光', desc: '琉璃透光，夜弈生辉', conditionText: '通关 7 阶', condition: { type: 'clear', count: 7 }, rarity: 3 },
  { id: 'piece.porcelain', name: '月白青瓷', desc: '月白釉色、深青字口，浅底深字最耐看', conditionText: '通关 4 阶', condition: { type: 'clear', count: 4 }, rarity: 2 },
  { id: 'piece.iron', name: '玄铁银钩', desc: '玄铁沉底、银钩亮字，深色棋盘也清楚', conditionText: '累计胜 15 局', condition: { type: 'wins', count: 15 }, rarity: 3 },
  { id: 'piece.amber', name: '琥珀鎏金', desc: '琥珀暖光、深褐字口，温润不刺眼', conditionText: '通关 8 阶', condition: { type: 'clear', count: 8 }, rarity: 4 },
];

/**
 * 头像框（v1.4 新增外观类别）：只装饰「称号印章」，不影响字与信息。
 * id 与 src/render/avatar-frames.js 的 FRAME_TOKENS 一一对应（启动期自检）。
 */
export const FRAMES = [
  { id: 'frame.simple', name: '素心环', desc: '一圈素环，静气自持', conditionText: '默认拥有', condition: { type: 'default' }, rarity: 0 },
  { id: 'frame.cloud', name: '流云纹', desc: '云纹回环，行棋如云卷云舒', conditionText: '累计胜 5 局', condition: { type: 'wins', count: 5 }, rarity: 1 },
  { id: 'frame.bamboo', name: '竹节环', desc: '竹节四立，节节向上', conditionText: '累计胜 12 局', condition: { type: 'wins', count: 12 }, rarity: 3 },
  { id: 'frame.gold', name: '鎏金蟠龙', desc: '蟠龙鎏金，落座生威', conditionText: '通关 6 阶', condition: { type: 'clear', count: 6 }, rarity: 4 },
  { id: 'frame.star', name: '星穹环', desc: '星子环列，静夜棋心', conditionText: '达成「五连胜」成就', condition: { type: 'achievement', id: 'streak5' }, rarity: 4 },
  { id: 'frame.crane', name: '仙鹤衔芝', desc: '仙鹤衔芝，国手风仪', conditionText: '通关全部 10 阶', condition: { type: 'clear', count: 10 }, rarity: 5 },
];

/**
 * 特效皮肤（v1.5-B 新增外观类别，契约 §16）：只决定战报播报的特效样式，不影响棋局/信息量。
 * id 与 src/render/battle-fx.js 的 BATTLE_EFFECTS 一一对应（启动期由 test 对齐）。
 */
export const EFFECTS = [
  { id: 'fx.flash', name: '闪击', desc: '快门一闪，战报如电', conditionText: '默认拥有', condition: { type: 'default' }, rarity: 0 },
  { id: 'fx.ink', name: '墨溅', desc: '浓墨飞溅，落子成战报', conditionText: '累计吃子 20', condition: { type: 'stat', key: 'capturesTotal', count: 20 }, rarity: 2 },
  { id: 'fx.seal', name: '金印', desc: '金印盖落，胜负落款', conditionText: '累计 3 次绝杀', condition: { type: 'stat', key: 'matesTotal', count: 3 }, rarity: 3 },
  { id: 'fx.ripple', name: '涟漪', desc: '一线涟漪，惊起满盘', conditionText: '单局被将军 10 次后反杀', condition: { type: 'stat', key: 'checkComebackWins', count: 1 }, rarity: 4 },
];

/** 外观类别（顺序即解锁/展示顺序；旧 board/pieces/frame 在前，effect 追加在末尾）。 */
export const COSMETIC_TYPES = ['board', 'pieces', 'frame', 'effect'];

/** 称号：按通关阶数晋升，顺序即成长线。 */
export const TITLES = [
  { id: 'title.new', name: '初入弈境', minClear: 0, desc: '尚未赢下任何一阶' },
  { id: 'title.guest', name: '楚河新客', minClear: 1, desc: '赢下第一阶' },
  { id: 'title.scholar', name: '汉界棋士', minClear: 2, desc: '通关 2 阶' },
  { id: 'title.adept', name: '弈林高手', minClear: 4, desc: '通关 4 阶' },
  { id: 'title.master', name: '弈林宗师', minClear: 6, desc: '通关 6 阶' },
  { id: 'title.saint', name: '十阶棋圣', minClear: 10, desc: '十阶尽破，问鼎棋圣' },
];

/**
 * 20 个成就：条件全部由本地统计确定，test(snapshot) 纯函数。
 * snapshot 字段：winsTotal / plays / draws / clearedCount / maxWinStreak / winStreak /
 * noHintWins / noUndoWins / quickMateWins / clean5 / aiReviews / dailyStreak / dailyWins /
 * dailyFirstWin / achievements / winsByLevel / cleanWins / capturesTotal / matesTotal / checkComebackWins。
 */
export const ACHIEVEMENTS = [
  { id: 'first_win', name: '初战告捷', desc: '赢下第一局', icon: '胜', test: (s) => s.winsTotal >= 1 },
  { id: 'streak3', name: '三连胜', desc: '连续赢下 3 局', icon: '连', test: (s) => s.maxWinStreak >= 3 },
  { id: 'streak5', name: '五连胜', desc: '连续赢下 5 局', icon: '捷', test: (s) => s.maxWinStreak >= 5 },
  { id: 'no_hint', name: '独自破局', desc: '不使用提示赢下一局', icon: '独', test: (s) => s.noHintWins >= 1 },
  { id: 'no_undo', name: '落子无悔', desc: '不使用悔棋赢下一局', icon: '定', test: (s) => s.noUndoWins >= 1 },
  { id: 'quick_mate', name: '霜刃初试', desc: '20 手内将死对手', icon: '快', test: (s) => s.quickMateWins >= 1 },
  { id: 'clean5', name: '一子定乾坤', desc: '无提示、无悔棋赢下第 5 阶', icon: '乾', test: (s) => !!s.clean5 },
  { id: 'clear3', name: '初窥门径', desc: '通关 3 阶', icon: '门', test: (s) => s.clearedCount >= 3 },
  { id: 'clear5', name: '登堂入室', desc: '通关 5 阶', icon: '堂', test: (s) => s.clearedCount >= 5 },
  { id: 'clear7', name: '国手风范', desc: '通关 7 阶', icon: '国', test: (s) => s.clearedCount >= 7 },
  { id: 'clear10', name: '弈圣加冕', desc: '通关全部十阶', icon: '圣', test: (s) => s.clearedCount >= 10 },
  { id: 'games10', name: '十局老将', desc: '累计对局 10 局', icon: '十', test: (s) => s.plays >= 10 },
  { id: 'games50', name: '百炼成钢', desc: '累计对局 50 局', icon: '炼', test: (s) => s.plays >= 50 },
  { id: 'wins20', name: '廿胜之威', desc: '累计胜 20 局', icon: '廿', test: (s) => s.winsTotal >= 20 },
  { id: 'first_review', name: '他学了一手', desc: '首次让棋士复盘你的赢法', icon: '悟', test: (s) => s.aiReviews >= 1 },
  { id: 'review5', name: '教学相长', desc: '累计让棋士复盘 5 次', icon: '师', test: (s) => s.aiReviews >= 5 },
  { id: 'master_slayer', name: '屠龙者', desc: '战胜第 10 阶棋圣', icon: '屠', test: (s) => (s.winsByLevel && s.winsByLevel[10] >= 1) || (s.winsByLevel && s.winsByLevel['10'] >= 1) },
  { id: 'daily1', name: '今日首胜', desc: '取得每日首胜', icon: '日', test: (s) => !!s.dailyFirstWin || (s.dailyWins || 0) >= 1 },
  { id: 'daily3', name: '三日连捷', desc: '连续 3 天取得每日首胜', icon: '三', test: (s) => (s.dailyStreak || 0) >= 3 },
  { id: 'draw1', name: '棋盘上的和', desc: '与棋士下成和棋', icon: '和', test: (s) => (s.draws || 0) >= 1 },
];

const ALL_DEFS = { board: BOARDS, pieces: PIECES, frame: FRAMES, effect: EFFECTS };

/** 当前通关阶数对应的称号。 */
export function titleFor(clearedCount) {
  const n = Math.max(0, Math.floor(Number(clearedCount) || 0));
  let best = TITLES[0];
  for (const t of TITLES) if (n >= t.minClear) best = t;
  return { id: best.id, name: best.name, minClear: best.minClear, desc: best.desc };
}

export function cosmeticDefs(type) {
  return COSMETIC_TYPES.indexOf(type) >= 0 ? ALL_DEFS[type].slice() : [];
}

export function cosmeticDef(id) {
  for (const type of COSMETIC_TYPES) {
    for (const def of ALL_DEFS[type]) if (def.id === id) return { type, def };
  }
  return null;
}

function conditionMet(cond, s) {
  if (!cond) return false;
  switch (cond.type) {
    case 'default': return true;
    case 'clear': return (s.clearedCount || 0) >= cond.count;
    case 'wins': return (s.winsTotal || 0) >= cond.count;
    case 'stat': return ((s[cond.key] || 0)) >= cond.count;
    case 'achievement': return !!(s.achievements && s.achievements[cond.id]);
    default: return false;
  }
}

/**
 * 条件进度（契约 §16.4）：「下一件外观」进度条用。
 * 默认拥有/未知条件返回 null；返回 { have, need, ratio }（ratio 0-1）。
 */
export function conditionProgress(condition, snapshot) {
  const s = snapshot && typeof snapshot === 'object' ? snapshot : {};
  const cond = condition;
  if (!cond || cond.type === 'default') return null;
  let have = 0;
  let need = 1;
  switch (cond.type) {
    case 'clear':
      have = Math.max(0, Math.floor(Number(s.clearedCount) || 0));
      need = Math.max(1, Math.floor(Number(cond.count) || 1));
      break;
    case 'wins':
      have = Math.max(0, Math.floor(Number(s.winsTotal) || 0));
      need = Math.max(1, Math.floor(Number(cond.count) || 1));
      break;
    case 'stat':
      have = Math.max(0, Math.floor(Number(s[cond.key]) || 0));
      need = Math.max(1, Math.floor(Number(cond.count) || 1));
      break;
    case 'achievement':
      have = !!(s.achievements && s.achievements[cond.id]) ? 1 : 0;
      need = 1;
      break;
    default:
      return null;
  }
  return { have: Math.min(have, need), need, ratio: Math.min(1, have / need) };
}

function rarityOf(def) {
  return Number.isFinite(Number(def && def.rarity)) ? Math.max(0, Math.floor(Number(def.rarity))) : 5;
}

/** 未拥有定义按解锁优先级排序：稀有度低 → 类别顺序 → 定义顺序（契约 §16.4）。 */
function sortedLockedDefs(owned) {
  const have = new Set(Array.isArray(owned) ? owned : []);
  const list = [];
  for (let ti = 0; ti < COSMETIC_TYPES.length; ti += 1) {
    const type = COSMETIC_TYPES[ti];
    const defs = ALL_DEFS[type] || [];
    for (let i = 0; i < defs.length; i += 1) {
      const def = defs[i];
      if (have.has(def.id)) continue;
      list.push({ type, def, ti, i });
    }
  }
  list.sort((a, b) => rarityOf(a.def) - rarityOf(b.def) || a.ti - b.ti || a.i - b.i);
  return list;
}

/** 返回本次新解锁的成就（不含已解锁）。 */
export function evaluateAchievements(snapshot) {
  const unlocked = snapshot.achievements || {};
  const out = [];
  for (const a of ACHIEVEMENTS) {
    if (unlocked[a.id]) continue;
    let ok = false;
    try { ok = !!a.test(snapshot); } catch (err) { ok = false; }
    if (ok) out.push({ id: a.id, name: a.name, icon: a.icon, desc: a.desc });
  }
  return out;
}

/**
 * 返回本次新解锁的外观（棋盘/棋子/头像框/特效），不含已拥有。
 * v1.5-B（契约 §16.4）：默认单局最多解锁 1 件（稀有度升序）；opts.max 仅供测试/造档放宽。
 */
export function evaluateCosmetics(snapshot, owned, opts) {
  const max = opts && Number.isFinite(Number(opts.max)) ? Math.max(1, Math.floor(Number(opts.max))) : 1;
  const out = [];
  for (const item of sortedLockedDefs(owned)) {
    if (out.length >= max) break;
    if (!conditionMet(item.def.condition, snapshot)) continue;
    out.push({ id: item.def.id, name: item.def.name, type: item.type, desc: item.def.desc });
  }
  return out;
}

/**
 * 「下一件外观」（契约 §16.4）：未拥有中解锁优先级最高的一项 + 达标进度。
 * 全收集返回 null。
 */
export function nextCosmetic(snapshot, owned) {
  const s = snapshot && typeof snapshot === 'object' ? snapshot : {};
  const first = sortedLockedDefs(owned)[0];
  if (!first) return null;
  const progress = conditionProgress(first.def.condition, s);
  return {
    id: first.def.id,
    name: first.def.name,
    type: first.type,
    desc: first.def.desc,
    conditionText: first.def.conditionText,
    rarity: rarityOf(first.def),
    have: progress ? progress.have : 0,
    need: progress ? progress.need : 0,
    ratio: progress ? progress.ratio : 0,
  };
}

export default {
  BOARDS, PIECES, FRAMES, EFFECTS, COSMETIC_TYPES, TITLES, ACHIEVEMENTS,
  titleFor, evaluateAchievements, evaluateCosmetics, conditionProgress, nextCosmetic,
};