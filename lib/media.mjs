import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { CACHE_DIR } from './config.mjs';
import { probe, waveform } from './ffmpeg.mjs';
import { PROVIDERS, streamKey } from './providers/index.mjs';
import { UA } from './net.mjs';
import { loadConfig } from './config.mjs';

const streamCache = new Map();
const WAVE_DIR = path.join(CACHE_DIR, 'waveform');

export function invalidate(source) {
  const prefix = `${streamKey(source)}|`;
  for (const key of streamCache.keys()) {
    if (key.startsWith(prefix)) streamCache.delete(key);
  }
}

export async function getStreamSpec(source, quality) {
  if (!source || !source.type) throw new Error('缺少音源信息');
  if (source.type === 'local') {
    if (!source.path || !fs.existsSync(source.path)) {
      throw new Error(`本地文件不存在：${source.path || '(空)'}`);
    }
    return { file: source.path };
  }
  const q = quality || 'auto';
  const key = `${streamKey(source)}|${q}`;
  const hit = streamCache.get(key);
  if (hit && (!hit.expiresAt || hit.expiresAt > Date.now() + 5000)) return hit;
  const mod = PROVIDERS[source.type];
  if (!mod?.getStream) throw new Error(`暂不支持解析这种来源：${source.type}`);
  const spec = await mod.getStream(source, q);
  // ffmpeg 不会像 fetch 那样自带 UA，统一补上，否则不少 CDN 会直接 403。
  spec.headers = { 'user-agent': UA, 'accept-language': 'zh-CN,zh;q=0.9', ...(spec.headers || {}) };
  streamCache.set(key, spec);
  return spec;
}

/**
 * 列出某条音源实际能拿到的音质档位。
 * 返回 [{ id, label, level, kbps }]，按 无损 > 高品质 > 标准 排序。
 */
export async function listQualities(source) {
  if (!source || !source.type) throw new Error('缺少音源信息');
  if (source.type === 'local') {
    return [{ id: 'auto', label: '本地文件', note: '', level: 'standard', kbps: 0 }];
  }
  const mod = PROVIDERS[source.type];
  if (!mod?.listQualities) {
    return [{ id: 'auto', label: '默认音质', note: '', level: 'standard', kbps: 0 }];
  }
  return mod.listQualities(source);
}

export function defaultQualityPreference() {
  return loadConfig().defaultQuality || 'auto';
}

export async function probeSource(source) {
  const spec = await getStreamSpec(source);
  return probe(spec.file || spec.url, spec.headers);
}

function waveCachePath(source) {
  const key = streamKey(source);
  let salt = '';
  if (source.type === 'local') {
    try {
      const st = fs.statSync(source.path);
      salt = `:${st.size}:${Math.round(st.mtimeMs)}`;
    } catch {
      salt = '';
    }
  }
  const hash = crypto.createHash('md5').update(key + salt).digest('hex');
  return { file: path.join(WAVE_DIR, `${hash}.json`), key: `${key}${salt}` };
}

export async function getWaveform(source) {
  const { file } = waveCachePath(source);
  try {
    const raw = fs.readFileSync(file, 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed?.peaks?.length) return { ...parsed, cached: true };
  } catch {
    /* 未缓存 */
  }
  const spec = await getStreamSpec(source);
  const result = await waveform(spec.file || spec.url, { headers: spec.headers, pointsPerSecond: 10 });
  const payload = { ...result, sourceType: source.type, at: new Date().toISOString() };
  fs.mkdirSync(WAVE_DIR, { recursive: true });
  fs.writeFileSync(file, JSON.stringify(payload), 'utf8');
  return payload;
}
