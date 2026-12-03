# 任务：把《弈境·中国象棋》两轮迭代与玩家反馈里的「通用东西」固化进 GameForge 套件（Experience Lab Phase 2）

## 0. 你的工作区与边界
- 你在 /root/workspace/game-forge（GameForge 工具箱仓库：engine、assetkit、studio、templates、Lab OS CLI、skill、experience）。
- 只读参考另一个游戏仓库 /root/workspace/xiangqi-master（《弈境·中国象棋》，已完成 v1.2.0 发布，v1.3 待启动）。
- 不要修改游戏仓库，不要提交它的文件；本轮不是改游戏，而是从「两次真实玩家反馈 + 两轮游戏迭代」提炼可复用模式，
  按「模块化、可持续迭代、下一个新游戏可直接复用」固化到套件（代码/CLI/模板/文档/技能/测试）。
- 先按仓库约定读：AGENTS.md → HANDOFF.md → project/state.json → npm run forge:status；再读 docs/LAB_OS.md、
  docs/ROADMAP.md、experience/README.md、experience/REPORT.md、skill/game-forge/SKILL.md 与 references。
- 保持零运行时依赖、向后兼容、契约先行；不要为了通用而通用，象棋专属（棋规/术语/皮肤 id）只进示例/文档案例。

## 1. 用户两次真实反馈（产品需求来源，原文要点）
第一轮（玩 v1.1.0 一小时后）：
1) 皮肤/头像/成就做了但玩家感知不到：解锁/达成瞬间没有主动弹出。要求对局结束自动弹出、可直接一键装备立刻看到区别、
   收藏页能随时找回并记录成长。
2) AI 偏弱、梯子失真：玩家自评 5-6 阶却冲到第 7/8 阶，希望用强化学习或其他方法整体提升 AI。
3) 悔棋规则：达成「不悔棋情况下打赢」的成就（clean5「一子定乾坤」）之后，悔棋应改为直接重开；在此之前允许悔棋。
第二轮（v1.3 开工指令）：
1) 把 AI 变得很厉害（继续提升）。
2) 在玩家每次选择对手/选关时，一眼看到该棋士当前成长到什么程度，视觉上突出「AI 会成长」。
3) 强调模块化、不要堆屎山；把根本性的东西固化进通用流程，让下次开发新游戏能复用；长会话要交接包（handoff）。

## 2. 已经暴露、值得沉淀的通用问题（先复核证据再增删/排序）
A. 反馈闭环不完整：玩家反馈没有一等公民记录，散落在会话里；缺「反馈→任务卡→验收（玩家是否感知到）→retro→跨游戏经验」闭环。
   现在只有 friction（开发摩擦），没有 product/UX 反馈 schema 与命令。
B. 玩家数据闭环缺工具：游戏已有本地对局历史/难度票/导出 JSON，但套件没有通用遥测 schema、导出/分析工具
   （认真局 vs 快速局、按关卡胜率、难度票、样本量告警、隐私默认）。
C. 难度/强度校准靠手写：象棋现写了 tools/calibrate.mjs、tools/aibench.mjs（相邻阶自对弈矩阵、固定局面回归、
   WARN 口径、configVersion/TUNING 纪律），但模板里没有；也缺「新旧引擎 A/B 自对弈」与「玩家模型（新手/普通/高手）」抽象。
D. 玩家感知/仪式感没有验收标准：解锁、成就、头像/皮肤、对手成长属于产品验收，但技能/模板只检查文件/截图不回归；
   缺「解锁必须自动呈现、可一键使用、可回查、选择点可见」的验收清单与参考模式。
E. AI 人格/成长架构未抽象：评分带/每日手风/输局复盘/硬边界/可关闭/披露/选关页成长视图，是通用「会成长的对手」模式。
F. 存档迁移与视图层分层没有标准：progress v1→v2 自动迁移；「纯函数 view-model（数据→展示）」与场景渲染分离需要规范与模板。
G. 验收稳定性：性能/时限测试与其他测试并行会抖动（象棋 L10 时限用例），需要「计时类测试串行」模板/文档；
   默认皮肤像素基线/皮肤 token 缓存失效也值得沉淀。
H. 发布/LAN 模式可复用：象棋 tools/{build,deploy,lan-server}.mjs 的原子发布、/__health、CSP、ETag/no-cache、回滚未进模板。
I. 交接包缺外部证据：玩家数据路径、外部 URI 不可读（Android/data 缓存）、下一会话第一句、截图/数据文件链接应进 state/handoff。
J. 技能/文档与真实经验脱节：SKILL 质量清单缺「玩家感知/难度校准/数据回收/成长可视化」验收；references 缺反馈与 live-ops 视角。
先输出「证据→模式→改动」映射表（至少覆盖 A-F），再实现；优先把能自动化的固化成 CLI/模板/check/测试，不要只写文档。

## 3. 数据在哪里看（全部在本机）
### 3.1 工具箱本身
/root/workspace/game-forge：AGENTS.md、HANDOFF.md、README.md、docs/{LAB_OS,ROADMAP,ITERATION,SESSION_LIFECYCLE,TEAM_LEAD,ARCHITECTURE,CONTENT_GUIDE,CONTRACT}.md；
lib/lab/*（schema/tasks/retro/handoff/status/context/lab）、bin/forge.mjs、templates/game/**、skill/game-forge/**、test/lab-*.test.js、lab.config.json、experience/**。
注意：experience/records/xiangqi-master/R-20261203-02..05.json 目前未跟踪；review 后加进 lab.config.json 并 forge lab sync 提交。
### 3.2 象棋游戏仓库（只读证据）
/root/workspace/xiangqi-master：HANDOFF.md、AGENTS.md、README.md、docs/CONTRACT.md（§11/§12 是 v1.1/v1.2 增量）、
docs/TUNING.md（v1.1/v1.2 实测口径）、docs/PLAYER-DATA-2026-12-03.md（玩家数据复盘）、docs/ROADMAP-v1.1.md、
project/state.json、project/debt.json、project/tasks/*.json、project/retro/R-20261203-01..05.json、project/journal/*、
project/metrics/{health,aibench}.json。
可迁移实现参考：tools/{calibrate,aibench,snapshot,browser-verify,deploy,lan-server}.mjs；src/ai/{levels,persona,growth,index,search,eval}.js；
src/game/{progress,cosmetics,player-model}.js；src/scenes/{levels,play,collection,menu}.js；src/render/{skins,badges,theme}.js；test/{ai,app}.test.js。
截图/发布：shots/contact.png 与单图；git log（v1.1.0 8129d12、v1.2.0 1e79277/aceedf7、交接 d9455cb）；生产 v1.2.0 http://192.168.5.6:8080/。
### 3.3 玩家真实对局数据
原始导出：/sdcard/Download/xiangqi-v1.2-数据.json；备份：/sdcard/Download/DSH-Go/棋圣象棋/玩家数据-2026-12-03.json。
关键事实（可引用，详见 docs/PLAYER-DATA-2026-12-03.md）：23 局记录；认真局=每手≥3s 共 14 局（L6 1胜1负、L7 1胜、L8 1胜3负、L9 0胜6负），
快速局忽略；玩家本地棋力 1480±90、通关 1-8 阶；难度票 3 次太简单（2 次在 L8 输局）；AI 记忆 L6「闷宫」、L7/L8「双车错」各 1 次。
隐私：数据匿名；工具默认本地读写，任何上传必须显式可选且仅局域网。
### 3.4 历史会话消息（原始对话）
本机 DSH 会话 transcript 是 zstd 压缩 JSONL：
- 本次 Lead 主会话：/root/.dsh/sessions/--root-workspace-xiangqi-master--/session-fb4ccc55-7b66-4adb-8ac5-b49e7a9c74fe/session.v4.jsonl.zstd
- 可选子代理会话：ai-dev .../354c7136-910b-4db3-ae17-a3cb09bed61b/session.v4.jsonl.zstd；ui-dev .../07086a42-4b7e-4dd1-8f80-4d13c6408da3/session.v4.jsonl.zstd
解压与提取用户消息（Node 24 自带 zstd；注意同条消息会同时出现在 agent/inbox/spliced 与 user/message，按内容去重，以 user/message 为准）：
    S=/root/.dsh/sessions/--root-workspace-xiangqi-master--/session-fb4ccc55-7b66-4adb-8ac5-b49e7a9c74fe/session.v4.jsonl.zstd
    node -e "const fs=require('fs'),z=require('zlib');fs.writeFileSync('/tmp/lead-session.jsonl', z.zstdDecompressSync(fs.readFileSync(process.argv[1])))" "$S"
    node -e "const fs=require('fs');const seen=new Set();for(const line of fs.readFileSync('/tmp/lead-session.jsonl','utf8').split('\n')){if(!line)continue;let e;try{e=JSON.parse(line)}catch(_){continue}if(e.type!=='user/message')continue;const t=(e.data.content||[]).map(c=>c.text||'').join(' ').replace(/\s+/g,' ').trim();if(!t||seen.has(t))continue;seen.add(t);console.log('---\n'+t)}" | grep -v '^<system-reminder>'
若路径变化：ls -dt /root/.dsh/sessions/--root-workspace-xiangqi-master--/*/ | head，选最大的主会话；实在读不到就向用户要 4 段原始消息，不要瞎猜。

## 4. 交付什么（P0 必做且带测试；P1 尽量；P2 只写 RFC）
### P0
1) feedback 一等公民 + CLI：project/feedback/<id>.json schema（id/game/date/source/verbatim/summary/tags/severity/status/relatedTasks/evidence/resolution）；
   forge feedback add/list/show/close；task new --feedback <id> 关联；status/handoff 显示未关闭反馈；retro 可挂 feedback。
   扩展 friction/feedback tags（product/ux/balance/data 等）并更新 schema/docs/tests；把象棋两轮反馈录成 2-4 条样例（放 template 示例，不写死 CLI）。
2) 遥测/玩家数据标准：docs/TELEMETRY.md（匿名对局记录 schema：app/schemaVersion/configVersion/exportedAt + matches[level/result/reason/plies/seconds/undo/hint/difficultyVote/ts] + stats/achievements/aiMemory 可选 + 隐私红线）；
   templates/game/tools/telemetry-analyze.mjs（认真局/快速局阈值可配、按关卡胜率、难度票、样本量告警、建议观察清单；默认只读本地、不联网）。
3) 难度/校准工具模板：templates/game/tools/{calibrate.mjs,aibench.mjs}（从象棋抽象适配器接口：levels/params、搜索入口、固定局面集、
   serious 过滤、PASS/WARN 口径、--update 基线）；docs/DIFFICULTY.md + skill reference（目标胜率带、bot 玩家模型、样本量规则、新旧引擎 A/B、configVersion/TUNING 纪律、计时类测试串行）。
4) 感知与成长模式：skill/game-forge/references/player-perception.md（解锁/成就自动呈现、一键装备/使用、收藏可回查、选择点展示成长、披露/可关、公平红线、验收清单与截图场景）；
   references/opponent-growth.md（人格/评分带/每日手风/受限成长/硬边界/可关闭/披露 + 纯函数 view-model 与场景渲染分离 + 「成长必须在选择点可见」UI 规范）；
   更新 SKILL.md §12 质量清单与 iterate.md 验收步骤。
### P1
5) SaveStore 版本化迁移 API + 测试/文档（engine/core/save.js 增 getVersioned 之类，向后兼容不破坏 get/set；覆盖 v1→v2）。
6) 发布/LAN 模板：把象棋 tools/{build,deploy,lan-server}.mjs 泛化进 templates/game/tools（零依赖、原子符号链接、/__health、CSP、ETag/no-cache、回滚），docs/deploy 更新。
7) 快照/验收扩展：snapshot 场景清单加入「解锁/收获/选择/成长」类场景；文档要求 360×640 + CJK + 同 seed。
8) handoff/state 外部证据：state 可选 evidence[]（路径/说明/可读性）、nextSessionPrompt；handoff 渲染；解决外部 URI 不可读与数据路径丢失。
9) 分层规范：docs/ARCHITECTURE.md 增「纯 view-model / 场景渲染 / 数据模块」三层与依赖方向 + 100 行内示例；skill 引用。
10) 测试稳定性：perf/timeout 测试串行规范（文档 + 模板 package 示例，不全局拖慢普通测试）。
### P2（写 RFC 不强行实现）
semver/upgrade codemod、content packs、golden fixtures、visual regression、reward queue 引擎原语、证书/分享图片生成、分析 dashboard。
只有跨 2 个游戏/多轮反馈都复现的模式才升级为模板/API；否则先 RFC 或文档。

## 5. 方法要求
- 先读再改，用 grep/rg 定位，不要通读仓库；先写 1 页「证据→模式→交付物→测试」映射，再拆成可独立提交的小步（每步可运行）。
- 复用现有 Lab OS：优先扩展 schema/tasks/retro/handoff/status/lab，不另起框架；CLI 风格一致；JSON 向后兼容（新字段可选）。
- 每个新工具零依赖、Node 20+、默认无网络、中文错误信息、--help；文档 + skill/game-forge + templates/game 三处同步；
  bash scripts/install-skill.sh（或 --link）后自检。
- 不修改 xiangqi-master 与 stardust-survivors 的任何文件；不提交 game 仓库；不手工编辑 experience/records 与 REPORT（用 lab sync 生成）。

## 6. 验收（自跑并贴数字）
- npm test 全绿（新增 lab-feedback、telemetry/calibrate 模板、save migrate 等测试；旧测试不回归）；npm run check；npm run forge:check。
- forge feedback add/list/close、forge task new --feedback、forge retro、forge handoff --check 端到端跑通（用临时夹具/临时目录，不污染真实游戏仓库）。
- templates/game 复制到 /tmp 新目录后新增工具 --help 可用、forge status/handoff 正常。
- lab.config.json 加入 xiangqi-master，forge lab sync，提交 experience/records/xiangqi-master/*.json 并更新 REPORT.md，体现两轮反馈模式。
- 文档同步 LAB_OS/schema/CLI、SESSION_LIFECYCLE、TEAM_LEAD、ITERATION、CONTENT_GUIDE、ROADMAP 版本记录、HANDOFF；skill 安装后新 Agent 只读 SKILL 能理解新流程。
- semver bump（0.2.x 或 0.3.0 按改动大小），package.json + ROADMAP 版本历史登记；HANDOFF 走 retro/handoff 流程。

## 7. 最终报告格式
1) 证据映射表（反馈/复盘条目 → 通用模式 → 文件 → 测试）；2) 已实现 P0/P1 清单 + P2/RFC 与原因；
3) 验证命令与数字（test/check/forge/lab sync/handoff/新命令输出）；4) 兼容性说明（旧游戏/旧 JSON/技能安装）；
5) 下次新游戏如何使用这些流程/命令、如何继续从反馈迭代；6) 变更文件清单与小步 commit。