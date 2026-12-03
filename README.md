# 弈境 · 中国象棋

> 十阶棋力挑战。从「新手」到「棋圣」，赢下当前阶位才能解锁下一阶。
> GameForge 引擎（零运行时依赖 Canvas 2D）+ 原创中国象棋规则/搜索引擎，手机竖屏即点即玩。

## 玩法

- 你是红方，点击棋子选中、再点落点落子；合法落点有提示，吃子显示红环。
- **10 个难度等级**（默认只解锁前 3 级，战胜第 N 阶解锁第 N+1 阶，进度保存在本机）：

| 阶 | 名称 | 定位 | 引擎配置 |
| --- | --- | --- | --- |
| 1 | 新手 | 刚学会走子，常送大子 | 深度 1 / 40ms / 失误率 35% |
| 2 | 入门 | 懂基本杀法，仍会漏着 | 深度 2 / 70ms / 24% |
| 3 | 业余 | 常规套路熟练，偶有失误 | 深度 3 / 140ms / 15% |
| 4 | 三级棋士 | 算度四五步，攻守有度 | 深度 4 / 260ms |
| 5 | 二级棋士 | 中局缠斗不落下风 | 深度 5 / 420ms + 开局库 |
| 6 | 一级棋士 | 擅长得子与兑子转换 | 深度 6 / 650ms + 开局库 |
| 7 | 棋协大师 | 六步深算，少给机会 | 深度 7 / 1000ms + 开局库 |
| 8 | 国家大师 | 攻杀精准，残局老练 | 深度 8 / 1800ms |
| 9 | 特级大师 | 几乎不失误的强手 | 深度 9 / 2400ms |
| 10 | 棋圣 | 十步杀机，算无遗策 | 深度 10 / 2900ms |

- 对局中可悔棋、请求提示（每局 3 次）、认输、退出；最后一手、将军、计时、吃子与中文棋谱实时显示。
- 中国象棋完整规则：马腿、象眼、炮架、九宫、兵过河、将帅照面、将死/困毙判负、三次重复局面、长将判负、60 回合自然限着。
- 音效由 WebAudio 实时合成（无音频资产），首次触摸后解锁；设置可静音并持久化。

## 运行

```bash
npm run dev            # 开发服务器 http://127.0.0.1:5175/（手机同局域网可访问）
npm test               # 规则 perft + AI + 应用冒烟测试（54 项）
npm run snapshot       # 无头截图 9 场景 → shots/contact.png
npm run verify         # 文件结构 + 导出面 + 测试 + 截图 一键自检
npm run bench          # 无头渲染性能粗测（app 层）
npm run simulate -- --red 3 --black 1   # AI 自对弈，验证强度序与对局流程
npm run build          # 生成可独立部署的 dist/（内置引擎副本）
npm run browser:verify # 真浏览器端到端（需 playwright + npx playwright install chromium）
```

依赖：Node ≥ 20，运行时零依赖、无构建步骤；开发期用 `@napi-rs/canvas`（无头截图）、`playwright`（真浏览器验收）。
引擎以 `game-forge` 仓库提供。`dist/` 是独立静态产物，可放到任意静态服务器（如 `python3 -m http.server`）。

## 局域网部署（手机当服务器，多设备对战）

```bash
npm run build        # 生成 dist/ 生产产物
npm run serve:lan    # 0.0.0.0:8080，启动时会打印所有可用的局域网地址
# 换端口：PORT=8090 npm run serve:lan
```

- 手机与平板/电脑连同一个 Wi-Fi，打开启动日志里的 **http://<手机IP>:8080/** 即可游玩。
- 服务器零依赖、只读 `dist/`，带安全路径校验、MIME、HTML no-store / 静态资源缓存、CSP、`/__health` 探活。
- 支持多台设备同时打开（各自存档保存在各设备的 localStorage）。
- 若其他设备打不开：确认同一 Wi-Fi、路由器未开启 AP 隔离；也可用手机热点让其他设备连接。
- 停止：在启动的终端 Ctrl+C；后台运行时可 `pkill -f lan-server.mjs`。


## 更新发布（不影响正在游玩的玩家）

- **日常开发完全隔离**：修改 `src/`、跑 `npm test` / `snapshot` / `bench` / `simulate` 都不会碰 `dist/`，
  已部署的 8080 继续服务冻结版本；正在对局的页面用已加载资源，不受任何影响。
- **发新版本用原子发布**：

```bash
npm run deploy              # 构建到 .releases/<版本> → 原子切换 dist 符号链接
npm run deploy -- --dry-run # 只构建+校验，不上线
npm run deploy -- --keep=3  # 保留最近 3 个版本（默认 2）
```

  - 正在对局的页面不中断，新页面/刷新才进入新版本；默认保留旧版本，可回滚：
    `ln -sfn .releases/<旧版本> .dist.tmp && mv -T .dist.tmp dist`
  - 首次从真实目录迁移为符号链接有毫秒级窗口（建议玩家少时执行一次），之后切换零窗口。
  - 发布后**无需重启** 8080 服务器（每请求按路径读取 dist）。
- **缓存策略**：HTML/JS/CSS/manifest 使用 `no-cache` + ETag 重验证（304），图片/字体长缓存；
  避免「新 index + 旧脚本」的版本错配。
- **开发服务器 5175 会实时反映源码并自动刷新**，只用于开发调试，不要发给玩家。
- 存档在玩家设备的 localStorage（key: `xiangqi:*`），版本更新不影响已有进度。

## 架构

| 路径 | 职责 |
| --- | --- |
| `src/rules/index.js` | 中国象棋规则引擎：FEN/走法/合法性/胜负/重复局面/中文记谱 |
| `src/ai/core.js` | 快路径棋盘：走法生成、make/unmake、Zobrist、增量子力/相位表 |
| `src/ai/search.js` | PVS 迭代加深 + 置换表 + 静止搜索 + 空着裁剪 + LMR + 杀手/历史启发 |
| `src/ai/eval.js` + `tables.js` | 评估：子力/相位表/机动性/将帅安全/兵型/车炮配合 |
| `src/ai/book.js` | 开局库（36 条主线 / 227 局面，L5-L7 命中） |
| `src/ai/worker.js` | module worker：浏览器后台搜索，不卡 UI（Node 下安全 import） |
| `src/scenes/` | 主菜单、选关、对局三个场景（对局含 AI 回合/计时/悔棋/提示/结算/解锁） |
| `src/render/` | 棋盘与棋子渲染：木纹棋盘缓存、棋子贴图缓存、动画与粒子 |
| `src/game/` | 进度解锁、设置、合成音效、AI 控制器（Worker/同步兜底） |
| `tools/` | dev server、无头截图、真浏览器验收、自对弈、性能、构建、自检 |

跨域契约见 `docs/CONTRACT.md`（冻结接口，四个并行工作域的唯一真相源）。

## 验收标准

- `npm test`：规则 perft(1)=44 / perft(2)=1920 / perft(3)=79666、规则与 AI 快路径 50 局面交叉验证、杀法/时限/可复现、应用触摸交互与解锁流程。
- `node tools/snapshot.mjs`：菜单/选关/开局/将军/思考/提示/中局吃子/胜/负 9 张无头截图与联系表。
- `node tools/browser-verify.mjs`：Chromium 真浏览器启动、Worker 非阻塞回着、悔棋、胜利解锁、挑战下一阶、认输。
- 性能：无头软件 canvas dpr2 平均 < 8ms/帧（缓存后）；真机 GPU 合成更稳。

## 说明

- 玩家可见文案全部中文；棋盘/棋子为 Canvas 程序化绘制，无外部图片依赖。
- AI 强度通过搜索深度/时间、失误率与开局库分级；固定 seed 可复现。
- 曾用于排查的两个关键问题记录在 `project/journal/`：兵/卒“吃法=走法”与权威 perft 对齐；module worker 禁用 top-level await（否则启动期消息丢失）。