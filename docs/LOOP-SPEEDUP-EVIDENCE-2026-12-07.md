# L2 迭代环路迁移证据（RFC-20261205-02 · 2026-12-07）

> 仓库：xiangqi-master 1.9.1 · 分支 feat/loop-speedup-20261207 · 环境：Windows 10/11 + Node v24.9.0（桌面），非手机 proot。
> 目标：同一 suite 只跑一次、verify 只校验证据、快照增量、联系表按需、回接上下文 ≤8k token。

## 1. 改动清单（tools/）

| 文件 | 作用 |
| --- | --- |
| tools/lib/evidence.mjs | 证据指纹：renderInputs（src/public/工具/package.json/套件版本）与 testInputs（test/*.test.js + src + package.json） |
| tools/lib/evidence-check.mjs | 纯函数校验器：validateTestEvidence / validateSnapshotEvidence（verify 与单测共用） |
| tools/snapshot.mjs | 构建指纹缓存（输入未变 0 渲染）、每场景 sha256 写 meta、--force 全量、--contact 按需、--json 摘要 |
| tools/test-evidence.mjs | npm run test:report：全量测试 1 次 → shots/test-report.tap + .json（TAP 摘要 + 输入指纹 + git） |
| tools/verify.mjs | 不再跑 npm test/snapshot；只校验测试 TAP 摘要与快照 meta+sha256；ESM 动态 import 改 pathToFileURL；缺 dist 时 LAN 检查快速失败 |
| package.json | 新增 test:report 脚本 |
| test/loop-speedup.test.js | 4 例：指纹稳定性、测试证据校验、快照证据校验、快照缓存/--force/产物缺失失效/联系表按需与复用 |

## 2. 迁移前后数字（同机、串行、空闲）

| 组件 | 迁移前 | 迁移后 | 说明 |
| --- | --- | --- | --- |
| 全量测试 | npm test 8.9s（另一次 verify 内重跑 8.9s） | test:report 9.3s（只跑 1 次） | 218 tests / 218 pass；verify 不再重跑 |
| 快照 all dpr2 | 25.8s（每次生成 35MB contact.png） | 冷 16.6s · 热 0.39s（0 渲染） | 联系表默认不生成；--contact 才付 |
| verify | 45.7s（重跑 test 8.9 + snapshot dpr1 8.3 + 缺 dist 时端口重试 25） | 1.2s（只校验证据） | 证据缺失/过期会红并给修复命令 |
| 全量验收（冷） | ~53s（test + 25.8 快照 + verify 内重复） | 29.0s（含 bench 0.45/aibench 1.26） | 约 -45% |
| 全量验收（热） | 同冷（无缓存） | 11.0s（test 9.4 + 快照 0.39 + verify 1.2） | 约 -79% |

注：快照 dpr1 冷跑单独为 8.3s（迁移前 verify 的重复成本之一）；bench 2.04ms/帧、aibench 32 局面 PASS/1.26s。

## 2.1 追加修复：Windows 下 fs.cpSync 原生崩溃（dist 不完整）

- 现象：`node tools/build.mjs` 在 Windows + Node v24.9 下以 **-1073740791 (0xC0000409 STATUS_STACK_BUFFER_OVERRUN)** 退出，dist 只复制了 index.html/styles.css 两个文件；stardust-survivors 的 `node --test test/build-output.test.js` 也因此整文件失败。
- 判据（最小复现）：源或目标路径含非 ASCII（`Desktop/游戏/...`）时 cpSync(recursive) 崩；纯 ASCII 临时树（60 文件）稳定；单文件 cpSync 稳定；`cpSync('.', ...)` 偶发能过，不能当安全依据。
- 修复：新增 `tools/lib/copy.mjs`（readdir + copyFileSync 显式遍历），`tools/build.mjs` 与 `tools/build-apk.mjs` 全部替换 cpSync；单元测试 `跨平台复制：copyTree` 覆盖中文路径。
- 验证：修复后 build 70 文件、exit 0；dist 完整后 verify 的 LAN 检查通过；game-forge 模板 `templates/game/tools/build.mjs` 仍用 cpSync（L1 需同样修复，否则 Windows 用户构建必崩）。

## 3. 两轮复测（按 docs/EFFICIENCY-PROFILE-2026-12-05.md §5/§6 口径）

| 轮次 | test:report | snapshot all dpr2 | verify | 合计 |
| --- | --- | --- | --- | --- |
| 第 1 轮（冷） | 9.44s（217/217） | 16.59s（69 渲染，无 contact） | 1.22s（97 检查全绿） | 27.25s |
| 第 2 轮（热） | 9.44s（217/217） | 0.39s（缓存命中，0 渲染） | 1.21s（97 检查全绿） | 11.04s |

两轮均未重复执行同一 suite；第 2 轮快照直接复用第 1 轮 sha256（输入指纹一致）。

追加 copyTree 回归用例后复测：test 218/218（9.33s）、快照冷 17.9s、verify 1.45s（dist 完整后 LAN 真跑）。

完成确定性修复（resetScenarioState + 冻结 Date.now）后复测：test 218/218、快照冷 18.6s/热 0.39s（0 渲染）、verify 1.22s；外部 snapshot-check 71 命令 cold 84.8s → warm 0.31s（0 命令），0 failures。

## 4. 失败路径（证明不是假绿）

- 缓存：删除任一场景 PNG → 下次 snapshot 回退全量（单测覆盖）；--force 强制全量。
- 测试证据：改 src/测试/package.json → verify 报「测试证据绑定当前输入」失败并提示重跑 test:report（单测覆盖）。
- 快照证据：改渲染输入 → verify 报「快照证据绑定当前输入」失败；改 PNG → 报 sha256 不一致；缺 meta/少场景/dpr≠2 → 各自失败（单测覆盖）。
- contact 与场景集合绑定：用上一轮 all 的 contact 冒充单场景会被 contactHash 识别并重生成（实现内 contactHash 校验）。

## 4.1 外部确定性门禁：game-forge snapshot-check 在真实 69 场景上的 cold/warm 与 9 个单跑≠all 的收敛

- 命令：`node ../game-forge/templates/game/tools/snapshot-check.mjs --config xq-snapshots.json --json`（all×2 + 69 场景单跑 = 71 命令）。
- **cold 84.8s → warm 0.31s（cached:true / 0 命令）**；缓存指纹含 src/public/tools/package.json，变更即全量。
- 过程与修复（每一轮都由外部工具指出，不靠自证）：
  1. 首次：4 个 collection-* 场景单跑≠all——「离开页签标记已读」把上一场景红点带进截图；修复：collection 场景 setup 前强制 `game.setScene('menu')`。
  2. 第二次：9 个场景（result-timeout/points/clear、review-*、collection-next-cosmetic、collection-native）——settings（时间档/动效）、收藏分类、时间线时间戳跨场景泄漏；修复：snapshot.mjs 每个场景统一 `resetScenarioState`（progress/guide/timeControl/motion/collectionTab/collectionCategory/场景入口）。
  3. 第三次：2 个——收藏分类改为 null 清空；collection-native 的时间线顺序受 Date.now 毫秒碰撞影响；修复：冻结 `Date.now` 到固定时刻（与 app.today 一致）。
  4. 第四次：**0 failures**，全 69 场景 all×2 稳定且单跑=all；缓存落盘，第二次 0 渲染。
- 结论：项目原先声称的「单场景=all 逐字节一致」只覆盖了部分场景；外部门禁把缺口从 4 收到 9 再收到 0，说明「确定性」必须由可重放的第三方检查证明。

## 5. 跨平台修复（本轮在 Windows 暴露，Linux 不触发）

- verify.mjs 的 13 处 `import(join(ROOT, ...))` 在 Windows 报 `Only URLs with a scheme in: file, data, and node`；统一走 `pathToFileURL()`。
- 新 clone 没有 dist/，lan-server 启动即退；迁移前 verify 仍重试 5 个端口 ×5s。现在缺 dist 直接快速失败并提示 `npm run build`。
- Node 24.9 无内置 json test reporter（`--test-reporter=json` 会去找名为 json 的包）；证据改用 TAP + 摘要解析。
- `node --test` 默认发现会扫进 tools/android/test/desktop-http/run.mjs（缺 APK 构建产物必红）；证据生产者显式列 test/*.test.js。

## 6. 回接上下文

- 迁移前：HANDOFF 4,055 tok + AGENTS 21.8KB + state 24.1KB = 17,645 tok（基线口径）。
- 迁移后：handoff 2,987 + agents 3,010 + state 1,863 = 7,860 tok（`metaf metrics --readonly` 实测，status=ok）。
- 做法：state.metrics 10KB 迁 project/metrics/state-metrics-archive-2026-12-07.json；32 个 done 目标与 AGENTS 版本历史迁 docs/HISTORY.md；AGENTS 只留约束/验收/运行红线；handoff journalTail 2→1、nextActions 6→5。

## 7. 回退

- 代码：本分支单 commit 可整体 revert；旧 verify.mjs 行为是「跑 test+snapshot」，可临时改回 npm 脚本（不推荐）。
- 证据：删除 shots/.snapshot-cache.json 或 --force 即回归全量渲染；不会产生假绿。

## 8. 未做/限制

- 真浏览器 E2E（browser-verify）本轮未重跑：需要 playwright chromium；本轮改动不涉及 UI，发布前需按 full gate 补跑。
- APK 构建依赖 Android 工具链，桌面无 arm64/jdk 环境，未重跑；源码改动不影响 APK 路径（snapshot/verify 属开发工具）。
- 手机 proot 与桌面绝对值不可直接比较；上表只比较同机迁移前后。
