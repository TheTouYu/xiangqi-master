# AI 调参记录（TUNING）

> 规则：src/ai/levels.js 是唯一调参源；改动必须提 configVersion，并记录改前/改后指标与样本量。
> 门禁：npm run calibrate（目标胜率带）+ npm run aibench（深度/杀法基线）+ npm test 全绿，才允许发布。

| 日期 | configVersion | 等级 | 参数变更 | 原因/反馈样本 | 改前 → 改后胜率 | 发布版本 |
| --- | --- | --- | --- | --- | --- | --- |
| 2026-12-03 | v1.0 | — | 初始 10 级（固定参数） | 首发 | — | v1.0.0 |
| 2026-12-03 | v2 | 全 10 阶 | 只加身份/评分带/人格/成长字段，**基线 depth/timeMs/blunder/noise 数值未改动** | v1.1 人格化 + 受限成长（ADR-0002） | 默认（无 persona）与 v1.0 一致，不涉及胜率调整 | v1.1.0（待发布） |

（第二轮起每次调整在此追加一行；样本 <30 的等级只记录不改参。）

### v1.1 人格与成长参数（configVersion=2）

- **评分带硬边界**：每阶 `band:[lo,hi]` 且 `band[i].hi < band[i+1].lo`（10 阶约 1250→2500）。
  每日手风（时间 ×0.85~1.15、失误 ×0.7~1.3、噪声 ×0.75~1.25）与复盘成长（ratingOffset ≤ learn.cap）
  叠加后必须先夹进本阶评分带，且严格低于下一阶 band 下界；`persona.strengthIndex` 在 test/ai.test.js 做单调门禁。
- **成长只做三件事**：开局换谱（avoidBook）、坏着记忆（badMoves，按 positionKey 排除）、杀法防守（motifKey 增加少量思考时间）。
  每局最多学 1 条，L1-L3 不学习，L4 起 `learn={rate,cap,decayGames,maxLines}`，`decayGames` 局未触发则衰减。
- **不做**：对局内动态放水/加难、隐藏 AI 能力、联网学习；设置内可关闭「AI 复盘成长」，关闭后行为固定可复现。
- 默认行为（不传 persona）与 v1.0 完全一致；因此无需重新跑胜率校准，但下一轮有真实反馈数据后按 §A2 目标带再调参。
