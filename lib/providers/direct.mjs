import path from 'node:path';

export async function resolve(input) {
  const url = String(input).trim();
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error('这不是一个有效的网址');
  }
  const raw = decodeURIComponent(parsed.pathname.split('/').pop() || '');
  const title = raw.replace(/\.[a-z0-9]{1,5}$/i, '') || parsed.hostname;
  return {
    source: { type: 'direct', url },
    meta: { title, artist: parsed.hostname, cover: '', duration: 0 },
  };
}

export async function getStream(source) {
  const origin = new URL(source.url).origin;
  return {
    url: source.url,
    headers: { referer: `${origin}/` },
    expiresAt: Date.now() + 60 * 60 * 1000,
    ext: path.extname(new URL(source.url).pathname).replace('.', '') || '',
  };
}

export async function listQualities() {
  return [{ id: 'auto', label: '原始文件', note: '', level: 'standard', kbps: 0 }];
}
