// src/ai/levels.js — 10 级棋力配置（第一轮默认只解锁 1..3，解锁逻辑在 game/progress）。
// 强度严格递增：depth / timeMs 升高，blunder（低级失误率）与 noise（选点噪声）降低。
//
// v1.1（configVersion=2）：每阶从「难度滑块」升级为「有身份的棋士」。
//   - master/style/styleLabel/motto/repertoire：道号、棋风、棋训、开局偏好（UI 展示）。
//   - rating/band：[lo,hi] 是硬评分带；band[i].hi < band[i+1].lo，相邻阶永不重叠。
//   - learn：L1-L3 为 null（新手期不施压）；L4 起 {rate,cap,decayGames,maxLines} 才允许复盘成长。
//   - disclosure：面向玩家的公平披露（玩法说明 / 选关页）。
//
// v1.2（configVersion=3）：真人试玩卡在 L8、自评实际 L5-L6 ⇒ 全梯子整体上移：
//   - 引擎增强（eval 新增开放线车/将帅受攻压力、LMR 更积极）同时间预算下更强；
//   - L1 基本不动；L2-L3 适度增强；L4-L7 明显增强（depth +1、blunder/noise -40%~-56%、time +20%~35%）；
//   - L8-L10 随引擎整体变强（depth +1；L10 depth 11 且保持 2900ms 上限，单步 < 3.5s 测试不变）；
//   - rating/band 整体上移，与 src/game/player-model.js 的 OPPONENT_RATINGS 一一同步（测试有断言）。
//
// v1.3（configVersion=4）：玩家真实认真局数据（L8 1W3L、L9 0W6L，中段 L4-L7 偏弱）⇒ 继续变强：
//   - 引擎 v1.3（eval 热路径重写 + 将帅线威胁、search LMR 表/razoring/futility）同时间更强；
//   - L1-L3 参数完全不动（新手友好，强度不提高）；L4-L5 微调减失误；L6-L10 重点减 blunder/noise、
//     L6/L7 思考时间略增、L8-L10 深度上限 +2；L10 保持 2900ms 上限（单步 < 3.5s 门禁不变）；
//   - rating/band 按实际强度上移（L4 1690→1700 … L8 2200→2250 … L10 2430→2455，上限仍 2500），
//     仍满足 band[i].hi < band[i+1].lo；人格/master/style/learn 字段不变。
// 改任何数值必须 bump LEVELS_CONFIG_VERSION 并记录 docs/TUNING.md。
export const LEVELS_CONFIG_VERSION = 4;

export const LEVELS = [
  {
    id: 1, name: '新手', subtitle: '刚学会走子，常送大子',
    depth: 1, timeMs: 40, blunder: 0.35, noise: 180,
    master: '石小童', style: 'chaotic', styleLabel: '狂放',
    motto: '初生牛犊，敢打敢冲。',
    rating: 1285, band: [1250, 1320],
    repertoire: ['当头炮', '仙人指路'],
    learn: null,
    disclosure: '新手期棋士只凭直觉落子，不会复盘你的棋路。',
  },
  {
    id: 2, name: '入门', subtitle: '懂基本杀法，仍会漏着',
    depth: 2, timeMs: 90, blunder: 0.20, noise: 90,
    master: '花面郎', style: 'tricky', styleLabel: '诡谲',
    motto: '虚虚实实，诱敌深入。',
    rating: 1420, band: [1385, 1455],
    repertoire: ['仙人指路', '飞相局', '起马局'],
    learn: null,
    disclosure: '新手期棋士偶有诡手，但不留记忆。',
  },
  {
    id: 3, name: '业余', subtitle: '常规套路熟练，偶有失误',
    depth: 3, timeMs: 180, blunder: 0.13, noise: 60,
    master: '铁枪李', style: 'aggressive', styleLabel: '刚猛',
    motto: '一鼓作气，直取中宫。',
    rating: 1550, band: [1515, 1585],
    repertoire: ['当头炮', '顺炮', '列炮'],
    learn: null,
    disclosure: '新手期棋士枪法刚猛，但不施压。',
  },
  {
    id: 4, name: '三级棋士', subtitle: '算度四五步，攻守有度',
    depth: 5, timeMs: 350, blunder: 0.055, noise: 24,
    master: '回马刀', style: 'counter', styleLabel: '反击',
    motto: '守中带攻，后发制人。',
    rating: 1700, band: [1660, 1730],
    repertoire: ['屏风马', '反宫马', '单提马'],
    learn: { rate: 0.30, cap: 30, decayGames: 12, maxLines: 6 },
    disclosure: '该棋士会复盘你的赢法，但不会越过本阶评分带。',
  },
  {
    id: 5, name: '二级棋士', subtitle: '中局缠斗不落下风',
    depth: 6, timeMs: 550, blunder: 0.034, noise: 12,
    master: '青山客', style: 'solid', styleLabel: '沉稳',
    motto: '稳扎稳打，步步为营。',
    rating: 1845, band: [1805, 1875],
    repertoire: ['中炮对屏风马', '顺炮直车', '飞相局'],
    learn: { rate: 0.30, cap: 36, decayGames: 12, maxLines: 6 },
    disclosure: '该棋士会复盘并有限成长，始终留在本阶评分带内。',
  },
  {
    id: 6, name: '一级棋士', subtitle: '擅长得子与兑子转换',
    depth: 7, timeMs: 850, blunder: 0.018, noise: 5,
    master: '铁门神', style: 'aggressive', styleLabel: '刚猛',
    motto: '铁门一锁，寸步不让。',
    rating: 1985, band: [1945, 2015],
    repertoire: ['中炮对反宫马', '五七炮', '双炮过河'],
    learn: { rate: 0.32, cap: 42, decayGames: 12, maxLines: 7 },
    disclosure: '该棋士会强化同型杀法防守，但不会越过本阶评分带。',
  },
  {
    id: 7, name: '棋协大师', subtitle: '六步深算，少给机会',
    depth: 8, timeMs: 1300, blunder: 0.006, noise: 2,
    master: '玄机子', style: 'tricky', styleLabel: '诡谲',
    motto: '算路藏机，落子有玄。',
    rating: 2120, band: [2080, 2150],
    repertoire: ['屏风马弃马局', '五七炮进三兵', '中炮巡河炮'],
    learn: { rate: 0.35, cap: 48, decayGames: 12, maxLines: 8 },
    disclosure: '该棋士会换谱并记住你的赢法，绝不越过下一阶下界。',
  },
  {
    id: 8, name: '国家大师', subtitle: '攻杀精准，残局老练',
    depth: 9, timeMs: 2100, blunder: 0.003, noise: 1,
    master: '听雨居士', style: 'solid', styleLabel: '沉稳',
    motto: '雨落无声，棋走无痕。',
    rating: 2250, band: [2210, 2280],
    repertoire: ['仙人指路对卒底炮', '飞相局对左中炮', '过宫炮'],
    learn: { rate: 0.35, cap: 54, decayGames: 14, maxLines: 8 },
    disclosure: '该棋士会复盘你的杀型，成长上限封顶在本阶评分带。',
  },
  {
    id: 9, name: '特级大师', subtitle: '几乎不失误的强手',
    depth: 11, timeMs: 2700, blunder: 0.001, noise: 1,
    master: '无相手', style: 'counter', styleLabel: '反击',
    motto: '无招胜有招，无相破有相。',
    rating: 2355, band: [2320, 2390],
    repertoire: ['中炮进三兵对屏风马', '五七炮对屏风马', '仙人指路转中炮'],
    learn: { rate: 0.38, cap: 60, decayGames: 14, maxLines: 9 },
    disclosure: '该棋士近乎不失误，复盘只在本阶评分带内生效。',
  },
  {
    id: 10, name: '棋圣', subtitle: '十步杀机，算无遗策',
    depth: 12, timeMs: 2900, blunder: 0, noise: 0,
    master: '弈天君', style: 'aggressive', styleLabel: '刚猛',
    motto: '十步之内，算尽天元。',
    rating: 2455, band: [2420, 2500],
    repertoire: ['中炮对屏风马全变', '仙人指路对金钩炮', '飞相局对过宫炮'],
    learn: { rate: 0.40, cap: 60, decayGames: 16, maxLines: 10 },
    disclosure: '棋圣会复盘你的赢法，但永不超过本阶评分带上限。',
  },
];

// v1.4 军师点拨（契约 §14.1）：提示固定使用第 10 阶（棋圣）参数的棋力。
// 仅作为提示入口的引用常量，不改变 LEVELS 与 LEVELS_CONFIG_VERSION（不调参）。
export const HINT_LEVEL_ID = 10;

// v1.7-C 段位细分（契约 §19.2）：每阶拆 I/II/III 三段，段位只在本阶硬评分带内微调，不越阶。
// 段位不改动 LEVELS 的 depth/timeMs/blunder/noise/rating/band 基线，因此不 bump LEVELS_CONFIG_VERSION；
// 段位偏移与参数乘数由 persona.buildProfile / strengthIndex 消费（确定性，纯函数）。
// - SEGMENT_RATING_OFFSET：段位评级偏移（I/II/III）；最终仍由 persona.clampRating 夹进本阶 band，
//   且严格小于下一阶 band 下界（L1-L3 learn=null 也允许段位偏移，成长 cap 不限制段位部分）。
// - 参数乘数：I 段稍弱、III 段稍强（depth 不变），叠加在「今日手风」参数之后。
// - SEGMENT_TIME_MS_MAX：persona 单步思考时间硬上限。L10 基准 2900ms 在最好手风 ×1.15 与 III 段 ×1.08
//   下会到 3601ms，夹到 3400ms 后仍守住「L10 单步 < 3500ms」门禁。
export const SEGMENT_RATING_OFFSET = Object.freeze([0, 20, 40]);
export const SEGMENT_TIME_MULT = Object.freeze([0.92, 1.0, 1.08]);
export const SEGMENT_BLUNDER_MULT = Object.freeze([1.15, 1.0, 0.85]);
export const SEGMENT_NOISE_MULT = Object.freeze([1.1, 1.0, 0.9]);
export const SEGMENT_TIME_MS_MAX = 3400;

export const DEFAULT_UNLOCKED = 3;

export function getLevel(id) {
  const n = Number(id);
  for (let i = 0; i < LEVELS.length; i++) if (LEVELS[i].id === n) return LEVELS[i];
  return null;
}

export function levelById(id) {
  return getLevel(id) || LEVELS[0];
}
