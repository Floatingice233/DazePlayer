import { fetchJson, postJson, request } from '../net.mjs';

const HEADERS = { referer: 'https://y.qq.com/', origin: 'https://y.qq.com' };
const MUSICU = 'https://u.y.qq.com/cgi-bin/musicu.fcg';

function pickMid(input) {
  const s = String(input);
  return (
    (s.match(/songmid=([0-9A-Za-z]+)/) || [])[1] ||
    (s.match(/songDetail\/([0-9A-Za-z]+)/) || [])[1] ||
    (s.match(/[?&]mid=([0-9A-Za-z]+)/) || [])[1] ||
    (s.match(/^[0-9A-Za-z]{10,16}$/) ? s : '')
  );
}

function coverOf(albumMid) {
  return albumMid ? `https://y.gtimg.cn/music/photo_new/T002R300x300M000${albumMid}.jpg` : '';
}

/** 批量拿曲目详情（歌名/歌手/时长/专辑/封面/是否需会员） */
async function trackInfoBatch(mids) {
  if (!mids.length) return [];
  const payload = {
    req_1: {
      module: 'music.trackInfo.UniformRuleCtrl',
      method: 'CgiGetTrackInfo',
      param: { types: mids.map(() => 0), mids },
    },
  };
  const d = await fetchJson(
    `${MUSICU}?format=json&data=${encodeURIComponent(JSON.stringify(payload))}`,
    { headers: HEADERS },
  );
  const tracks = d?.req_1?.data?.tracks || [];
  return tracks.map((t) => ({
    provider: 'qq',
    title: t.name || '',
    artist: (t.singer || []).map((s) => s.name).join(' / '),
    duration: Number(t.interval) || 0,
    cover: coverOf(t.album?.mid),
    source: { type: 'qq', mid: t.mid, albumMid: t.album?.mid || '' },
    hint: t.album?.name || '',
    playableHint: t.pay?.pay_play === 1 ? false : null,
  }));
}

export async function resolve(input) {
  const mid = pickMid(input);
  if (!mid) throw new Error('没能识别出 QQ 音乐歌曲 mid：请粘贴 songDetail 页面链接');
  const [hit] = await trackInfoBatch([mid]);
  if (!hit) throw new Error('QQ 音乐没有返回这首歌的信息（可能已下架）');
  const { provider, ...rest } = hit;
  return {
    source: { type: 'qq', mid: hit.source.mid, albumMid: hit.source.albumMid },
    meta: { ...rest, title: hit.title || `QQ 音乐 ${mid}`, playableHint: hit.playableHint },
  };
}

export async function getStream(source) {
  const mid = source.mid;
  const filename = `M500${mid}.mp3`;
  const payload = {
    req_1: {
      module: 'music.vkey.GetVkey',
      method: 'UrlGetVkey',
      param: {
        guid: '10000',
        songmid: [mid],
        songtype: [0],
        uin: '0',
        loginflag: 1,
        platform: '20',
        filename: [filename],
      },
    },
    comm: { uin: '0', format: 'json', ct: 24, cv: 0 },
  };
  const d = await postJson(MUSICU, payload, { headers: HEADERS });
  const data = d?.req_1?.data;
  const item = data?.midurlinfo?.[0] || {};
  if (!item.purl) {
    if (item.err_type === 104003) throw new Error('QQ 音乐这首歌是会员/付费曲目，匿名拿不到音源');
    if (item.err_type === 101404) throw new Error('QQ 音乐这首歌没有该音质的资源');
    throw new Error('QQ 音乐没有给出可用音源');
  }
  const sip = (data.sip || []).find((s) => /^https?:/.test(s)) || '';
  const url = sip + item.purl;

  // vkey 正常不代表 CDN 上真有文件，必须真发一次 Range 请求确认
  const check = await request(url, { headers: { ...HEADERS, range: 'bytes=0-1023' }, timeout: 15000 });
  const head = Buffer.from(await check.arrayBuffer());
  const ok = (check.status === 200 || check.status === 206) && head.length > 0 &&
    (head[0] === 0x49 || head[0] === 0x66 || head[0] === 0x00);
  if (!ok) throw new Error('QQ 音乐这首歌的 CDN 文件不存在（多半已下架）');

  return {
    url,
    headers: { ...HEADERS },
    ext: 'mp3',
    quality: '128kbps',
    expiresAt: Date.now() + 2 * 60 * 60 * 1000,
  };
}

export async function search(keyword) {
  // 1) 正式搜索接口：本机 IP 常被判异常流量（code 2001），试两次
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const d = await postJson(
        MUSICU,
        {
          req_1: {
            module: 'music.search.SearchCgiService',
            method: 'DoSearchForQQMusicDesktop',
            param: { query: keyword, num_per_page: 12, page_num: 1, search_type: 0 },
          },
        },
        { headers: HEADERS },
      );
      const r = d?.req_1;
      if (r?.code === 0) {
        const list = r.data?.body?.song?.list || [];
        if (list.length) {
          return list.map((s) => ({
            provider: 'qq',
            title: s.name || '',
            artist: (s.singer || []).map((x) => x.name).join(' / '),
            duration: Number(s.interval) || 0,
            cover: coverOf(s.album?.mid),
            source: { type: 'qq', mid: s.mid, albumMid: s.album?.mid || '' },
            hint: s.album?.name || '',
            playableHint: s.pay?.pay_play === 1 ? false : null,
          }));
        }
      }
    } catch {
      /* 换个姿势再试 */
    }
  }

  // 2) 兜底：联想接口（稳，但只有 4 条且缺字段），再批量补全
  const box = await fetchJson(
    `https://c.y.qq.com/splcloud/fcgi-bin/smartbox_new.fcg?key=${encodeURIComponent(keyword)}&format=json&inCharset=utf8&outCharset=utf-8`,
    { headers: HEADERS },
  );
  const mids = (box?.data?.song?.itemlist || []).map((i) => i.mid).filter(Boolean);
  return trackInfoBatch(mids);
}
