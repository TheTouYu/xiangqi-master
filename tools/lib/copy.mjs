// 跨平台目录复制：fs.cpSync(recursive) 在本机 Windows + Node v24.9 下、源路径含非 ASCII
// 字符（如 Desktop/游戏/...）时以 0xC0000409（STATUS_STACK_BUFFER_OVERRUN）原生崩溃；
// 实测 stardust-survivors 与 xiangqi-master 的 build 都因此中断（dist 只复制了前两个文件）。
// 统一用显式遍历 + copyFileSync，路径含中文稳定；单文件复制也会先建父目录。
import { copyFileSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';

/** 复制单个文件（自动建父目录），返回 1。 */
export function copyFile(from, to) {
  mkdirSync(dirname(to), { recursive: true });
  copyFileSync(from, to);
  return 1;
}

/** 递归复制文件或目录，返回复制文件数；不跟随符号链接。 */
export function copyTree(from, to) {
  const info = statSync(from);
  if (!info.isDirectory()) return copyFile(from, to);
  mkdirSync(to, { recursive: true });
  let count = 0;
  for (const name of readdirSync(from)) {
    const source = join(from, name);
    const target = join(to, name);
    const child = statSync(source);
    if (child.isDirectory()) count += copyTree(source, target);
    else if (child.isFile()) count += copyFile(source, target);
  }
  return count;
}
