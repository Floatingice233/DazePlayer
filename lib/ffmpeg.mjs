import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { CACHE_DIR, loadConfig, saveConfig } from './config.mjs';

let FFMPEG = null;
let FFPROBE = null;

const TMP = path.join(CACHE_DIR, 'tmp');
const EXE_DIR = path.dirname(process.execPath || '');
const BUNDLED_FFMPEG = [
  EXE_DIR && path.join(EXE_DIR, 'ffmpeg.exe'),
  EXE_DIR && path.join(EXE_DIR, 'ffmpeg', 'bin', 'ffmpeg.exe'),
  EXE_DIR && path.join(EXE_DIR, 'ffmpeg', 'ffmpeg.exe'),
].filter(Boolean);
const BUNDLED_FFPROBE = [
  EXE_DIR && path.join(EXE_DIR, 'ffprobe.exe'),
  EXE_DIR && path.join(EXE_DIR, 'ffmpeg', 'bin', 'ffprobe.exe'),
  EXE_DIR && path.join(EXE_DIR, 'ffmpeg', 'ffprobe.exe'),
].filter(Boolean);
const PATH_CANDIDATES = [
  'ffmpeg',
  'D:\\Tools\\ffmpeg\\bin\\ffmpeg.exe',
  'C:\\ffmpeg\\bin\\ffmpeg.exe',
  'C:\\Program Files\\ffmpeg\\bin\\ffmpeg.exe',
];

function tmpName(ext) {
  fs.mkdirSync(TMP, { recursive: true });
  return path.join(TMP, `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}.${ext}`);
}

/**
 * 子进程一律用「文件重定向」而不是管道：
 * 某些受限环境（如 Windows 沙箱）不允许给子进程开匿名管道，会导致 spawn EPERM。
 */
function exec(bin, args, { stdoutFile } = {}) {
  return new Promise((resolve, reject) => {
    const errFile = tmpName('log');
    const errFd = fs.openSync(errFile, 'w');
    const outFd = stdoutFile ? fs.openSync(stdoutFile, 'w') : -1;
    const stdio = ['ignore', stdoutFile ? outFd : 'ignore', errFd];
    let child;
    try {
      child = spawn(bin, args, { stdio, windowsHide: true });
    } catch (e) {
      fs.closeSync(errFd);
      if (outFd >= 0) fs.closeSync(outFd);
      fs.rmSync(errFile, { force: true });
      reject(new Error(`无法启动 ${path.basename(bin)}：${e.code || e.message}`));
      return;
    }
    const done = () => {
      try {
        fs.closeSync(errFd);
      } catch {}
      if (outFd >= 0) {
        try {
          fs.closeSync(outFd);
        } catch {}
      }
    };
    child.on('error', (e) => {
      done();
      fs.rmSync(errFile, { force: true });
      reject(new Error(`无法启动 ${path.basename(bin)}：${e.code || e.message}`));
    });
    child.on('close', (code) => {
      done();
      let err = '';
      try {
        err = fs.readFileSync(errFile, 'utf8');
      } catch {}
      fs.rmSync(errFile, { force: true });
      if (code === 0) {
        resolve(err);
        return;
      }
      const tail = err.trim().split('\n').slice(-4).join(' | ').slice(0, 600);
      const e = new Error(`ffmpeg 执行失败(exit ${code})：${tail || '没有更多信息'}`);
      e.stderr = err;
      reject(e);
    });
  });
}

function canRun(bin) {
  return new Promise((resolve) => {
    let child;
    try {
      child = spawn(bin, ['-version'], { stdio: 'ignore', windowsHide: true });
    } catch {
      resolve(false);
      return;
    }
    child.on('error', () => resolve(false));
    child.on('close', (code) => resolve(code === 0));
  });
}

export async function resolveBinaries() {
  if (FFMPEG && FFPROBE) return { ffmpeg: FFMPEG, ffprobe: FFPROBE };
  const cfg = loadConfig();
  const configuredFfmpeg = cfg.ffmpeg && path.isAbsolute(cfg.ffmpeg) ? cfg.ffmpeg : '';
  const ffmpegCandidates = [
    process.env.XJ_FFMPEG || '',
    configuredFfmpeg,
    ...BUNDLED_FFMPEG,
    cfg.ffmpeg || '',
    ...PATH_CANDIDATES,
  ].filter(Boolean);
  for (const bin of ffmpegCandidates) {
    if (await canRun(bin)) {
      FFMPEG = bin;
      break;
    }
  }
  const probeCandidates = [
    process.env.XJ_FFPROBE || '',
    cfg.ffprobe && path.isAbsolute(cfg.ffprobe) ? cfg.ffprobe : '',
    FFMPEG ? path.join(path.dirname(FFMPEG), 'ffprobe.exe') : '',
    ...BUNDLED_FFPROBE,
    cfg.ffprobe || '',
    'ffprobe',
  ].filter(Boolean);
  for (const bin of probeCandidates) {
    if (await canRun(bin)) {
      FFPROBE = bin;
      break;
    }
  }
  if (!FFMPEG || !FFPROBE) {
    throw new Error('找不到 ffmpeg/ffprobe：请把它们放进 PATH，或在 config.json 里写明绝对路径');
  }
  if (cfg.ffmpeg !== FFMPEG || cfg.ffprobe !== FFPROBE) {
    saveConfig({ ffmpeg: FFMPEG, ffprobe: FFPROBE });
  }
  return { ffmpeg: FFMPEG, ffprobe: FFPROBE };
}

export function headerArgs(headers) {
  if (!headers || !Object.keys(headers).length) return [];
  const lines = Object.entries(headers)
    .map(([k, v]) => `${k}: ${v}`)
    .join('\r\n');
  return ['-headers', `${lines}\r\n`];
}

/** 跑一条 ffmpeg 命令（用于截帧等一次性操作） */
export async function runFfmpeg(args) {
  const { ffmpeg } = await resolveBinaries();
  return exec(ffmpeg, args);
}

export function isRemote(input) {
  return /^https?:\/\//i.test(input);
}

/**
 * 安卓内置的 ffmpeg / ffprobe 没有编译 https 协议，直接喂远程地址会报 Protocol not found。
 * 这里先用 Node 的 fetch 把音频下载到本地临时文件，再交给 ffmpeg 处理；返回的 cleanup 负责删除临时文件。
 * 桌面版 ffmpeg 自带 https，保持原来的直连行为。
 */
export async function localizeInput(input, headers) {
  // XJ_LOCALIZE_INPUT=1 用于在桌面上模拟安卓的下载回退，方便测试
  if (!isRemote(input) || (process.platform !== 'android' && process.env.XJ_LOCALIZE_INPUT !== '1')) {
    return { input, cleanup: () => {} };
  }
  const file = tmpName('input');
  try {
    const res = await fetch(input, { headers: headers || {}, redirect: 'follow' });
    if (!res.ok || !res.body) throw new Error(`下载音频失败：HTTP ${res.status}`);
    await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(file));
    return {
      input: file,
      cleanup: () => {
        try {
          fs.rmSync(file, { force: true });
        } catch {}
      },
    };
  } catch (e) {
    try {
      fs.rmSync(file, { force: true });
    } catch {}
    throw e;
  }
}

export async function probe(input, headers) {
  const { ffprobe } = await resolveBinaries();
  const src = await localizeInput(input, headers);
  const remote = isRemote(src.input);
  const outFile = tmpName('json');
  const args = ['-v', 'error', ...(remote ? headerArgs(headers) : []), '-print_format', 'json', '-show_format', '-show_streams'];
  if (remote) args.push('-rw_timeout', '25000000');
  args.push('-i', src.input);
  try {
    await exec(ffprobe, args, { stdoutFile: outFile });
    const info = JSON.parse(fs.readFileSync(outFile, 'utf8'));
    const audio = (info.streams || []).find((s) => s.codec_type === 'audio');
    const video = (info.streams || []).find((s) => s.codec_type === 'video');
    const duration = Number(info.format?.duration || audio?.duration || video?.duration || 0);
    return {
      duration: Number.isFinite(duration) ? duration : 0,
      format: info.format?.format_name || '',
      bitrate: Number(info.format?.bit_rate || 0),
      tags: info.format?.tags || {},
      audio: audio ? { codec: audio.codec_name, sampleRate: Number(audio.sample_rate), channels: audio.channels } : null,
      video: video ? { codec: video.codec_name, width: video.width, height: video.height } : null,
      size: Number(info.format?.size || 0),
    };
  } catch (e) {
    throw new Error(`无法解析媒体（${e.message.slice(0, 200)}）`);
  } finally {
    fs.rmSync(outFile, { force: true });
    src.cleanup();
  }
}

/**
 * 解码为 4kHz 单声道 PCM 落地，再流式读回来按 100ms 一桶取峰值。
 * 产出 0..1 的波形数组，供前端画图。
 */
export async function waveform(input, { headers, pointsPerSecond = 10, maxSeconds = 7200 } = {}) {
  const { ffmpeg } = await resolveBinaries();
  const src = await localizeInput(input, headers);
  const remote = isRemote(src.input);
  const rate = 4000;
  const perBucket = Math.max(1, Math.round(rate / pointsPerSecond));
  const pcmFile = tmpName('pcm');
  const args = [
    '-nostdin', '-y', '-v', 'error', ...(remote ? headerArgs(headers) : []),
    '-i', src.input,
    '-vn', '-ac', '1', '-ar', String(rate), '-t', String(maxSeconds),
    '-f', 's16le', pcmFile,
  ];

  try {
    await exec(ffmpeg, args);
    const peaks = [];
    let leftover = Buffer.alloc(0);
    let bucketMax = 0;
    let bucketCount = 0;
    let totalSamples = 0;

    await new Promise((resolve, reject) => {
      const rs = fs.createReadStream(pcmFile, { highWaterMark: 1 << 18 });
      rs.on('data', (chunk) => {
        let buf = leftover.length ? Buffer.concat([leftover, chunk]) : chunk;
        const usable = buf.length - (buf.length % 2);
        for (let i = 0; i < usable; i += 2) {
          const v = Math.abs(buf.readInt16LE(i));
          if (v > bucketMax) bucketMax = v;
          bucketCount += 1;
          totalSamples += 1;
          if (bucketCount >= perBucket) {
            peaks.push(bucketMax / 32768);
            bucketMax = 0;
            bucketCount = 0;
          }
        }
        leftover = usable === buf.length ? Buffer.alloc(0) : buf.subarray(usable);
      });
      rs.on('error', reject);
      rs.on('end', resolve);
    });

    if (bucketCount > 0) peaks.push(bucketMax / 32768);
    const duration = totalSamples / rate;
    return {
      pointsPerSecond,
      duration,
      truncated: duration >= maxSeconds - 1,
      peaks: normalize(peaks),
    };
  } finally {
    fs.rmSync(pcmFile, { force: true });
    src.cleanup();
  }
}

function normalize(peaks) {
  const max = peaks.reduce((m, v) => (v > m ? v : m), 0) || 1;
  const gain = max > 0.02 ? 1 / max : 1;
  return peaks.map((v) => Math.round(Math.min(1, v * gain) * 1000) / 1000);
}

const CODEC_ARGS = {
  m4a: { copy: ['-c', 'copy'], exact: ['-c:a', 'aac', '-b:a', '192k'] },
  mp3: { copy: ['-c:a', 'libmp3lame', '-b:a', '192k'], exact: ['-c:a', 'libmp3lame', '-b:a', '192k'] },
  flac: { copy: ['-c:a', 'flac'], exact: ['-c:a', 'flac'] },
  wav: { copy: ['-c:a', 'pcm_s16le'], exact: ['-c:a', 'pcm_s16le'] },
};

export async function exportClip({ input, headers, start, end, format = 'm4a', mode = 'fast', outPath, title, artist }) {
  const { ffmpeg } = await resolveBinaries();
  const src = await localizeInput(input, headers);
  const hdr = isRemote(src.input) ? headerArgs(headers) : [];
  const fmt = CODEC_ARGS[format] ? format : 'm4a';
  const codec = CODEC_ARGS[fmt][mode === 'exact' ? 'exact' : 'copy'];
  const dur = Math.max(0.2, end - start);
  const args = ['-nostdin', '-y', '-v', 'error'];
  if (mode === 'exact') {
    args.push(...hdr, '-i', src.input, '-ss', String(start), '-t', String(dur));
  } else {
    args.push('-ss', String(start), ...hdr, '-i', src.input, '-t', String(dur));
  }
  args.push('-vn', ...codec);
  if (title) args.push('-metadata', `title=${title}`);
  if (artist) args.push('-metadata', `artist=${artist}`);
  if (fmt === 'm4a') args.push('-movflags', '+faststart');
  if (fmt === 'flac' || fmt === 'wav') args.push('-f', fmt);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  args.push(outPath);
  try {
    await exec(ffmpeg, args);
    const st = fs.statSync(outPath);
    return { path: outPath, size: st.size, format: fmt, mode, start, end, duration: dur };
  } finally {
    src.cleanup();
  }
}

export function uniquePath(dir, base, ext) {
  fs.mkdirSync(dir, { recursive: true });
  let candidate = path.join(dir, `${base}.${ext}`);
  let i = 2;
  while (fs.existsSync(candidate)) {
    candidate = path.join(dir, `${base} (${i}).${ext}`);
    i += 1;
  }
  return candidate;
}
