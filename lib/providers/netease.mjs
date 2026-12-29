import { fetchJson, request } from '../net.mjs';

const REFERER = 'https://music.163.com/';
const HEADERS = { referer: REFERER, cookie: 'os=pc; appver=2.9.7' };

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
  const d = await fetchJson(`https://music.163.com/api/song/detail/?id=${id}&ids=[${id}]`, { headers: HEADERS });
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

export async function getStream(source) {
  const id = source.id;
  // 先试官方取流接口，拿不到再退回 outer 链接
  try {
    const d = await fetchJson(
      `https://music.163.com/api/song/enhance/player/url?id=${id}&ids=[${id}]&br=320000`,
      { headers: HEADERS },
    );
    const item = d?.data?.[0];
    if (item?.url) {
      return {
        url: item.url.replace(/^http:\/\//, 'https://'),
        headers: { referer: REFERER },
        expiresAt: Date.now() + 20 * 60 * 1000,
        quality: item.br ? `${Math.round(item.br / 1000)}kbps` : '',
        ext: (item.type || 'mp3').toLowerCase(),
      };
    }
  } catch {
    /* 继续尝试外链 */
  }

  const outer = `https://music.163.com/song/media/outer/url?id=${id}.mp3`;
  const r = await request(outer, { headers: HEADERS, redirect: 'manual' });
  const location = r.headers.get('location');
  if (location) {
    return { url: location, headers: { referer: REFERER }, ext: 'mp3', quality: '' };
  }
  if (r.ok) {
    const type = r.headers.get('content-type') || '';
    if (type.includes('audio')) return { url: outer, headers: { referer: REFERER }, ext: 'mp3' };
  }
  throw new Error('这首歌在网易云没有可用的免费音源（多半是会员/付费曲目）');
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
    headers: { ...HEADERS, 'content-type': 'application/x-www-form-urlencoded' },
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
