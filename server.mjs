import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { spawn } from 'node:child_process';
import { loadConfig, saveConfig, ensureDirs, WEB_DIR, MEDIA_DIR, ROOT, CACHE_DIR, DATA_DIR, USER_DIR } from './lib/config.mjs';
import crypto from 'node:crypto';
import * as store from './lib/store.mjs';
import { resolveBinaries, probe, exportClip, uniquePath, runFfmpeg, headerArgs, localizeInput } from './lib/ffmpeg.mjs';
import { getStreamSpec, probeSource, getWaveform, invalidate, listQualities, defaultQualityPreference } from './lib/media.mjs';
import { PROVIDERS, detectProvider, resolveUrl, canonicalUrl } from './lib/providers/index.mjs';
import { parseLyrics, toLrc, fitToClip, fetchOnlineLyrics, fetchNeteaseLyrics, fetchQQLyrics, fetchKugouLyrics } from './lib/lyrics.mjs';
import { createJob, getJob, finishJob } from './lib/jobs.mjs';
import { transcribeTrack, asrStatus } from './lib/asr.mjs';
import * as stats from './lib/stats.mjs';
import { loadSession, saveSession } from './lib/session.mjs';
import {
  ensureLegacyTheme,
  activeBackdropFile,
  listThemes,
  getTheme,
  themeFilePath,
  createTheme,
  renameTheme,
  deleteTheme,
} from './lib/backdrops.mjs';
import { json, fail, readJson, readBody, uid, safeFileName, clamp, round } from './lib/util.mjs';

const APP_VERSION = (() => {
  if (process.env.XJ_APP_VERSION) return process.env.XJ_APP_VERSION;
  try {
    return JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version || '1.0.0';
  } catch {
    return '1.0.0';
  }
})();

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  // 本地音视频要给出正确的 MIME，否则浏览器会拒绝播放
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.flac': 'audio/flac',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.oga': 'audio/ogg',
  '.opus': 'audio/ogg',
  '.wma': 'audio/x-ms-wma',
  '.mp4': 'video/mp4',
  '.m4s': 'video/mp4',
  '.webm': 'video/webm',
  '.mkv': 'video/x-matroska',
  '.mov': 'video/quicktime',
  '.avi': 'video/x-msvideo',
  '.flv': 'video/x-flv',
  '.ts': 'video/mp2t',
};

const COVERS_DIR = path.join(MEDIA_DIR, 'covers');

function saveCoverBuffer(buf, ext) {
  fs.mkdirSync(COVERS_DIR, { recursive: true });
  const safeExt = ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp'].includes(ext) ? ext : 'jpg';
  const name = `c-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}.${safeExt}`;
  fs.writeFileSync(path.join(COVERS_DIR, name), buf);
  return `local:${name}`;
}

/** 从视频流的指定位置截一帧作为封面（纯音频源会失败并给出提示） */
async function grabCoverFrame(source, at) {
  if (!source || !source.type) throw new Error('缺少音源信息');
  // B站音源平时只解析音频流，截帧要单独取视频流
  let input = '';
  let headers = {};
  try {
    if (source.type === 'bilibili') {
      const { getVideoStream } = PROVIDERS.bilibili;
      const v = await getVideoStream(source);
      input = v.url;
      headers = v.headers || {};
    } else {
      const spec = await getStreamSpec(source);
      input = spec.file || spec.url;
      headers = spec.headers || {};
    }
  } catch (e) {
    throw new Error(e.message || '取不到可截帧的画面');
  }
  const tmp = path.join(CACHE_DIR, 'tmp', `frame-${Date.now().toString(36)}.jpg`);
  fs.mkdirSync(path.dirname(tmp), { recursive: true });
  const src = await localizeInput(input, headers);
  const hdr = /^https?:\/\//i.test(src.input) ? headerArgs(headers) : [];
  try {
    await runFfmpeg([
      '-nostdin', '-y', '-v', 'error',
      '-ss', String(Math.max(0, Number(at) || 0)),
      ...hdr,
      '-i', src.input,
      '-frames:v', '1',
      '-vf', 'scale=640:-2',
      '-q:v', '3',
      tmp,
    ]);
    const buf = fs.readFileSync(tmp);
    if (!buf.length) throw new Error('空文件');
    return saveCoverBuffer(buf, 'jpg');
  } catch {
    throw new Error('没能从这段音源截到画面：它可能是纯音频，或视频流不可用');
  } finally {
    fs.rmSync(tmp, { force: true });
    src.cleanup();
  }
}

function encodeSrc(source) {
  return Buffer.from(JSON.stringify(source), 'utf8').toString('base64url');
}

function decodeSrc(token) {
  try {
    return JSON.parse(Buffer.from(String(token || ''), 'base64url').toString('utf8'));
  } catch {
    throw new Error('音源参数损坏');
  }
}

function sendFile(req, res, file, { downloadName, cache = 'no-cache' } = {}) {
  let stat;
  try {
    stat = fs.statSync(file);
  } catch {
    fail(res, 404, '文件不存在');
    return;
  }
  const ext = path.extname(file).toLowerCase();
  const type = MIME[ext] || 'application/octet-stream';
  const headers = {
    'content-type': type,
    'accept-ranges': 'bytes',
    'cache-control': cache,
  };
  if (downloadName) {
    headers['content-disposition'] = `attachment; filename*=UTF-8''${encodeURIComponent(downloadName)}`;
  }

  const range = req.headers.range;
  if (range) {
    const m = /bytes=(\d*)-(\d*)/.exec(range);
    if (m) {
      const start = m[1] ? Number(m[1]) : 0;
      const end = m[2] ? Math.min(Number(m[2]), stat.size - 1) : stat.size - 1;
      if (start >= stat.size || start > end) {
        res.writeHead(416, { 'content-range': `bytes */${stat.size}` });
        res.end();
        return;
      }
      res.writeHead(206, {
        ...headers,
        'content-range': `bytes ${start}-${end}/${stat.size}`,
        'content-length': end - start + 1,
      });
      fs.createReadStream(file, { start, end }).pipe(res);
      return;
    }
  }
  res.writeHead(200, { ...headers, 'content-length': stat.size });
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  fs.createReadStream(file).pipe(res);
}

async function serveStream(req, res, source, quality) {
  let spec = await getStreamSpec(source, quality);
  if (spec.file) {
    sendFile(req, res, spec.file);
    return;
  }

  const forward = async (spec2) => {
    const headers = { ...(spec2.headers || {}) };
    if (req.headers.range) headers.range = req.headers.range;
    if (req.headers['if-range']) headers['if-range'] = req.headers['if-range'];
    return fetch(spec2.url, { headers, redirect: 'follow', signal: AbortSignal.timeout(120000) });
  };

  let upstream = await forward(spec);
  if (upstream.status === 403 || upstream.status === 401 || upstream.status === 410) {
    invalidate(source);
    spec = await getStreamSpec(source, quality);
    upstream = await forward(spec);
  }
  if (!upstream.ok && upstream.status !== 206) {
    const text = await upstream.text().catch(() => '');
    fail(res, 502, `上游拒绝（${upstream.status}）：${text.slice(0, 160) || '无法获取音频流'}`);
    return;
  }

  const out = {
    'content-type': upstream.headers.get('content-type') || 'audio/mp4',
    'accept-ranges': upstream.headers.get('accept-ranges') || 'bytes',
    'cache-control': 'no-store',
  };
  for (const h of ['content-length', 'content-range', 'etag', 'last-modified']) {
    const v = upstream.headers.get(h);
    if (v) out[h] = v;
  }
  res.writeHead(upstream.status, out);
  if (req.method === 'HEAD' || !upstream.body) {
    res.end();
    return;
  }
  const nodeStream = Readable.fromWeb(upstream.body);
  nodeStream.on('error', () => res.destroy());
  res.on('close', () => nodeStream.destroy());
  nodeStream.pipe(res);
}

async function handleResolve(body) {
  const url = normalizeInputPath(body.url);

  // 前端从搜索结果直接带 source 过来时走这里
  if (body.source && body.source.type) {
    const clientMeta = Object.fromEntries(
      Object.entries(body.meta || {}).filter(([, v]) => v !== '' && v !== null && v !== undefined),
    );
    let base = { provider: body.source.type, source: body.source, meta: {} };
    const cUrl = canonicalUrl(body.source);
    if (cUrl) {
      try {
        base = await resolveUrl(cUrl);
      } catch {
        // 重解析失败（比如掉了版权）就退回前端带来的信息，让用户还能看到这首歌
      }
    }
    return finalizeResolved({
      provider: base.provider,
      source: base.source || body.source,
      meta: { ...base.meta, ...clientMeta },
    });
  }

  if (!url) throw new Error('请先粘贴链接，或填写本地文件的完整路径');

  if (isLocalPath(url)) {
    return resolveLocalPath(url, body);
  }
  if (!/^https?:\/\//i.test(url)) {
    if (/^[a-zA-Z]:[\\/]/.test(url) || url.startsWith('\\\\')) {
      throw new Error(`找不到这个文件：${url}。可以直接点「选择本地文件」挑，避免手打路径出错`);
    }
    throw new Error('这既不是一个存在的本地文件路径，也不是 http(s) 链接');
  }

  const { provider, source, meta } = await resolveUrl(url);
  return finalizeResolved({ provider, source, meta });
}

function isLocalPath(value) {
  if (/^https?:\/\//i.test(value)) return false;
  if (/^[a-zA-Z]:[\\/]/.test(value) || value.startsWith('\\\\') || value.startsWith('/')) {
    return fs.existsSync(value);
  }
  return false;
}

async function resolveLocalPath(filePath, body = {}) {
  const abs = path.resolve(filePath);
  if (!fs.existsSync(abs)) throw new Error(`找不到文件：${abs}`);
  const stat = fs.statSync(abs);
  if (!stat.size) throw new Error('这个文件是空的');
  let info = null;
  let probeError = '';
  try {
    info = await probe(abs);
  } catch (e) {
    probeError = e.message || String(e);
  }
  if (info && !info.audio) throw new Error('这个文件里没有音轨');
  const fallbackDuration = Number(body.duration) || 0;
  if (!info && !(fallbackDuration > 0)) {
    throw new Error(probeError || '无法解析这个媒体文件');
  }
  const duration = info?.duration || fallbackDuration;
  const base = path.basename(abs).replace(/\.[^.]+$/, '');
  const { title, artist } = splitTitle(base);
  const source = { type: 'local', path: abs, size: stat.size, mtime: Math.round(stat.mtimeMs) };
  const meta = {
    title: body.title || title,
    artist: body.artist || artist,
    cover: '',
    duration: round(duration, 3),
    fileName: path.basename(abs),
    fileSize: stat.size,
    hasVideo: Boolean(info?.video),
  };
  // 注意：这里必须带上 srcToken，否则前端拿不到播放/波形凭据
  return { ok: true, provider: 'local', source, meta, probe: info, srcToken: encodeSrc(source) };
}

function splitTitle(name) {
  // 去掉开头的音轨号：01 / 01. / 01 - / 01_
  const cleaned = String(name || '')
    .trim()
    .replace(/^\d{1,3}\s*[._\-–]\s*/, '');
  // 只把「空格 - 空格」当作 歌手 / 标题 的分隔，避免把歌名里的连字符拆开
  const parts = cleaned.split(/\s+-\s+/);
  if (parts.length >= 2) {
    const artist = parts[0].trim();
    const title = parts.slice(1).join(' - ').trim();
    // 「01」「02」这类当歌手没意义，宁可留空
    if (/^\d+$/.test(artist)) return { artist: '', title: cleaned };
    return { artist, title };
  }
  return { artist: '', title: cleaned || String(name || '').trim() };
}

/** 去掉资源管理器「复制文件地址」带上的引号，以及首尾空白 */
function normalizeInputPath(value) {
  return String(value || '')
    .trim()
    .replace(/^["'“”‘’]+/, '')
    .replace(/["'“”‘’]+$/, '')
    .trim();
}

async function finalizeResolved({ provider, source, meta }) {
  let info = null;
  let duration = Number(meta.duration) || 0;
  if (!duration) {
    try {
      info = await probeSource(source);
      duration = round(info.duration, 3);
    } catch {
      duration = 0;
    }
  }
  return {
    ok: true,
    provider,
    source,
    meta: { ...meta, duration },
    probe: info,
    srcToken: encodeSrc(source),
  };
}

function normalizeTrackInput(body) {
  const source = body.source;
  if (!source || !source.type) throw new Error('缺少音源信息，请先解析链接');
  const meta = body.meta || {};
  const duration = Number(body.duration || meta.duration || 0);
  const start = round(clamp(body.start ?? 0, 0, duration || Number.MAX_SAFE_INTEGER), 3);
  const endRaw = body.end ?? duration;
  const end = round(clamp(endRaw, 0, duration || Number.MAX_SAFE_INTEGER), 3);
  if (duration > 0 && end <= start) throw new Error('结束点必须晚于开始点');
  return {
    id: uid('t'),
    title: String(body.title || meta.title || '未命名').slice(0, 200),
    artist: String(body.artist || meta.artist || '').slice(0, 200),
    album: String(body.album || meta.album || '').slice(0, 200),
    cover: String(body.cover || meta.cover || ''),
    source,
    duration: duration || end,
    start,
    end: end || start,
    length: round((end || start) - start, 3),
    addedAt: new Date().toISOString(),
    playCount: 0,
    favorite: false,
    lyrics: null,
    quality: String(body.quality || 'auto'),
    qualities: Array.isArray(body.qualities) ? body.qualities.slice(0, 8) : [],
    localPath: body.localPath || '',
  };
}

async function handleExport(body) {
  const cfg = loadConfig();
  let track = null;
  let source = body.source;
  let start = Number(body.start ?? 0);
  let end = Number(body.end ?? 0);
  let title = body.title || '';
  let artist = body.artist || '';
  let trackId = body.trackId || '';

  if (trackId) {
    track = store.find(trackId);
    if (!track) throw new Error('这首歌已经不在曲库里了');
    source = track.source;
    start = Number(body.start ?? track.start);
    end = Number(body.end ?? track.end);
    title = title || track.title;
    artist = artist || track.artist;
  }
  if (!source) throw new Error('没有指定要导出的音源');
  if (!(end > start)) throw new Error('请先选好要导出的片段（结束点要晚于开始点）');

  const format = ['m4a', 'mp3', 'flac', 'wav'].includes(body.format) ? body.format : cfg.exportFormat;
  const mode = body.mode === 'exact' ? 'exact' : body.mode === 'fast' ? 'fast' : cfg.exportMode;
  const dir = body.dir ? path.resolve(String(body.dir)) : cfg.downloadDir;
  const base = [
    artist ? safeFileName(artist, '') : '',
    safeFileName(title || 'clip', 'clip'),
  ].filter(Boolean).join(' - ') || 'clip';
  const outPath = uniquePath(dir, base, format);

  const quality = body.quality || (track ? track.quality : 'auto') || 'auto';
  const spec = await getStreamSpec(source, quality);
  const result = await exportClip({
    input: spec.file || spec.url,
    headers: spec.headers,
    start,
    end,
    format,
    mode,
    outPath,
    title: title || undefined,
    artist: artist || undefined,
  });

  // 有歌词就顺手落一份同名 .lrc，别的播放器也能直接用
  if (track?.lyrics?.lines?.length) {
    try {
      const lrcPath = result.path.replace(/\.[^.\\/]+$/, '.lrc');
      fs.writeFileSync(lrcPath, toLrc(track.lyrics.lines, { title, artist }), 'utf8');
      result.lrc = lrcPath;
    } catch {
      /* 写歌词失败不影响音频导出 */
    }
  }

  if (track) {
    store.update(track.id, { localPath: result.path, localSize: result.size });
  }
  return { ok: true, file: result.path, size: result.size, format, mode, lrc: result.lrc || '', quality: spec.quality || '' };
}

async function handleUpload(req) {
  const rawName = req.headers['x-file-name'] ? decodeURIComponent(String(req.headers['x-file-name'])) : `upload-${Date.now()}.bin`;
  const safe = safeFileName(path.basename(rawName), `upload-${Date.now()}.bin`);
  const ext = path.extname(safe);
  const base = safe.slice(0, safe.length - ext.length) || 'upload';
  const target = uniquePath(MEDIA_DIR, base, ext.replace('.', '') || 'bin');
  const buf = await readBody(req);
  if (!buf.length) throw new Error('没有收到文件内容');
  fs.writeFileSync(target, buf);
  return resolveLocalPath(target, {});
}

async function route(req, res) {
  const url = new URL(req.url, `http://${req.headers.host || '127.0.0.1'}`);
  const p = url.pathname;
  const method = req.method || 'GET';

  if (p === '/api/health') {
    const cfg = loadConfig();
    const bins = await resolveBinaries().then((b) => b).catch((e) => ({ error: e.message }));
    json(res, 200, {
      ok: true,
      version: APP_VERSION,
      ffmpeg: bins,
      asr: asrStatus(),
      downloadDir: cfg.downloadDir,
      dataDir: DATA_DIR,
      hasBackdrop: Boolean(activeBackdropFile()),
      cacheDir: CACHE_DIR,
      root: ROOT,
    });
    return;
  }

  if (p === '/api/config') {
    if (method === 'GET') {
      const cfg = loadConfig();
      json(res, 200, { ok: true, config: { ...cfg, ffmpeg: undefined, ffprobe: undefined } });
      return;
    }
    if (method === 'POST') {
      const body = await readJson(req);
      const patch = {};
      if (body.downloadDir) {
        const dir = path.resolve(String(body.downloadDir));
        fs.mkdirSync(dir, { recursive: true });
        patch.downloadDir = dir;
        // 只有用户真的改成别处才算「自定义」，否则程序目录搬走时目录跟着走
        patch.downloadDirCustom = path.join(USER_DIR, 'downloads').toLowerCase() !== dir.toLowerCase();
      }
      if (['m4a', 'mp3', 'flac', 'wav'].includes(body.exportFormat)) patch.exportFormat = body.exportFormat;
      if (['fast', 'exact'].includes(body.exportMode)) patch.exportMode = body.exportMode;
      if (body.bilibiliCookie !== undefined) patch.bilibiliCookie = String(body.bilibiliCookie || '').trim();
      if (body.neteaseCookie !== undefined) patch.neteaseCookie = String(body.neteaseCookie || '').trim();
      if (body.qqCookie !== undefined) patch.qqCookie = String(body.qqCookie || '').trim();
      if (body.kugouCookie !== undefined) patch.kugouCookie = String(body.kugouCookie || '').trim();
      if (['auto', 'lossless', 'high', 'standard'].includes(body.defaultQuality)) patch.defaultQuality = body.defaultQuality;
      let prefsTouched = false;
      if (['blue', 'cyan', 'green', 'purple', 'orange', 'pink'].includes(body.themeColor)) {
        patch.themeColor = body.themeColor;
        prefsTouched = true;
      }
      if (typeof body.taskbarLyrics === 'boolean') patch.taskbarLyrics = body.taskbarLyrics;
      if (body.taskbarLyricWidth !== undefined && Number.isFinite(Number(body.taskbarLyricWidth))) {
        patch.taskbarLyricWidth = Math.max(260, Math.min(760, Math.round(Number(body.taskbarLyricWidth))));
        prefsTouched = true;
      }
      if (body.taskbarLyricFontScale !== undefined && Number.isFinite(Number(body.taskbarLyricFontScale))) {
        patch.taskbarLyricFontScale = Math.max(0.8, Math.min(2, Math.round(Number(body.taskbarLyricFontScale) * 100) / 100));
        prefsTouched = true;
      }
      if (body.taskbarLyricIconScale !== undefined && Number.isFinite(Number(body.taskbarLyricIconScale))) {
        patch.taskbarLyricIconScale = Math.max(0.7, Math.min(1.3, Math.round(Number(body.taskbarLyricIconScale) * 100) / 100));
        prefsTouched = true;
      }
      if (['tiny', 'base', 'small'].includes(body.asrModel)) patch.asrModel = body.asrModel;
      if (typeof body.closeToTray === 'boolean') patch.closeToTray = body.closeToTray;
      if (typeof body.yieldToOtherPlayers === 'boolean') patch.yieldToOtherPlayers = body.yieldToOtherPlayers;
      if (['auto', 'dark', 'light'].includes(body.theme)) {
        patch.theme = body.theme;
        prefsTouched = true;
      }
      if (body.background === 'none' || body.background === 'photo') {
        patch.background = body.background;
        prefsTouched = true;
      } else if (typeof body.background === 'string' && body.background.startsWith('theme:')) {
        const bgTheme = getTheme(body.background.slice('theme:'.length));
        if (bgTheme) {
          patch.background = body.background;
          prefsTouched = true;
        }
      }
      if (body.glass !== undefined && Number.isFinite(Number(body.glass))) {
        patch.glass = Math.max(0, Math.min(100, Number(body.glass)));
        prefsTouched = true;
      }
      if (body.volume !== undefined && Number.isFinite(Number(body.volume))) {
        patch.volume = Math.max(0, Math.min(1, Number(body.volume)));
        prefsTouched = true;
      }
      if (['sequence', 'loop-all', 'loop-one', 'shuffle'].includes(body.playMode)) {
        patch.playMode = body.playMode;
        prefsTouched = true;
      }
      if (body.rate !== undefined && Number.isFinite(Number(body.rate))) {
        patch.rate = Math.max(0.5, Math.min(3, Number(body.rate)));
        prefsTouched = true;
      }
      if (prefsTouched) patch.prefsVersion = 1;
      const cfg = saveConfig(patch);
      json(res, 200, { ok: true, config: { ...cfg, ffmpeg: undefined, ffprobe: undefined } });
      return;
    }
  }

  if (p === '/api/session') {
    if (method === 'GET') {
      json(res, 200, { ok: true, session: loadSession() });
      return;
    }
    if (method === 'POST') {
      const body = await readJson(req);
      json(res, 200, { ok: true, session: saveSession(body || {}) });
      return;
    }
  }

  if (p === '/api/library' && method === 'GET') {
    const cfg = loadConfig();
    json(res, 200, {
      ok: true,
      tracks: store.tracks(),
      playlists: store.playlists(),
      config: {
        downloadDir: cfg.downloadDir,
        exportFormat: cfg.exportFormat,
        exportMode: cfg.exportMode,
        bilibiliCookie: cfg.bilibiliCookie ? '已填写' : '',
        asrModel: cfg.asrModel,
      },
    });
    return;
  }

  if (p === '/api/resolve' && method === 'POST') {
    const body = await readJson(req);
    json(res, 200, await handleResolve(body));
    return;
  }

  if (p === '/api/import' && method === 'POST') {
    const body = await readJson(req);
    const target = normalizeInputPath(body.path);
    if (!target) throw new Error('请填写本地文件路径');
    json(res, 200, await resolveLocalPath(target, body));
    return;
  }

  if (p === '/api/upload' && method === 'POST') {
    json(res, 200, await handleUpload(req));
    return;
  }

  if (p === '/api/waveform' && method === 'GET') {
    const source = decodeSrc(url.searchParams.get('src'));
    const wave = await getWaveform(source);
    json(res, 200, { ok: true, ...wave });
    return;
  }

  if (p === '/api/qualities' && method === 'POST') {
    const body = await readJson(req);
    if (!body.source || !body.source.type) throw new Error('缺少音源信息');
    let qualities = [];
    let error = '';
    try {
      qualities = await listQualities(body.source);
    } catch (e) {
      error = e.message || '无法获取可用音质';
    }
    json(res, 200, {
      ok: true,
      qualities,
      defaultQuality: defaultQualityPreference(),
      error,
    });
    return;
  }

  if (p === '/api/tracks' && method === 'POST') {
    const body = await readJson(req);
    const track = normalizeTrackInput(body);
    store.add(track);
    json(res, 200, { ok: true, track });
    return;
  }

  if (p.startsWith('/api/tracks/')) {
    const [id, sub1, sub2] = p.slice('/api/tracks/'.length).split('/');

    if (sub1 === 'touch' && method === 'POST') {
      const track = store.touch(id);
      if (!track) throw new Error('找不到这首歌');
      json(res, 200, { ok: true, track });
      return;
    }

    if (sub1 === 'lyrics') {
      const track = store.find(id);
      if (!track) throw new Error('找不到这首歌');
      const clipLength = track.length || track.end - track.start;

      // 本地语音识别：耗时较长，开个后台任务让前端轮询进度
      if (sub2 === 'asr' && method === 'POST') {
        const job = createJob('asr');
        transcribeTrack(track, job)
          .then((lines) => {
            const lyrics = { source: 'asr', lines, updatedAt: new Date().toISOString() };
            store.update(id, { lyrics });
            finishJob(job.id, { result: { lyrics } });
          })
          .catch((e) => finishJob(job.id, { error: e.message }));
        json(res, 200, { ok: true, jobId: job.id });
        return;
      }

      // 从 B站字幕源抓一份，并自动对齐到当前片段
      if (sub2 === 'fetch' && method === 'POST') {
        const cfg = loadConfig();
        const got = await fetchOnlineLyrics(track, cfg);
        const lines = fitToClip(got.lines, track.start, clipLength);
        if (!lines.length) throw new Error('歌词的时间全部落在片段之外');
        const lyrics = {
          source: got.source || 'online',
          lan: got.lan || '',
          lanDoc: got.lanDoc || '',
          lines,
          updatedAt: new Date().toISOString(),
        };
        store.update(id, { lyrics });
        json(res, 200, { ok: true, lyrics, rawCount: got.count });
        return;
      }

      // 从其他音乐平台搜索候选歌曲（按歌名/歌手），再取对应平台的歌词
      if (sub2 === 'search' && method === 'POST') {
        const body = await readJson(req);
        const keyword =
          String(body.keyword || '').trim() ||
          [track.title, track.artist].filter(Boolean).join(' ').trim();
        if (!keyword) throw new Error('请输入歌名或歌手');
        const wanted = ['all', 'kugou', 'netease', 'qq'].includes(body.provider) ? body.provider : 'all';
        const list = wanted === 'all' ? ['kugou', 'netease', 'qq'] : [wanted];
        const settled = await Promise.allSettled(
          list.map(async (p) => {
            const results = await PROVIDERS[p].search(keyword);
            return (results || []).slice(0, 6).map((r) => ({ ...r, provider: p }));
          }),
        );
        const results = settled.flatMap((s) => (s.status === 'fulfilled' ? s.value : []));
        if (!results.length) {
          const err = settled.find((s) => s.status === 'rejected')?.reason;
          throw new Error(err?.message || '没有找到匹配的歌曲，换个关键词试试');
        }
        json(res, 200, { ok: true, keyword, results });
        return;
      }

      // 使用搜索结果里的音源信息只取歌词，不解析音频，也不改动曲目音源
      if (sub2 === 'candidate' && method === 'POST') {
        const body = await readJson(req);
        const source = body.source || {};
        const provider = source.type;
        if (!['netease', 'qq', 'kugou'].includes(provider)) {
          throw new Error('只支持从网易云 / QQ 音乐 / 酷狗获取歌词');
        }
        const cfg = loadConfig();
        const pseudo = {
          source,
          title: String(body.title || track.title || ''),
          artist: String(body.artist || track.artist || ''),
          duration: Number(body.duration || track.duration || 0),
        };
        let got;
        if (provider === 'netease') got = await fetchNeteaseLyrics(pseudo, cfg.neteaseCookie || '');
        else if (provider === 'qq') got = await fetchQQLyrics(pseudo, cfg.qqCookie || '');
        else got = await fetchKugouLyrics(pseudo);
        const lines = fitToClip(got.lines, track.start, clipLength);
        if (!lines.length) throw new Error('歌词的时间全部落在片段之外');
        const lyrics = {
          source: got.source || provider,
          lan: got.lan || '',
          lanDoc: got.lanDoc || '',
          lines,
          updatedAt: new Date().toISOString(),
        };
        store.update(id, { lyrics });
        json(res, 200, { ok: true, lyrics, rawCount: got.count });
        return;
      }

      // 保存手写/粘贴的歌词（LRC 或 SRT）
      if (method === 'POST') {
        const body = await readJson(req);
        let lines = Array.isArray(body.lines) ? body.lines : null;
        if (!lines) lines = parseLyrics(body.text || '').lines;
        lines = lines
          .map((l) => ({ t: round(Number(l.t) || 0, 2), text: String(l.text || '').trim() }))
          .filter((l) => l.text)
          .sort((a, b) => a.t - b.t);
        if (!lines.length) throw new Error('没解析出歌词行，检查一下是不是 LRC / SRT 格式');
        if (body.relativeToSource) lines = fitToClip(lines, track.start, clipLength);
        const lyrics = { source: body.source || 'manual', lines, updatedAt: new Date().toISOString() };
        store.update(id, { lyrics });
        json(res, 200, { ok: true, lyrics });
        return;
      }

      if (method === 'DELETE') {
        store.update(id, { lyrics: null });
        json(res, 200, { ok: true });
        return;
      }
    }

    if (method === 'PATCH') {
      const body = await readJson(req);
      const patch = {};
      for (const k of ['title', 'artist', 'album', 'cover']) if (body[k] !== undefined) patch[k] = String(body[k]);
      for (const k of ['start', 'end']) if (body[k] !== undefined) patch[k] = round(Number(body[k]), 3);
      if (typeof body.favorite === 'boolean') patch.favorite = body.favorite;
      if (typeof body.quality === 'string') patch.quality = body.quality || 'auto';
      if (Array.isArray(body.qualities)) patch.qualities = body.qualities.slice(0, 8);
      const cur = store.find(id);
      if (!cur) throw new Error('找不到这首歌');
      const start = patch.start ?? cur.start;
      const end = patch.end ?? cur.end;
      if (end <= start) throw new Error('结束点必须晚于开始点');
      patch.length = round(end - start, 3);
      const track = store.update(id, patch);
      json(res, 200, { ok: true, track });
      return;
    }
    if (method === 'DELETE') {
      json(res, 200, { ok: store.remove(id) });
      return;
    }
    if (method === 'GET') {
      const track = store.find(id);
      if (!track) throw new Error('找不到这首歌');
      json(res, 200, { ok: true, track, srcToken: encodeSrc(track.source) });
      return;
    }
  }

  if (p === '/api/lyrics/parse' && method === 'POST') {
    const body = await readJson(req);
    const parsed = parseLyrics(body.text || '');
    json(res, 200, { ok: true, ...parsed });
    return;
  }

  if (p.startsWith('/api/jobs/') && method === 'GET') {
    const job = getJob(p.slice('/api/jobs/'.length));
    if (!job) throw new Error('任务不存在或已过期');
    json(res, 200, { ok: true, job });
    return;
  }

  if (p === '/api/playlists') {
    if (method === 'GET') {
      json(res, 200, { ok: true, playlists: store.playlists() });
      return;
    }
    if (method === 'POST') {
      const body = await readJson(req);
      const pl = store.createPlaylist(body.name, { description: body.description, cover: body.cover });
      json(res, 200, { ok: true, playlist: pl });
      return;
    }
  }

  if (p.startsWith('/api/playlists/')) {
    const [id, sub1, sub2] = p.slice('/api/playlists/'.length).split('/');
    if (sub1 === 'tracks' && method === 'POST') {
      const body = await readJson(req);
      const pl = store.addToPlaylist(id, String(body.trackId || ''));
      if (!pl) throw new Error('歌单或歌曲不存在');
      json(res, 200, { ok: true, playlist: pl });
      return;
    }
    if (sub1 === 'tracks' && method === 'DELETE') {
      const pl = store.removeFromPlaylist(id, sub2);
      if (!pl) throw new Error('歌单不存在');
      json(res, 200, { ok: true, playlist: pl });
      return;
    }
    if (!sub1 && method === 'PATCH') {
      const body = await readJson(req);
      const pl = store.updatePlaylist(id, body);
      if (!pl) throw new Error('歌单不存在');
      json(res, 200, { ok: true, playlist: pl });
      return;
    }
    if (!sub1 && method === 'DELETE') {
      json(res, 200, { ok: store.deletePlaylist(id) });
      return;
    }
  }

  if (p === '/api/export' && method === 'POST') {
    const body = await readJson(req);
    json(res, 200, await handleExport(body));
    return;
  }

  if (p === '/api/stats' && method === 'GET') {
    const days = Number(url.searchParams.get('days')) || 30;
    json(res, 200, { ok: true, ...stats.summary({ days }) });
    return;
  }

  if (p === '/api/stats/listen' && method === 'POST') {
    const body = await readJson(req);
    const track = body.trackId ? store.find(String(body.trackId)) : null;
    if (track) stats.addListen(track, Number(body.seconds) || 0);
    json(res, 200, { ok: true });
    return;
  }

  // 一整首播放完毕才记一次「播放」（开始播放/点击不算）
  if (p === '/api/stats/play' && method === 'POST') {
    const body = await readJson(req);
    const track = body.trackId ? store.find(String(body.trackId)) : null;
    if (track) stats.addPlay(track);
    json(res, 200, { ok: true });
    return;
  }

  if (p === '/api/reveal' && method === 'POST') {
    const body = await readJson(req);
    const target = path.resolve(String(body.path || ''));
    if (fs.existsSync(target)) {
      const isDir = fs.statSync(target).isDirectory();
      spawn('explorer.exe', isDir ? [target] : [`/select,${target}`], { detached: true, stdio: 'ignore' }).unref();
      json(res, 200, { ok: true });
    } else {
      fail(res, 404, '路径不存在');
    }
    return;
  }

  if (p === '/api/cover/upload' && method === 'POST') {
    const rawName = req.headers['x-file-name'] ? decodeURIComponent(String(req.headers['x-file-name'])) : 'cover.png';
    const ext = (path.extname(rawName) || '.png').slice(1).toLowerCase() || 'png';
    const buf = await readBody(req, 16 * 1024 * 1024);
    if (!buf.length) throw new Error('没有收到图片内容');
    if (!['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp'].includes(ext)) {
      throw new Error('只支持 jpg / png / webp / gif / bmp 图片');
    }
    json(res, 200, { ok: true, cover: saveCoverBuffer(buf, ext) });
    return;
  }

  if (p === '/api/cover/frame' && method === 'POST') {
    const body = await readJson(req);
    json(res, 200, { ok: true, cover: await grabCoverFrame(body.source, Number(body.at) || 0) });
    return;
  }

  if (p === '/api/cover/url' && method === 'POST') {
    const body = await readJson(req);
    const u = String(body.url || '').trim();
    if (!/^https?:\/\//i.test(u)) throw new Error('请填写以 http:// 或 https:// 开头的图片地址');
    json(res, 200, { ok: true, cover: u });
    return;
  }

  if (p === '/api/backdrop/themes' && method === 'GET') {
    json(res, 200, { ok: true, themes: listThemes(), background: loadConfig().background || 'none' });
    return;
  }

  if (p === '/api/backdrop/themes' && method === 'POST') {
    const rawName = req.headers['x-file-name']
      ? decodeURIComponent(String(req.headers['x-file-name']))
      : 'backdrop.jpg';
    const ext = (path.extname(rawName) || '.jpg').slice(1).toLowerCase();
    const buf = await readBody(req, 24 * 1024 * 1024);
    const rawThemeName = req.headers['x-theme-name']
      ? decodeURIComponent(String(req.headers['x-theme-name']))
      : '';
    const theme = createTheme({ name: rawThemeName, ext, buffer: buf });
    const background = `theme:${theme.id}`;
    saveConfig({ background });
    json(res, 200, {
      ok: true,
      theme: { id: theme.id, name: theme.name },
      themes: listThemes(),
      background,
    });
    return;
  }

  if (p.startsWith('/api/backdrop/themes/') && method === 'DELETE') {
    const id = decodeURIComponent(p.slice('/api/backdrop/themes/'.length));
    const result = deleteTheme(id);
    if (!result.ok) throw new Error(result.error || '删除背景主题失败');
    json(res, 200, { ok: true, themes: listThemes(), background: result.background });
    return;
  }

  if (p.startsWith('/api/backdrop/themes/') && method === 'PATCH') {
    const id = decodeURIComponent(p.slice('/api/backdrop/themes/'.length));
    const body = await readJson(req);
    const name = String(body.name || '').trim();
    if (!name) throw new Error('请填写主题名称');
    const result = renameTheme(id, name);
    if (!result.ok) throw new Error(result.error || '重命名失败');
    json(res, 200, {
      ok: true,
      theme: result.theme,
      themes: listThemes(),
      background: loadConfig().background || 'none',
    });
    return;
  }

  if (p.startsWith('/api/backdrop/theme/') && method === 'GET') {
    const id = decodeURIComponent(p.slice('/api/backdrop/theme/'.length));
    const theme = getTheme(id);
    if (!theme) {
      fail(res, 404, '背景主题不存在');
      return;
    }
    sendFile(req, res, themeFilePath(theme));
    return;
  }

  if (p === '/api/backdrop' && method === 'GET') {
    const file = activeBackdropFile();
    if (!file) {
      fail(res, 404, '还没有设置背景图');
      return;
    }
    sendFile(req, res, file);
    return;
  }

  if (p === '/api/cover' && method === 'GET') {
    const target = String(url.searchParams.get('u') || '');

    // 本机保存的封面：local:<文件名>
    if (target.startsWith('local:')) {
      const file = path.join(COVERS_DIR, path.basename(target.slice('local:'.length)));
      if (!file.startsWith(COVERS_DIR) || !fs.existsSync(file)) {
        fail(res, 404, '封面文件不存在');
        return;
      }
      sendFile(req, res, file, { cache: 'public, max-age=604800' });
      return;
    }

    if (!/^https?:\/\//i.test(target)) {
      fail(res, 400, '封面地址不合法');
      return;
    }
    const hash = crypto.createHash('md5').update(target).digest('hex');
    const ext = (target.match(/\.(jpe?g|png|webp|gif)(?:\?|$)/i) || [])[1] || 'jpg';
    const cacheFile = path.join(CACHE_DIR, 'covers', `${hash}.${ext}`);
    if (!fs.existsSync(cacheFile)) {
      const upstream = await fetch(target, {
        headers: {
          'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
          referer: new URL(target).origin + '/',
        },
        signal: AbortSignal.timeout(15000),
      }).catch(() => null);
      if (!upstream || !upstream.ok) {
        fail(res, 404, '封面下载失败');
        return;
      }
      fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
      fs.writeFileSync(cacheFile, Buffer.from(await upstream.arrayBuffer()));
    }
    sendFile(req, res, cacheFile, { cache: 'public, max-age=604800' });
    return;
  }

  if (p === '/api/search' && method === 'GET') {
    const q = String(url.searchParams.get('q') || '').trim();
    const provider = String(url.searchParams.get('provider') || 'bilibili');
    if (!q) throw new Error('请输入搜索关键词');
    const mod = PROVIDERS[provider];
    if (!mod?.search) throw new Error(`暂不支持搜索：${provider}`);
    const results = await mod.search(q);
    json(res, 200, { ok: true, provider, results });
    return;
  }

  if (p === '/api/providers') {
    json(res, 200, {
      ok: true,
      providers: Object.keys(PROVIDERS).map((k) => ({ id: k, search: Boolean(PROVIDERS[k].search) })),
    });
    return;
  }

  if (p === '/api/stream' && method === 'GET') {
    const token = url.searchParams.get('src');
    if (token) {
      const q = url.searchParams.get('q') || 'auto';
      await serveStream(req, res, decodeSrc(token), q);
      return;
    }
    fail(res, 400, '缺少 src 参数');
    return;
  }

  if (p.startsWith('/api/stream/')) {
    const id = p.slice('/api/stream/'.length);
    const track = store.find(id);
    if (!track) {
      fail(res, 404, '找不到这首歌');
      return;
    }
    await serveStream(req, res, track.source, track.quality || 'auto');
    return;
  }

  // ---- 静态资源 ----
  const rel = p === '/' ? 'index.html' : p.replace(/^\/+/, '');
  const file = path.resolve(WEB_DIR, rel);
  if (!file.startsWith(WEB_DIR)) {
    fail(res, 403, '禁止访问');
    return;
  }
  if (fs.existsSync(file) && fs.statSync(file).isFile()) {
    sendFile(req, res, file);
    return;
  }
  fail(res, 404, `没有这个接口：${p}`);
}

function createServer() {
  return http.createServer((req, res) => {
    route(req, res).catch((err) => {
      console.error(`[${new Date().toLocaleTimeString()}] ${req.method} ${req.url} -> ${err.message}`);
      if (!res.headersSent) fail(res, 500, err.message || '服务器内部错误');
      else res.destroy();
    });
  });
}

/**
 * 启动服务。桌面版（Electron）会直接调用它，所以这里不做任何进程级副作用。
 * @returns {Promise<{server: import('node:http').Server, port: number, host: string, url: string}>}
 */
export async function startServer(opts = {}) {
  const cfg = loadConfig();
  ensureDirs();
  try {
    ensureLegacyTheme();
  } catch (e) {
    console.warn(`⚠ 背景主题迁移失败：${e.message}`);
  }
  const host = opts.host || process.env.XJ_HOST || cfg.host;
  const port = Number(opts.port ?? process.env.XJ_PORT ?? cfg.port);
  const bins = await resolveBinaries().catch((e) => {
    console.warn(`⚠ ${e.message}`);
    return null;
  });
  const server = createServer();
  await new Promise((resolve, reject) => {
    const onError = (err) => reject(err);
    server.once('error', onError);
    server.listen(port, host, () => {
      server.off('error', onError);
      resolve();
    });
  });
  const actual = server.address().port;
  return { server, port: actual, host, url: `http://${host}:${actual}/`, ffmpeg: bins };
}

/** 这个文件只作为模块被 Electron 主进程或 tools/dev-server.mjs 调用，不再自带命令行入口。 */
