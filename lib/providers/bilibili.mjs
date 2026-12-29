import { fetchJson, request } from '../net.mjs';
import { signWbi } from './wbi.mjs';
import { UA } from '../net.mjs';
import { cookiesFor, pickQuality, sortQualities } from '../quality.mjs';

const BVID_RE = /BV[0-9A-Za-z]{10}/;
const VIEW = 'https://api.bilibili.com/x/web-interface/view';
const PLAYURL = 'https://api.bilibili.com/x/player/wbi/playurl';
const SEARCH = 'https://api.bilibili.com/x/web-interface/wbi/search/type';
const playCache = new Map();

function cdnHeaders(bvid) {
  return {
    referer: `https://www.bilibili.com/video/${bvid}/`,
    origin: 'https://www.bilibili.com',
    'user-agent': UA,
    'accept-language': 'zh-CN,zh;q=0.9',
  };
}

export async function resolve(input) {
  let url = String(input || '').trim();
  let bvid = (url.match(BVID_RE) || [])[0] || '';
  let aid = (url.match(/\/av(\d+)/i) || [])[1] || '';
  let pageNo = Number((url.match(/[?&]p=(\d+)/) || [])[1] || 1);

  if (!bvid && !aid) {
    const r = await request(url, { redirect: 'follow' });
    const finalUrl = r.url || '';
    const body = await r.text();
    bvid = (finalUrl.match(BVID_RE) || [])[0] || (body.match(BVID_RE) || [])[0] || '';
    aid = aid || (finalUrl.match(/\/av(\d+)/i) || [])[1] || '';
    pageNo = pageNo || Number((finalUrl.match(/[?&]p=(\d+)/) || [])[1] || 1);
    if (!bvid && !aid) throw new Error('没能从这个链接里识别出 B 站视频号（BV 号），请检查链接是否完整');
  }

  const query = bvid ? `bvid=${bvid}` : `aid=${aid}`;
  const v = await fetchJson(`${VIEW}?${query}`, { headers: { referer: 'https://www.bilibili.com/' } });
  if (v.code !== 0 || !v.data) throw new Error(`B 站接口返回：${v.message || v.code}`);
  const data = v.data;

  const pages = (data.pages || []).map((p) => ({
    page: p.page,
    cid: p.cid,
    part: p.part,
    duration: p.duration,
  }));
  const chosen = pages.find((p) => p.page === pageNo) || pages[0] || { cid: data.cid, page: 1, part: data.title, duration: data.duration };

  const source = {
    type: 'bilibili',
    bvid: data.bvid,
    aid: data.aid,
    cid: chosen.cid,
    page: chosen.page || 1,
    pages,
  };
  const multi = pages.length > 1;
  const meta = {
    title: multi ? `${data.title} P${chosen.page} ${chosen.part}` : data.title,
    artist: data.owner?.name || '',
    cover: data.pic || '',
    duration: chosen.duration || data.duration || 0,
    bvid: data.bvid,
    pages,
  };
  return { source, meta };
}

/** 调 playurl 拿 DASH 数据（带 90 秒缓存，列音质和取流共用一次请求） */
async function getPlayData(source) {
  const { bvid, cid } = source;
  const key = `${bvid}:${cid}`;
  const hit = playCache.get(key);
  if (hit && Date.now() - hit.at < 90 * 1000) return hit.data;

  const headers = cdnHeaders(bvid);
  const cookie = cookiesFor('bilibili');
  if (cookie) headers.cookie = cookie;
  const variants = [
    { fnval: 16, fourk: 1, platform: 'pc' },
    { fnval: 4048, fourk: 1, fnver: 0, platform: 'pc' },
  ];
  let lastMessage = '';
  for (const variant of variants) {
    try {
      const signed = await signWbi({ bvid, cid, ...variant });
      const p = await fetchJson(`${PLAYURL}?${signed}`, { headers });
      if (p.code === 0 && p.data?.dash) {
        const dash = p.data.dash;
        const data = {
          audios: [...(dash.audio || [])].sort((a, b) => (b.bandwidth || 0) - (a.bandwidth || 0)),
          flac: dash.flac?.audio || null,
          dolby: (dash.dolby?.audio || [])[0] || null,
        };
        if (data.audios.length || data.flac || data.dolby) {
          playCache.set(key, { data, at: Date.now() });
          return data;
        }
      }
      lastMessage = p.message || String(p.code);
    } catch (e) {
      lastMessage = e.message;
    }
  }
  throw new Error(`取不到音频流：${lastMessage || '该视频可能没有独立音轨或需要登录'}`);
}

function qualitiesOf(data) {
  const list = [];
  for (const a of data.audios || []) {
    const kbps = Math.round((a.bandwidth || 0) / 1000);
    list.push({
      id: String(a.id),
      label: `AAC ${kbps}kbps`,
      note: a.codecs || '',
      level: kbps >= 256 ? 'high' : 'standard',
      kbps,
    });
  }
  if (data.flac) list.push({ id: 'flac', label: '无损 FLAC', note: 'FLAC', level: 'lossless', kbps: 999 });
  if (data.dolby) list.push({ id: 'dolby', label: '杜比全景声', note: 'Dolby', level: 'high', kbps: 320 });
  return sortQualities(list);
}

export async function listQualities(source) {
  return qualitiesOf(await getPlayData(source));
}

export async function getStream(source, qualityId) {
  const { bvid } = source;
  const headers = cdnHeaders(bvid);
  const data = await getPlayData(source);
  const q = pickQuality(qualitiesOf(data), qualityId);
  if (!q) throw new Error('该视频没有可用音轨');
  let pick = null;
  if (q.id === 'flac') pick = data.flac;
  else if (q.id === 'dolby') pick = data.dolby;
  else pick = (data.audios || []).find((a) => String(a.id) === q.id) || data.audios[0];
  const url = pick?.baseUrl || pick?.base_url;
  if (!url) throw new Error('取不到所选音质的音频流');
  return {
    url,
    headers,
    expiresAt: Date.now() + 25 * 60 * 1000,
    quality: q.label,
    qualityId: q.id,
  };
}

/**
 * 取视频流（仅用于截封面帧）。挑码率最低的一档，省流量也够清晰。
 */
export async function getVideoStream(source) {
  const { bvid, cid } = source;
  const headers = cdnHeaders(bvid);
  const variants = [
    { fnval: 16, fourk: 0, platform: 'pc' },
    { fnval: 4048, fourk: 0, fnver: 0, platform: 'pc' },
  ];
  let lastMessage = '';
  for (const variant of variants) {
    try {
      const signed = await signWbi({ bvid, cid, ...variant });
      const p = await fetchJson(`${PLAYURL}?${signed}`, { headers });
      const videos = p.data?.dash?.video;
      if (p.code === 0 && videos?.length) {
        const pick = [...videos].sort((a, b) => (a.bandwidth || 0) - (b.bandwidth || 0))[0];
        return { url: pick.baseUrl || pick.base_url, headers };
      }
      lastMessage = p.message || String(p.code);
    } catch (e) {
      lastMessage = e.message;
    }
  }
  throw new Error(`取不到视频流：${lastMessage || '该视频可能只有音频'}`);
}

export async function search(keyword) {
  const signed = await signWbi({ search_type: 'video', keyword, page: 1, page_size: 12 });
  const r = await fetchJson(`${SEARCH}?${signed}`, { headers: { referer: 'https://search.bilibili.com/' } });
  if (r.code !== 0) throw new Error(`B 站搜索失败：${r.message || r.code}`);
  const list = r.data?.result || [];
  return list.map((it) => ({
    provider: 'bilibili',
    title: String(it.title || '').replace(/<[^>]+>/g, ''),
    artist: it.author || '',
    duration: parseDuration(it.duration),
    cover: it.pic ? (it.pic.startsWith('//') ? `https:${it.pic}` : it.pic) : '',
    source: { type: 'bilibili', bvid: it.bvid, aid: it.aid, cid: 0, page: 1, pages: [] },
    hint: `${it.play ? `${Math.round(it.play / 10000)}万播放` : ''} ${it.pubdate ? new Date(it.pubdate * 1000).toLocaleDateString() : ''}`.trim(),
  }));
}

function parseDuration(str) {
  const parts = String(str || '')
    .split(':')
    .map((n) => Number(n) || 0);
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 0;
}
