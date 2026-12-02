// src/ai/levels.js — 10 级棋力配置（第一轮默认只解锁 1..3，解锁逻辑在 game/progress）。
// 强度严格递增：depth / timeMs 升高，blunder（低级失误率）与 noise（选点噪声）降低。
export const LEVELS = [
  { id: 1, name: '新手', subtitle: '刚学会走子，常送大子', depth: 1, timeMs: 40, blunder: 0.35, noise: 180 },
  { id: 2, name: '入门', subtitle: '懂基本杀法，仍会漏着', depth: 2, timeMs: 70, blunder: 0.24, noise: 120 },
  { id: 3, name: '业余', subtitle: '常规套路熟练，偶有失误', depth: 3, timeMs: 140, blunder: 0.15, noise: 75 },
  { id: 4, name: '三级棋士', subtitle: '算度四五步，攻守有度', depth: 4, timeMs: 260, blunder: 0.10, noise: 45 },
  { id: 5, name: '二级棋士', subtitle: '中局缠斗不落下风', depth: 5, timeMs: 420, blunder: 0.07, noise: 28 },
  { id: 6, name: '一级棋士', subtitle: '擅长得子与兑子转换', depth: 6, timeMs: 650, blunder: 0.045, noise: 16 },
  { id: 7, name: '棋协大师', subtitle: '六步深算，少给机会', depth: 7, timeMs: 1000, blunder: 0.025, noise: 9 },
  { id: 8, name: '国家大师', subtitle: '攻杀精准，残局老练', depth: 8, timeMs: 1800, blunder: 0.012, noise: 4 },
  { id: 9, name: '特级大师', subtitle: '几乎不失误的强手', depth: 9, timeMs: 2400, blunder: 0.004, noise: 2 },
  { id: 10, name: '棋圣', subtitle: '十步杀机，算无遗策', depth: 10, timeMs: 2900, blunder: 0, noise: 0 },
];

export const DEFAULT_UNLOCKED = 3;

export function getLevel(id) {
  const n = Number(id);
  for (let i = 0; i < LEVELS.length; i++) if (LEVELS[i].id === n) return LEVELS[i];
  return null;
}

export function levelById(id) {
  return getLevel(id) || LEVELS[0];
}
