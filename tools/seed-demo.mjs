/**
 * 往曲库里放几首「确认能播」的示例歌，方便第一次打开就有东西可听。
 * 用法：node tools/seed-demo.mjs
 */
const base = process.env.APP_BASE || 'http://127.0.0.1:8787';

const picks = [
  { provider: 'kugou', q: '晴天 蓝心羽', start: 8 },
  { provider: 'qq', q: '晴天和猫 花粥', start: 6 },
  { provider: 'netease', q: '晴天 原唱 周杰伦', start: 5 },
];

const get = async (p) => (await fetch(base + p)).json();
const post = async (p, body) =>
  (
    await fetch(base + p, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
  ).json();

for (const pick of picks) {
  try {
    const s = await get(`/api/search?provider=${pick.provider}&q=${encodeURIComponent(pick.q)}`);
    const candidates = (s.results || []).filter((r) => r.playableHint !== false).slice(0, 4);
    let added = null;
    for (const c of candidates) {
      const d = await post('/api/resolve', {
        source: c.source,
        meta: { title: c.title, artist: c.artist, cover: c.cover, duration: c.duration },
      });
      if (!d.ok || !d.meta.duration) continue;
      const st = await fetch(base + '/api/stream?src=' + encodeURIComponent(d.srcToken), {
        headers: { range: 'bytes=0-256' },
      });
      if (st.status !== 200 && st.status !== 206) continue;
      const dur = d.meta.duration;
      const start = Math.min(pick.start, Math.max(0, dur - 20));
      const end = Math.min(dur, start + 35);
      const r = await post('/api/tracks', {
        source: d.source,
        meta: d.meta,
        title: d.meta.title,
        artist: d.meta.artist,
        cover: d.meta.cover,
        start,
        end,
        duration: dur,
      });
      added = r.track;
      break;
    }
    console.log(added ? `✅ ${added.artist} - ${added.title} (${added.length}s)` : `✗ ${pick.provider} 没有找到能播的`);
  } catch (e) {
    console.log(`✗ ${pick.provider}: ${e.message}`);
  }
}

const lib = await get('/api/library');
console.log(`曲库现有 ${lib.tracks.length} 首`);
