import crypto from 'node:crypto';
import { fetchJson } from '../net.mjs';
import { cookiesFor, pickQuality, sortQualities } from '../quality.mjs';

const HEADERS = { referer: 'https://www.kugou.com/' };
const md5 = (s) => crypto.createHash('md5').update(s, 'utf8').digest('hex');

function headers() {
  const cookie = cookiesFor('kugou');
  return cookie ? { ...HEADERS, cookie } : { ...HEADERS };
}

function parseHash(input) {
  const s = String(input);
  return (
    (s.match(/[?&#]hash=([0-9A-Za-z]+)/) || [])[1] ||
    (s.match(/mixsong\/([0-9A-Za-z]+)/) || [])[1] ||
    (s.match(/^[0-9A-Fa-f]{32}$/) ? s : '')
  );
}

function parseAlbumId(input) {
  return (String(input).match(/[?&#]album_id=(\d+)/) || [])[1] || '';
}

/** 取流：唯一签名是 md5(hash 小写 + 'kgcloudv2') */
async function fetchStreamUrl(hash, albumId) {
  const h = String(hash).toLowerCase();
  const key = md5(h + 'kgcloudv2');
  const d = await fetchJson(
    `https://trackercdn.kugou.com/i/v2/?key=${key}&hash=${h}&appid=1005&pid=2&cmd=25&behavior=play&album_id=${albumId || ''}`,
    { headers: headers() },
  );
  if (d.status !== 1 || !d.url?.[0]) {
    if (d.status === 2) throw new Error('酷狗这首歌没有可用音源（VIP / 无版权）');
    throw new Error(`酷狗取流失败：${d.error || `status=${d.status}`}`);
  }
  return {
    url: String(d.url[0]).replace(/^http:/, 'https:'),
    ext: d.extName || 'mp3',
    size: d.fileSize || 0,
    bitRate: d.bitRate || 0,
    quality: d.bitRate ? `${Math.round(d.bitRate / 1000)}kbps` : '',
  };
}

function tierOf(bitRate, ext) {
  const e = String(ext || '').toLowerCase();
  if (e === 'flac' || bitRate >= 500000) return { level: 'lossless', label: '无损 FLAC', kbps: 999 };
  if (bitRate >= 250000) return { level: 'high', label: '320kbps MP3', kbps: 320 };
  return { level: 'standard', label: '128kbps MP3', kbps: 128 };
}

/** 源里能拿到哪些 hash（128k 必有；HQ / SQ 来自搜索结果或解析时的补查） */
function hashCandidates(source) {
  const list = [];
  if (source.sqHash) list.push({ id: 'flac', hash: source.sqHash, albumId: source.albumId });
  if (source.hqHash) list.push({ id: '320', hash: source.hqHash, albumId: source.albumId });
  if (source.hash) list.push({ id: '128', hash: source.hash, albumId: source.albumId });
  return list;
}

export async function listQualities(source) {
  const results = await Promise.all(
    hashCandidates(source).map(async (c) => {
      try {
        const s = await fetchStreamUrl(c.hash, c.albumId);
        const t = tierOf(s.bitRate, s.ext);
        return { id: c.id, label: t.label, note: String(s.ext || '').toUpperCase(), level: t.level, kbps: t.kbps };
      } catch {
        return null;
      }
    }),
  );
  return sortQualities(results.filter(Boolean));
}

export async function getStream(source, qualityId) {
  const cands = hashCandidates(source);
  if (!cands.length) throw new Error('酷狗音源缺少 hash');
  const want = cands.find((c) => c.id === qualityId);
  const order = want ? [want, ...cands.filter((c) => c.id !== want.id)] : cands;
  let lastErr = '';
  for (const c of order) {
    try {
      const s = await fetchStreamUrl(c.hash, c.albumId);
      const t = tierOf(s.bitRate, s.ext);
      return {
        url: s.url,
        headers: headers(),
        ext: s.ext,
        quality: t.label,
        qualityId: c.id,
        expiresAt: Date.now() + 2 * 60 * 60 * 1000,
      };
    } catch (e) {
      lastErr = e.message;
    }
  }
  throw new Error(lastErr || '酷狗拿不到可用音源');
}

/** 用歌名 + 歌手去搜索里找 HQ / SQ 的 hash（解析单条链接时补全） */
async function enrichHashes(source, meta) {
  const kw = [meta.artist, meta.title].filter(Boolean).join(' ').trim();
  if (!kw) return source;
  try {
    const list = await rawSearch(kw, 10);
    const target = String(source.hash).toLowerCase();
    const hit =
      list.find((x) => String(x.FileHash || '').toLowerCase() === target) ||
      list.find((x) => String(x.SongName || '').includes(meta.title) && String(x.SingerName || '').includes(meta.artist));
    if (hit) {
      return {
        ...source,
        hqHash: hit.HQFileHash || source.hqHash || '',
        sqHash: hit.SQFileHash || source.sqHash || '',
      };
    }
  } catch {
    /* 补查失败不影响基本播放 */
  }
  return source;
}

export async function resolve(input) {
  const hash = parseHash(input);
  if (!hash) {
    throw new Error('没能识别出酷狗歌曲 hash：请粘贴带 hash= 参数的歌曲链接，或直接用搜索');
  }
  const albumId = parseAlbumId(input);
  let source = { type: 'kugou', hash, albumId, hqHash: '', sqHash: '' };
  const stream = await fetchStreamUrl(hash, albumId);

  // 酷狗没有免登录的歌曲详情接口，元数据直接从音频文件里读 ID3
  let meta = { title: '', artist: '', album: '', cover: '', duration: 0 };
  try {
    const { probe } = await import('../ffmpeg.mjs');
    const info = await probe(stream.url, headers());
    const tags = info.tags || {};
    const guessName = tags.title || '';
    meta = {
      title: guessName || `酷狗 ${hash.slice(0, 6)}`,
      artist: tags.artist || tags.album_artist || '',
      album: tags.album || '',
      cover: '',
      duration: Math.round(info.duration || 0),
      quality: stream.quality,
    };
  } catch {
    meta.duration = 0;
  }
  source = await enrichHashes(source, meta);
  return { source, meta };
}

async function rawSearch(keyword, limit = 20) {
  const d = await fetchJson(
    `https://songsearch.kugou.com/song_search_v2?keyword=${encodeURIComponent(keyword)}&page=1&pagesize=${limit}&platform=WebFilter&format=json&userid=0&clientver=2000`,
    { headers: HEADERS },
  );
  if (d.status !== 1) throw new Error(`酷狗搜索失败：${d.error || `status=${d.status}`}`);
  return d.data?.lists || [];
}

export async function search(keyword) {
  const lists = await rawSearch(keyword, 20);
  return lists
    .filter((it) => it.FileHash)
    .map((it) => ({
      provider: 'kugou',
      title: it.SongName || '',
      artist: it.SingerName || '',
      duration: Number(it.Duration) || 0,
      cover: String(it.Image || '').replace('{size}', '480').replace(/^http:/, 'https:'),
      source: {
        type: 'kugou',
        hash: it.FileHash,
        albumId: String(it.AlbumID || ''),
        hqHash: it.HQFileHash || '',
        sqHash: it.SQFileHash || '',
      },
      hint: it.AlbumName || '',
      playableHint: Number(it.Privilege) === 10 ? false : null,
    }));
}
