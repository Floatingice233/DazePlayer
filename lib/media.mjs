import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { CACHE_DIR } from './config.mjs';
import { probe, waveform } from './ffmpeg.mjs';
import { PROVIDERS, streamKey } from './providers/index.mjs';
import { UA } from './net.mjs';

const streamCache = new Map();
const WAVE_DIR = path.join(CACHE_DIR, 'waveform');

export function invalidate(source) {
  streamCache.delete(streamKey(source));
}

export async function getStreamSpec(source) {
  if (!source || !source.type) throw new Error('缺少音源信息');
  if (source.type === 'local') {
    if (!source.path || !fs.existsSync(source.path)) {
      throw new Error(`本地文件不存在：${source.path || '(空)'}`);
    }
    return { file: source.path };
  }
  const key = streamKey(source);
  const hit = streamCache.get(key);
  if (hit && (!hit.expiresAt || hit.expiresAt > Date.now() + 5000)) return hit;
  const mod = PROVIDERS[source.type];
  if (!mod?.getStream) throw new Error(`暂不支持解析这种来源：${source.type}`);
  const spec = await mod.getStream(source);
  // ffmpeg 不会像 fetch 那样自带 UA，统一补上，否则不少 CDN 会直接 403。
  spec.headers = { 'user-agent': UA, 'accept-language': 'zh-CN,zh;q=0.9', ...(spec.headers || {}) };
  streamCache.set(key, spec);
  return spec;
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
