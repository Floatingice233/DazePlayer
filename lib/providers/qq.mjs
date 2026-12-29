import { fetchJson, postJson, request } from '../net.mjs';
import { cookiesFor, pickQuality, sortQualities } from '../quality.mjs';

const HEADERS = { referer: 'https://y.qq.com/', origin: 'https://y.qq.com' };
const MUSICU = 'https://u.y.qq.com/cgi-bin/musicu.fcg';

function headers() {
  const cookie = cookiesFor('qq');
  return cookie ? { ...HEADERS, cookie } : { ...HEADERS };
}

function uinOf() {
  const m = cookiesFor('qq').match(/(?:^|;\s*)uin=([^;]+)/i);
  return m ? m[1].replace(/^o/i, '').replace(/[^\d]/g, '') || '0' : '0';
}

const QUALITY_TIERS = [
  { id: 'F000', ext: 'flac', label: '无损 FLAC', level: 'lossless', kbps: 999 },
  { id: 'M800', ext: 'mp3', label: '320kbps MP3', level: 'high', kbps: 320 },
  { id: 'C400', ext: 'm4a', label: '128kbps M4A', level: 'standard', kbps: 128 },
  { id: 'M500', ext: 'mp3', label: '128kbps MP3', level: 'standard', kbps: 128 },
];

async function requestVkeys(mid, qualityIds) {
  const tiers = QUALITY_TIERS.filter((t) => qualityIds.includes(t.id));
  const filenames = tiers.map((t) => `${t.id}${mid}.${t.ext}`);
  const build = () => ({
    req_1: {
      module: 'music.vkey.GetVkey',
      method: 'UrlGetVkey',
      param: {
        guid: '10000',
        songmid: [mid],
        songtype: [0],
        uin: uinOf(),
        loginflag: 1,
        platform: '20',
        filename: filenames,
      },
    },
    comm: { uin: uinOf(), format: 'json', ct: 24, cv: 0 },
  });
  let last = null;
  // QQ 的 vkey 接口偶尔抽风（全部返回空 purl），重试一次
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const d = await postJson(MUSICU, build(), { headers: headers() });
      last = d;
      const data = d?.req_1?.data;
      const infos = data?.midurlinfo || [];
      if (infos.some((x) => x?.purl)) break;
    } catch {
      /* 再试一次 */
    }
    await new Promise((r) => setTimeout(r, 600));
  }
  const data = last?.req_1?.data;
  const sip = (data?.sip || []).find((s) => /^https?:/.test(s)) || '';
  return tiers.map((t, i) => ({
    tier: t,
    info: data?.midurlinfo?.[i] || {},
    url: data?.midurlinfo?.[i]?.purl ? sip + data.midurlinfo[i].purl : '',
  }));
}

/** 真发一次 Range 请求确认 CDN 上确实有这个文件 */
async function probeUrl(url) {
  try {
    const r = await request(url, { headers: { ...headers(), range: 'bytes=0-1023' }, timeout: 15000 });
    const head = Buffer.from(await r.arrayBuffer());
    return (r.status === 200 || r.status === 206) && head.length > 0 && (head[0] === 0x49 || head[0] === 0x66 || head[0] === 0x00);
  } catch {
    return false;
  }
}

/** 枚举这首歌实际可用的档位（有登录 Cookie 才可能拿到 320k / 无损） */
export async function listQualities(source) {
  // QQ 的 vkey 接口对「一次问多个档位」很不稳定（经常整批返回无权限），
  // 所以逐档单独问、逐档验证，失败的档位直接跳过。
  const out = [];
  for (const tier of QUALITY_TIERS) {
    if (tier.id === 'F000' && !cookiesFor('qq')) continue;
    try {
      const [r] = await requestVkeys(source.mid, [tier.id]);
      if (r?.url && (await probeUrl(r.url))) {
        out.push({
          id: tier.id,
          label: tier.label,
          note: tier.ext.toUpperCase(),
          level: tier.level,
          kbps: tier.kbps,
        });
      }
    } catch {
      /* 这一档拿不到，跳过 */
    }
    await new Promise((res) => setTimeout(res, 150));
  }
  return sortQualities(out);
}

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

export async function getStream(source, qualityId) {
  const mid = source.mid;
  const preferred = QUALITY_TIERS.find((t) => t.id === qualityId) || null;
  const order = preferred
    ? [preferred, ...QUALITY_TIERS.filter((t) => t.id !== preferred.id)]
    : QUALITY_TIERS;
  let lastErr = '';
  for (const tier of order) {
    const [r] = await requestVkeys(mid, [tier.id]);
    const info = r.info || {};
    if (!r.url) {
      const code = info.err_type || info.result;
      if (code === 104003) lastErr = '这首歌是会员/付费曲目，需要登录 Cookie 且账号有权限';
      else if (code === 101404) lastErr = `没有 ${tier.label} 的权限`;
      continue;
    }
    if (!(await probeUrl(r.url))) {
      lastErr = 'CDN 上没有这个文件（可能已下架）';
      continue;
    }
    return {
      url: r.url,
      headers: headers(),
      ext: tier.ext,
      quality: tier.label,
      qualityId: tier.id,
      expiresAt: Date.now() + 2 * 60 * 60 * 1000,
    };
  }
  throw new Error(`QQ 音乐拿不到可用音源：${lastErr || '需要登录或没有权限'}`);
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
