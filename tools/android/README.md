# tools/android/ · APK 离线壳（零第三方依赖）

「弈境·中国象棋」的 Android 壳：WebView + 127.0.0.1 本地 HTTP 服务 + JS bridge。
构建入口是仓库根目录的 `node tools/build-apk.mjs`，本目录只放壳的源码/资源，
中间产物与 APK 都写到仓库根的 `.apk/`（不提交）。

## 目录

| 路径 | 作用 |
| --- | --- |
| `AndroidManifest.xml` | 包名 `com.xiangqi.master`、label、版本占位符 `__VERSION_NAME__`/`__VERSION_CODE__`（构建脚本从 package.json 注入）、minSdk 24 / targetSdk 34、竖屏、权限只有 INTERNET + WRITE_EXTERNAL_STORAGE(maxSdk 28) |
| `java/com/xiangqi/master/MainActivity.java` | 全屏沉浸 + KEEP_SCREEN_ON、WebView 配置、内部文件选择器、双击返回退出 |
| `java/com/xiangqi/master/LocalAssetServer.java` | 只绑 127.0.0.1 **固定端口 18765** 的只读 HTTP 服务（固定端口 = localStorage origin 稳定 = 存档不丢；被占用时回退 +1..+5），从 assets/www/ 提供 dist（ESM/Worker 必需），`/`→`index.html`、去 query、防穿越、MIME |
| `java/com/xiangqi/master/NativeBridge.java` | `window.XiangqiNative`：`getVersion` / `saveFile`（MediaStore → Download/DSH-Go/弈境/，API<29 降级私有目录）/ `shareFile`（ACTION_SEND + content URI）/ `toast` |
| `assets/native-bridge.js` | onPageFinished 注入的垫片：拦截 `<a download>` 的 blob/data 下载 → 调 `saveFile`，让「导出对局数据」在离线 WebView 里也能落盘（非 Web 资源，不放进 www/） |
| `res/values/*.xml` | app 名、窗口背景色、无 ActionBar 全屏主题（`mipmap-*/` 图标由构建脚本从 `public/icon-512.png` 生成到 `.apk/build/res`） |

改壳之后重新跑 `node tools/build-apk.mjs`；详细构建/签名/验证/排障见 `docs/ANDROID-APK.md`。

## 桌面自检（不需要 Android 设备）

```bash
# 路径映射/防穿越/MIME（纯 Java）
mkdir -p /tmp/apk-selftest
javac -encoding UTF-8 -d /tmp/apk-selftest   tools/android/java/com/xiangqi/master/AssetPaths.java   tools/android/test/java/com/xiangqi/master/AssetPathsSelfTest.java
java -cp /tmp/apk-selftest com.xiangqi.master.AssetPathsSelfTest

# 本地 HTTP 服务端到端（固定端口 18765 / 回退 / 全占用；需先构建一次生成 .apk/build/assets）
node tools/android/test/desktop-http/run.mjs
```

`test/` 下是测试替身与对拍程序，**不会被 APK 构建编译**（构建只编译 `tools/android/java/**`）。
