import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './config.mjs';

const FILE = path.join(DATA_DIR, 'library.json');

function empty() {
  return { version: 2, tracks: [], playlists: [], updatedAt: new Date().toISOString() };
}

let data = null;

function migrate(raw) {
  if (!raw || typeof raw !== 'object') return empty();
  const out = {
    version: 2,
    tracks: Array.isArray(raw.tracks) ? raw.tracks : [],
    playlists: Array.isArray(raw.playlists) ? raw.playlists : [],
    updatedAt: raw.updatedAt || new Date().toISOString(),
  };
  for (const t of out.tracks) {
    if (typeof t.favorite !== 'boolean') t.favorite = false;
    if (!t.lyrics || !Array.isArray(t.lyrics.lines)) t.lyrics = null;
  }
  for (const pl of out.playlists) {
    if (typeof pl.description !== 'string') pl.description = '';
    if (typeof pl.cover !== 'string') pl.cover = '';
  }
  return out;
}

export function load() {
  if (data) return data;
  try {
    data = migrate(JSON.parse(fs.readFileSync(FILE, 'utf8')));
  } catch {
    // 文件存在但读不出来（损坏 / 被别的程序占用）：先备份再当空库，别让下一次保存把它覆盖掉
    try {
      if (fs.existsSync(FILE)) {
        const bak = `${FILE}.broken-${Date.now()}.json`;
        fs.copyFileSync(FILE, bak);
        console.warn(`曲库文件无法解析，已备份到 ${bak}`);
      }
    } catch {
      /* 备份失败就算了，至少不阻塞启动 */
    }
    data = empty();
  }
  return data;
}

export function save() {
  load();
  data.updatedAt = new Date().toISOString();
  const tmp = `${FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmp, FILE);
  return data;
}

export function tracks() {
  return load().tracks;
}

export function find(id) {
  return load().tracks.find((t) => t.id === id) || null;
}

export function add(track) {
  load().tracks.unshift(track);
  save();
  return track;
}

export function update(id, patch) {
  const t = find(id);
  if (!t) return null;
  // lyrics 单独处理，避免把整个结构覆盖成 undefined
  if ('lyrics' in patch) {
    t.lyrics = patch.lyrics;
    delete patch.lyrics;
  }
  Object.assign(t, patch, { updatedAt: new Date().toISOString() });
  save();
  return t;
}

export function remove(id) {
  const list = load().tracks;
  const i = list.findIndex((t) => t.id === id);
  if (i < 0) return false;
  list.splice(i, 1);
  for (const pl of load().playlists) {
    pl.trackIds = pl.trackIds.filter((x) => x !== id);
  }
  save();
  return true;
}

export function touch(id) {
  const t = find(id);
  if (!t) return null;
  t.playCount = (t.playCount || 0) + 1;
  t.playedAt = new Date().toISOString();
  save();
  return t;
}

/** 喜欢 / 取消喜欢 */
export function setFavorite(id, value) {
  const t = find(id);
  if (!t) return null;
  t.favorite = Boolean(value);
  save();
  return t;
}

/* ---------------- 歌单 ---------------- */

export function playlists() {
  return load().playlists;
}

export function findPlaylist(id) {
  return load().playlists.find((p) => p.id === id) || null;
}

export function createPlaylist(name, opts = {}) {
  const pl = {
    id: `pl_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    name: String(name || '新歌单').slice(0, 60),
    description: String(opts.description || '').slice(0, 300),
    cover: String(opts.cover || ''),
    trackIds: [],
    createdAt: new Date().toISOString(),
  };
  load().playlists.push(pl);
  save();
  return pl;
}

export function updatePlaylist(id, patch) {
  const pl = findPlaylist(id);
  if (!pl) return null;
  if (patch.name !== undefined) pl.name = String(patch.name).slice(0, 60);
  if (patch.description !== undefined) pl.description = String(patch.description).slice(0, 300);
  if (patch.cover !== undefined) pl.cover = String(patch.cover || '');
  if (Array.isArray(patch.trackIds)) pl.trackIds = patch.trackIds;
  save();
  return pl;
}

export function deletePlaylist(id) {
  const list = load().playlists;
  const i = list.findIndex((p) => p.id === id);
  if (i < 0) return false;
  list.splice(i, 1);
  save();
  return true;
}

export function addToPlaylist(playlistId, trackId) {
  const pl = findPlaylist(playlistId);
  if (!pl) return null;
  if (!find(trackId)) return null;
  if (!pl.trackIds.includes(trackId)) pl.trackIds.push(trackId);
  save();
  return pl;
}

export function removeFromPlaylist(playlistId, trackId) {
  const pl = findPlaylist(playlistId);
  if (!pl) return null;
  pl.trackIds = pl.trackIds.filter((x) => x !== trackId);
  save();
  return pl;
}
