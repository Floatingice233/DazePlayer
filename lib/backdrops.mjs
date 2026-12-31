import fs from 'node:fs';
import path from 'node:path';
import { USER_DIR, loadConfig, saveConfig } from './config.mjs';
import { uid } from './util.mjs';

export const BACKDROPS_DIR = path.join(USER_DIR, 'backdrops');
export const BACKDROPS_FILE = path.join(USER_DIR, 'backdrops.json');
const LEGACY_NAMES = ['backdrop.jpg', 'backdrop.png', 'backdrop.webp'];
const EXTS = ['jpg', 'jpeg', 'png', 'webp'];

function ensureDir() {
  fs.mkdirSync(BACKDROPS_DIR, { recursive: true });
}

function cleanName(name) {
  const text = String(name || '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 40);
  return text || '我的背景';
}

function loadData() {
  let data = {};
  try {
    data = JSON.parse(fs.readFileSync(BACKDROPS_FILE, 'utf8'));
  } catch {
    data = {};
  }
  const themes = Array.isArray(data.themes) ? data.themes : [];
  return {
    version: 1,
    themes: themes.filter(
      (t) =>
        t &&
        typeof t.id === 'string' &&
        typeof t.file === 'string' &&
        fs.existsSync(path.join(BACKDROPS_DIR, path.basename(t.file))),
    ),
  };
}

function saveData(data) {
  ensureDir();
  const tmp = `${BACKDROPS_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmp, BACKDROPS_FILE);
}

export function findLegacyBackdrop() {
  for (const name of LEGACY_NAMES) {
    const file = path.join(USER_DIR, name);
    if (fs.existsSync(file)) return file;
  }
  return '';
}

export function themeFilePath(theme) {
  return path.join(BACKDROPS_DIR, path.basename(theme.file));
}

export function listThemes() {
  return loadData().themes.map((t) => ({ id: t.id, name: t.name || '未命名背景' }));
}

export function getTheme(id) {
  if (!id) return null;
  return loadData().themes.find((t) => t.id === id) || null;
}

export function activeBackdropFile() {
  const bg = loadConfig().background || 'none';
  if (bg.startsWith('theme:')) {
    const theme = getTheme(bg.slice('theme:'.length));
    if (theme) return themeFilePath(theme);
  }
  return findLegacyBackdrop();
}

/** 把旧版单张 backdrop.jpg 迁移成一个「默认背景」主题，保留升级前的壁纸 */
export function ensureLegacyTheme() {
  ensureDir();
  const data = loadData();
  const cfg = loadConfig();
  let active = cfg.background || 'none';
  const legacy = findLegacyBackdrop();

  if (legacy && active === 'photo') {
    let theme = data.themes.find((t) => t.legacy);
    if (!theme) {
      const ext = (path.extname(legacy).slice(1) || 'jpg').toLowerCase();
      const safeExt = ext === 'jpeg' ? 'jpg' : ext;
      const id = uid('bg');
      const file = `${id}.${safeExt}`;
      fs.copyFileSync(legacy, path.join(BACKDROPS_DIR, file));
      theme = { id, name: '默认背景', file, legacy: true, createdAt: new Date().toISOString() };
      data.themes.push(theme);
      saveData(data);
    }
    active = `theme:${theme.id}`;
    saveConfig({ background: active });
  } else if (!legacy && active === 'photo') {
    active = 'none';
    saveConfig({ background: active });
  }

  if (active.startsWith('theme:') && !data.themes.some((t) => t.id === active.slice('theme:'.length))) {
    active = 'none';
    saveConfig({ background: active });
  }
  return active;
}

export function createTheme({ name, ext, buffer }) {
  const safeExt = String(ext || 'jpg').toLowerCase() === 'jpeg' ? 'jpg' : String(ext || 'jpg').toLowerCase();
  if (!EXTS.includes(safeExt)) throw new Error('背景图只支持 jpg / png / webp');
  if (!buffer || !buffer.length) throw new Error('没有收到图片内容');
  ensureDir();
  const data = loadData();
  const id = uid('bg');
  const file = `${id}.${safeExt}`;
  fs.writeFileSync(path.join(BACKDROPS_DIR, file), buffer);
  const theme = { id, name: cleanName(name), file, createdAt: new Date().toISOString() };
  data.themes.push(theme);
  saveData(data);
  return theme;
}

export function renameTheme(id, name) {
  const data = loadData();
  const theme = data.themes.find((t) => t.id === id);
  if (!theme) return { ok: false, error: '主题不存在' };
  theme.name = cleanName(name);
  saveData(data);
  return { ok: true, theme: { id: theme.id, name: theme.name } };
}

export function deleteTheme(id) {
  const data = loadData();
  const index = data.themes.findIndex((t) => t.id === id);
  if (index < 0) return { ok: false, error: '主题不存在' };
  const [theme] = data.themes.splice(index, 1);
  saveData(data);
  try {
    fs.rmSync(path.join(BACKDROPS_DIR, path.basename(theme.file)), { force: true });
  } catch {}
  let background = loadConfig().background || 'none';
  if (background === `theme:${id}`) {
    background = 'none';
    saveConfig({ background });
  }
  return { ok: true, theme, background };
}
