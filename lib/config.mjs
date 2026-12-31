import fs from 'node:fs';
import path from 'node:path';

/** 代码所在目录（打包后是只读的 app 目录） */
export const ROOT = path.resolve(import.meta.dirname, '..');
export const WEB_DIR = path.join(ROOT, 'web');

/**
 * 可写目录：默认就是代码目录（脚本方式运行时）。
 * 桌面版会通过 XJ_USER_DIR 指到 exe 旁边的 data 目录，避免往只读的 app 里写东西。
 */
export const USER_DIR = process.env.XJ_USER_DIR ? path.resolve(process.env.XJ_USER_DIR) : ROOT;

export const DATA_DIR = path.join(USER_DIR, 'data');
export const MEDIA_DIR = path.join(USER_DIR, 'media');
export const CACHE_DIR = path.join(DATA_DIR, 'cache');
export const CONFIG_FILE = path.join(USER_DIR, 'config.json');

const DEFAULT_CONFIG = {
  port: 8787,
  host: '127.0.0.1',
  downloadDir: path.join(USER_DIR, 'downloads'),
  /** 用户是否手动改过下载目录；没改过的话，程序目录搬走后自动跟着走 */
  downloadDirCustom: false,
  /** 导出默认格式：m4a(原样拷贝) / mp3 / flac / wav */
  exportFormat: 'm4a',
  /** 导出默认切法：fast(关键帧对齐的极速切) / exact(重编码，切点精确) */
  exportMode: 'fast',
  ffmpeg: '',
  ffprobe: '',
  /** 可选：B站 Cookie（含 SESSDATA），填了才能读 AI 字幕 */
  bilibiliCookie: '',
  /** 可选：网易云 / QQ / 酷狗 的登录 Cookie，填了才可能拿到高品质与付费曲目 */
  neteaseCookie: '',
  qqCookie: '',
  kugouCookie: '',
  /** 默认音质偏好：auto / lossless / high / standard */
  defaultQuality: 'auto',
  /** 主题色（同时决定应用图标配色） */
  themeColor: 'blue',
  /** 在任务栏显示当前歌词（置顶小窗覆盖在任务栏上） */
  taskbarLyrics: false,
  /** 任务栏歌词区域最大宽度（像素），超出后滚动 */
  taskbarLyricWidth: 380,
  /** 任务栏歌词字号倍率（1 = 15px） */
  taskbarLyricFontScale: 1.5,
  /** 任务栏功能图标倍率（1 = 22.5px，不含应用 Logo） */
  taskbarLyricIconScale: 1.15,
  /** 可选：本地语音识别用的模型（tiny/base/small） */
  asrModel: 'base',
  /** 关闭窗口时缩到托盘继续播放（false = 直接退出） */
  closeToTray: true,
  /** 其他播放器播放时自动暂停（让路） */
  yieldToOtherPlayers: true,
  /** 界面偏好：主题、背景模式、亚克力强度、音量、播放模式、倍速 */
  theme: 'auto',
  background: 'none',
  glass: 60,
  volume: 0.9,
  playMode: 'loop-all',
  rate: 1,
  /** 旧版配置没有这个字段；首次升级时从浏览器 localStorage 迁移一次 */
  prefsVersion: 0,
};

let cached = null;

export function loadConfig() {
  if (cached) return cached;
  let user = {};
  try {
    user = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
  } catch {
    user = {};
  }
  cached = { ...DEFAULT_CONFIG, ...user };
  if (!cached.downloadDirCustom) cached.downloadDir = path.join(USER_DIR, 'downloads');
  return cached;
}

export function saveConfig(patch = {}) {
  const next = { ...loadConfig(), ...patch };
  cached = next;
  const tmp = `${CONFIG_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(next, null, 2), 'utf8');
  fs.renameSync(tmp, CONFIG_FILE);
  return next;
}

export function ensureDirs() {
  for (const dir of [DATA_DIR, MEDIA_DIR, CACHE_DIR, loadConfig().downloadDir]) {
    fs.mkdirSync(dir, { recursive: true });
  }
  fs.mkdirSync(path.join(CACHE_DIR, 'waveform'), { recursive: true });
  fs.mkdirSync(path.join(CACHE_DIR, 'covers'), { recursive: true });
  fs.mkdirSync(path.join(CACHE_DIR, 'tmp'), { recursive: true });
}
