// src/game/cosmetics.js — 公平收藏与仪式感定义：称号 / 棋盘皮肤 / 棋子皮肤 / 20 成就。
// 红线：外观、称号、成就只影响展示，不影响棋局规则、视野或信息量；条件全部确定性、无随机抽卡、无付费。
// 纯函数 + 静态数据，Node / 浏览器双端安全。

/** 棋盘皮肤：id 与 src/render/skins.js 的 token 一一对应（渲染方读 id）。 */
export const BOARDS = [
  { id: 'board.wood', name: '檀木经典', desc: '暖木宣纸，弈境原本的颜色', conditionText: '默认拥有', condition: { type: 'default' } },
  { id: 'board.ink', name: '水墨宣纸', desc: '素白宣纸、淡墨棋路，清冷如画', conditionText: '通关 2 阶', condition: { type: 'clear', count: 2 } },
  { id: 'board.jade', name: '青绿山水', desc: '青绿设色，山岚入局', conditionText: '累计胜 5 局', condition: { type: 'wins', count: 5 } },
  { id: 'board.night', name: '夜弈星河', desc: '深蓝夜空下的枰，星子落在棋路上', conditionText: '无悔棋赢下一局', condition: { type: 'stat', key: 'noUndoWins', count: 1 } },
  { id: 'board.snow', name: '雪梅寒局', desc: '雪地红梅，冷香入棋', conditionText: '连续 3 天每日首胜', condition: { type: 'stat', key: 'dailyStreak', count: 3 } },
  { id: 'board.gold', name: '金漆御盘', desc: '御用金漆，落子生辉', conditionText: '通关全部 10 阶', condition: { type: 'clear', count: 10 } },
  { id: 'board.bamboo', name: '竹影清风', desc: '竹青格线、素宣底色，清透护目', conditionText: '通关 5 阶', condition: { type: 'clear', count: 5 } },
  { id: 'board.dusk', name: '赤霞晚照', desc: '晚霞赤金，落子如残阳入局', conditionText: '累计胜 20 局', condition: { type: 'wins', count: 20 } },
];

/** 棋子皮肤：id 与 src/render/skins.js 的 token 一一对应。 */
export const PIECES = [
  { id: 'piece.ivory', name: '象牙本色', desc: '温润象牙木子，清楚耐看', conditionText: '默认拥有', condition: { type: 'default' } },
  { id: 'piece.ebony', name: '黑檀红玉', desc: '黑檀底、红玉字，沉稳华贵', conditionText: '达成三连胜', condition: { type: 'stat', key: 'maxWinStreak', count: 3 } },
  { id: 'piece.jade', name: '青玉描金', desc: '青玉子描金边，温润生光', conditionText: '累计胜 10 局', condition: { type: 'wins', count: 10 } },
  { id: 'piece.cinnabar', name: '朱砂金书', desc: '朱砂底金字，锋芒毕露', conditionText: '无提示、无悔棋赢下第 5 阶', condition: { type: 'achievement', id: 'clean5' } },
  { id: 'piece.glass', name: '琉璃夜光', desc: '琉璃透光，夜弈生辉', conditionText: '通关 7 阶', condition: { type: 'clear', count: 7 } },
  { id: 'piece.porcelain', name: '月白青瓷', desc: '月白釉色、深青字口，浅底深字最耐看', conditionText: '通关 4 阶', condition: { type: 'clear', count: 4 } },
  { id: 'piece.iron', name: '玄铁银钩', desc: '玄铁沉底、银钩亮字，深色棋盘也清楚', conditionText: '累计胜 15 局', condition: { type: 'wins', count: 15 } },
  { id: 'piece.amber', name: '琥珀鎏金', desc: '琥珀暖光、深褐字口，温润不刺眼', conditionText: '通关 8 阶', condition: { type: 'clear', count: 8 } },
];

/**
 * 头像框（v1.4 新增外观类别）：只装饰「称号印章」，不影响字与信息。
 * id 与 src/render/avatar-frames.js 的 FRAME_TOKENS 一一对应（启动期自检）。
 */
export const FRAMES = [
  { id: 'frame.simple', name: '素心环', desc: '一圈素环，静气自持', conditionText: '默认拥有', condition: { type: 'default' } },
  { id: 'frame.cloud', name: '流云纹', desc: '云纹回环，行棋如云卷云舒', conditionText: '通关 2 阶', condition: { type: 'clear', count: 2 } },
  { id: 'frame.bamboo', name: '竹节环', desc: '竹节四立，节节向上', conditionText: '累计胜 8 局', condition: { type: 'wins', count: 8 } },
  { id: 'frame.gold', name: '鎏金蟠龙', desc: '蟠龙鎏金，落座生威', conditionText: '通关 6 阶', condition: { type: 'clear', count: 6 } },
  { id: 'frame.star', name: '星穹环', desc: '星子环列，静夜棋心', conditionText: '达成「五连胜」成就', condition: { type: 'achievement', id: 'streak5' } },
  { id: 'frame.crane', name: '仙鹤衔芝', desc: '仙鹤衔芝，国手风仪', conditionText: '通关全部 10 阶', condition: { type: 'clear', count: 10 } },
];

/** 外观类别（顺序即解锁/展示顺序；旧 board/pieces 在前，保持旧测试顺序）。 */
export const COSMETIC_TYPES = ['board', 'pieces', 'frame'];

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
 * dailyFirstWin / achievements / winsByLevel。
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

const ALL_DEFS = { board: BOARDS, pieces: PIECES, frame: FRAMES };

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

/** 返回本次新解锁的外观（棋盘/棋子），不含已拥有。 */
export function evaluateCosmetics(snapshot, owned) {
  const have = new Set(Array.isArray(owned) ? owned : []);
  const out = [];
  for (const type of COSMETIC_TYPES) {
    for (const def of ALL_DEFS[type]) {
      if (have.has(def.id)) continue;
      if (conditionMet(def.condition, snapshot)) out.push({ id: def.id, name: def.name, type, desc: def.desc });
    }
  }
  return out;
}

export default { BOARDS, PIECES, FRAMES, COSMETIC_TYPES, TITLES, ACHIEVEMENTS, titleFor, evaluateAchievements, evaluateCosmetics };
