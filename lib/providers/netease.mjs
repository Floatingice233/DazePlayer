import { fetchJson, request } from '../net.mjs';
import { cookiesFor, sortQualities } from '../quality.mjs';

const REFERER = 'https://music.163.com/';

function headers() {
  const cookie = cookiesFor('netease');
  return { referer: REFERER, cookie: `os=pc; appver=2.9.7${cookie ? `; ${cookie}` : ''}` };
}

function songId(url) {
  const u = String(url);
  return (
    (u.match(/[?&#]id=(\d+)/) || [])[1] ||
    (u.match(/song\/(\d+)/) || [])[1] ||
    (u.match(/song\?id=(\d+)/) || [])[1] ||
    (u.match(/^\d+$/) ? u : '')
  );
}

export async function resolve(input) {
  const id = songId(input);
  if (!id) throw new Error('没能从链接里识别出网易云歌曲 ID');
  const d = await fetchJson(`https://music.163.com/api/song/detail/?id=${id}&ids=[${id}]`, { headers: headers() });
  const s = d?.songs?.[0];
  if (!s) throw new Error('网易云没有返回这首歌的信息（可能是版权受限）');
  const source = { type: 'netease', id: String(id) };
  const meta = {
    title: s.name || `网易云 ${id}`,
    artist: (s.artists || []).map((a) => a.name).join(' / '),
    cover: s.album?.picUrl || '',
    duration: Math.round((s.duration || 0) / 1000),
    album: s.album?.name || '',
  };
  return { source, meta };
}

function levelOf(br) {
  if (br >= 900000) return 'lossless';
  if (br >= 200000) return 'high';
  return 'standard';
}

function labelOf(br, type) {
  if (br >= 900000) return `无损 ${String(type || '').toUpperCase()}`.trim();
  return `${Math.round(br / 1000)}kbps`;
}

async function fetchUrlAt(id, br) {
  try {
    const d = await fetchJson(
      `https://music.163.com/api/song/enhance/player/url?id=${id}&ids=[${id}]&br=${br}`,
      { headers: headers() },
    );
    const item = d?.data?.[0];
    return item?.url ? item : null;
  } catch {
    return null;
  }
}

/** 枚举这首歌实际能拿到的档位：依次问 无损 / 320k / 192k / 128k，按返回的 br 去重 */
export async function listQualities(source) {
  const id = source.id;
  const wanted = [999000, 320000, 192000, 128000];
  const results = await Promise.all(wanted.map((br) => fetchUrlAt(id, br)));
  const seen = new Map();
  for (const item of results) {
    if (!item?.url) continue;
    const br = Number(item.br) || 0;
    if (!br || seen.has(String(br))) continue;
    seen.set(String(br), {
      id: String(br),
      label: labelOf(br, item.type),
      note: String(item.type || '').toUpperCase(),
      level: levelOf(br),
      kbps: Math.round(br / 1000),
    });
  }
  return sortQualities([...seen.values()]);
}

export async function getStream(source, qualityId) {
  const id = source.id;
  const tried = [];
  if (qualityId && /^\d+$/.test(qualityId)) tried.push(Number(qualityId));
  tried.push(320000, 192000, 128000);

  for (const br of [...new Set(tried)]) {
    const item = await fetchUrlAt(id, br);
    if (item?.url) {
      const realBr = Number(item.br) || br;
      return {
        url: item.url.replace(/^http:\/\//, 'https://'),
        headers: { referer: REFERER },
        expiresAt: Date.now() + 20 * 60 * 1000,
        quality: labelOf(realBr, item.type),
        qualityId: String(realBr),
        ext: (item.type || 'mp3').toLowerCase(),
      };
    }
  }

  const outer = `https://music.163.com/song/media/outer/url?id=${id}.mp3`;
  const r = await request(outer, { headers: headers(), redirect: 'manual' });
  const location = r.headers.get('location');
  if (location) {
    return { url: location, headers: { referer: REFERER }, ext: 'mp3', quality: '128kbps', qualityId: '128000' };
  }
  if (r.ok) {
    const type = r.headers.get('content-type') || '';
    if (type.includes('audio')) return { url: outer, headers: { referer: REFERER }, ext: 'mp3', quality: '128kbps', qualityId: '128000' };
  }
  throw new Error('这首歌在网易云没有可用音源（会员/付费曲目需要登录 Cookie）');
}

export async function search(keyword) {
  const body = new URLSearchParams({
    s: keyword,
    type: '1',
    offset: '0',
    total: 'true',
    limit: '15',
  });
  const d = await fetchJson('https://music.163.com/api/search/get/web', {
    method: 'POST',
    headers: { ...headers(), 'content-type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });
  const songs = d?.result?.songs || [];
  return songs.map((s) => ({
    provider: 'netease',
    title: s.name,
    artist: (s.artists || []).map((a) => a.name).join(' / '),
    duration: Math.round((s.duration || 0) / 1000),
    cover: s.album?.picUrl || '',
    source: { type: 'netease', id: String(s.id) },
    hint: s.album?.name || '',
  }));
}
