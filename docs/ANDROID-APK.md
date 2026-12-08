# 安卓 APK（离线 WebView 壳）构建与发布

> v1.8 起**玩家正式渠道 = 安卓 APK**：游戏与资源全部在 App 本地，不依赖 8080 / 局域网 / IP，离线可玩。
> 本文覆盖：构建、签名、固定端口（存档持久化的前提）、更新发布、验证、排障、已知限制。
> 壳源码在 `tools/android/`，一键脚本 `tools/build-apk.mjs`，构建产物在 `.apk/`（不提交仓库）。

## 1. 产物与一键命令

| 项目 | 路径 / 说明 |
| --- | --- |
| **最终 APK** | `.apk/xiangqi-<version>.apk`（version 读 `package.json`；v1.9.0 = `.apk/xiangqi-1.9.0.apk`） |
| 中间产物 | `.apk/build/`（dist 副本、dex、未签名/对齐 APK；可删，`--clean` 构建后自动清） |
| 签名密钥 | `$HOME/.xiangqi-apk/release.keystore` + `signing.txt`（权限 600，**仓库外、绝不提交**） |
| 壳源码 | `tools/android/`：Manifest、Java、res、`assets/native-bridge.js`、README |
| 构建脚本 | `tools/build-apk.mjs`（零 npm 依赖） |

~~~bash
npm run apk                    # == node tools/build-apk.mjs：构建最新 dist + 出签名 APK
node tools/build-apk.mjs       # 同上（直接跑）
~~~

常用参数：

| 参数 | 作用 |
| --- | --- |
| `--skip-web-build` | 复用现有 `dist/`（只改 Java 壳时快，约 10 秒） |
| `--dist <目录>` | 指定已构建的 dist（隐含 `--skip-web-build`） |
| `--out <文件>` | 自定义 APK 输出路径 |
| `--clean` | 构建成功后清理 `.apk/build/` |
| `--keystore <文件> / --ks-pass <密码>` | 自定义签名密钥（默认 `$HOME/.xiangqi-apk`） |
| `--build-tools <目录> / --android-jar <文件>` | 指定 SDK 组件（默认自动探测） |
| `--help` | 全部选项 |

环境变量：`ANDROID_HOME` / `ANDROID_BUILD_TOOLS` / `ANDROID_JAR` / `XIANGQI_KEYSTORE` / `XIANGQI_KS_PASS` / `QEMU_X86_64` / `ANDROID_TOOLS_NO_QEMU=1`。

本机工具链（已内置，无需联网安装）：JDK 17 arm64（java/javac/keytool/jar）、Android build-tools 34
（`/root/android-sdk/android-14`：aapt2/zipalign 是 x86_64 二进制，arm64 主机上必须经
`/usr/bin/qemu-x86_64-static` 运行；d8/apksigner 是 Java 脚本直接跑）、
`android.jar`（`/root/android-sdk/platform/android-35/android.jar`）、zip/unzip。脚本会自动探测这些路径。

## 2. 架构：WebView + 本地 HTTP 服务 + 原生桥

游戏是纯静态 ES Module + ES Module Web Worker：`file://` 下 module 与 Worker 都加载不了，
所以壳内起一个**只绑定 127.0.0.1 的只读 HTTP 服务**，资源来自 APK 内 `assets/www/`（构建时把 `dist/` 整个复制进去）。
WebView 加载 `http://127.0.0.1:18765/index.html`，页面像在普通 Web 服务器上一样运行。

~~~text
dist/ ──复制──▶ assets/www/ ──APK──▶ LocalAssetServer(127.0.0.1:18765) ──▶ WebView
                                          │
public/icon-512.png ──缩放──▶ res/mipmap-*/ic_launcher.png（5 档）

WebView 页面 ──addJavascriptInterface──▶ XiangqiNative（getVersion/saveFile/shareFile/toast）
            ◀──onPageFinished 注入── assets/native-bridge.js（Blob 导出兜底）
~~~

| 组件 | 职责 |
| --- | --- |
| `MainActivity` | 全屏沉浸 + KEEP_SCREEN_ON、WebView 配置、文件选择器、双击返回退出、启动/销毁本地服务 |
| `LocalAssetServer` | 固定端口 `18765` 的只读 HTTP 服务：`/`→`index.html`、去 query/fragment、防目录穿越、MIME（.js/.mjs→text/javascript、.css、.json、.png、.svg、.webmanifest 等）、无缓存 |
| `AssetPaths` | 纯 Java 的路径规范化/MIME（不依赖 android），可在桌面 JVM 自检 |
| `NativeBridge` | `window.XiangqiNative`：存档导出到「下载」目录、系统分享、Toast、版本号 |
| `assets/native-bridge.js` | onPageFinished 注入的垫片：拦截 `<a download>` 的 blob/data 导出 → `saveFile`（v1.8 网页侧已优先走原生桥，垫片是兜底） |
| `res/values/*.xml` | app 名「弈境·中国象棋」、窗口背景、无 ActionBar 全屏主题 |

### 2.1 为什么本地服务端口必须固定（P0，存档不丢的前提）

WebView 的 **localStorage 按 origin 隔离**，origin = scheme + host + **port**。
游戏的存档/段位/收藏/设置全部存在 localStorage；如果端口每次启动都变
（例如 `new ServerSocket(0)` 随机端口），玩家重启 App 后 origin 变了就**读不到上一份存档 = 丢档**。
所以：

- 固定端口 **18765**（大于 1024，避开常见服务端口）。
- 启动时优先绑 18765；若被占用（旧进程残留/其他 App 抢占），依次尝试 18766…18770，
  日志 tag `Xiangqi` 会打 warning：**fallback 端口 = origin 变了 = 旧存档暂时不可见**（数据仍在本机，
  端口恢复后再次可见），属极端情况。
- 18765–18770 全被占用时给出明确错误 Toast，不静默白屏。
- 构建脚本内置守卫：若有人把端口改回随机（`new ServerSocket(0)`）或删掉 `PREFERRED_PORT = 18765`，构建直接失败，
  防止回归（见 `tools/build-apk.mjs` 的 `verifyFixedPortDesign()`）。

## 3. APK 元数据

| 项 | 值 |
| --- | --- |
| package | `com.xiangqi.master` |
| label | `@string/app_name` =「弈境·中国象棋」 |
| versionName | 读 `package.json` 的 `version`（构建时注入 Manifest） |
| versionCode | `major*10000 + minor*100 + patch`（1.9.0 → **10900**），必须单调递增 |
| minSdk / targetSdk | 24（Android 7.0）/ 34（Android 14） |
| 方向 | `android:screenOrientation="portrait"`（竖屏锁定） |
| 权限 | 只声明 `INTERNET` + `WRITE_EXTERNAL_STORAGE(maxSdkVersion=28)`；aapt2 会按 Android 规则隐式补一条 `READ_EXTERNAL_STORAGE(maxSdkVersion=28)`（正常现象） |
| 全屏沉浸 | 隐藏状态栏/导航栏（API≥30 用 WindowInsetsController，旧版用 systemUiVisibility）；刘海屏 shortEdges；窗口常亮 KEEP_SCREEN_ON |
| 硬件加速 | `android:hardwareAccelerated="true"` |
| 明文 HTTP | `android:usesCleartextTraffic="true"`（只访问本机 127.0.0.1） |
| 返回键 | WebView 可回退优先回退；否则 2 秒内连按两次退出，第一次 Toast「再按一次退出」 |
| 返回手势 | `android:enableOnBackInvokedCallback="false"`（保证 Android 13+ 仍走 onBackPressed 双击逻辑） |
| 配置变化 | `configChanges` 含 orientation/screenSize/uiMode 等，减少 Activity 重建（重建也不会换端口） |

WebView 配置：JavaScript、DOM storage、database 开；`mediaPlaybackRequiresUserGesture(false)`；
`setAllowFileAccess(false)`；`setAllowContentAccess(true)`（导入存档需要）；关闭缩放/滚动条/过度滚动。
硬件加速在 Manifest 开。

## 4. 原生桥 `window.XiangqiNative`（契约 §23.5）

| 方法 | 返回 | 说明 |
| --- | --- | --- |
| `getVersion()` | string | APK versionName（如 `1.8.0`） |
| `saveFile(name, content)` | `ok:<可读路径>` / `err:<原因>` | 写手机「下载」目录。API29+ 走 MediaStore（RELATIVE_PATH=`Download/DSH-Go/弈境/`，无需权限）；API24–28 有存储权限写公共下载目录，没有则降级到 App 私有 `files/exports/` |
| `shareFile(name, content)` | 同上 | 先保存再拉起系统分享（`ACTION_SEND`、`application/json`、MediaStore content URI + `FLAG_GRANT_READ_URI_PERMISSION`）；分享失败/旧系统没有 content URI 时降级为仅保存（仍返回 ok:路径） |
| `toast(msg)` | void | 主线程 Toast |

- 文件名会清洗（去路径、非法字符、限长 120；空则默认 `xiangqi-数据.json`）。
- **导入存档**：网页侧动态创建 `<input type="file" accept=".json,application/json">`，壳实现
  `WebChromeClient.onShowFileChooser`（`ACTION_GET_CONTENT`，允许 `application/json` 与 `*/*`，单文件），
  选完返回 content URI；导入成功后网页侧整页 reload。
- **数据回收**（无局域网通道）：棋缘 →「导出对局数据」→ 存档包 xiangqi-pack-v1 写到
  `Download/DSH-Go/弈境/xiangqi-对局数据.json`（或经分享发出）→ 玩家发回 → 开发者执行
  `npm run import-player-data -- <file>` 合并进 `data/feedback.jsonl`（格式与 LAN 通道同构，契约 §23.6）。

## 5. 构建流程（10 步，脚本自动跑）

1. 构建 / 复用 Web 产物：默认 `BUILD_OUT=.apk/build/web node tools/build.mjs`；`--skip-web-build` 复用 `dist/`；
2. 准备资源：复制 `tools/android/res`，从 `public/icon-512.png` 用 `@napi-rs/canvas` 缩放出
   mipmap-mdpi/hdpi/xhdpi/xxhdpi/xxxhdpi 的 `ic_launcher.png`（canvas 不可用时回退复制现有 PNG）；
3. 注入版本号生成 `.apk/build/AndroidManifest.xml`；
4. `javac --release 8`（`-classpath android.jar`）编译 Java + `jar` 打包；**同时执行固定端口守卫**；
5. `d8 --min-api 24 --release --lib android.jar` → `classes.dex`；
6. `aapt2 compile` res → `aapt2 link`（`-I android.jar --manifest ... --min-sdk-version 24 --target-sdk-version 34 -A assets`）；
7. `zip` 把 `classes.dex` 加入 APK 根 → `zipalign -p 4`；
8. 准备签名 keystore（首次自动生成）；
9. `apksigner sign` → 脚本自检：`apksigner verify` 必须 PASS、`aapt2 dump badging`
   断言 package/versionName/versionCode/minSdk/targetSdk/label/launchable-activity、
   `unzip` 断言 APK 含 `assets/www/index.html`、`assets/www/src/main.js`、`classes.dex`、`resources.arsc`，
   且 `resources.arsc` 必须是 Stored（targetSdk≥30 要求，否则安装失败）；
10. 发布到 `.apk/xiangqi-<version>.apk`，打印大小 / SHA-256 / verify / badging 关键行。

构建一次约 10–20 秒（arm64 + qemu 下 aapt2 较慢）。

### 5.1 AssetPaths 桌面自检（路径映射 / 防穿越 / MIME，无需手机）

~~~bash
mkdir -p /tmp/apk-selftest
javac -encoding UTF-8 -d /tmp/apk-selftest \
  tools/android/java/com/xiangqi/master/AssetPaths.java \
  tools/android/test/java/com/xiangqi/master/AssetPathsSelfTest.java
java -cp /tmp/apk-selftest com.xiangqi.master.AssetPathsSelfTest
# 期望最后一行：AssetPaths 自检全部通过（29 项：/→index.html、去 query、%2f/%2e%2e/.. 穿越拒绝、MIME 等）
~~~


### 5.2 本地 HTTP 服务桌面对拍（不依赖 Android 设备，直接验证固定端口 P0）

用最小 `android.content.res.AssetManager` + `android.util.Log` 替身把 `LocalAssetServer` 跑在桌面 JVM 上，
发真实 socket 请求验证「WebView 能不能从 127.0.0.1 正确拿到 ESM/Worker 资源」，以及固定端口的三种情况
（basic / fallback / exhausted，每个模式独立 JVM）。**改了 `LocalAssetServer` 或端口逻辑后必须重跑。**

```bash
node tools/build-apk.mjs                 # 先生成 .apk/build/assets
node tools/android/test/desktop-http/run.mjs
# 期望最后一行：桌面 HTTP 服务对拍：basic + fallback + exhausted 全部通过
```

覆盖：`/` → `index.html`、去 query、js/css/json/png/svg/webmanifest MIME、404、
目录穿越（`/../`、`/%2e%2e`、`/..%2f`）403、HEAD、Content-Length；
18765 被占用回退 18766 且置 `usedFallbackPort()`；18765–18770 全占用抛 `IOException`（错误信息含端口范围）。

## 6. 签名与更新（覆盖安装不丢存档的关键）

- **首次构建**自动 `keytool -genkeypair -keyalg RSA -keysize 2048 -validity 10000`，生成：
  - `$HOME/.xiangqi-apk/release.keystore`（alias `xiangqi-apk`）
  - `$HOME/.xiangqi-apk/signing.txt`（含 storePass/keyPass，权限 600）
  - 打印显著警告：**务必备份这两个文件**。
- **丢失旧 keystore = 新 APK 签名不同 = 无法覆盖安装**，只能卸载重装（会清掉 App 数据 = 丢存档）。
  更换签名是发布红线（契约 §23.7），禁止。
- 复用 keystore 时密码从 `signing.txt` 读取；也可用 `--keystore`/`--ks-pass` 或环境变量传入（CI/换机恢复）。
- **同签名覆盖安装**（`adb install -r` 或直接点新 APK）会保留 App 数据 → WebView localStorage 里的
  存档/段位/收藏/设置都在；**前提是固定端口 18765**（origin 不变）。
- 升级发布步骤：改 `package.json` 的 `version`（versionCode 自动换算，必须比上一版大）→ 跑测试 →
  `npm run apk` → 确认 verify/badging/大小 → 交付玩家覆盖安装。
- 签名方案：apksigner 默认 v2 + v3；minSdk 24 由 v2/v3 覆盖，未启用 v1 不影响安装。

## 7. 验证命令（可复制，v1.9.0 实测输出见 §7.1）

~~~bash
APK=.apk/xiangqi-1.9.0.apk
BT=/root/android-sdk/android-14
Q=/usr/bin/qemu-x86_64-static

$BT/apksigner verify --verbose "$APK"                       # 必须出现 Verifies + v2/v3 true
$Q $BT/aapt2 dump badging "$APK" | head -20                # package/versionCode/versionName/sdk/launchable
$Q $BT/aapt2 dump xmltree --file AndroidManifest.xml "$APK" | grep -E "screenOrientation|versionCode|targetSdk"  # 二进制 Manifest 校验
unzip -l "$APK" | grep -E "assets/www/(index.html|src/main.js)|classes.dex|resources.arsc"
$Q $BT/zipalign -c -v 4 "$APK" | tail -3                   # Verification succesful
unzip -o -q "$APK" classes.dex -d /tmp/apkcheck && $Q $BT/dexdump /tmp/apkcheck/classes.dex | grep "Class descriptor"   # 确认壳类打进 dex
~~~

### 7.1 当前 v1.9.0 实测（2026-12-05，手机 proot 内构建）

~~~text
APK: .apk/xiangqi-1.9.0.apk   518.3 KB (530714 字节)
SHA-256: 9fe52840805b9806bd361be7253308c200ac67faeec652cb00cc0336fb9ed528
apksigner verify --verbose:
  Verifies
  Verified using v2 scheme (APK Signature Scheme v2): true
  Verified using v3 scheme (APK Signature Scheme v3): true
aapt2 dump badging:
  package: name='com.xiangqi.master' versionCode='10900' versionName='1.9.0'
  sdkVersion:'24'
  targetSdkVersion:'34'
  application-label:'弈境·中国象棋'
  launchable-activity: name='com.xiangqi.master.MainActivity'
unzip -l: AndroidManifest.xml / resources.arsc / classes.dex / assets/www/index.html / assets/www/src/main.js / assets/native-bridge.js 齐全
zipalign -c -v 4: Verification succesful
xmltree: versionCode=10900 versionName="1.9.0" minSdkVersion=24 targetSdkVersion=34 screenOrientation=1(portrait)
~~~

> v1.8.0 历史实测：518352 字节 / sha256 bc6f0ba5…b31a（真机安装后启动闪退，根因见 §9 与 §12；v1.8.2 修复）。

## 8. 安装与真机验收（用户侧）

- **公开下载（2026-12-08 起）**：仓库已设为 public，玩家直接从
  https://github.com/TheTouYu/xiangqi-master/releases/latest 下载 `xiangqi-<version>.apk`（Release 资产匿名可下）。
- 本地安装：把 `.apk/xiangqi-<version>.apk`（当前 v1.10.0）拷到手机点击安装（首次需允许「安装未知应用」）；或 `adb install -r <apk>`。
- 覆盖升级：直接装新 APK 即可（同签名），存档不丢；从浏览器版换到 APK 的玩家用「棋缘 → 导入存档」迁移。
- 卸载前提醒玩家先「导出对局数据」：卸载会清 App 数据（WebView localStorage）→ 进度丢失。
- 真机人工验收清单（契约 §23.7，无头环境无法覆盖）：
  1) 冷启动能进主菜单（首启可能黑屏 1–2 秒，属正常）；
  2) 完整下一局（AI Worker 正常）；
  3) 离线/飞行模式可玩；
  4) 棋缘 →「导出对局数据」→ 系统分享/下载目录出现存档包；
  5) 棋缘 →「导入存档」→ 文件选择器能打开、导入成功后重载；
  6) **杀掉 App 再打开，进度/段位/收藏仍在**（第 2.1 节固定端口的最终验收）。

## 9. 排障

| 症状 | 原因 / 处理 |
| --- | --- |
| 启动即闪退（荣耀 MagicOS 必现） | **v1.8.0 事故已修复（v1.8.2+）**：v1.8.0 在 `setContentView()` 之前调用 `hideSystemBars()`，荣耀定制的 `PhoneWindow.getInsetsController()` 在 decor 未安装时直接解引用 mDecor → NPE → onCreate 未捕获 → 闪退。修复：调用移到 `setContentView` 之后 + `peekDecorView()` 判空 + try/catch；构建脚本 `verifyStartupSafety()` 静态守卫、`test/apk-shell.test.js` 回归。改启动流程必须跑 `node --test test/apk-shell.test.js`。 |
| 启动闪退但无错误页/无日志 | 用诊断版构建定位：把 `tools/android/java/.../Diag.java` 的 `ENABLED` 临时改 `true` 重新构建，启动里程碑与崩溃栈写入 `Download/DSH-Go/弈境/xiangqi-diag-*.txt`（正式发布保持 false，零 I/O）。 |
| 启动白屏 / 一直转圈 | ① WebView 版本太旧：游戏用 import maps，需要 **Chromium ≥ 89**（Android System WebView 一般随 Chrome/Play 更新）；② 18765–18770 全被占用：重启 App/手机；③ assets/www 缺文件：重跑构建，看 badging/unzip 自检 |
| 日志里「首选端口 18765 被占用，改用回退端口」 | 极端情况：origin 变了，旧存档暂时不可见。重启 App 释放端口即恢复；持续出现说明有其它 App 常驻占用 18765，考虑换固定端口并接受一次 origin 变化 |
| 导出后找不到文件（API 29+） | 手机「下载」→ `Download/DSH-Go/弈境/xiangqi-对局数据.json`（部分文件管理器在「下载/DSH-Go」下） |
| 导出后找不到文件（Android 7–9） | 首次启动会申请存储权限；拒绝则保存到 App 私有目录（`/data/data/com.xiangqi.master/files/exports/`），需重新授权后再导出 |
| 分享面板没弹出 | 保存已成功（返回 ok）；设备没有可处理 application/json 的分享目标时降级为仅保存 |
| 导入存档没反应/选不了文件 | 确认是 APK 版（浏览器版不显示入口）；文件选择器由 `WebChromeClient.onShowFileChooser` 提供，若设备无文件管理器会失败 |
| 存档突然没了 | ① 是否刚卸载重装/清除应用数据；② 是否出现端口 fallback；③ 先导出存档包，再排查 |
| 构建报「找不到 Android build-tools / android.jar」 | 用 `--build-tools <目录>` / `--android-jar <jar>`，或设 `ANDROID_HOME` |
| 构建报 qemu 缺失 | aarch64 主机必须装 `qemu-user-static`（`/usr/bin/qemu-x86_64-static`）；或 `ANDROID_TOOLS_NO_QEMU=1`（仅 x86_64 主机） |
| 构建报「复用已有 keystore 但找不到密码文件」 | `signing.txt` 丢失：用 `--ks-pass` / `XIANGQI_KS_PASS` 传密码，或从备份恢复；**不要删 keystore 重生成**（会丢覆盖安装能力） |
| d8 报 Invalid output | 输出目录必须先存在；脚本已处理，自行调用时注意 |
| 安装失败 INSTALL_PARSE_FAILED / 资源错误 | 检查 `resources.arsc` 是否为 Stored（构建脚本已断言）、targetSdk 34 + aapt2 参数正确 |
| 看日志 | `adb logcat -s Xiangqi XiangqiHttp XiangqiBridge`（无 adb 时用「设置 → 应用 → 弈境 → 存储」看数据） |

## 10. 已知限制 / 未在真机验证

- 本仓库环境是手机内 Ubuntu proot，APK 构建/签名/元数据自检全部在本机通过；但**真机安装、WebView 实际行为、
  音频解锁、系统文件选择器、分享面板** 需要用户人工确认（契约 §23.7 列了清单）。
- 旧设备（Android 7/8 且 WebView 未更新）可能不支持 import maps，表现为白屏；建议先在手机浏览器验证可玩再装 APK。
- 图标是 legacy bitmap（5 档 mipmap），没有 adaptive icon/圆形图标；部分 launcher 会裁切或加底色。
- 竖屏锁定（T-08 横屏适配后续）；WebView 内不做横屏布局。
- 本地 HTTP 服务无鉴权但只绑 127.0.0.1 且仅 App 运行期间存在，不监听局域网。
- WebView 里 `textZoom=100` 固定，不随系统字体缩放（界面按 Canvas 绘制，影响小）。

## 11. 相关文件

| 路径 | 说明 |
| --- | --- |
| `tools/build-apk.mjs` | 一键构建脚本（10 步 + 自检门禁 + 签名 + 发布） |
| `tools/android/AndroidManifest.xml` | Manifest 模板（版本占位符由构建注入） |
| `tools/android/java/com/xiangqi/master/MainActivity.java` | WebView 壳主 Activity |
| `tools/android/java/com/xiangqi/master/LocalAssetServer.java` | 固定端口本地 HTTP 服务 |
| `tools/android/java/com/xiangqi/master/AssetPaths.java` | 路径规范化 + MIME（纯 Java，可桌面自检） |
| `tools/android/java/com/xiangqi/master/NativeBridge.java` | `window.XiangqiNative` 原生桥 |
| `tools/android/assets/native-bridge.js` | Blob 导出兜底垫片（注入页面） |
| `tools/android/res/values/*.xml` | app 名 / 主题 / 背景色 |
| `tools/android/test/java/.../AssetPathsSelfTest.java` | 桌面对拍（路径/MIME/防穿越） |
| `tools/android/test/desktop-http/` | 桌面对拍：本地 HTTP 服务 basic/fallback/exhausted（`run.mjs`） |
| `tools/android/README.md` | 壳目录速览 |

## 12. 变更记录

- **2026-12-06 · v1.9.2 时间控制重做**：总时间包干（5/15/30 分，无加秒）、每步上限（开局 3 步 30 秒，之后 1/2/3 分钟）、
  总时间用尽不判负改为每步保底 30 秒；契约 §25。APK 壳/签名/权限无变化，同签名覆盖安装不丢存档。
- **2026-12-05 · v1.8.2 真机启动闪退修复**：荣耀 70（MagicOS / Android 14）安装 v1.8.0 后打开即闪退。真机诊断版日志实锤
  `hideSystemBars()` 在 `setContentView()` 之前调用时，荣耀定制 `PhoneWindow.getInsetsController()` 对未安装 decor 抛 NPE。
  修复：调用移到 `setContentView` 之后 + `peekDecorView()` 判空 + try/catch；新增启动期兜底错误页（不再裸闪退）与
  `Diag` 诊断日志（默认关闭）；构建脚本新增 `verifyStartupSafety()` 守卫；`test/apk-shell.test.js` 回归门禁。
  真机覆盖安装 1.8.2 后确认可玩；同签名不丢存档。
- **2026-12-05 · v1.9.0 功能版**：悔棋修复（下线「悔棋之约」：1-3 阶悔棋恒为悔棋）、每步限时倒计时（快 20/标 30/长 60 秒，
  超时 `moveTimeout` 判负）、程序化古风背景音乐 + settings v5「背景音乐」开关。游戏本体见契约 §24；APK 壳无新增权限，
  `Diag.ENABLED=false`（正式包零诊断 I/O）。实测见 §7.1。

- **2026-12-05 · v1.8.0 首版**：WebView 离线壳 + 绑定 127.0.0.1 的本地 HTTP 资源服务 + `XiangqiNative` 原生桥
  （导出存档/分享/Toast/版本号）+ 文件选择器（导入存档）+ 双击返回退出 + 全屏沉浸/常亮 + 5 档图标 + 一键签名构建。
  Lead 审阅发现随机端口会因 localStorage origin 变化导致重启丢档（P0）→ 改为**固定端口 18765**（占用时 +1..+5），
  并在构建脚本加固定端口守卫、文档补「为什么必须固定端口」。