// 证据指纹：把「会影响产物内容」的输入收敛成一个 sha256，供 snapshot 缓存与 verify 证据校验共用。
// 判据（spec/07 §6.5）：证据必须绑定构建指纹——内容未变时复用上次证据，内容变了必须重跑；
// 只绑 HEAD 不够（文档提交会让证据假过期），只绑时间也不够（源码回退会假绿）。
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const SKIP_DIRS = new Set(['node_modules', '.git', 'shots', '.snapshot-check', '.releases', '.apk', '.candidates', 'dist']);

/** 递归收集 dir 下文件（跳过构建产物与依赖目录），返回相对 root 的 posix 路径。 */
export function walkFiles(root, dir, out = []) {
  const abs = join(root, dir);
  let entries;
  try {
    entries = readdirSync(abs, { withFileTypes: true });
  } catch (error) {
    return out;
  }
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const rel = dir ? dir + '/' + entry.name : entry.name;
    if (entry.isDirectory()) walkFiles(root, rel, out);
    else if (entry.isFile()) out.push(rel);
  }
  return out;
}

/** 单文件 sha256（十六进制）。 */
export function sha256File(file) {
  return createHash('sha256').update(readFileSync(file)).digest('hex');
}

/**
 * 计算一组输入的指纹。
 * files: 相对 root 的 posix 路径数组（会去重、排序）。
 * 返回 { hash, files, bytes }；hash 由「路径 + 长度 + 内容」拼接后 sha256，路径变动也算变化。
 */
export function fingerprintFiles(root, files) {
  const unique = Array.from(new Set(files)).sort();
  const hash = createHash('sha256');
  let bytes = 0;
  for (const rel of unique) {
    let data;
    try {
      data = readFileSync(join(root, rel));
    } catch (error) {
      hash.update('missing:' + rel + '\0');
      continue;
    }
    bytes += data.length;
    hash.update(rel + '\0' + data.length + '\0');
    hash.update(data);
  }
  return { hash: hash.digest('hex'), files: unique.length, bytes };
}

/** 渲染输入：src + public + 快照工具自身 + package.json + game-forge 套件版本。 */
export function renderInputs(root) {
  const files = [];
  for (const dir of ['src', 'public']) files.push(...walkFiles(root, dir));
  for (const rel of ['tools/snapshot.mjs', 'tools/lib/common.mjs', 'tools/lib/evidence.mjs', 'package.json']) {
    try {
      statSync(join(root, rel));
      files.push(rel);
    } catch (error) { /* 可缺省 */ }
  }
  // 套件版本参与指纹：assets 来自 game-forge，升级 kit 可能改变像素。
  for (const rel of ['node_modules/game-forge/package.json', '../game-forge/package.json']) {
    try {
      const pkg = JSON.parse(readFileSync(join(root, rel), 'utf8'));
      files.push(rel);
      void pkg;
      break;
    } catch (error) { /* 没有套件时只靠本仓库输入 */ }
  }
  return fingerprintFiles(root, files);
}

/** 测试输入：test/*.test.js + src + package.json（改测试或源码都必须重跑测试）。 */
export function testInputs(root) {
  const files = ['package.json'];
  try {
    for (const entry of readdirSync(join(root, 'test'))) {
      if (entry.endsWith('.test.js')) files.push('test/' + entry);
    }
  } catch (error) { /* 测试目录不存在时为空 */ }
  files.push(...walkFiles(root, 'src'));
  return fingerprintFiles(root, files);
}

/** 以 posix 风格返回相对路径（Windows 下 git 风格输出用）。 */
export function toPosix(path) {
  return path.split('\\').join('/');
}

export { relative };
