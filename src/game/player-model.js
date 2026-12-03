// src/game/player-model.js — 本地棋力评估（Elo-lite + 不确定度 RD），只用于展示与推荐，不参与任何棋局判定。
// 红线：不联网、不上传个人身份；推荐挑战阶只是建议，解锁仍必须赢。

/** 各阶对手基准分（与 src/ai/levels.js 的 rating 同步，测试会核对；v1.3 configVersion=4 起 L4-L10 上移）。 */
export const OPPONENT_RATINGS = [1285, 1420, 1550, 1700, 1845, 1985, 2120, 2250, 2355, 2455];

/** 推荐挑战阶：棋力分达到对手基准分即建议挑战下一阶（只是建议，不影响解锁）。 */

const LABELS = [
  { min: 0, label: '初学棋童' },
  { min: 1200, label: '弈林新客' },
  { min: 1400, label: '楚河棋士' },
  { min: 1600, label: '汉界高手' },
  { min: 1800, label: '弈林名家' },
  { min: 2000, label: '国手风范' },
  { min: 2200, label: '弈林宗师' },
];

export function opponentRating(levelId) {
  const i = Math.max(1, Math.min(10, Math.floor(Number(levelId) || 1))) - 1;
  return OPPONENT_RATINGS[i];
}

export function defaultPlayer() {
  return { rating: 1200, rd: 350, games: 0, delta: 0 };
}

/** 一局之后更新棋力：score 1=胜 / 0.5=和 / 0=负。 */
export function applyResult(player, { opponentRating: opp, score } = {}) {
  const base = { ...defaultPlayer(), ...(player || {}) };
  const rd = Math.max(60, Math.min(400, Number(base.rd) || 350));
  // 前 20 局 RD 较大，K 放大到 120 → 评价快速收敛；稳定后收敛到 20~30。
  const k = Math.max(20, Math.min(120, rd * 0.35));
  const oppRating = Math.max(400, Math.min(3000, Number(opp) || 1200));
  const expected = 1 / (1 + Math.pow(10, (oppRating - base.rating) / 400));
  const delta = Math.round(k * ((Number(score) || 0) - expected));
  const rating = Math.max(400, Math.min(3000, Math.round(base.rating + delta)));
  const nextRd = Math.max(90, Math.round(rd * 0.94 - 1));
  return {
    player: { rating, rd: nextRd, games: (base.games || 0) + 1, delta: rating - base.rating },
    expected,
    delta: rating - base.rating,
  };
}

export function playerLabel(rating) {
  const r = Number(rating) || 0;
  let label = LABELS[0].label;
  for (const item of LABELS) if (r >= item.min) label = item.label;
  return label;
}

/** 推荐挑战阶：只做“建议”，不改变解锁。 */
export function recommendLevel(rating) {
  const r = Number(rating) || 0;
  let level = 1;
  for (let i = 0; i < OPPONENT_RATINGS.length; i += 1) {
    if (r >= OPPONENT_RATINGS[i]) level = Math.min(10, i + 2);
  }
  return Math.max(1, Math.min(10, level));
}

/** 近期战绩文案：传入最近对局（旧→新或新→旧均可），返回「3 胜 1 负」形式。 */
export function formText(recentKinds) {
  const list = (recentKinds || []).slice(0, 5);
  const wins = list.filter((k) => k === 'win').length;
  const losses = list.filter((k) => k === 'lose').length;
  const draws = list.length - wins - losses;
  if (!list.length) return '尚无对局';
  return wins + ' 胜 ' + losses + ' 负' + (draws ? ' ' + draws + ' 和' : '');
}

export default { OPPONENT_RATINGS, defaultPlayer, applyResult, playerLabel, recommendLevel, formText, opponentRating };
