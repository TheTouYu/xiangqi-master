# HANDOFF · xiangqi-master · v1.3.0 已上线 8080（AI 再强化 configVersion=4 + 棋士成长可视化 + LAN 匿名数据通道；release v-2026-12-03T09-41-53-608，可回滚 v1.2.0）

## 0. 新会话开场白

读 HANDOFF.md 和 AGENTS.md，运行 npm run forge:status；从 §2「目标与下一步」继续。
团队模式、模块化、快速迭代、技能套件迭代、上下文纪律约束见 AGENTS.md；本文件由 node bin/forge.mjs handoff 生成，不要手改。

## 1. 状态一句话

xiangqi-master v1.3.0（game）· v1.3.0 已上线 8080（AI 再强化 configVersion=4 + 棋士成长可视化 + LAN 匿名数据通道；release v-2026-12-03T09-41-53-608，可回滚 v1.2.0）
- 目标：active 1 个 · 开放 P0/P1 债务 1 个 · 健康数据 ok
- 交接：branch master · head 6d5e9e6 · 工作区 有未提交改动

## 2. 目标与下一步

1. 【已完成】G1 中国象棋规则引擎（perft 对拍）（P1）
2. 【已完成】G2 10 级 AI（Worker 非阻塞）（P2）
3. 【已完成】G3 生产级 UI + 解锁 + 局域网部署（P3）
4. 【已完成】G4 双通道验收 + 原子发布工具链（P4）
5. 【已完成】G5 P1 数据闭环：本地记录/难度票/导出 + LAN POST /api/feedback + tuning-report 均已交付（v1.3）（P5）
6. 【已完成】G6 P1.5 AI 人格化与受限成长（评分带/手风/复盘学习）（P6）
7. 【已完成】G7 P2 公平收藏（progress v2/称号/皮肤/成就/棋缘页/棋士录）（P7）
8. 【已完成】G8 v1.2 收获感知 + 悔棋之约 + AI 首轮强化（v1.2.0 已发布）（P8）

### 下一步

1. 线上观察 v1.3.0：8080 已生效（/__health + build.json 1.3.0 + 浏览器 E2E 零错误）；玩家刷新后进入新版本，旧页面不受影响；有异常按 dist 回滚到 v1.2.0
2. 引导玩家在局域网版认真打 L6-L9（每手≥3s）并点棋缘「上传对局数据」；npm run tuning-report 汇总 data/feedback.jsonl（认真局分阶/难度票/AI 复盘），目标 ≥20 局认真局
3. 拿到足够新数据后做 L6-L10 数据驱动校准：一次只动一档，记录 docs/TUNING.md；L8 新旧对拍扩到每阶 ≥20 局再下结论
4. 观察成长可视化与「换低一阶建议」对 L8/L9 挫败的缓解：tooHard 占比、重开/降阶行为、玩家对话反馈；必要时只调文案不改棋局
5. 线上问题窗口：proot 热限速对 L10 长局体感/耗电、存档 v2 迁移、LAN 数据通道去重与匿名复核
6. 下一轮候选（待用户定）：对局中断恢复/切后台保局、PWA 离线、成长可视化二期（成长时间线/棋士关系）

## 3. 最近迭代

### 2026-12-03 · retro R-20261203-06
- 摘要：v1.3 交付：AI 再强化（configVersion=4，playoff 30 局 65.0% PASS）+ 棋士成长可视化（契约 §13：纯函数 view-model/选关页行内成长态/详情面板/顶部成长总览/换低一阶建议）+ LAN 匿名数据通道（POST /api/feedback + tuning-report + 固定导出名 xiangqi-数据.json）；终验 npm test 94/94、snapshot 18 场景、calibrate 58.9s PASS、aibench PASS、L10 2900ms/depth 7；v1.3.0 已 deploy --dry-run 构建，待用户确认发布
- 提交：5 个（aceedf7..HEAD）
- 完成：docs(v1.3): 状态/健康/任务/约束同步 v1.3.0（AI 65% playoff + 成长可视化 + 数据通道）；feat(v1.3): 棋士成长可视化 + 局域网匿名对局数据通道；feat(ai): v1.3 再强化 — 评估热路径 + 短时限根全窗 + L6-L10 重调（configVersion=4）；docs: GameForge 通用化迭代提示词（供 game-forge/技能套件仓库执行）；docs(v1.3): 玩家真实对局数据复盘 + 下一轮方向（AI 再强化 + 棋士成长可视化）
- 摩擦：[tooling/med] 玩家 file:// 缓存 URI 不可读 → 已补固定导出名 + LAN POST /api/feedback + tuning-report（本轮闭环）；[perf/med] 手机 proot 连续自对弈热限速（nps 365k→60-130k），calibrate 60s 时限误伤 → 放宽 120s、L10 depth 下限 5、aibench 兜底；终验必须串行；[tooling/med] 并行会话共享手机 CPU/工作目录（bench 5.75-7.3ms vs 空闲 2.96ms；git 作者混入另一会话 lead 提交）→ 验收数字需标注环境负载；[content/med] 玩家认真局仅 14 局，L8 新旧对拍 4 组合并仅约 50%（小样本噪声）→ 下轮扩到每阶≥20 局；[team/med] app.js/test/app.test.js 同时承载成长视图与数据通道，提交无法严格按功能拆分 → 契约阶段应尽量分文件
- 决策：ADR-0001、ADR-0002
- 下一步：经用户确认后发布 v1.3.0：npm run deploy，再用 browser-verify --url 8080 复核；让玩家用 v1.3.0 认真玩 L6-L9（每手≥3s），用棋缘「上传对局数据」或固定导出名 xiangqi-数据.json，npm run tuning-report 汇总；拿到 ≥20 局新认真局后再做 L6-L10 校准（一次一档；L8 对拍扩到每阶≥20 局再下结论），记录 docs/TUNING.md；观察成长可视化是否缓解 L8/L9 挫败：tooHard 占比、换低一阶建议使用率、复盘反馈感知；核对 LAN 数据通道数据质量（data/feedback.jsonl 去重/匿名），必要时给上传加最近上传时间提示；下一轮候选（待用户定）：对局中断恢复/切后台保局、PWA 离线、真机耗电与 L10 长局体验、成长可视化二期

### 2026-12-03 · v1.0 首轮交付（中国象棋 + 10 级 AI + 解锁进度）
- 规则引擎 src/rules/index.js：FEN、伪合法/合法着法、make/unmake、将军/照面/将死/困毙、重复局面/长将/60 回合、中文记谱、isSquareAttacked。
- 10 级 AI src/ai/*：PVS 迭代加深 + 置换表 + 静止搜索 + 空着裁剪 + LMR + 杀手/历史 + 开局库 + Worker；L10 本机 2.9s 内 depth 7（初始）/9（中局）。
- 应用：菜单、选关（10 阶、锁/已通关/胜场）、对局（点选落子/动画/将军/计时/棋谱/吃子/悔棋/提示/认输/退出确认）、结算（败/和/胜、解锁下一阶、棋圣加冕）、进度/设置持久化、WebAudio 合成音效、PWA manifest + 图标。
- 工具链：dev server（5175）、无头截图套件、verify 自检、simulate 自对弈、bench、build 独立 dist、Playwright 浏览器端到端。
- npm test：53/53（rules 30 · ai 12 · app 11）
- perft 44/1920/79666；规则↔AI 快路径 50 局面 diff=0
- 无头截图 8 场景 + contact.png；软件 canvas dpr2 平均 ~7.8ms/帧

## 4. 风险与技术债

- P1 D-001：真实玩家对局数据尚未产生第一批线上上传（通道已交付：LAN POST /api/feedback + tuning-report + 固定导出名）（ai/data，lead，计划 v1.4）
- 风险：v1.3 让 L6-L10 更强而玩家正卡 L8/L9：已用「换低一阶建议 + 棋士复盘解释」缓解，仍需真实反馈验证；若 L8/L9 挫败明显，优先调文案/推荐而非偷偷调弱
- 风险：playoff 每阶仅 6 局：L8 单次可能 <50%（追加 12 局后约 50%），勿据小样本单独调 L7/L8；下轮扩样本
- 风险：L10 playoff 全胜部分来自「短时限根全窗」修复（仅 ≤400ms 工具/快棋路径），真实对局 L9/L10 搜索路径不变；对外口径「同时间更强 + 快棋更稳」

## 5. 关键决策

- ADR-0001 ADR-0001 · 四域并行 + 契约先行 + 双通道验收
- ADR-0002 ADR-0002 · 第二轮方向：AI 数据校准 + 人格化受限成长 + 公平收藏

## 6. 验证与健康

- 检查：aiBench ok · npm run aibench PASS 32 局面 2738ms · move 变化 0/32；aiCalibrate ok · npm run calibrate PASS 58.9s/120s（无 FAIL；L9→L10 3:2 未反转；4 对 WARN 小样本）；aiPlayoff ok · npm run playoff PASS 30 局：新 16 / 旧 7 / 和 7 → 得分率 65.0%；bench ok · 无头软件 canvas dpr2；并发会话负载下测（v1.2 空闲 2.96ms），<12ms 门禁内，空闲可复测；browser ok · dev(5175)+生产(8080) v1.3.0 E2E：成长面板/锁阶/换低一阶建议/上传成功 count=1/Worker=true/导出 xiangqi-数据.json · 零 console 错误；build ok · v1.3.0 已发布 8080：.releases/v-2026-12-03T09-41-53-608 原子切换；回滚 v1.2.0（v-2026-12-03T08-14-13-605）；lanFeedback ok · 线上启用：POST /api/feedback 写 data/feedback.jsonl；浏览器 E2E 上传 ok count=1（测试数据已清理），feedbackCount=0；verify 自检通过；release ok · 2026-12-03 发布 v1.3.0：npm run deploy 原子切换 + 8080 server 重启加载数据通道 + 生产浏览器 E2E 复验；snapshot ok · 18 场景 + contact.png（新增 levels-growth 棋士成长详情；levels 含成长态）；test ok · 94/94（rules 30 · ai 24+1 · app 31 · growth-view 9；含 L10 硬时限/configVersion=4/成长视图硬边界）；verify ok · 文件/导出面/成长视图/测试/截图/LAN 数据通道 全绿（npm run verify PASS）
- 快照：18 个 · shots/contact.png
- 健康数据 gitHead：6d5e9e6（与当前 HEAD 一致）

## 7. 仓库地图

- docs/CONTRACT.md — 冻结接口契约（v1.2 增量在 §11/§12）
- docs/ROADMAP-v1.1.md — 第二轮路线图：数据校准 + 人格化成长 + 公平收藏
- src/rules/index.js — 规则引擎（perft 对拍；冻结）
- src/ai/levels.js — 十阶唯一调参源：身份/评分带/learn + configVersion=3
- src/ai/persona.js — 今日手风/硬评分带/人格 profile
- src/ai/growth.js — 受限成长：杀型/复盘/坏着/换谱/衰减
- src/scenes/play.js — 对局：棋士 HUD/落印结算/本局收获弹层/一键装备/悔棋之约
- src/game/progress.js — 存档 v2：进度/历史/成就/收藏/棋力/AI记忆/未读/导出
- src/scenes/collection.js — 棋缘：档案/收藏/棋士录/荣誉 + 成长时间线 + 未读
- src/render/skins.js — 棋盘/棋子皮肤 token（缓存按 id 失效）
- tools/calibrate.mjs — 相邻阶自对弈门禁（快速限时/节点预算）
- tools/aibench.mjs — 固定局面回归基线（aibench.json）

## 8. 协作约束摘要

- 团队模式：一个会话 = Lead + 按需创建的队友；Lead 负责契约/集成/验收/发布，执行按任务卡交给队友。
- 写域隔离：rules 冻结非必要不改；AI（src/ai）与 UI（src/render + 指定 scenes）各一队友；其余 Lead。跨域先发消息。
- 契约先行：docs/CONTRACT.md 冻结接口；破坏性变更先改契约再改代码，并通知 Lead。
- 快速迭代：每个提交可运行；先无头截图/真浏览器 E2E 验收再提交；小步 commit。
- 上下文纪律：下次要用的信息进 project/ 或测试；队友只拿 task pack，不给整个仓库。
- 公平红线：外观/称号/成就不得影响棋局与信息量；不做对局内动态放水/加难。
- 生产红线：8080 只读 dist；发布只用 npm run deploy 并经用户确认；开发服务器 5175 不对外。

## 9. 交接元数据

- git：branch master · head 6d5e9e6 · dirty true
- versions：xiangqi-master 1.3.0 · node 24
- toolkit：game-forge 0.3.1
- generatedAt：2026-12-03T17:44:21+08:00
- stats：lines 103 · tokenEstimate 3283

