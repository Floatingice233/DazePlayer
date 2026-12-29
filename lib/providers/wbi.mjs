import crypto from 'node:crypto';
import { fetchJson } from '../net.mjs';

// B 站 WBI 签名：把 img_key/sub_key 按固定表混洗成 mixinKey，再拼参数求 md5。
const MIXIN_KEY_ENC_TAB = [
  46, 47, 18, 2, 53, 8, 23, 32, 15, 50, 10, 31, 58, 3, 45, 35, 27, 43, 5, 49,
  33, 9, 42, 19, 29, 28, 14, 39, 12, 38, 41, 13, 37, 48, 7, 16, 24, 55, 40,
  61, 26, 17, 0, 1, 60, 51, 30, 4, 22, 25, 54, 21, 56, 59, 6, 63, 57, 62, 11,
  36, 20, 34, 44, 52,
];

let cache = { keys: null, at: 0 };

export async function getWbiKeys() {
  if (cache.keys && Date.now() - cache.at < 30 * 60 * 1000) return cache.keys;
  const nav = await fetchJson('https://api.bilibili.com/x/web-interface/nav', {
    headers: { referer: 'https://www.bilibili.com/' },
  });
  const img = nav?.data?.wbi_img?.img_url || '';
  const sub = nav?.data?.wbi_img?.sub_url || '';
  const pick = (u) => u.split('/').pop().split('.')[0];
  const keys = { imgKey: pick(img), subKey: pick(sub) };
  if (!keys.imgKey || !keys.subKey) throw new Error('拿不到 B 站 WBI 签名密钥');
  cache = { keys, at: Date.now() };
  return keys;
}

function mixinKey({ imgKey, subKey }) {
  const raw = imgKey + subKey;
  return MIXIN_KEY_ENC_TAB.map((i) => raw[i]).join('').slice(0, 32);
}

export async function signWbi(params) {
  const keys = await getWbiKeys();
  const mk = mixinKey(keys);
  const wts = Math.round(Date.now() / 1000);
  const merged = { ...params, wts };
  const query = Object.keys(merged)
    .filter((k) => !['w_rid', 'wts'].includes(k))
    .sort()
    .map((k) => {
      const v = String(merged[k]).replace(/[!'()*]/g, '');
      return `${encodeURIComponent(k)}=${encodeURIComponent(v)}`;
    });
  query.push(`wts=${wts}`);
  const base = query.join('&');
  const w_rid = crypto.createHash('md5').update(base + mk).digest('hex');
  return `${base}&w_rid=${w_rid}`;
}
