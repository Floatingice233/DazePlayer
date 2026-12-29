/** 歌词：LRC / SRT 解析与生成，B站字幕抓取 */

function pad(n, len = 2) {
  return String(Math.floor(n)).padStart(len, '0');
}

export function msToLrc(sec) {
  const s = Math.max(0, Number(sec) || 0);
  const m = Math.floor(s / 60);
  const rest = s - m * 60;
  const ss = Math.floor(rest);
  const cs = Math.round((rest - ss) * 100);
  return `[${pad(m)}:${pad(ss)}.${pad(Math.min(99, cs))}]`;
}

/** [mm:ss.xx] / [mm:ss:xx] / 一行多个时间标签 */
export function parseLrc(text) {
  const raw = String(text || '').replace(/\r\n?/g, '\n');
  const out = [];
  let offset = 0;
  for (const line of raw.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const meta = trimmed.match(/^\[(ti|ar|al|by|offset):(.*)\]$/i);
    if (meta) {
      if (meta[1].toLowerCase() === 'offset') offset = Number(meta[2]) / 1000 || 0;
      continue;
    }
    const tags = [...trimmed.matchAll(/\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g)];
    if (!tags.length) continue;
    const content = trimmed.replace(/\[[^\]]*\]/g, '').trim();
    if (!content) continue;
    for (const tag of tags) {
      const min = Number(tag[1]);
      const sec = Number(tag[2]);
      const fracRaw = tag[3] || '0';
      const frac = Number(fracRaw) / (fracRaw.length === 3 ? 1000 : fracRaw.length === 2 ? 100 : 10);
      out.push({ t: Math.max(0, min * 60 + sec + frac + offset), text: content });
    }
  }
  out.sort((a, b) => a.t - b.t);
  return out;
}

/** SRT：序号 / 00:00:01,000 --> 00:00:04,000 / 文本（可多行） */
export function parseSrt(text) {
  const raw = String(text || '').replace(/\r\n?/g, '\n');
  const blocks = raw.split(/\n{2,}/);
  const out = [];
  const tc = /(\d{1,2}):(\d{2}):(\d{2})[,.](\d{1,3})\s*-->\s*(\d{1,2}):(\d{2}):(\d{2})[,.](\d{1,3})/;
  for (const block of blocks) {
    const m = tc.exec(block);
    if (!m) continue;
    const start = Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4].padEnd(3, '0')) / 1000;
    const end = Number(m[5]) * 3600 + Number(m[6]) * 60 + Number(m[7]) + Number(m[8].padEnd(3, '0')) / 1000;
    const body = block
      .slice(m.index + m[0].length)
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean)
      .join(' ')
      .replace(/<[^>]+>/g, '');
    if (!body) continue;
    out.push({ t: start, d: Math.max(0.2, end - start), text: body });
  }
  out.sort((a, b) => a.t - b.t);
  return out;
}

/** 自动判断是 LRC 还是 SRT */
export function parseLyrics(text) {
  const s = decodeEntities(String(text || '').replace(/^\uFEFF/, ''));
  if (/-->/.test(s)) return { format: 'srt', lines: parseSrt(s) };
  return { format: 'lrc', lines: parseLrc(s) };
}

/** 解码平台歌词里常见的 HTML 实体 */
export function decodeEntities(text) {
  return String(text || '')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

export function toLrc(lines, meta = {}) {
  const head = [];
  if (meta.title) head.push(`[ti:${meta.title}]`);
  if (meta.artist) head.push(`[ar:${meta.artist}]`);
  if (meta.album) head.push(`[al:${meta.album}]`);
  head.push('[by:听懵你]');
  const body = (lines || [])
    .filter((l) => l && String(l.text || '').trim())
    .sort((a, b) => a.t - b.t)
    .map((l) => `${msToLrc(l.t)}${String(l.text).trim()}`);
  return `${head.join('\n')}\n${body.join('\n')}\n`;
}

/** 把「以整条音源为基准」的歌词平移到「以片段为基准」 */
export function fitToClip(lines, clipStart, clipLength) {
  const out = [];
  for (const l of lines || []) {
    const t = Number(l.t) - clipStart;
    if (!Number.isFinite(t)) continue;
    if (t < -1.2 || t > clipLength + 1.2) continue;
    out.push({ t: Math.max(0, Math.round(t * 100) / 100), text: String(l.text || '').trim() });
  }
  out.sort((a, b) => a.t - b.t);
  return out;
}

/* ---------------- B站字幕 ---------------- */

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function biliHeaders(cookie) {
  const h = { 'user-agent': UA, referer: 'https://www.bilibili.com/' };
  if (cookie) h.cookie = cookie;
  return h;
}

const jsonFetch = async (url, headers) => {
  const r = await fetch(url, { headers, signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
};

/**
 * 抓取 B 站字幕（人工 CC / AI 字幕）。
 * 注意：AI 字幕列表需要登录态（SESSDATA），匿名调用通常返回空数组。
 */
export async function fetchBilibiliSubtitle(source, cookie = '') {
  const { bvid, cid, aid } = source || {};
  if (!bvid || !cid) throw new Error('这条音源没有 bvid/cid，抓不了字幕');
  const headers = biliHeaders(cookie);
  const q = new URLSearchParams({ bvid: String(bvid), cid: String(cid) });
  if (aid) q.set('aid', String(aid));
  const info = await jsonFetch(`https://api.bilibili.com/x/player/v2?${q}`, headers);
  if (info.code !== 0) throw new Error(`B站接口返回：${info.message || info.code}`);

  const subs = info.data?.subtitle?.subtitles || [];
  if (!subs.length) {
    const err = new Error(
      cookie
        ? '这个视频没有可用字幕（UP 主没上传，B站也没生成 AI 字幕）'
        : '没拿到字幕：B站的 AI 字幕需要登录态才能读。到「设置」里填一下 B站 Cookie（SESSDATA），或者用本地识别/手动粘贴。',
    );
    err.code = 'NO_SUBTITLE';
    throw err;
  }

  const pick =
    subs.find((s) => /^zh/i.test(s.lan || '')) ||
    subs.find((s) => /zh|cn/i.test(`${s.lan}${s.lan_doc}`)) ||
    subs[0];
  let url = pick.subtitle_url || '';
  if (url.startsWith('//')) url = `https:${url}`;
  if (!url) throw new Error('字幕地址为空');

  const body = await jsonFetch(url, { 'user-agent': UA, referer: 'https://www.bilibili.com/' });
  const items = body.body || [];
  const lines = items
    .map((it) => ({
      t: Math.max(0, Number(it.from) || 0),
      d: Math.max(0.2, (Number(it.to) || 0) - (Number(it.from) || 0)),
      text: String(it.content || '').trim(),
    }))
    .filter((l) => l.text);
  if (!lines.length) throw new Error('字幕文件里没有内容');
  return { lines, lan: pick.lan || '', lanDoc: pick.lan_doc || '', count: lines.length };
}

/** 从已有字幕里挑出最合适的一条 */
export function pickSubtitle(subs) {
  if (!Array.isArray(subs) || !subs.length) return null;
  return subs.find((s) => /^zh/i.test(s.lan || '')) || subs[0];
}

/* ---------------- 音乐平台歌词 ---------------- */

function linesFromText(text) {
  const cleaned = decodeEntities(String(text || '').replace(/^\uFEFF/, ''));
  const lines = parseLrc(cleaned);
  if (!lines.length) throw new Error('歌词内容为空');
  return lines;
}

/**
 * 酷狗歌词：先用 krcs 搜索（可按 hash / 时长缩小范围），再下载 LRC。
 * 本地文件或直链没有 hash 时，用「歌名 + 歌手」也能搜。
 */
export async function fetchKugouLyrics(track) {
  const hash = track.source?.hash || '';
  const kw = [track.title, track.artist].filter(Boolean).join(' ').trim();
  if (!kw) throw new Error('缺少歌名和歌手，无法搜索歌词');
  const qs = new URLSearchParams({
    ver: '1',
    man: 'yes',
    client: 'mobi',
    keyword: kw,
    duration: String(Math.round((Number(track.duration) || 0) * 1000)),
  });
  if (hash) qs.set('hash', hash);
  const s = await jsonFetch(`https://krcs.kugou.com/search?${qs}`, {
    'user-agent': UA,
    referer: 'https://www.kugou.com/',
  });
  const cands = s?.candidates || [];
  if (!cands.length) throw new Error('酷狗没有找到这首歌的歌词');
  const pick =
    (hash && cands.find((x) => String(x.hash || '').toLowerCase() === hash.toLowerCase())) ||
    cands.find((x) => String(x.song || '').includes(track.title || '')) ||
    cands[0];
  const d = await jsonFetch(
    `https://lyrics.kugou.com/download?ver=1&client=pc&id=${encodeURIComponent(pick.id)}&accesskey=${encodeURIComponent(pick.accesskey)}&fmt=lrc&charset=utf8`,
    { 'user-agent': UA, referer: 'https://www.kugou.com/' },
  );
  if (!d?.content) throw new Error('酷狗歌词下载失败');
  const lines = linesFromText(Buffer.from(d.content, 'base64').toString('utf8'));
  return { lines, source: 'kugou', count: lines.length, lan: 'zh', lanDoc: '酷狗歌词' };
}

export async function fetchNeteaseLyrics(track, cookie = '') {
  const id = track.source?.id;
  if (!id) throw new Error('缺少网易云歌曲 ID');
  const d = await jsonFetch(`https://music.163.com/api/song/lyric?id=${id}&lv=1&kv=1&tv=-1`, {
    'user-agent': UA,
    referer: 'https://music.163.com/',
    cookie: `os=pc; appver=2.9.7${cookie ? `; ${cookie}` : ''}`,
  });
  const text = d?.lrc?.lyric || '';
  if (!text) throw new Error('网易云这首歌没有歌词（可能是纯音乐）');
  const lines = linesFromText(text);
  return { lines, source: 'netease', count: lines.length, lan: 'zh', lanDoc: '网易云歌词' };
}

export async function fetchQQLyrics(track, cookie = '') {
  const mid = track.source?.mid;
  if (!mid) throw new Error('缺少 QQ 音乐歌曲 mid');
  const headers = { 'user-agent': UA, referer: 'https://y.qq.com/portal/player.html' };
  if (cookie) headers.cookie = cookie;
  const d = await jsonFetch(
    `https://c.y.qq.com/lyric/fcgi-bin/fcg_query_lyric_new.fcg?songmid=${encodeURIComponent(mid)}&format=json&nobase64=1&g_tk=5381`,
    headers,
  );
  const text = d?.lyric || '';
  if (!text) throw new Error('QQ 音乐这首歌没有歌词');
  const lines = linesFromText(text);
  return { lines, source: 'qq', count: lines.length, lan: 'zh', lanDoc: 'QQ 音乐歌词' };
}

/** 按音源类型取在线歌词：B站走字幕，音乐平台走各自的歌词接口，本地/直链按歌名去酷狗搜 */
export async function fetchOnlineLyrics(track, cfg = {}) {
  const type = track.source?.type;
  if (type === 'bilibili') {
    const got = await fetchBilibiliSubtitle(track.source, cfg.bilibiliCookie || '');
    return { ...got, source: 'bilibili', count: got.lines.length };
  }
  if (type === 'netease') return fetchNeteaseLyrics(track, cfg.neteaseCookie || '');
  if (type === 'qq') return fetchQQLyrics(track, cfg.qqCookie || '');
  return fetchKugouLyrics(track);
}
