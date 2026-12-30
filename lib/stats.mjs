/** 听歌统计：累计时长、播放次数、按天/歌曲/歌手的分布 */
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './config.mjs';

const FILE = path.join(DATA_DIR, 'stats.json');
let cache = null;

function empty() {
  return { version: 1, totalSeconds: 0, totalPlays: 0, byDay: {}, tracks: {}, artists: {} };
}

function dayKey(d = new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function load() {
  if (cache) return cache;
  try {
    cache = JSON.parse(fs.readFileSync(FILE, 'utf8'));
  } catch {
    cache = empty();
  }
  for (const k of ['byDay', 'tracks', 'artists']) {
    if (!cache[k] || typeof cache[k] !== 'object') cache[k] = {};
  }
  if (typeof cache.totalSeconds !== 'number') cache.totalSeconds = 0;
  if (typeof cache.totalPlays !== 'number') cache.totalPlays = 0;
  return cache;
}

function save() {
  const tmp = `${FILE}.tmp`;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(tmp, JSON.stringify(cache, null, 2), 'utf8');
  fs.renameSync(tmp, FILE);
}

/** 累计一段实际收听时长（秒） */
export function addListen(track, seconds) {
  const sec = Number(seconds);
  if (!track || !Number.isFinite(sec) || sec <= 0) return;
  const s = Math.min(3600, sec);
  const data = load();
  data.totalSeconds += s;

  const day = dayKey();
  const d = data.byDay[day] || (data.byDay[day] = { seconds: 0, plays: 0 });
  d.seconds += s;

  const t = data.tracks[track.id] || (data.tracks[track.id] = { title: '', artist: '', seconds: 0, plays: 0 });
  t.title = track.title || t.title || '未命名';
  t.artist = track.artist || t.artist || '';
  t.seconds += s;
  t.lastAt = new Date().toISOString();

  const name = (track.artist || '').trim() || '未知歌手';
  const a = data.artists[name] || (data.artists[name] = { seconds: 0, plays: 0 });
  a.seconds += s;

  save();
}

/** 记一次播放（开始播放一首歌时调用） */
export function addPlay(track) {
  if (!track) return;
  const data = load();
  data.totalPlays += 1;
  const day = dayKey();
  const d = data.byDay[day] || (data.byDay[day] = { seconds: 0, plays: 0 });
  d.plays += 1;

  const t = data.tracks[track.id] || (data.tracks[track.id] = { title: '', artist: '', seconds: 0, plays: 0 });
  t.title = track.title || t.title || '未命名';
  t.artist = track.artist || t.artist || '';
  t.plays += 1;
  t.lastAt = new Date().toISOString();

  const name = (track.artist || '').trim() || '未知歌手';
  const a = data.artists[name] || (data.artists[name] = { seconds: 0, plays: 0 });
  a.plays += 1;

  save();
}

/** 汇总：总览 + 最近 N 天 + 歌曲/歌手排行 + 最活跃的一天 */
export function summary({ days = 30 } = {}) {
  const data = load();
  const n = Math.max(1, Math.min(366, Number(days) || 30));
  const dayList = [];
  for (let i = n - 1; i >= 0; i -= 1) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    const key = dayKey(d);
    const v = data.byDay[key] || { seconds: 0, plays: 0 };
    dayList.push({ date: key, seconds: Math.round(v.seconds), plays: v.plays });
  }
  const sum = (arr) => arr.reduce((acc, x) => acc + (x.seconds || 0), 0);
  const today = dayKey();
  const todaySeconds = Math.round(data.byDay[today]?.seconds || 0);
  const weekSeconds = Math.round(sum(dayList.slice(-7)));
  const monthSeconds = Math.round(sum(dayList));

  const tracks = Object.entries(data.tracks)
    .map(([id, v]) => ({ id, title: v.title || '未命名', artist: v.artist || '', seconds: Math.round(v.seconds || 0), plays: v.plays || 0 }))
    .filter((t) => t.seconds > 0 || t.plays > 0)
    .sort((a, b) => b.seconds - a.seconds || b.plays - a.plays);

  const artists = Object.entries(data.artists)
    .map(([name, v]) => ({ name, seconds: Math.round(v.seconds || 0), plays: v.plays || 0 }))
    .filter((a) => a.seconds > 0 || a.plays > 0)
    .sort((a, b) => b.seconds - a.seconds || b.plays - a.plays);

  const active = Object.entries(data.byDay)
    .map(([date, v]) => ({ date, seconds: Math.round(v.seconds || 0), plays: v.plays || 0 }))
    .sort((a, b) => b.seconds - a.seconds)[0] || null;

  return {
    totalSeconds: Math.round(data.totalSeconds),
    totalPlays: data.totalPlays,
    todaySeconds,
    weekSeconds,
    monthSeconds,
    distinctTracks: tracks.length,
    distinctArtists: artists.length,
    days: dayList,
    topTracks: tracks.slice(0, 10),
    topArtists: artists.slice(0, 8),
    activeDay: active,
  };
}
