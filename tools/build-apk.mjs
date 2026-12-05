#!/usr/bin/env node
/**
 * 弈境·中国象棋 · 一键构建 Android APK（离线 WebView 壳）
 *
 * 用法（仓库根目录执行）:
 *   node tools/build-apk.mjs                    构建最新 dist + 出签名 APK 到 .apk/xiangqi-<version>.apk
 *   node tools/build-apk.mjs --skip-web-build   复用现有 dist/（只改 Java 壳时更快）
 *   node tools/build-apk.mjs --dist <目录>      指定已构建的 dist 目录（隐含 --skip-web-build）
 *   node tools/build-apk.mjs --out <文件>       自定义 APK 输出路径（默认 .apk/）
 *   node tools/build-apk.mjs --clean            成功构建后清理 .apk/build/ 中间产物
 *   node tools/build-apk.mjs --keystore <文件> --ks-pass <密码>   自定义签名密钥
 *   node tools/build-apk.mjs --build-tools <目录> --android-jar <jar>  指定 SDK 组件
 *   node tools/build-apk.mjs --help             查看全部选项
 *
 * 环境变量:
 *   ANDROID_HOME / ANDROID_BUILD_TOOLS / ANDROID_JAR
 *   XIANGQI_KEYSTORE / XIANGQI_KS_PASS
 *   QEMU_X86_64（默认 /usr/bin/qemu-x86_64-static）/ ANDROID_TOOLS_NO_QEMU=1
 *
 * 依赖（手机 proot 环境已预装，零 npm 依赖）:
 *   JDK 17（java/javac/keytool/jar）、Android build-tools（aapt2/zipalign/d8/apksigner）、
 *   android.jar（compileSdk 35）、zip/unzip；aarch64 上经 qemu-x86_64-static 运行
 *   x86_64 的 aapt2/zipalign。图标缩放尝试 @napi-rs/canvas，失败回退复制现有 PNG。
 *
 * 产物目录约定:
 *   .apk/build/            中间产物（可删）
 *   .apk/xiangqi-<ver>.apk 最终签名 APK（已写 .apk/.gitignore，不提交）
 *   $HOME/.xiangqi-apk/    签名密钥 release.keystore + signing.txt（600，绝不提交）
 */
import {
  accessSync,
  chmodSync,
  constants as fsConstants,
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { homedir } from 'node:os';
import { delimiter, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SHELL_DIR = join(ROOT, 'tools', 'android');
const APK_DIR = join(ROOT, '.apk');
const BUILD_DIR = join(APK_DIR, 'build');
const MIN_SDK = 24;
const TARGET_SDK = 34;
const KEYSTORE_ALIAS = 'xiangqi-apk';
const KEYSTORE_VALIDITY_DAYS = 10000;
const REQUIRED_APK_ENTRIES = ['assets/www/index.html', 'assets/www/src/main.js', 'classes.dex', 'resources.arsc'];
const ICON_DENSITIES = [['mdpi', 48], ['hdpi', 72], ['xhdpi', 96], ['xxhdpi', 144], ['xxxhdpi', 192]];

const NEEDS_QEMU = process.env.ANDROID_TOOLS_NO_QEMU === '1' ? false : process.arch !== 'x64';
const QEMU_BIN = process.env.QEMU_X86_64 || '/usr/bin/qemu-x86_64-static';

class BuildError extends Error {
  constructor(message) {
    super(message);
    this.name = 'BuildError';
  }
}

// ---------------------------------------------------------------- 参数解析

function parseArgs(argv) {
  const options = {
    help: false,
    skipWebBuild: false,
    dist: null,
    out: null,
    clean: false,
    keystore: null,
    ksPass: null,
    buildTools: null,
    androidJar: null,
  };
  const takeNext = (index, flag) => {
    const value = argv[index + 1];
    if (value === undefined || value.startsWith('--')) throw new BuildError('参数 ' + flag + ' 缺少值');
    return value;
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') options.help = true;
    else if (arg === '--skip-web-build') options.skipWebBuild = true;
    else if (arg === '--clean') options.clean = true;
    else if (arg === '--dist') { options.dist = resolve(ROOT, takeNext(i, arg)); options.skipWebBuild = true; i += 1; }
    else if (arg === '--out') { options.out = resolve(ROOT, takeNext(i, arg)); i += 1; }
    else if (arg === '--keystore') { options.keystore = resolve(ROOT, takeNext(i, arg)); i += 1; }
    else if (arg === '--ks-pass') { options.ksPass = takeNext(i, arg); i += 1; }
    else if (arg === '--build-tools') { options.buildTools = resolve(ROOT, takeNext(i, arg)); i += 1; }
    else if (arg === '--android-jar') { options.androidJar = resolve(ROOT, takeNext(i, arg)); i += 1; }
    else throw new BuildError('未知参数: ' + arg + '（--help 查看用法）');
  }
  return options;
}

const OPTIONS = parseArgs(process.argv.slice(2));

// ---------------------------------------------------------------- 输出工具

function log(message) {
  console.log(message);
}

function step(index, total, title) {
  console.log('');
  console.log('[' + index + '/' + total + '] ' + title);
}

function ok(message) {
  console.log('  ✓ ' + message);
}

function warn(message) {
  console.log('  ! ' + message);
}

function formatBytes(bytes) {
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
  return (bytes / 1024 / 1024).toFixed(2) + ' MB';
}

function tailText(text, maxLength) {
  const value = text == null ? '' : String(text);
  if (value.length <= maxLength) return value;
  return '…（已截断，仅保留末尾 ' + maxLength + ' 字符）\n' + value.slice(-maxLength);
}

function pickLine(text, prefix) {
  const lines = String(text || '').split('\n');
  for (const line of lines) if (line.indexOf(prefix) === 0) return line;
  return '';
}

function indent(text, prefix) {
  return String(text || '').split('\n').map((line) => prefix + line).join('\n');
}

function readJson(filePath) {
  try {
    return JSON.parse(readFileSync(filePath, 'utf8'));
  } catch (error) {
    throw new BuildError('读取 JSON 失败 ' + filePath + ': ' + error.message);
  }
}

function firstExisting(paths) {
  for (const path of paths) if (path && existsSync(path)) return path;
  return null;
}

// ---------------------------------------------------------------- 命令执行

function commandPath(name) {
  const envPath = process.env.PATH || '';
  for (const dir of envPath.split(delimiter)) {
    if (!dir) continue;
    const candidate = join(dir, name);
    try {
      accessSync(candidate, fsConstants.X_OK);
      return candidate;
    } catch (error) {
      // 继续找
    }
  }
  return null;
}

function runCommand(label, command, commandArgs, options) {
  const opts = options || {};
  const startedAt = Date.now();
  if (!opts.quiet) console.log('  · ' + label);
  const result = spawnSync(command, commandArgs, {
    cwd: opts.cwd || ROOT,
    env: Object.assign({}, process.env, opts.env || {}),
    encoding: 'utf8',
    maxBuffer: 128 * 1024 * 1024,
  });
  const seconds = ((Date.now() - startedAt) / 1000).toFixed(1);
  if (result.error) {
    throw new BuildError('[' + label + '] 无法执行 ' + command + ': ' + result.error.message);
  }
  if (result.status !== 0) {
    const output = [result.stdout || '', result.stderr || ''].join('\n').trim();
    throw new BuildError([
      '[' + label + '] 失败（exit ' + result.status + '）',
      '命令: ' + command + ' ' + commandArgs.map((item) => (String(item).indexOf(' ') >= 0 ? JSON.stringify(item) : item)).join(' '),
      tailText(output, 6000),
    ].join('\n'));
  }
  if (!opts.quiet) console.log('    ✓ ' + label + '（' + seconds + 's）');
  return { stdout: result.stdout || '', stderr: result.stderr || '', seconds: seconds };
}

/** aapt2/zipalign 是 x86_64 二进制：aarch64 主机上套 qemu 运行。 */
function runBinaryTool(label, binary, toolArgs, options) {
  if (NEEDS_QEMU) return runCommand(label, QEMU_BIN, [binary].concat(toolArgs), options);
  return runCommand(label, binary, toolArgs, options);
}

// ---------------------------------------------------------------- SDK 探测

function hasBuildTools(dir) {
  return ['aapt2', 'zipalign', 'd8', 'apksigner'].every((name) => existsSync(join(dir, name)));
}

function versionScore(dirPath) {
  const numbers = (dirPath.match(/\d+/g) || ['0']).map(Number);
  return numbers;
}

function compareVersionScore(a, b) {
  const left = versionScore(a);
  const right = versionScore(b);
  const length = Math.max(left.length, right.length);
  for (let i = 0; i < length; i += 1) {
    const l = left[i] || 0;
    const r = right[i] || 0;
    if (l !== r) return r - l;
  }
  return 0;
}

function findBuildTools() {
  if (OPTIONS.buildTools) {
    if (!hasBuildTools(OPTIONS.buildTools)) {
      throw new BuildError('--build-tools 目录缺少 aapt2/zipalign/d8/apksigner: ' + OPTIONS.buildTools);
    }
    return OPTIONS.buildTools;
  }
  const roots = [
    process.env.ANDROID_BUILD_TOOLS,
    process.env.ANDROID_HOME,
    process.env.ANDROID_SDK_ROOT,
    '/root/android-sdk',
    '/opt/android-sdk',
    join(homedir(), 'Android', 'Sdk'),
  ].filter(Boolean);
  const candidates = [];
  for (const root of roots) {
    const resolvedRoot = resolve(root);
    if (!existsSync(resolvedRoot)) continue;
    if (hasBuildTools(resolvedRoot)) {
      candidates.push(resolvedRoot);
      continue;
    }
    const nested = [join(resolvedRoot, 'build-tools')];
    for (const extra of ['android-14', 'android-13', 'android-15']) nested.push(join(resolvedRoot, extra));
    if (existsSync(join(resolvedRoot, 'build-tools'))) {
      for (const version of readdirSync(join(resolvedRoot, 'build-tools'))) {
        nested.push(join(resolvedRoot, 'build-tools', version));
      }
    }
    for (const dir of nested) {
      try {
        if (existsSync(dir) && statSync(dir).isDirectory() && hasBuildTools(dir)) candidates.push(dir);
      } catch (error) {
        // 跳过不可读目录
      }
    }
  }
  const unique = Array.from(new Set(candidates));
  unique.sort(compareVersionScore);
  return unique[0] || null;
}

function findAndroidJar() {
  if (OPTIONS.androidJar) {
    if (!existsSync(OPTIONS.androidJar)) throw new BuildError('--android-jar 不存在: ' + OPTIONS.androidJar);
    return OPTIONS.androidJar;
  }
  const roots = [
    process.env.ANDROID_JAR,
    process.env.ANDROID_HOME,
    process.env.ANDROID_SDK_ROOT,
    '/root/android-sdk',
    '/opt/android-sdk',
    join(homedir(), 'Android', 'Sdk'),
  ].filter(Boolean);
  const candidates = [];
  const addPlatformJars = (platformDir) => {
    if (!existsSync(platformDir)) return;
    for (const api of readdirSync(platformDir)) {
      const jar = join(platformDir, api, 'android.jar');
      if (existsSync(jar)) candidates.push(jar);
    }
  };
  for (const root of roots) {
    const resolvedRoot = resolve(root);
    if (!existsSync(resolvedRoot)) continue;
    try {
      if (statSync(resolvedRoot).isFile()) {
        candidates.push(resolvedRoot);
        continue;
      }
    } catch (error) {
      continue;
    }
    if (existsSync(join(resolvedRoot, 'android.jar'))) candidates.push(join(resolvedRoot, 'android.jar'));
    addPlatformJars(join(resolvedRoot, 'platform'));
    addPlatformJars(join(resolvedRoot, 'platforms'));
  }
  const unique = Array.from(new Set(candidates));
  unique.sort((a, b) => {
    const apiOf = (path) => {
      const match = /android-(\d+)/.exec(path);
      return match ? Number(match[1]) : 0;
    };
    return apiOf(b) - apiOf(a);
  });
  return unique[0] || null;
}

function detectSdk() {
  const buildTools = findBuildTools();
  const androidJar = findAndroidJar();
  if (!buildTools) {
    throw new BuildError('找不到 Android build-tools（需要 aapt2/zipalign/d8/apksigner）。\n'
      + '用 --build-tools <目录> 指定，或设置 ANDROID_BUILD_TOOLS / ANDROID_HOME。');
  }
  if (!androidJar) {
    throw new BuildError('找不到 android.jar。用 --android-jar <路径> 指定，或设置 ANDROID_JAR / ANDROID_HOME。');
  }
  if (NEEDS_QEMU && !existsSync(QEMU_BIN)) {
    throw new BuildError('aarch64 主机需要 qemu-x86_64-static 来运行 x86_64 的 aapt2/zipalign，但 ' + QEMU_BIN + ' 不存在。\n'
      + '用 QEMU_X86_64=<路径> 指定，或 ANDROID_TOOLS_NO_QEMU=1 直接运行（仅 x86_64 主机）。');
  }
  return { buildTools: buildTools, androidJar: androidJar };
}

function ensureHostCommands() {
  const names = ['java', 'javac', 'keytool', 'jar', 'zip', 'unzip'];
  const found = {};
  const missing = [];
  for (const name of names) {
    const path = commandPath(name);
    if (path) found[name] = path;
    else missing.push(name);
  }
  if (missing.length) {
    throw new BuildError('缺少本机命令: ' + missing.join(', ') + '\n'
      + '本机已预装 JDK 17；zip/unzip 缺失可执行 apt-get install -y zip unzip。');
  }
  return found;
}

// ---------------------------------------------------------------- 版本/Manifest

function versionToCode(version) {
  const match = /^(\d+)\.(\d+)\.(\d+)/.exec(version);
  if (!match) throw new BuildError('package.json 的 version 不是 x.y.z 形式: ' + version);
  const code = Number(match[1]) * 10000 + Number(match[2]) * 100 + Number(match[3]);
  if (!Number.isFinite(code) || code <= 0 || code > 2100000000) {
    throw new BuildError('versionCode 非法: ' + code + '（公式 major*10000+minor*100+patch）');
  }
  return code;
}

function xmlEscapeAttribute(value) {
  return String(value)
    .split('&').join('&amp;')
    .split('<').join('&lt;')
    .split('>').join('&gt;')
    .split('"').join('&quot;');
}

function renderManifest(version, versionCode) {
  const templatePath = join(SHELL_DIR, 'AndroidManifest.xml');
  let template;
  try {
    template = readFileSync(templatePath, 'utf8');
  } catch (error) {
    throw new BuildError('读取模板失败 ' + templatePath + ': ' + error.message);
  }
  const rendered = template
    .split('__VERSION_NAME__').join(xmlEscapeAttribute(version))
    .split('__VERSION_CODE__').join(String(versionCode));
  const outPath = join(BUILD_DIR, 'AndroidManifest.xml');
  writeFileSync(outPath, rendered, 'utf8');
  ok('versionName=' + version + ' versionCode=' + versionCode + ' → ' + outPath);
  return outPath;
}

// ---------------------------------------------------------------- Web 产物

function prepareWebAssets() {
  let distDir;
  if (OPTIONS.skipWebBuild) {
    distDir = OPTIONS.dist || join(ROOT, 'dist');
    log('  · 复用已有 dist: ' + distDir);
    if (!existsSync(join(distDir, 'index.html'))) {
      throw new BuildError('--skip-web-build 需要可用的 dist 目录，但 ' + distDir + ' 下没有 index.html。\n'
        + '先执行 node tools/build.mjs，或用 --dist <目录> 指定。');
    }
  } else {
    distDir = join(BUILD_DIR, 'web');
    runCommand('构建最新 dist（node tools/build.mjs）', process.execPath, [join(ROOT, 'tools', 'build.mjs')], {
      env: { BUILD_OUT: distDir },
    });
  }
  if (!existsSync(distDir)) throw new BuildError('dist 目录不存在: ' + distDir);
  const realDist = realpathSync(distDir);
  for (const required of ['index.html', 'src/main.js', 'styles.css']) {
    if (!existsSync(join(realDist, required))) {
      throw new BuildError('dist 不完整，缺少 ' + required + '（' + realDist + '）');
    }
  }

  const wwwDir = join(BUILD_DIR, 'assets', 'www');
  rmSync(wwwDir, { recursive: true, force: true });
  mkdirSync(wwwDir, { recursive: true });
  cpSync(realDist, wwwDir, { recursive: true });
  // 壳自带资源（native-bridge.js 垫片）放 assets 根，不进 assets/www，不会被 HTTP 服务暴露
  const shellAssets = join(SHELL_DIR, 'assets');
  if (existsSync(shellAssets)) {
    cpSync(shellAssets, join(BUILD_DIR, 'assets'), { recursive: true });
  }
  const stats = countTree(wwwDir);
  ok('assets/www: ' + stats.count + ' 个文件, ' + formatBytes(stats.bytes) + '（来源: ' + realDist + '）');
  if (!existsSync(join(BUILD_DIR, 'assets', 'native-bridge.js'))) {
    warn('assets/native-bridge.js 缺失：导出对局数据将退化为普通下载（建议保留壳资源）');
  }
  return realDist;
}

function countTree(dir) {
  let count = 0;
  let bytes = 0;
  const stack = [dir];
  while (stack.length) {
    const current = stack.pop();
    for (const name of readdirSync(current)) {
      const full = join(current, name);
      const info = statSync(full);
      if (info.isDirectory()) stack.push(full);
      else {
        count += 1;
        bytes += info.size;
      }
    }
  }
  return { count: count, bytes: bytes };
}

// ---------------------------------------------------------------- 资源/图标

async function prepareResources(distDir) {
  const resDir = join(BUILD_DIR, 'res');
  rmSync(resDir, { recursive: true, force: true });
  mkdirSync(resDir, { recursive: true });
  cpSync(join(SHELL_DIR, 'res'), resDir, { recursive: true });

  const icon512 = firstExisting([join(ROOT, 'public', 'icon-512.png'), join(distDir, 'public', 'icon-512.png')]);
  const icon192 = firstExisting([join(ROOT, 'public', 'icon-192.png'), join(distDir, 'public', 'icon-192.png')]);
  if (!icon512) throw new BuildError('找不到图标源 public/icon-512.png（也无法从 dist 回退）');

  let scaled = false;
  try {
    const canvasModule = await import('@napi-rs/canvas');
    const image = await canvasModule.loadImage(readFileSync(icon512));
    for (const item of ICON_DENSITIES) {
      const targetDir = join(resDir, 'mipmap-' + item[0]);
      mkdirSync(targetDir, { recursive: true });
      const canvas = canvasModule.createCanvas(item[1], item[1]);
      const context = canvas.getContext('2d');
      context.clearRect(0, 0, item[1], item[1]);
      context.drawImage(image, 0, 0, item[1], item[1]);
      writeFileSync(join(targetDir, 'ic_launcher.png'), canvas.toBuffer('image/png'));
    }
    scaled = true;
  } catch (error) {
    warn('@napi-rs/canvas 缩放图标失败（' + (error && error.message ? error.message : error) + '），回退为复制现有 PNG');
  }
  if (!scaled) {
    for (const item of ICON_DENSITIES) {
      const targetDir = join(resDir, 'mipmap-' + item[0]);
      mkdirSync(targetDir, { recursive: true });
      const source = item[0] === 'xxhdpi' || item[0] === 'xxxhdpi' ? icon512 : (icon192 || icon512);
      copyFileSync(source, join(targetDir, 'ic_launcher.png'));
    }
  }
  ok('mipmap-*/ic_launcher.png（' + (scaled ? '由 public/icon-512.png 缩放' : '复制现有 PNG') + '）');
  ok('res/values：app_name、window_bg、AppTheme（无 ActionBar 全屏）');
}

// ---------------------------------------------------------------- Java / dex

function listJavaFiles(dir) {
  const files = [];
  const stack = [dir];
  while (stack.length) {
    const current = stack.pop();
    for (const name of readdirSync(current)) {
      const full = join(current, name);
      if (statSync(full).isDirectory()) stack.push(full);
      else if (name.endsWith('.java')) files.push(full);
    }
  }
  files.sort();
  return files;
}

/** 守卫：本地服务必须固定端口，否则 WebView localStorage 的 origin 每次启动都变 → 玩家存档全丢。 */
function verifyFixedPortDesign() {
  const serverSource = readFileSync(join(SHELL_DIR, 'java', 'com', 'xiangqi', 'master', 'LocalAssetServer.java'), 'utf8');
  if (/new ServerSocket\(\s*0\s*,/.test(serverSource) || /new ServerSocket\(0\)/.test(serverSource)) {
    throw new BuildError('LocalAssetServer 又用随机端口（new ServerSocket(0)）了：WebView 的 localStorage 按 origin 隔离，'
      + '端口变化会让玩家重启 App 后读不到存档。必须固定端口（见 docs/ANDROID-APK.md「为什么必须固定端口」）。');
  }
  if (serverSource.indexOf('PREFERRED_PORT = 18765') < 0) {
    throw new BuildError('LocalAssetServer 的固定端口常量 PREFERRED_PORT = 18765 丢失/被改动，请确认（改动会换 localStorage origin = 丢玩家存档）。');
  }
  ok('本地资源服务端口固定 18765（localStorage origin 稳定 = 重启不丢存档）');
}

/**
 * 守卫：启动期 WindowInsets 时序安全（v1.8.0 荣耀真机闪退事故的回归门禁）。
 *
 * v1.8.0 在 setContentView() 之前调用 hideSystemBars()；荣耀 MagicOS 定制
 * PhoneWindow.getInsetsController() 在 decor 未安装时直接解引用 mDecor → NPE → 启动闪退。
 * AOSP 常态路径不会抛，桌面自测/构建自检都发现不了，所以必须在构建期静态守住：
 *   1) hideSystemBars() 的首次调用必须在 setContentView(webView) 之后；
 *   2) hideSystemBars() 内必须先 peekDecorView() 判空再取 WindowInsetsController。
 */
function verifyStartupSafety() {
  const file = join(SHELL_DIR, 'java', 'com', 'xiangqi', 'master', 'MainActivity.java');
  const source = readFileSync(file, 'utf8');
  const contentView = source.indexOf('setContentView(webView)');
  const firstCall = source.indexOf('hideSystemBars();');
  if (contentView < 0) {
    throw new BuildError('MainActivity 缺少 setContentView(webView)，无法校验启动期 WindowInsets 时序。');
  }
  if (firstCall < 0) {
    throw new BuildError('MainActivity 缺少 hideSystemBars() 调用（全屏沉浸式失效），请确认。');
  }
  if (firstCall < contentView) {
    throw new BuildError('hideSystemBars() 出现在 setContentView(webView) 之前：荣耀 MagicOS 的 '
      + 'PhoneWindow.getInsetsController() 在 decor 未安装时会 NPE → 启动即闪退（v1.8.0 真机事故）。'
      + '请把 hideSystemBars() 移到 setContentView 之后。');
  }
  if (source.indexOf('peekDecorView()') < 0 || !/decor\s*==\s*null/.test(source)) {
    throw new BuildError('hideSystemBars() 缺少 peekDecorView() 判空：取 WindowInsetsController 前必须确认 decor 已安装'
      + '（荣耀 MagicOS 定制 PhoneWindow 会 NPE）。');
  }
  ok('启动期 WindowInsets 安全：hideSystemBars 在 setContentView 之后 + peekDecorView 判空 + try/catch');
}

function buildJava(sdk) {
  const classesDir = join(BUILD_DIR, 'classes');
  rmSync(classesDir, { recursive: true, force: true });
  mkdirSync(classesDir, { recursive: true });
  const sources = listJavaFiles(join(SHELL_DIR, 'java'));
  if (sources.length === 0) throw new BuildError('没有找到 Java 源码: ' + join(SHELL_DIR, 'java'));
  runCommand('javac 编译 ' + sources.length + ' 个 Java 文件（--release 8）', 'javac', [
    '--release', '8',
    '-encoding', 'UTF-8',
    '-Xlint:-options',
    '-classpath', sdk.androidJar,
    '-d', classesDir,
  ].concat(sources));
  const classesJar = join(BUILD_DIR, 'classes.jar');
  runCommand('jar 打包 classes.jar', 'jar', ['--create', '--file', classesJar, '-C', classesDir, '.']);
  if (!existsSync(classesJar)) throw new BuildError('classes.jar 未生成');
  return classesJar;
}

function buildDex(sdk, classesJar) {
  const dexDir = join(BUILD_DIR, 'dex');
  rmSync(dexDir, { recursive: true, force: true });
  mkdirSync(dexDir, { recursive: true });
  const d8 = join(sdk.buildTools, 'd8');
  runCommand('d8 生成 classes.dex（--min-api ' + MIN_SDK + ' --release）', d8, [
    '--min-api', String(MIN_SDK),
    '--release',
    '--lib', sdk.androidJar,
    '--output', dexDir,
    classesJar,
  ]);
  const dexFile = join(dexDir, 'classes.dex');
  if (!existsSync(dexFile)) throw new BuildError('d8 未生成 classes.dex');
  ok('classes.dex ' + formatBytes(statSync(dexFile).size));
  return dexFile;
}

// ---------------------------------------------------------------- 资源打包 / 对齐

function linkResources(sdk, manifestPath) {
  const aapt2 = join(sdk.buildTools, 'aapt2');
  const resDir = join(BUILD_DIR, 'res');
  const assetsDir = join(BUILD_DIR, 'assets');
  const compiledZip = join(BUILD_DIR, 'compiled-res.zip');
  const unsignedApk = join(BUILD_DIR, 'app-unsigned.apk');
  runBinaryTool('aapt2 compile 编译资源', aapt2, ['compile', '--dir', resDir, '-o', compiledZip]);
  runBinaryTool('aapt2 link 生成未签名 APK', aapt2, [
    'link',
    '-o', unsignedApk,
    '-I', sdk.androidJar,
    '--manifest', manifestPath,
    '--min-sdk-version', String(MIN_SDK),
    '--target-sdk-version', String(TARGET_SDK),
    '-A', assetsDir,
    compiledZip,
  ]);
  if (!existsSync(unsignedApk)) throw new BuildError('aapt2 link 未生成 APK');
  return unsignedApk;
}

function addDexAndAlign(sdk, unsignedApk) {
  const dexDir = join(BUILD_DIR, 'dex');
  runCommand('把 classes.dex 加入 APK 根目录', 'zip', ['-q', unsignedApk, 'classes.dex'], { cwd: dexDir });
  const alignedApk = join(BUILD_DIR, 'app-aligned.apk');
  runBinaryTool('zipalign -p 4 对齐', join(sdk.buildTools, 'zipalign'), [
    '-f', '-p', '4', unsignedApk, alignedApk,
  ]);
  if (!existsSync(alignedApk)) throw new BuildError('zipalign 未生成对齐 APK');
  return alignedApk;
}

// ---------------------------------------------------------------- 签名

function ensureKeystore(commands) {
  const keystorePath = OPTIONS.keystore
    || process.env.XIANGQI_KEYSTORE
    || join(homedir(), '.xiangqi-apk', 'release.keystore');
  const keystoreDir = dirname(keystorePath);
  const infoPath = join(keystoreDir, 'signing.txt');
  const passwordFromEnv = OPTIONS.ksPass || process.env.XIANGQI_KS_PASS || null;

  if (!existsSync(keystorePath)) {
    mkdirSync(keystoreDir, { recursive: true });
    try {
      chmodSync(keystoreDir, 0o700);
    } catch (error) {
      warn('无法设置目录权限 700: ' + keystoreDir);
    }
    const password = passwordFromEnv || randomBytes(18).toString('base64url');
    const dname = 'CN=xiangqi-master, OU=DSH-Go, O=xiangqi, L=Local, ST=Local, C=CN';
    runCommand('keytool 生成签名密钥（RSA2048 / ' + KEYSTORE_VALIDITY_DAYS + ' 天）', commands.keytool, [
      '-genkeypair',
      '-keystore', keystorePath,
      '-alias', KEYSTORE_ALIAS,
      '-keyalg', 'RSA',
      '-keysize', '2048',
      '-validity', String(KEYSTORE_VALIDITY_DAYS),
      '-storepass', password,
      '-keypass', password,
      '-dname', dname,
    ]);
    const stamp = new Date().toISOString();
    const lines = [
      '# 弈境·中国象棋 APK 签名（请备份本文件与同目录 release.keystore）',
      '# 丢失后新版无法覆盖安装（签名不同），只能卸载重装，玩家本地存档会丢。',
      '# 本文件权限 600，不要提交仓库、不要外发。',
      'keystore=' + keystorePath,
      'alias=' + KEYSTORE_ALIAS,
      'storePass=' + password,
      'keyPass=' + password,
      'created=' + stamp,
      '',
    ];
    writeFileSync(infoPath, lines.join('\n'), { mode: 0o600 });
    try {
      chmodSync(infoPath, 0o600);
    } catch (error) {
      warn('无法设置 signing.txt 权限 600');
    }
    log('');
    warn('首次生成签名密钥: ' + keystorePath);
    warn('密码写在: ' + infoPath + '（权限 600）。务必备份这两个文件！');
    warn('丢失旧密钥后，新 APK 无法覆盖安装（签名不同），只能卸载重装（会丢玩家本地存档）。');
    return { path: keystorePath, alias: KEYSTORE_ALIAS, password: password, created: true, infoPath: infoPath };
  }

  let password = passwordFromEnv;
  let alias = KEYSTORE_ALIAS;
  if (!password) {
    if (!existsSync(infoPath)) {
      throw new BuildError('复用已有 keystore 但找不到密码文件: ' + infoPath + '\n'
        + '请恢复该文件（含 storePass=...），或用 --ks-pass / XIANGQI_KS_PASS 传入密码。');
    }
    const text = readFileSync(infoPath, 'utf8');
    const passwordMatch = /^storePass=(.*)$/m.exec(text);
    if (!passwordMatch || !passwordMatch[1].trim()) {
      throw new BuildError('签名密码文件格式异常（缺少 storePass=）: ' + infoPath);
    }
    password = passwordMatch[1].trim();
    const aliasMatch = /^alias=(.*)$/m.exec(text);
    if (aliasMatch && aliasMatch[1].trim()) alias = aliasMatch[1].trim();
  }
  ok('复用签名密钥: ' + keystorePath + '（alias=' + alias + '）');
  return { path: keystorePath, alias: alias, password: password, created: false, infoPath: infoPath };
}

function signApk(sdk, alignedApk, signing) {
  const signedApk = join(BUILD_DIR, 'app-signed.apk');
  runCommand('apksigner 签名（v1/v2/v3 自动）', join(sdk.buildTools, 'apksigner'), [
    'sign',
    '--ks', signing.path,
    '--ks-key-alias', signing.alias,
    '--ks-pass', 'pass:' + signing.password,
    '--key-pass', 'pass:' + signing.password,
    '--out', signedApk,
    alignedApk,
  ]);
  if (!existsSync(signedApk)) throw new BuildError('apksigner 未生成签名 APK');
  return signedApk;
}

// ---------------------------------------------------------------- 验收自检

function checkApkEntries(commands, apkPath) {
  const listing = runCommand('unzip -l 检查 APK 条目', commands.unzip, ['-l', apkPath], { quiet: true }).stdout;
  const entryNames = listing.split('\n').map((line) => line.trim().split(/\s+/).pop()).filter(Boolean);
  const missing = REQUIRED_APK_ENTRIES.filter((entry) => entryNames.indexOf(entry) < 0);
  if (missing.length) {
    throw new BuildError('APK 缺少必需条目: ' + missing.join(', ') + '\n' + tailText(listing, 3000));
  }
  const compression = runCommand('unzip -v 检查 resources.arsc 存储方式', commands.unzip, ['-v', apkPath], { quiet: true }).stdout;
  const arscLine = compression.split('\n').find((line) => line.trim().endsWith('resources.arsc'));
  if (arscLine && arscLine.indexOf('Defl') >= 0) {
    throw new BuildError('resources.arsc 被压缩了：targetSdk>=30 的 APK 会安装失败。请确认 aapt2 link 的 --target-sdk-version 参数。');
  }
  return { entries: REQUIRED_APK_ENTRIES, arscLine: arscLine || '' };
}

function verifyApk(sdk, commands, signedApk, version, versionCode) {
  const verifyResult = runCommand('apksigner verify --verbose', join(sdk.buildTools, 'apksigner'), [
    'verify', '--verbose', signedApk,
  ], { quiet: true });
  const verifyOutput = (verifyResult.stdout + '\n' + verifyResult.stderr).trim();
  if (verifyOutput.indexOf('Verifies') < 0) {
    throw new BuildError('apksigner verify 未通过:\n' + tailText(verifyOutput, 4000));
  }

  const badging = runBinaryTool('aapt2 dump badging 读取 APK 元数据', join(sdk.buildTools, 'aapt2'), [
    'dump', 'badging', signedApk,
  ], { quiet: true }).stdout;

  const packageLine = pickLine(badging, 'package:');
  const minSdkLine = pickLine(badging, 'sdkVersion:');
  const targetSdkLine = pickLine(badging, 'targetSdkVersion:');
  const labelLine = pickLine(badging, 'application-label:');
  const launchableLine = pickLine(badging, 'launchable-activity:');
  const problems = [];
  if (packageLine.indexOf("name='com.xiangqi.master'") < 0) problems.push('包名不是 com.xiangqi.master: ' + packageLine);
  if (packageLine.indexOf("versionName='" + version + "'") < 0) problems.push('versionName 不符: ' + packageLine);
  if (packageLine.indexOf("versionCode='" + versionCode + "'") < 0) problems.push('versionCode 不符: ' + packageLine);
  const minSdkMatch = /sdkVersion:'(\d+)'/.exec(minSdkLine);
  if (!minSdkMatch || Number(minSdkMatch[1]) !== MIN_SDK) problems.push('minSdk 不符: ' + minSdkLine);
  const targetSdkMatch = /targetSdkVersion:'(\d+)'/.exec(targetSdkLine);
  if (!targetSdkMatch || Number(targetSdkMatch[1]) !== TARGET_SDK) problems.push('targetSdk 不符: ' + targetSdkLine);
  if (labelLine.indexOf("application-label:'弈境·中国象棋'") < 0) problems.push('应用名不符: ' + labelLine);
  if (launchableLine.indexOf('com.xiangqi.master.MainActivity') < 0) problems.push('启动 Activity 不符: ' + launchableLine);
  if (problems.length) throw new BuildError('aapt2 badging 自检失败:\n  ' + problems.join('\n  '));

  const apkChecks = checkApkEntries(commands, signedApk);

  const keepPrefixes = ['package:', 'sdkVersion:', 'targetSdkVersion:', 'uses-permission:', 'application-label:', 'launchable-activity:'];
  const badgingLines = badging.split('\n').filter((line) => keepPrefixes.some((prefix) => line.indexOf(prefix) === 0));
  return { verifyOutput: verifyOutput, badgingLines: badgingLines, apkChecks: apkChecks };
}

// ---------------------------------------------------------------- 发布

function ensureApkGitignore() {
  mkdirSync(APK_DIR, { recursive: true });
  const gitignorePath = join(APK_DIR, '.gitignore');
  if (!existsSync(gitignorePath)) {
    writeFileSync(gitignorePath, '# 构建产物目录（APK / 中间文件），不提交仓库\n*\n', 'utf8');
  }
}

function publish(signedApk, version) {
  ensureApkGitignore();
  const finalPath = OPTIONS.out || join(APK_DIR, 'xiangqi-' + version + '.apk');
  mkdirSync(dirname(finalPath), { recursive: true });
  rmSync(finalPath, { force: true });
  copyFileSync(signedApk, finalPath);
  const bytes = statSync(finalPath).size;
  const sha256 = createHash('sha256').update(readFileSync(finalPath)).digest('hex');
  ok('APK: ' + finalPath + '（' + formatBytes(bytes) + '）');
  return { path: finalPath, bytes: bytes, sha256: sha256 };
}

// ---------------------------------------------------------------- 帮助

function printHelp() {
  log('弈境·中国象棋 · Android APK 一键构建');
  log('');
  log('用法: node tools/build-apk.mjs [选项]');
  log('');
  log('  --skip-web-build        复用现有 dist/（不重新跑 tools/build.mjs）');
  log('  --dist <目录>           指定已构建的 dist 目录（隐含 --skip-web-build）');
  log('  --out <文件>            自定义 APK 输出路径（默认 .apk/xiangqi-<version>.apk）');
  log('  --clean                 构建成功后清理 .apk/build/ 中间产物');
  log('  --keystore <文件>       自定义签名 keystore（默认 $HOME/.xiangqi-apk/release.keystore）');
  log('  --ks-pass <密码>        自定义 keystore 密码（默认从 signing.txt 读取）');
  log('  --build-tools <目录>    指定 Android build-tools（默认自动探测）');
  log('  --android-jar <文件>    指定 android.jar（默认自动探测）');
  log('  -h, --help              显示本帮助');
  log('');
  log('环境变量: ANDROID_HOME / ANDROID_BUILD_TOOLS / ANDROID_JAR /');
  log('          XIANGQI_KEYSTORE / XIANGQI_KS_PASS / QEMU_X86_64 / ANDROID_TOOLS_NO_QEMU=1');
  log('');
  log('示例:');
  log('  node tools/build-apk.mjs                     # 常规构建');
  log('  node tools/build-apk.mjs --skip-web-build    # 只改壳时快速重建');
  log('  node tools/build-apk.mjs --out /sdcard/Download/DSH-Go/xiangqi.apk');
}

// ---------------------------------------------------------------- 主流程

async function main() {
  if (OPTIONS.help) {
    printHelp();
    return;
  }

  const pkg = readJson(join(ROOT, 'package.json'));
  const version = String(pkg.version || '').trim();
  if (!version) throw new BuildError('package.json 缺少 version');
  const versionCode = versionToCode(version);
  const sdk = detectSdk();
  const commands = ensureHostCommands();

  log('');
  log('弈境·中国象棋 · Android APK 构建');
  log('  版本: ' + version + '（versionCode ' + versionCode + '）');
  log('  主机: ' + process.arch + ' · node ' + process.version);
  log('  build-tools: ' + sdk.buildTools);
  log('  android.jar: ' + sdk.androidJar);
  log('  aapt2/zipalign: ' + (NEEDS_QEMU ? '经 ' + QEMU_BIN + ' 运行（x86_64 二进制）' : '直接运行'));
  log('  dist: ' + (OPTIONS.skipWebBuild ? '复用 ' + (OPTIONS.dist || join(ROOT, 'dist')) : '重新构建'));

  rmSync(BUILD_DIR, { recursive: true, force: true });
  mkdirSync(BUILD_DIR, { recursive: true });
  mkdirSync(APK_DIR, { recursive: true });

  const TOTAL = 10;

  step(1, TOTAL, '构建 / 复用 Web 产物（dist）');
  const distDir = prepareWebAssets();

  step(2, TOTAL, '准备 Android 资源与启动图标');
  await prepareResources(distDir);

  step(3, TOTAL, '注入版本号并生成 AndroidManifest.xml');
  const manifestPath = renderManifest(version, versionCode);

  step(4, TOTAL, 'javac 编译 Java（--release 8）+ jar');
  verifyFixedPortDesign();
  verifyStartupSafety();
  const classesJar = buildJava(sdk);

  step(5, TOTAL, 'd8 生成 classes.dex（--min-api ' + MIN_SDK + ' --release）');
  buildDex(sdk, classesJar);

  step(6, TOTAL, 'aapt2 compile/link 打包资源');
  const unsignedApk = linkResources(sdk, manifestPath);

  step(7, TOTAL, '加入 classes.dex + zipalign 4 字节对齐');
  const alignedApk = addDexAndAlign(sdk, unsignedApk);

  step(8, TOTAL, '准备签名密钥（首次自动生成）');
  const signing = ensureKeystore(commands);

  step(9, TOTAL, 'apksigner 签名 + verify + APK 内容自检');
  const signedApk = signApk(sdk, alignedApk, signing);
  const checks = verifyApk(sdk, commands, signedApk, version, versionCode);

  step(10, TOTAL, '发布 APK');
  const result = publish(signedApk, version);
  if (OPTIONS.clean) rmSync(BUILD_DIR, { recursive: true, force: true });

  log('');
  log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  log('构建完成');
  log('  APK: ' + result.path);
  log('  大小: ' + formatBytes(result.bytes) + '（' + result.bytes + ' 字节）');
  log('  SHA-256: ' + result.sha256);
  log('  版本: ' + version + '（versionCode ' + versionCode + '）');
  log('  签名: ' + signing.path + (signing.created ? '（本次新生成）' : '（复用）'));
  log('');
  log('apksigner verify:');
  log(indent(checks.verifyOutput, '  '));
  log('');
  log('aapt2 dump badging（关键行）:');
  log(indent(checks.badgingLines.join('\n'), '  '));
  log('');
  log('APK 内容自检:');
  for (const entry of checks.apkChecks.entries) log('  ✓ ' + entry);
  log('');
  log('中间产物: ' + BUILD_DIR + (OPTIONS.clean ? '（已清理）' : '（--clean 可清理）'));
  log('安装: adb install -r "' + result.path + '"');
  log('      或把 APK 拷到手机点击安装（需允许安装未知应用）');
}

main().catch((error) => {
  console.error('');
  console.error('✗ 构建失败：' + (error && error.message ? error.message : String(error)));
  if (!(error instanceof BuildError) && error && error.stack) console.error(error.stack);
  console.error('');
  console.error('中间产物保留在 ' + BUILD_DIR + ' 便于排查。');
  process.exit(1);
});
