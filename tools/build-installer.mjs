/**
 * 生成 Windows 安装包：
 *   node tools/build-installer.mjs
 *   node tools/build-installer.mjs --skip-portable
 *
 * 需要 Inno Setup 6。脚本会优先使用环境变量 ISCC、
 * tools/.cache/inno/ISCC.exe，或常见安装目录里的 ISCC.exe。
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version || '1.0.0';
const VERSION4 = (() => {
  const parts = String(VERSION).split('.');
  while (parts.length < 4) parts.push('0');
  return parts.slice(0, 4).join('.');
})();
const PORTABLE = path.join(ROOT, 'dist', 'TingMuni');
const OUT_FILE = path.join(ROOT, 'dist', `TingMuni-Setup-${VERSION}.exe`);

function run(cmd, args) {
  const result = spawnSync(cmd, args, { cwd: ROOT, stdio: 'inherit', windowsHide: true });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

function findISCC() {
  const candidates = [
    process.env.ISCC,
    path.join(ROOT, 'tools', '.cache', 'inno', 'ISCC.exe'),
    'C:\\Program Files (x86)\\Inno Setup 6\\ISCC.exe',
    'C:\\Program Files\\Inno Setup 6\\ISCC.exe',
  ];
  for (const candidate of candidates) {
    if (candidate && fs.existsSync(candidate)) return candidate;
  }
  return '';
}

const skipPortable = process.argv.includes('--skip-portable');
if (!skipPortable || !fs.existsSync(path.join(PORTABLE, 'TingMuni.exe'))) {
  console.log('1/2 打包绿色版…');
  run(process.execPath, [path.join(ROOT, 'tools', 'build-electron.mjs')]);
}

const iscc = findISCC();
if (!iscc) {
  console.error('找不到 ISCC.exe。请安装 Inno Setup 6，或把 ISCC.exe 放到 tools/.cache/inno/ 下。');
  process.exit(1);
}

console.log('2/2 生成安装包…');
run(iscc, [`/DMyAppVersion=${VERSION}`, `/DMyAppVersion4=${VERSION4}`, path.join(ROOT, 'installer.iss')]);

if (!fs.existsSync(OUT_FILE)) {
  console.error('安装包未生成');
  process.exit(1);
}
const hash = crypto.createHash('sha256').update(fs.readFileSync(OUT_FILE)).digest('hex');
fs.writeFileSync(`${OUT_FILE}.sha256`, `${hash}  ${path.basename(OUT_FILE)}\n`, 'utf8');
console.log(`✅ 安装包：${OUT_FILE}`);
console.log(`   大小：${(fs.statSync(OUT_FILE).size / 1048576).toFixed(1)} MB`);
console.log(`   SHA256：${hash}`);
