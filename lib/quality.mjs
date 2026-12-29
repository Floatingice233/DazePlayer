/** 音质档位与账号 Cookie 的统一处理 */
import { loadConfig } from './config.mjs';

export const LEVEL_LABEL = { lossless: '无损', high: '高品质', standard: '标准' };
const RANK = { lossless: 3, high: 2, standard: 1 };

/** 取某个站点在设置里填的 Cookie；没填返回空串 */
export function cookiesFor(site) {
  const cfg = loadConfig();
  const map = {
    bilibili: cfg.bilibiliCookie,
    netease: cfg.neteaseCookie,
    qq: cfg.qqCookie,
    kugou: cfg.kugouCookie,
  };
  return String(map[site] || '').trim();
}

/** 把候选项按「无损 > 高品质 > 标准」排序，同级按码率从高到低 */
export function sortQualities(list) {
  return [...(list || [])].sort((a, b) => {
    const d = (RANK[b.level] || 0) - (RANK[a.level] || 0);
    if (d) return d;
    return (b.kbps || 0) - (a.kbps || 0);
  });
}

/**
 * 按偏好挑一档：
 *  - 'auto'       最高可用
 *  - 'lossless'   优先无损，没有就取最高
 *  - 'high'       优先高品质（320k 档），没有就取最高
 *  - 'standard'   优先标准（128k 档）
 *  - 具体档位 id   精确匹配
 */
export function pickQuality(list, pref = 'auto') {
  const order = sortQualities(list);
  if (!order.length) return null;
  if (!pref || pref === 'auto') return order[0];
  const exact = order.find((q) => q.id === pref);
  if (exact) return exact;
  if (pref === 'lossless') return order.find((q) => q.level === 'lossless') || order[0];
  if (pref === 'high') {
    return order.find((q) => q.level === 'high') || order.find((q) => q.level === 'lossless') || order[0];
  }
  if (pref === 'standard') {
    return [...order].reverse().find((q) => q.level === 'standard') || order[order.length - 1];
  }
  return order[0];
}
