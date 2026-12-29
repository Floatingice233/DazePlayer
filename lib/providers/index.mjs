import * as bilibili from './bilibili.mjs';
import * as netease from './netease.mjs';
import * as qq from './qq.mjs';
import * as kugou from './kugou.mjs';
import * as direct from './direct.mjs';

export const PROVIDERS = { bilibili, netease, qq, kugou, direct };

export function detectProvider(url) {
  const s = String(url || '').toLowerCase();
  if (/bilibili\.com|b23\.tv|acg\.tv|bili2233\.cn/.test(s)) return 'bilibili';
  if (/music\.163\.com|y\.music\.163\.com|163cn\.tv/.test(s)) return 'netease';
  if (/qq\.com\/.*(song|playlist|album)|y\.qq\.com|i\.y\.qq\.com/.test(s)) return 'qq';
  if (/kugou\.com/.test(s)) return 'kugou';
  return 'direct';
}

export async function resolveUrl(url) {
  const provider = detectProvider(url);
  const mod = PROVIDERS[provider];
  const { source, meta } = await mod.resolve(url);
  return { provider, source, meta };
}

export function streamKey(source) {
  switch (source.type) {
    case 'bilibili':
      return `bili:${source.bvid}:${source.cid}`;
    case 'netease':
      return `ne:${source.id}`;
    case 'qq':
      return `qq:${source.mid || source.songmid}`;
    case 'kugou':
      return `kg:${source.hash}`;
    case 'local':
      return `local:${source.path}`;
    default:
      return `url:${source.url}`;
  }
}

/** 把 source 还原成一个各 provider 都认得的链接，用于「从搜索结果/曲库重新解析」 */
export function canonicalUrl(source) {
  if (!source || !source.type) return '';
  switch (source.type) {
    case 'bilibili':
      return source.bvid
        ? `https://www.bilibili.com/video/${source.bvid}${source.page > 1 ? `?p=${source.page}` : ''}`
        : '';
    case 'netease':
      return source.id ? `https://music.163.com/#/song?id=${source.id}` : '';
    case 'qq':
      return source.mid ? `https://y.qq.com/n/ryqq/songDetail/${source.mid}` : '';
    case 'kugou':
      return source.hash ? `https://www.kugou.com/song/#hash=${source.hash}&album_id=${source.albumId || ''}` : '';
    case 'direct':
      return source.url || '';
    default:
      return '';
  }
}
