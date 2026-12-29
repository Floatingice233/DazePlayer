import crypto from 'node:crypto';
import { fetchJson } from '../net.mjs';

const HEADERS = { referer: 'https://www.kugou.com/' };
const md5 = (s) => crypto.createHash('md5').update(s, 'utf8').digest('hex');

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

/** 取流：唯一签名是 md5(hash 小写 + 'kgcloudv2')，不用登录、不用 cookie */
async function fetchStreamUrl(hash, albumId) {
  const h = String(hash).toLowerCase();
  const key = md5(h + 'kgcloudv2');
  const d = await fetchJson(
    `https://trackercdn.kugou.com/i/v2/?key=${key}&hash=${h}&appid=1005&pid=2&cmd=25&behavior=play&album_id=${albumId || ''}`,
    { headers: HEADERS },
  );
  if (d.status !== 1 || !d.url?.[0]) {
    if (d.status === 2) throw new Error('酷狗这首歌没有免费音源（VIP / 无版权）');
    throw new Error(`酷狗取流失败：${d.error || `status=${d.status}`}`);
  }
  return {
    url: String(d.url[0]).replace(/^http:/, 'https:'),
    ext: d.extName || 'mp3',
    size: d.fileSize || 0,
    quality: d.bitRate ? `${Math.round(d.bitRate / 1000)}kbps` : '',
  };
}

export async function getStream(source) {
  const s = await fetchStreamUrl(source.hash, source.albumId);
  return { url: s.url, headers: HEADERS, ext: s.ext, quality: s.quality, expiresAt: Date.now() + 2 * 60 * 60 * 1000 };
}

export async function resolve(input) {
  const hash = parseHash(input);
  if (!hash) {
    throw new Error('没能识别出酷狗歌曲 hash：请粘贴带 hash= 参数的歌曲链接，或直接用上方搜索');
  }
  const albumId = parseAlbumId(input);
  const stream = await fetchStreamUrl(hash, albumId);

  // 酷狗没有免登录的歌曲详情接口，元数据直接从音频文件里读 ID3
  let meta = { title: '', artist: '', album: '', cover: '', duration: 0 };
  try {
    const { probe } = await import('../ffmpeg.mjs');
    const info = await probe(stream.url, HEADERS);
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
  return { source: { type: 'kugou', hash, albumId }, meta };
}

export async function search(keyword) {
  const d = await fetchJson(
    `https://songsearch.kugou.com/song_search_v2?keyword=${encodeURIComponent(keyword)}&page=1&pagesize=20&platform=WebFilter&format=json&userid=0&clientver=2000`,
    { headers: HEADERS },
  );
  if (d.status !== 1) throw new Error(`酷狗搜索失败：${d.error || `status=${d.status}`}`);
  const lists = d.data?.lists || [];
  return lists
    .filter((it) => it.FileHash)
    .map((it) => ({
      provider: 'kugou',
      title: it.SongName || '',
      artist: it.SingerName || '',
      duration: Number(it.Duration) || 0,
      cover: String(it.Image || '').replace('{size}', '480').replace(/^http:/, 'https:'),
      source: { type: 'kugou', hash: it.FileHash, albumId: String(it.AlbumID || '') },
      hint: it.AlbumName || '',
      playableHint: Number(it.Privilege) === 10 ? false : null,
    }));
}
