/**
 * 打包成免安装的 Windows 绿色版：dist/TingMuni/TingMuni.exe
 * 不依赖 npm —— 直接从镜像下载官方 Electron 运行时，解压后把 app 塞进 resources/app。
 *
 * 用法：node tools/build-electron.mjs [--skip-download]
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VERSION = process.env.ELECTRON_VERSION || '33.2.1';
const APP_VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version || '1.0.0';
const APP_VERSION4 = (() => {
  const parts = String(APP_VERSION).split('.');
  while (parts.length < 4) parts.push('0');
  return parts.slice(0, 4).join('.');
})();
const ZIP_NAME = `electron-v${VERSION}-win32-x64.zip`;
const ZIP_URL = `https://registry.npmmirror.com/-/binary/electron/v${VERSION}/${ZIP_NAME}`;
const CACHE = path.join(ROOT, 'tools', '.cache', ZIP_NAME);
const RCEDIT = path.join(ROOT, 'tools', '.cache', 'rcedit-x64.exe');
const DIST = path.join(ROOT, 'dist');
const EXE_NAME = 'TingMuni.exe';
const SKIP_DOWNLOAD = process.argv.includes('--skip-download');
const SKIP_FFMPEG = process.argv.includes('--no-ffmpeg');

function findOnPath(exe) {
  try {
    const r = spawnSync('where', [exe], { encoding: 'utf8', windowsHide: true });
    if (r.status !== 0) return '';
    return (r.stdout || '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean)[0] || '';
  } catch {
    return '';
  }
}

/** --out <目录> 可以指到工作区外面（工作区目录的权限会让 Chromium 起不来，见 README） */
function argValue(name) {
  const i = process.argv.indexOf(name);
  return i > 0 && process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[i + 1] : '';
}
const OUT = argValue('--out') ? path.resolve(argValue('--out')) : path.join(DIST, 'TingMuni');

const log = (...a) => console.log(...a);

function run(cmd, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: 'ignore', windowsHide: true });
    child.on('error', (e) => reject(new Error(`无法执行 ${cmd}: ${e.message}`)));
    child.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`${cmd} 退出码 ${code}`))));
  });
}

async function download(url, dest) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok) throw new Error(`下载 Electron 失败：HTTP ${res.status} ${url}`);
  const total = Math.round(Number(res.headers.get('content-length') || 0) / 1048576);
  log(`  下载 ${ZIP_NAME}（${total || '?'} MB）…`);
  const tmp = `${dest}.part`;
  await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(tmp));
  fs.renameSync(tmp, dest);
  log(`  下载完成：${(fs.statSync(dest).size / 1048576).toFixed(1)} MB`);
}

/** rcedit 用来把图标/版本信息写进 exe（Electron 自己不带这个能力） */
async function ensureRcedit() {
  if (fs.existsSync(RCEDIT)) return true;
  const urls = [
    'https://ghproxy.net/https://github.com/electron/rcedit/releases/download/v2.0.0/rcedit-x64.exe',
    'https://github.com/electron/rcedit/releases/download/v2.0.0/rcedit-x64.exe',
  ];
  for (const url of urls) {
    try {
      await download(url, RCEDIT);
      return true;
    } catch {
      fs.rmSync(RCEDIT, { force: true });
    }
  }
  log('  ⚠ 拿不到 rcedit，跳过图标写入（不影响运行）');
  return false;
}

function copy(src, dest) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.cpSync(src, dest, { recursive: true });
}

function dirSize(dir) {
  let total = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    total += entry.isDirectory() ? dirSize(p) : fs.statSync(p).size;
  }
  return total;
}

async function main() {
  // 1) 拿 Electron 运行时
  if (!fs.existsSync(CACHE)) {
    if (SKIP_DOWNLOAD) throw new Error(`缺少运行时缓存：${CACHE}`);
    await download(ZIP_URL, CACHE);
  } else {
    log(`  使用已缓存的运行时：${(fs.statSync(CACHE).size / 1048576).toFixed(1)} MB`);
  }

  // 2) 解压
  fs.mkdirSync(DIST, { recursive: true });
  // 解压目录放在输出目录的同一个父目录下：同盘 rename 不会带走别处的继承权限
  // （在 DSH 会话工作区里解压再搬走，会把工作区那条 Everyone DENY(DELETE_CHILD) 一起搬过去，
  //  而 Chromium 内核遇到这条权限会直接中止启动）
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  const STAGE = path.join(path.dirname(OUT), `.stage-electron-${Date.now()}`);
  fs.rmSync(STAGE, { recursive: true, force: true });
  fs.mkdirSync(STAGE, { recursive: true });
  log('  解压 Electron …');
  await run('tar', ['-xf', CACHE, '-C', STAGE]);
  if (!fs.existsSync(path.join(STAGE, 'electron.exe'))) throw new Error('解压后没有找到 electron.exe');
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.renameSync(STAGE, OUT);

  // 3) 换名字
  const oldExe = path.join(OUT, 'electron.exe');
  if (fs.existsSync(oldExe)) fs.renameSync(oldExe, path.join(OUT, EXE_NAME));
  const finalExe = path.join(OUT, EXE_NAME);

  // 4) 把程序放进 resources/app
  log('  复制程序文件 …');
  const APP = path.join(OUT, 'resources', 'app');
  fs.rmSync(APP, { recursive: true, force: true });
  fs.mkdirSync(APP, { recursive: true });
  for (const entry of fs.readdirSync(path.join(ROOT, 'desktop'))) {
    copy(path.join(ROOT, 'desktop', entry), path.join(APP, entry));
  }
  copy(path.join(ROOT, 'server.mjs'), path.join(APP, 'server.mjs'));
  copy(path.join(ROOT, 'lib'), path.join(APP, 'lib'));
  copy(path.join(ROOT, 'web'), path.join(APP, 'web'));
  const icon = path.join(ROOT, 'icons', 'app.ico');
  if (fs.existsSync(icon)) copy(icon, path.join(APP, 'icon.ico'));
  // 主题色图标变体：icon-blue.ico / icon-cyan.ico ...
  const iconDir = path.join(ROOT, 'icons');
  if (fs.existsSync(iconDir)) copy(iconDir, path.join(APP, 'icons'));
  copy(path.join(ROOT, 'README.md'), path.join(APP, 'README.md'));

  // 4.2) 内置 ffmpeg / ffprobe，安装后无需再单独配置
  if (!SKIP_FFMPEG) {
    const ffmpegSrc = process.env.XJ_FFMPEG || findOnPath('ffmpeg.exe') || 'D:\\Tools\\ffmpeg\\bin\\ffmpeg.exe';
    const ffprobeSrc =
      process.env.XJ_FFPROBE ||
      (ffmpegSrc ? path.join(path.dirname(ffmpegSrc), 'ffprobe.exe') : '') ||
      findOnPath('ffprobe.exe') ||
      'D:\\Tools\\ffmpeg\\bin\\ffprobe.exe';
    if (!fs.existsSync(ffmpegSrc) || !fs.existsSync(ffprobeSrc)) {
      throw new Error('找不到 ffmpeg/ffprobe，无法内置；请设置 XJ_FFMPEG / XJ_FFPROBE，或加 --no-ffmpeg 跳过');
    }
    const ffDest = path.join(OUT, 'ffmpeg', 'bin');
    fs.mkdirSync(ffDest, { recursive: true });
    copy(ffmpegSrc, path.join(ffDest, 'ffmpeg.exe'));
    copy(ffprobeSrc, path.join(ffDest, 'ffprobe.exe'));
    const distRoot = path.resolve(path.dirname(ffmpegSrc), '..');
    for (const name of ['LICENSE', 'README.txt']) {
      const src = path.join(distRoot, name);
      if (fs.existsSync(src)) copy(src, path.join(OUT, 'ffmpeg', name));
    }
    log(`  内置 ffmpeg：${(fs.statSync(ffmpegSrc).size / 1048576).toFixed(0)} MB + ${(fs.statSync(ffprobeSrc).size / 1048576).toFixed(0)} MB`);
  } else {
    log('  已跳过内置 ffmpeg（--no-ffmpeg）');
  }

  // 4.5) 把图标和版本信息写进 exe（Explorer 里显示的就是它）
  if (fs.existsSync(icon) && (await ensureRcedit())) {
    log('  写入 exe 图标与版本信息 …');
    try {
      await run(RCEDIT, [finalExe, '--set-icon', icon]);
      await run(RCEDIT, [
        finalExe,
        '--set-version-string', 'ProductName', 'TingMuni',
        '--set-version-string', 'FileDescription', 'TingMuni（Daze）· 音乐切片',
        '--set-version-string', 'CompanyName', 'Daze',
        '--set-file-version', APP_VERSION4,
        '--set-product-version', APP_VERSION,
      ]);
    } catch (e) {
      log(`  ⚠ 图标写入失败（不影响运行）：${e.message}`);
    }
  }

  // 5) 附一张说明
  fs.writeFileSync(
    path.join(OUT, '使用说明.txt'),
    [
      `TingMuni（Daze）v${APP_VERSION} · 绿色版`,
      '',
      '双击「TingMuni.exe」即可启动，不需要安装、不需要管理员权限。',
      '',
      '· 曲库、缓存保存在 data\\，下载保存在 downloads\\，背景主题在 backdrops\\；整个文件夹拷走就能带走全部数据。',
      '· 已内置 ffmpeg / ffprobe（ffmpeg\\bin\\），无需另行安装。',
      '· 内置 ffmpeg 为 GPL v3 构建，许可证和构建信息见 ffmpeg\\LICENSE、ffmpeg\\README.txt。',
      '· 下载目录默认是 data\\downloads，可在界面「设置」里改。',
      '· 想卸载：直接删掉整个文件夹。',
      '',
      `Electron 运行时版本：v${VERSION}`,
      `应用版本：v${APP_VERSION}`,
    ].join('\r\n'),
    'utf8',
  );

  const size = dirSize(OUT);
  log('');
  log(`✅ 打包完成：${OUT}`);
  log(`   可执行文件：${EXE_NAME}`);
  log(`   体积：${(size / 1048576).toFixed(0)} MB`);
  if (/[\\/]sessions[\\/]/.test(OUT)) {
    log('');
    log('⚠ 注意：输出目录在当前 DSH 会话工作区里。工作区带了一条禁止删除子项的继承权限，');
    log('  Chromium 内核会在启动时直接中止（退出码 0x80000003）。请把整个文件夹复制到');
    log('  工作区外面（例如 D:\\Tools\\）再从那里双击启动。');
  }
}

main().catch((e) => {
  console.error('❌ 打包失败：', e.message);
  process.exit(1);
});
