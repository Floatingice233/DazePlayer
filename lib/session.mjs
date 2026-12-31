import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './config.mjs';

const FILE = path.join(DATA_DIR, 'session.json');
const DEFAULTS = {
  version: 1,
  queue: [],
  activeId: null,
  position: 0,
  playing: false,
  queueTitle: '',
  view: 'all',
  sort: 'added',
  nowView: false,
  updatedAt: null,
};

function clean(raw) {
  const s = { ...DEFAULTS, ...(raw && typeof raw === 'object' ? raw : {}) };
  s.queue = Array.isArray(s.queue)
    ? [...new Set(s.queue.filter((x) => typeof x === 'string' && x))].slice(0, 5000)
    : [];
  s.activeId = typeof s.activeId === 'string' && s.activeId ? s.activeId : null;
  s.position = Number.isFinite(Number(s.position)) ? Math.max(0, Number(s.position)) : 0;
  s.playing = Boolean(s.playing);
  s.queueTitle = String(s.queueTitle || '').slice(0, 200);
  s.view = typeof s.view === 'string' && s.view ? s.view.slice(0, 160) : 'all';
  s.sort = ['added', 'title', 'artist', 'album', 'length'].includes(s.sort) ? s.sort : 'added';
  s.nowView = Boolean(s.nowView);
  return s;
}

let cached = null;

export function loadSession() {
  if (cached) return cached;
  try {
    cached = clean(JSON.parse(fs.readFileSync(FILE, 'utf8')));
  } catch {
    cached = clean({});
  }
  return cached;
}

export function saveSession(patch = {}) {
  const next = clean({ ...loadSession(), ...patch, updatedAt: new Date().toISOString() });
  cached = next;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = `${FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(next, null, 2), 'utf8');
  fs.renameSync(tmp, FILE);
  return next;
}
