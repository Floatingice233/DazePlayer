#!/usr/bin/env node
/**
 * 构建 TingMuni 安卓调试包。
 *
 * 依赖（首次准备一次即可）：
 *   tools/.cache/android/nodejs-mobile/bin/<abi>/libnode.so
 *   tools/.cache/android/ffmpeg/ffmpeg 与 ffprobe（仅 arm64-v8a）
 *   D:\Tools\Android\jdk21（或 tools/.cache/android/jdk21/...，或设置 JAVA_HOME）
 *   D:\Tools\Android\sdk（或设置 ANDROID_HOME）
 *   D:\Tools\Android\gradle\gradle-8.11.1\bin\gradle.bat（或 tools/.cache/android/gradle/...，或设置 GRADLE_BIN）
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ANDROID = path.join(ROOT, 'android');
const CACHE = path.join(ROOT, 'tools', '.cache', 'android');
const MAIN = path.join(ANDROID, 'app', 'src', 'main');
const ASSETS_APP = path.join(MAIN, 'assets', 'app');
const JNI = path.join(MAIN, 'jniLibs');

function log(message) {
  console.log(`[android] ${message}`);
}

function copyIfExists(src, dest, label) {
  if (!fs.existsSync(src)) {
    console.warn(`[android] 缺少 ${label || src}，跳过`);
    return false;
  }
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(src, dest);
  return true;
}

function copyTree(src, dest) {
  fs.rmSync(dest, { recursive: true, force: true });
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.cpSync(src, dest, { recursive: true });
}

log('同步前端与后端到 assets/app');
copyTree(path.join(ROOT, 'web'), path.join(ASSETS_APP, 'web'));
copyTree(path.join(ROOT, 'lib'), path.join(ASSETS_APP, 'lib'));
copyIfExists(path.join(ROOT, 'server.mjs'), path.join(ASSETS_APP, 'server.mjs'));
copyIfExists(path.join(ROOT, 'package.json'), path.join(ASSETS_APP, 'package.json'));
copyIfExists(path.join(ANDROID, 'bootstrap.mjs'), path.join(ASSETS_APP, 'android-bootstrap.mjs'));

log('同步 Node 运行时');
for (const abi of ['arm64-v8a', 'x86_64']) {
  copyIfExists(
    path.join(CACHE, 'nodejs-mobile', 'bin', abi, 'libnode.so'),
    path.join(JNI, abi, 'libnode.so'),
    `nodejs-mobile ${abi}`,
  );
}

log('同步 Android ffmpeg / ffprobe（arm64-v8a）');
copyIfExists(
  path.join(CACHE, 'ffmpeg', 'ffmpeg'),
  path.join(JNI, 'arm64-v8a', 'libffmpeg_cli.so'),
  'Android ffmpeg',
);
copyIfExists(
  path.join(CACHE, 'ffmpeg', 'ffprobe'),
  path.join(JNI, 'arm64-v8a', 'libffprobe_cli.so'),
  'Android ffprobe',
);

log('同步 ffmpeg 许可证与图标');
copyIfExists(
  path.join(CACHE, 'ffmpeg', 'LGPL-2.1.txt'),
  path.join(MAIN, 'assets', 'licenses', 'FFmpeg-LGPL-2.1.txt'),
  'FFmpeg LGPL 许可证',
);
copyIfExists(
  path.join(ROOT, 'icons', 'app.png'),
  path.join(MAIN, 'res', 'mipmap-xxxhdpi', 'ic_launcher.png'),
  '应用图标',
);

const env = { ...process.env };
// JDK / Gradle / Gradle 缓存放到 ASCII 路径：Windows 下 Java 从中文路径运行时
// 会出现临时目录 AccessDenied 等异常。
// 默认都放在 D:\Tools\Android 下；也可以用 ANDROID_TOOLS_DIR 指向别处。
const ANDROID_TOOLS = env.ANDROID_TOOLS_DIR || 'D:\\Tools\\Android';
const jdkCandidates = [
  path.join(ANDROID_TOOLS, 'jdk21'),
  'D:\\AndroidJdk21',
  path.join(CACHE, 'jdk21', 'jdk-21.0.13.1+2'),
];
const jdk = jdkCandidates.find((candidate) => fs.existsSync(candidate));
if (!env.JAVA_HOME && jdk) env.JAVA_HOME = jdk;
if (!env.ANDROID_HOME) {
  const toolsSdk = path.join(ANDROID_TOOLS, 'sdk');
  env.ANDROID_HOME = fs.existsSync(toolsSdk) ? toolsSdk : 'D:\\AndroidSdk';
}
if (!env.ANDROID_SDK_ROOT) env.ANDROID_SDK_ROOT = env.ANDROID_HOME;
if (!env.ANDROID_USER_HOME) env.ANDROID_USER_HOME = path.join(env.ANDROID_HOME, '.android');
if (!env.GRADLE_USER_HOME) {
  const toolsGradleHome = path.join(ANDROID_TOOLS, 'gradle-home');
  env.GRADLE_USER_HOME = fs.existsSync(toolsGradleHome)
    ? toolsGradleHome
    : fs.existsSync('D:\\AndroidGradleHome')
      ? 'D:\\AndroidGradleHome'
      : path.join(CACHE, 'gradle-home');
}
const buildTemp = path.join(ANDROID_TOOLS, 'temp');
fs.mkdirSync(buildTemp, { recursive: true });
env.TEMP = buildTemp;
env.TMP = buildTemp;

let gradle = env.GRADLE_BIN || '';
if (!gradle) {
  const gradleName = process.platform === 'win32' ? 'gradle.bat' : 'gradle';
  const candidates = [
    path.join(ANDROID_TOOLS, 'gradle', 'gradle-8.11.1', 'bin', gradleName),
    path.join('D:\\AndroidGradle', 'gradle-8.11.1', 'bin', gradleName),
    path.join(CACHE, 'gradle', 'gradle-8.11.1', 'bin', gradleName),
  ];
  gradle = candidates.find((candidate) => fs.existsSync(candidate)) || gradleName;
}

// Android Gradle Plugin 对含中文的项目路径会直接报错；用 ASCII 临时联接目录构建。
// 联接只改变 Gradle 看到的路径，源码和产物仍在工作区。
const buildLink = path.join(os.tmpdir(), `TingMuniAndroidBuild-${process.pid}`);
try {
  fs.symlinkSync(ANDROID, buildLink, 'junction');
} catch (e) {
  console.error(`[android] 无法创建临时构建目录：${e.message}`);
  process.exit(1);
}

function cleanupBuildLink() {
  try {
    if (fs.lstatSync(buildLink).isSymbolicLink()) fs.unlinkSync(buildLink);
  } catch {}
}

const args = [':app:assembleDebug', '--console=plain', '--no-daemon'];
log(`执行 Gradle：${gradle} ${args.join(' ')}`);
log(`Gradle 工作目录：${buildLink} -> ${ANDROID}`);

const child = spawn(gradle, args, {
  cwd: buildLink,
  env,
  stdio: 'inherit',
  shell: process.platform === 'win32',
});

child.on('close', (code) => {
  cleanupBuildLink();
  if (code !== 0) {
    console.error(`[android] 构建失败，退出码 ${code}`);
    process.exit(code || 1);
  }
  const apk = path.join(ANDROID, 'app', 'build', 'outputs', 'apk', 'debug', 'app-debug.apk');
  if (!fs.existsSync(apk)) {
    console.error('[android] 构建结束但没有找到 APK');
    process.exit(1);
  }
  const outDir = path.join(ROOT, 'release', 'android');
  fs.mkdirSync(outDir, { recursive: true });
  const out = path.join(outDir, 'TingMuni-Android1.0.0a.apk');
  fs.copyFileSync(apk, out);
  const stat = fs.statSync(out);
  log(`APK：${out}（${(stat.size / 1048576).toFixed(1)} MB）`);
});
