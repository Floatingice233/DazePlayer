'use strict';

/* =========================================================
   TingMuni · 前端 v2
   曲库（喜欢 / 歌单 / 排序）· 切片编辑器 · 在线播放 · 歌词
   ========================================================= */

const $ = (sel) => document.querySelector(sel);

/* 同一个页面服务两种窗口：曲库（主窗口）与编辑（独立窗口） */
const PAGE_PARAMS = new URLSearchParams(location.search);
const WINDOW_MODE = PAGE_PARAMS.get('win') === 'editor' ? 'editor' : 'library';
document.body.classList.add(WINDOW_MODE === 'editor' ? 'mode-editor' : 'mode-library');

const state = {
  tracks: [],
  playlists: [],
  config: {},
  view: 'all', // all | fav | recent | playlist:<id>
  sort: 'added',
  filter: '',
  activeId: null,
  selectedId: null,
  batch: false,
  checked: new Set(),
  queue: [],
  queueIndex: -1,
  dragQueueId: null,
  queueTitle: '全部歌曲',
  queueFilter: '',
  bgThemes: [],
  mode: localStorage.getItem('xj.mode') || 'loop-all',
  rate: Number(localStorage.getItem('xj.rate')) || 1,
  volume: Number(localStorage.getItem('xj.volume') ?? 0.9),
  lyricIndex: -1,
  externalPlaying: false,
  ed: {
    source: null,
    meta: null,
    token: null,
    duration: 0,
    peaks: null,
    start: 0,
    end: 0,
    trackId: null,
    loop: false,
    quality: 'auto',
    qualities: [],
  },
  drag: null,
};

const edAudio = new Audio();
const libAudio = new Audio();
edAudio.preload = 'auto';
libAudio.preload = 'auto';

/* ---------------- 主题 ---------------- */

let themeColors = null;

function readThemeColors() {
  const cs = getComputedStyle(document.documentElement);
  const pick = (name) => cs.getPropertyValue(name).trim();
  return {
    grid: pick('--wave-grid') || '#1b1f2b',
    bar: pick('--wave-bar') || '#3f465e',
    barSel: pick('--wave-bar-sel') || '#3b82f6',
    mask: pick('--wave-mask') || 'rgba(8,9,13,.38)',
    tick: pick('--wave-tick') || '#5f6680',
    head: pick('--wave-playhead') || '#38bdf8',
  };
}

function resolveTheme(pref) {
  if (pref === 'light' || pref === 'dark') return pref;
  return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
}

function applyTheme(pref = 'auto', persist = true) {
  const theme = resolveTheme(pref);
  document.documentElement.dataset.theme = theme;
  try {
    window.TingMuniAndroid?.setSystemBars?.(theme);
  } catch {}
  if (persist) {
    localStorage.setItem('xj.theme', pref);
    savePref({ theme: pref });
  }
  applyAccent(accentColor, false);
  themeColors = readThemeColors();
  const sel = $('#set-theme');
  if (sel) sel.value = pref;
  if (!$('#editor')?.classList.contains('hidden')) drawWave();
}

/* ---------------- 主题色 ---------------- */

const PALETTES = {
  blue: {
    name: '海蓝',
    dark: { accent: '#3b82f6', strong: '#1d4ed8', accent2: '#38bdf8', soft: 'rgba(59,130,246,.16)', row: '#101d33', sel: '#3b82f6', head: '#7dd3fc', shadow: 'rgba(59,130,246,.30)' },
    light: { accent: '#2563eb', strong: '#1e40af', accent2: '#0ea5e9', soft: 'rgba(37,99,235,.10)', row: '#e4edff', sel: '#2563eb', head: '#0284c7', shadow: 'rgba(37,99,235,.25)' },
  },
  cyan: {
    name: '青色',
    dark: { accent: '#06b6d4', strong: '#0e7490', accent2: '#22d3ee', soft: 'rgba(6,182,212,.16)', row: '#0b2730', sel: '#06b6d4', head: '#67e8f9', shadow: 'rgba(6,182,212,.28)' },
    light: { accent: '#0891b2', strong: '#155e75', accent2: '#06b6d4', soft: 'rgba(8,145,178,.10)', row: '#dff5fa', sel: '#0891b2', head: '#0e7490', shadow: 'rgba(8,145,178,.24)' },
  },
  green: {
    name: '绿色',
    dark: { accent: '#22c55e', strong: '#15803d', accent2: '#4ade80', soft: 'rgba(34,197,94,.16)', row: '#0d2417', sel: '#22c55e', head: '#86efac', shadow: 'rgba(34,197,94,.26)' },
    light: { accent: '#16a34a', strong: '#166534', accent2: '#22c55e', soft: 'rgba(22,163,74,.10)', row: '#e2f5e9', sel: '#16a34a', head: '#15803d', shadow: 'rgba(22,163,74,.22)' },
  },
  purple: {
    name: '紫色',
    dark: { accent: '#a855f7', strong: '#7e22ce', accent2: '#c084fc', soft: 'rgba(168,85,247,.16)', row: '#1e1335', sel: '#a855f7', head: '#d8b4fe', shadow: 'rgba(168,85,247,.28)' },
    light: { accent: '#9333ea', strong: '#6b21a8', accent2: '#a855f7', soft: 'rgba(147,51,234,.10)', row: '#f0e6ff', sel: '#9333ea', head: '#7e22ce', shadow: 'rgba(147,51,234,.24)' },
  },
  orange: {
    name: '橙色',
    dark: { accent: '#f59e0b', strong: '#b45309', accent2: '#fbbf24', soft: 'rgba(245,158,11,.16)', row: '#2a1d08', sel: '#f59e0b', head: '#fde68a', shadow: 'rgba(245,158,11,.26)' },
    light: { accent: '#d97706', strong: '#92400e', accent2: '#f59e0b', soft: 'rgba(217,119,6,.10)', row: '#fdf0dc', sel: '#d97706', head: '#b45309', shadow: 'rgba(217,119,6,.22)' },
  },
  pink: {
    name: '粉色',
    dark: { accent: '#ec4899', strong: '#be185d', accent2: '#f472b6', soft: 'rgba(236,72,153,.16)', row: '#2c1020', sel: '#ec4899', head: '#f9a8d4', shadow: 'rgba(236,72,153,.26)' },
    light: { accent: '#db2777', strong: '#9d174d', accent2: '#ec4899', soft: 'rgba(219,39,119,.10)', row: '#fde4ef', sel: '#db2777', head: '#be185d', shadow: 'rgba(219,39,119,.22)' },
  },
};

let accentColor = 'blue';

function applyAccent(colorId, persist = true) {
  const id = PALETTES[colorId] ? colorId : 'blue';
  accentColor = id;
  const theme = document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
  const p = PALETTES[id][theme];
  const root = document.documentElement.style;
  root.setProperty('--accent', p.accent);
  root.setProperty('--accent-strong', p.strong);
  root.setProperty('--accent-2', p.accent2);
  root.setProperty('--accent-soft', p.soft);
  root.setProperty('--row-active', p.row);
  root.setProperty('--wave-bar-sel', p.sel);
  root.setProperty('--wave-playhead', p.head);
  root.setProperty('--accent-shadow', p.shadow);
  if (persist) {
    localStorage.setItem('xj.accent', id);
    savePref({ themeColor: id });
  }
  document.querySelectorAll('.swatch').forEach((b) => b.classList.toggle('active', b.dataset.color === id));
  themeColors = readThemeColors();
  if (!$('#editor')?.classList.contains('hidden')) drawWave();
}

function setAccent(colorId) {
  applyAccent(colorId);
  window.daze?.theme?.set?.(colorId);
}

const MODES = [
  { id: 'sequence', icon: 'order', label: '顺序播放（播完列表就停）' },
  { id: 'loop-all', icon: 'repeat', label: '列表循环' },
  { id: 'loop-one', icon: 'repeatOne', label: '单曲循环' },
  { id: 'shuffle', icon: 'shuffle', label: '随机播放' },
];

/* ---------------- 基础工具 ---------------- */

async function api(path, { method = 'GET', body } = {}) {
  const init = { method, headers: {} };
  if (body !== undefined) {
    init.headers['content-type'] = 'application/json';
    init.body = JSON.stringify(body);
  }
  let res;
  try {
    res = await fetch(path, init);
  } catch {
    throw new Error('无法连接到本地服务，请确认程序仍在运行');
  }
  const text = await res.text();
  let data;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    throw new Error(`服务返回了无法解析的内容（HTTP ${res.status}）`);
  }
  if (!res.ok || data.ok === false) throw new Error(data.error || `请求失败（HTTP ${res.status}）`);
  return data;
}

/** 桌面版把界面偏好写进 config.json，避免本地服务端口变化导致 localStorage 丢失 */
const USE_CONFIG_PREFS = Boolean(window.daze?.desktop);
let prefQueue = {};
let prefTimer = 0;
function savePref(patch) {
  if (!USE_CONFIG_PREFS) return;
  Object.assign(prefQueue, patch);
  clearTimeout(prefTimer);
  prefTimer = setTimeout(() => {
    const body = prefQueue;
    prefQueue = {};
    api('/api/config', { method: 'POST', body }).catch(() => {});
  }, 300);
}

/* ---------------- 播放会话恢复（仅桌面版） ---------------- */

let sessionReady = false;
let sessionSaveTimer = 0;
let lastSessionPos = 0;

function sessionClipPosition() {
  const t = currentTrack();
  if (!t || !libAudio.src) return 0;
  const start = t.start || 0;
  const len = Math.max(0.001, (t.end || t.duration || 0) - start);
  return Math.max(0, Math.min(len, (libAudio.currentTime || 0) - start));
}

function sessionPayload() {
  const t = currentTrack();
  return {
    queue: [...state.queue],
    activeId: t ? t.id : null,
    position: t ? Math.round(sessionClipPosition() * 100) / 100 : 0,
    // 不记录播放状态：下次打开固定停在暂停
    playing: false,
    queueTitle: state.queueTitle || '',
    view: state.view || 'all',
    sort: state.sort || 'added',
    nowView: !$('#view-now')?.classList.contains('hidden'),
  };
}

function saveSessionNow(beacon = false) {
  if (!USE_CONFIG_PREFS || !sessionReady) return;
  const payload = sessionPayload();
  if (beacon && navigator.sendBeacon) {
    try {
      navigator.sendBeacon('/api/session', new Blob([JSON.stringify(payload)], { type: 'application/json' }));
      return;
    } catch {}
  }
  api('/api/session', { method: 'POST', body: payload }).catch(() => {});
}

function saveSessionSoon(delay = 350) {
  if (!USE_CONFIG_PREFS || !sessionReady) return;
  clearTimeout(sessionSaveTimer);
  sessionSaveTimer = setTimeout(() => {
    sessionSaveTimer = 0;
    saveSessionNow();
  }, delay);
}

async function restoreSession() {
  if (!USE_CONFIG_PREFS) return;
  let saved = null;
  try {
    saved = (await api('/api/session')).session;
  } catch {
    saved = null;
  }
  if (!saved) {
    sessionReady = true;
    return;
  }
  const ids = new Set(state.tracks.map((t) => t.id));
  const sorts = ['added', 'title', 'artist', 'album', 'length'];
  if (sorts.includes(saved.sort)) state.sort = saved.sort;
  let view = typeof saved.view === 'string' ? saved.view : 'all';
  if (view.startsWith('playlist:')) {
    const plId = view.slice('playlist:'.length);
    if (!state.playlists.some((p) => p.id === plId)) view = 'all';
  } else if (!['all', 'fav', 'recent'].includes(view)) {
    view = 'all';
  }
  state.view = view;
  state.queue = Array.isArray(saved.queue) ? [...new Set(saved.queue.filter((id) => ids.has(id)))] : [];
  const active = saved.activeId && ids.has(saved.activeId) ? saved.activeId : null;
  if (active && !state.queue.includes(active)) state.queue.push(active);
  state.queueTitle = String(saved.queueTitle || '') || currentListTitle();
  state.activeId = active;
  state.queueIndex = active ? state.queue.indexOf(active) : -1;
  const sortSel = $('#list-sort');
  if (sortSel) sortSel.value = state.sort;
  renderSidebar();
  renderList();
  renderQueue();
  if (active) {
    const t = state.tracks.find((x) => x.id === active);
    const len = Math.max(0.001, (t.end || t.duration || 0) - (t.start || 0));
    const pos = Math.max(0, Number(saved.position) || 0);
    const startAt = pos >= len - 0.5 ? 0 : pos;
    // 打开时固定为暂停状态，不自动续播
    playTrack(t, { keepQueue: true, autoplay: false, startAt, silent: true });
  }
  if (saved.nowView && active) showView('now');
  else showView('list');
  sessionReady = true;
  saveSessionSoon();
}

function fmt(sec, withTenth = false) {
  const s = Math.max(0, Number(sec) || 0);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rest = s % 60;
  const ss = withTenth ? rest.toFixed(1).padStart(4, '0') : String(Math.floor(rest)).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

let toastTimer = null;
function toast(msg, isErr = false) {
  const node = $('#toast');
  node.textContent = msg;
  node.classList.toggle('err', Boolean(isErr));
  node.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => node.classList.add('hidden'), isErr ? 6000 : 2600);
}

/** 带一个操作按钮的提示（例如「已移除 + 撤回」），显示一会儿后自动消失 */
function toastWithAction(msg, label, onAction, duration = 5000) {
  const node = $('#toast');
  if (!node) return;
  node.innerHTML = '';
  node.classList.remove('err');
  const text = el('span', 'toast-msg', msg);
  const btn = el('button', 'toast-action', label);
  btn.type = 'button';
  btn.addEventListener('click', (ev) => {
    ev.stopPropagation();
    node.classList.add('hidden');
    clearTimeout(toastTimer);
    try {
      onAction?.();
    } catch (e) {}
  });
  node.append(text, btn);
  node.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => node.classList.add('hidden'), duration);
}

function el(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** 把某个元素的内容换成 SVG 图标 */
function setIcon(target, name) {
  const node = typeof target === 'string' ? $(target) : target;
  if (node) node.innerHTML = window.iconHtml ? window.iconHtml(name) : '';
  return node;
}

function coverUrl(u) {
  if (!u) return '';
  if (u.startsWith('/api/')) return u;
  return `/api/cover?u=${encodeURIComponent(u)}`;
}

function providerLabel(p) {
  return (
    { bilibili: 'B站', netease: '网易云', qq: 'QQ音乐', kugou: '酷狗', direct: '直链', local: '本地' }[p] ||
    p ||
    '未知'
  );
}

/** 简易弹出菜单 */
function showMenu(x, y, items, opts = {}) {
  document.querySelectorAll('.ctx-menu').forEach((n) => n.remove());
  const menu = el('div', `ctx-menu${opts.compact ? ' compact' : ''}`);
  for (const it of items) {
    if (!it) continue;
    const row = el('div', `ctx-item${it.current ? ' current' : ''}${it.disabled ? ' disabled' : ''}`, it.label);
    row.addEventListener('click', () => {
      if (it.disabled) return;
      menu.remove();
      it.action();
    });
    menu.appendChild(row);
  }
  document.body.appendChild(menu);
  if (opts.minWidth) menu.style.minWidth = `${Math.round(opts.minWidth)}px`;
  const rect = menu.getBoundingClientRect();
  if (opts.anchor) {
    // 下拉菜单：优先向左对齐按钮，右边放不下就右对齐；下方放不下就向上弹
    const a = opts.anchor;
    let left = a.left;
    if (left + rect.width > window.innerWidth - 8) left = a.right - rect.width;
    left = Math.max(8, Math.min(left, window.innerWidth - rect.width - 8));
    let top = a.bottom + 4;
    if (top + rect.height > window.innerHeight - 8) top = a.top - rect.height - 4;
    top = Math.max(8, top);
    menu.style.left = `${Math.round(left)}px`;
    menu.style.top = `${Math.round(top)}px`;
  } else {
    menu.style.left = `${Math.min(x, window.innerWidth - rect.width - 12)}px`;
    menu.style.top = `${Math.min(y, window.innerHeight - rect.height - 12)}px`;
  }
  setTimeout(() => {
    const off = (ev) => {
      if (!menu.contains(ev.target)) {
        menu.remove();
        document.removeEventListener('mousedown', off);
      }
    };
    document.addEventListener('mousedown', off);
  }, 0);
}

/* ---------------- 自建对话框（替代 confirm / prompt） ---------------- */

/**
 * 打开一个对话框。
 * @param {object} opts
 * @param {string} opts.title 标题
 * @param {string} [opts.message] 说明文字（可含 <b>）
 * @param {string} [opts.confirmText] 确认按钮文案
 * @param {string} [opts.cancelText] 取消按钮文案，传 null 表示只有一个按钮
 * @param {boolean} [opts.danger] 危险操作（红色确认按钮）
 * @param {string} [opts.icon] 图标名
 * @param {object} [opts.input] 需要输入时：{label, value, placeholder, hint, required}
 * @returns {Promise<boolean|string|null>} 确认返回 true（或输入值），取消返回 false/null
 */
function openDialog(opts = {}) {
  return new Promise((resolve) => {
    const host = $('#dialog-host');
    host.innerHTML = '';
    host.classList.remove('hidden');

    const card = el('div', `dialog${opts.wide ? ' dialog-wide' : ''}${opts.danger ? ' danger' : ''}`);
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-modal', 'true');

    const head = el('div', 'dialog-head');
    const ico = el('span', 'dialog-ico');
    ico.innerHTML = window.iconHtml(opts.icon || (opts.danger ? 'warning' : 'info'));
    const headText = el('div');
    headText.appendChild(el('div', 'dialog-title', opts.title || ''));
    if (opts.message) {
      const desc = el('div', 'dialog-desc');
      desc.innerHTML = opts.message;
      headText.appendChild(desc);
    }
    head.append(ico, headText);

    const body = el('div', 'dialog-body');
    let input = null;
    if (opts.input) {
      const field = el('div', 'field');
      if (opts.input.label) {
        const lb = el('label', '', opts.input.label);
        field.appendChild(lb);
      }
      input = document.createElement('input');
      input.type = 'text';
      input.value = opts.input.value || '';
      input.placeholder = opts.input.placeholder || '';
      input.spellcheck = false;
      if (opts.input.maxlength) input.maxLength = Number(opts.input.maxlength);
      field.appendChild(input);
      if (opts.input.hint) field.appendChild(el('div', 'field-hint', opts.input.hint));
      body.appendChild(field);
    }

    const foot = el('div', 'dialog-foot');
    const cancelBtn = opts.cancelText === null ? null : el('button', 'ghost', opts.cancelText || '取消');
    const okBtn = el('button', opts.danger ? 'btn-danger' : 'primary', opts.confirmText || '确定');
    if (cancelBtn) foot.appendChild(cancelBtn);
    foot.appendChild(okBtn);

    card.append(head, body, foot);
    host.appendChild(card);

    const cancelValue = opts.input ? null : false;
    const cleanup = () => {
      host.classList.add('hidden');
      host.innerHTML = '';
      document.removeEventListener('keydown', onKey, true);
    };
    const finish = (value) => {
      cleanup();
      resolve(value);
    };

    const submit = () => {
      if (!input) {
        finish(true);
        return;
      }
      const value = input.value.trim();
      if (!value && opts.input.required !== false) {
        input.classList.add('shake');
        input.focus();
        setTimeout(() => input.classList.remove('shake'), 320);
        return;
      }
      finish(value);
    };

    okBtn.addEventListener('click', submit);
    if (cancelBtn) cancelBtn.addEventListener('click', () => finish(cancelValue));
    host.addEventListener('mousedown', (ev) => {
      if (ev.target === host) finish(cancelValue);
    });
    if (input) {
      input.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter') {
          ev.preventDefault();
          submit();
        }
      });
    }

    function onKey(ev) {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        ev.stopPropagation();
        finish(cancelValue);
      } else if (ev.key === 'Enter' && !input) {
        ev.preventDefault();
        submit();
      }
    }
    document.addEventListener('keydown', onKey, true);

    setTimeout(() => (input || okBtn).focus(), 30);
  });
}

/** 确认框，返回 true/false */
function confirmDialog(opts) {
  return openDialog({ ...opts, cancelText: opts.cancelText ?? '取消' }).then((v) => v === true);
}

/** 输入框，返回字符串或 null */
function askText(opts) {
  return openDialog({
    confirmText: '确定',
    cancelText: '取消',
    ...opts,
    input: { required: true, ...(opts.input || {}) },
  });
}

/* ---------------- 曲库 ---------------- */

async function loadLibrary() {
  const data = await api('/api/library');
  state.tracks = data.tracks || [];
  state.playlists = data.playlists || [];
  state.config = { ...state.config, ...(data.config || {}) };
  const ids = new Set(state.tracks.map((t) => t.id));
  state.queue = state.queue.filter((id) => ids.has(id));
  for (const id of [...state.checked]) if (!ids.has(id)) state.checked.delete(id);
  if (state.selectedId && !ids.has(state.selectedId)) state.selectedId = null;
  renderSidebar();
  renderList();
  renderQueue();
  syncEditorTrack();
  saveSessionSoon();
  if (document.documentElement.classList.contains('android')) {
    window.TingMuniAndroid?.ready?.();
  }
}

function renderSidebar() {
  $('#count-all').textContent = state.tracks.length;
  $('#count-fav').textContent = state.tracks.filter((t) => t.favorite).length;
  document.querySelectorAll('.nav-item').forEach((n) => {
    n.classList.toggle('active', n.dataset.view === state.view);
  });

  const box = $('#playlists');
  box.innerHTML = '';
  if (!state.playlists.length) {
    box.appendChild(el('div', 'pl-empty', '还没有歌单'));
    return;
  }
  for (const pl of state.playlists) {
    const item = el('div', 'pl-item');
    if (state.view === `playlist:${pl.id}`) item.classList.add('active');
    const plIco = el('span', 'pl-thumb');
    const cv = playlistCover(pl);
    if (cv) {
      const img = document.createElement('img');
      img.src = coverUrl(cv);
      img.onerror = () => img.remove();
      plIco.appendChild(img);
    } else plIco.innerHTML = window.iconHtml('music');
    item.appendChild(plIco);
    item.appendChild(el('span', 'pl-name', pl.name));
    item.appendChild(el('span', 'pl-num', String(pl.trackIds.length)));
    const del = el('button', 'pl-del', '✕');
    del.title = '删除歌单';
    del.addEventListener('click', async (e) => {
      e.stopPropagation();
      const ok = await confirmDialog({
        title: `删除歌单「${pl.name}」`,
        message: '歌单里的歌仍会保留在「全部歌曲」中。',
        confirmText: '删除歌单',
        danger: true,
      });
      if (!ok) return;
      await api(`/api/playlists/${pl.id}`, { method: 'DELETE' });
      if (state.view === `playlist:${pl.id}`) state.view = 'all';
      await loadLibrary();
    });
    item.appendChild(del);
    item.addEventListener('click', () => {
      state.view = `playlist:${pl.id}`;
      state.checked.clear();
      renderSidebar();
      renderList();
      // 从歌词页（正在播放）打开侧栏选歌单时，要回到列表页
      showView('list');
    });
    box.appendChild(item);
  }
}

/** 歌单封面：优先用歌单自己的封面，没有就用第一首歌的封面 */
function playlistCover(pl) {
  if (!pl) return '';
  if (pl.cover) return pl.cover;
  const first = (pl.trackIds || []).map((id) => state.tracks.find((t) => t.id === id)).find(Boolean);
  return first?.cover || '';
}

function currentPlaylist() {
  if (!state.view.startsWith('playlist:')) return null;
  return state.playlists.find((p) => p.id === state.view.slice('playlist:'.length)) || null;
}

function visibleTracks() {
  let list = state.tracks.slice();
  if (state.view === 'fav') list = list.filter((t) => t.favorite);
  else if (state.view === 'recent') {
    list = list.filter((t) => t.playedAt).sort((a, b) => String(b.playedAt).localeCompare(String(a.playedAt)));
  } else if (state.view.startsWith('playlist:')) {
    const pl = state.playlists.find((p) => p.id === state.view.slice('playlist:'.length));
    list = pl ? pl.trackIds.map((id) => state.tracks.find((t) => t.id === id)).filter(Boolean) : [];
  }
  if (state.filter) {
    const q = state.filter.toLowerCase();
    list = list.filter((t) => `${t.title} ${t.artist} ${t.album || ''}`.toLowerCase().includes(q));
  }
  const manualOrder = state.view.startsWith('playlist:') && state.sort === 'added';
  if (state.view !== 'recent' && !manualOrder) {
    const s = state.sort;
    list.sort((a, b) => {
      if (s === 'title') return String(a.title || '').localeCompare(String(b.title || ''), 'zh');
      if (s === 'artist') return String(a.artist || '').localeCompare(String(b.artist || ''), 'zh');
      if (s === 'album') return String(a.album || '').localeCompare(String(b.album || ''), 'zh');
      if (s === 'length') return (a.length || 0) - (b.length || 0);
      return String(b.addedAt || '').localeCompare(String(a.addedAt || ''));
    });
  }
  return list;
}

function currentListTitle() {
  if (state.view === 'fav') return '我喜欢';
  if (state.view === 'recent') return '最近播放';
  if (state.view.startsWith('playlist:')) {
    const pl = state.playlists.find((p) => p.id === state.view.slice('playlist:'.length));
    return pl ? pl.name : '歌单';
  }
  return '全部歌曲';
}

/** 加载中的骨架，行结构与真实列表一致 */
function renderSkeleton(rows = 6) {
  const table = $('#track-table');
  if (!table) return;
  table.innerHTML = '';
  for (let i = 0; i < rows; i += 1) {
    const row = el('div', 'tr tr-skeleton');
    row.innerHTML = `
      <div class="tr-idx"></div>
      <div class="tr-main">
        <div class="tr-cover sk"></div>
        <div class="tr-text">
          <div class="sk sk-line" style="width:${46 + (i % 3) * 11}%"></div>
          <div class="sk sk-line sk-sm" style="width:${26 + (i % 2) * 9}%"></div>
        </div>
      </div>
      <div class="tr-src"></div>
      <div class="tr-dur"><div class="sk sk-line sk-sm" style="width:64%;margin-left:auto"></div></div>
      <div class="tr-acts"></div>`;
    table.appendChild(row);
  }
}

function renderList() {
  const list = visibleTracks();
  const table = $('#track-table');
  $('#list-title').textContent = state.view.startsWith('playlist:') ? '歌曲' : currentListTitle();
  $('#list-count').textContent = `${list.length} 首`;
  renderPlaylistHero();
  const sortSel = $('#list-sort');
  if (sortSel && sortSel.options[0]) {
    sortSel.options[0].textContent = state.view.startsWith('playlist:') ? '歌单顺序' : '最近添加';
  }
  table.innerHTML = '';

  if (!list.length) {
    const empty = el('div', 'lyr-empty');
    const isAndroid = document.documentElement.classList.contains('android');
    empty.innerHTML = state.tracks.length
      ? isAndroid
        ? '这个歌单还没有歌曲。<br>长按曲目，选「加入歌单…」。'
        : '这个歌单还没有歌曲。<br>右键曲目，选「加入歌单…」。'
      : isAndroid
        ? '还没有歌曲。<br>点左上角菜单里的「新增歌曲」开始。'
        : '还没有歌曲。<br>点左下角「新增歌曲」开始。';
    table.appendChild(empty);
    return;
  }

  list.forEach((t, i) => {
    const row = el('div', 'tr');
    if (t.id === state.activeId) row.classList.add('playing');
    row.dataset.id = t.id;

    const idx = el('div', 'tr-idx');
    if (state.batch) {
      const box = el('span', `tr-check${state.checked.has(t.id) ? ' checked' : ''}`);
      if (state.checked.has(t.id)) box.innerHTML = window.iconHtml('check');
      idx.appendChild(box);
      if (state.checked.has(t.id)) row.classList.add('checked');
    } else if (t.id === state.activeId) idx.innerHTML = window.iconHtml('play');
    else idx.textContent = String(i + 1);
    row.appendChild(idx);

    const main = el('div', 'tr-main');
    const cover = el('div', 'tr-cover');
    if (t.cover) {
      const img = document.createElement('img');
      img.src = coverUrl(t.cover);
      img.loading = 'lazy';
      img.onerror = () => img.remove();
      cover.appendChild(img);
    } else cover.innerHTML = window.iconHtml('music');
    const text = el('div', 'tr-text');
    text.appendChild(el('div', 'tr-title', t.title || '未命名'));
    const sub = [t.artist, t.album].filter(Boolean).join(' · ') || '—';
    text.appendChild(el('div', 'tr-sub', sub));
    main.append(cover, text);
    row.appendChild(main);

    row.appendChild(el('div', 'tr-src', providerLabel(t.source?.type)));
    row.appendChild(el('div', 'tr-dur', fmt(t.length || t.end - t.start)));

    const acts = el('div', 'tr-acts');
    if (t.favorite) {
      acts.classList.add('has-fav');
      row.classList.add('is-fav');
    }
    const mk = (iconName, title, fn, on) => {
      const b = el('button', on ? 'on' : '');
      b.title = title;
      b.innerHTML = window.iconHtml(iconName);
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        fn(e);
      });
      return b;
    };
    acts.appendChild(mk(t.favorite ? 'heartFill' : 'heart', '喜欢（L）', () => toggleFavorite(t.id), t.favorite));
    acts.appendChild(mk('plus', '添加到歌单', (e) => addToPlaylistMenu(t, e.clientX, e.clientY)));
    acts.appendChild(mk('edit', '在编辑器里打开（改标签 / 歌词）', () => editTrack(t.id)));
    acts.appendChild(mk('download', '导出到本地', () => exportTrack(t)));
    if (t.localPath) acts.appendChild(mk('folder', '打开文件位置', () => revealPath(t.localPath)));
    acts.appendChild(mk('trash', '从曲库删除', () => removeTrack(t)));
    row.appendChild(acts);

    if (state.selectedId === t.id) row.classList.add('selected');
    // 单击只选中，不切歌；双击把歌加入播放队列（队列为空时直接开始播放）
    row.addEventListener('click', () => {
      if (state.batch) {
        toggleChecked(t.id);
        return;
      }
      state.selectedId = t.id;
      // 只切样式、不重建 DOM，否则双击的第二下会落在新节点上导致 dblclick 不触发
      document.querySelectorAll('#track-table .tr').forEach((r) => r.classList.toggle('selected', r === row));
    });
    row.addEventListener('dblclick', () => {
      if (state.batch) return;
      addAndPlay(t);
    });
    row.addEventListener('contextmenu', (ev) => {
      ev.preventDefault();
      const pl = currentPlaylist();
      const items = [
        { label: '立即播放', action: () => playTrack(t) },
        { label: '加入播放队列', action: () => addToQueue(t) },
        { label: '下一首播放', action: () => addToQueue(t, { next: true }) },
        { label: '音质', action: () => openQualityMenu(t, ev.clientX, ev.clientY) },
        { label: t.favorite ? '取消喜欢' : '喜欢', action: () => toggleFavorite(t.id) },
        { label: '加入歌单…', action: () => addToPlaylistMenu(t, ev.clientX, ev.clientY) },
        { label: '编辑', action: () => editTrack(t.id) },
        { label: '更换封面…', action: () => editTrack(t.id).then(() => openCoverDialog()) },
        { label: '导出', action: () => exportTrack(t) },
        ...(t.localPath ? [{ label: '打开文件位置', action: () => revealPath(t.localPath) }] : []),
        { label: '从曲库删除', action: () => removeTrack(t) },
      ];
      if (pl) {
        items.splice(3, 0, { label: '从歌单移除', action: () => removeFromPlaylist(pl.id, t.id) });
        items.splice(4, 0, { label: '上移', action: () => moveInPlaylist(pl.id, t.id, -1) });
        items.splice(5, 0, { label: '下移', action: () => moveInPlaylist(pl.id, t.id, 1) });
      }
      showMenu(ev.clientX, ev.clientY, items);
    });
    table.appendChild(row);
  });
  updateBatchBar();
}

/* ---------------- 歌单详情与编辑 ---------------- */

function renderPlaylistHero() {
  const hero = $('#playlist-hero');
  if (!hero) return;
  const pl = currentPlaylist();
  if (!pl) {
    hero.classList.add('hidden');
    return;
  }
  hero.classList.remove('hidden');
  const cover = $('#pl-hero-cover');
  cover.innerHTML = '';
  const cv = playlistCover(pl);
  if (cv) {
    const img = document.createElement('img');
    img.src = coverUrl(cv);
    img.onerror = () => {
      img.remove();
      cover.innerHTML = window.iconHtml('music');
    };
    cover.appendChild(img);
  } else cover.innerHTML = window.iconHtml('music');
  $('#pl-hero-name').textContent = pl.name;
  $('#pl-hero-desc').textContent = pl.description || '暂无简介';
}

async function removeFromPlaylist(plId, trackId) {
  await api(`/api/playlists/${plId}/tracks/${trackId}`, { method: 'DELETE' });
  await loadLibrary();
  notifyLibraryChanged();
}

async function moveInPlaylist(plId, trackId, dir) {
  const pl = state.playlists.find((p) => p.id === plId);
  if (!pl) return;
  const ids = [...pl.trackIds];
  const i = ids.indexOf(trackId);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= ids.length) return;
  [ids[i], ids[j]] = [ids[j], ids[i]];
  await api(`/api/playlists/${plId}`, { method: 'PATCH', body: { trackIds: ids } });
  await loadLibrary();
  notifyLibraryChanged();
}

/** 新建 / 编辑歌单对话框 */
function openPlaylistDialog(playlist, addTrackId = '', addTrackIds = []) {
  const host = $('#dialog-host');
  host.innerHTML = '';
  host.classList.remove('hidden');
  const editing = Boolean(playlist);
  let coverValue = playlist?.cover || '';

  const card = el('div', 'dialog dialog-wide');
  card.setAttribute('role', 'dialog');
  card.setAttribute('aria-modal', 'true');
  card.innerHTML = `
    <div class="dialog-head">
      <span class="dialog-ico">${window.iconHtml(editing ? 'edit' : 'plus')}</span>
      <div>
        <div class="dialog-title">${editing ? '编辑歌单' : '新建歌单'}</div>
      </div>
    </div>
    <div class="dialog-body">
      <div class="pl-dialog-row">
        <div class="pl-dialog-cover" id="pl-dialog-cover"></div>
        <div class="field" style="flex:1">
          <div class="field-inline">
            <button class="ghost small" data-act="pick-cover">选择封面</button>
            <button class="ghost small" data-act="clear-cover">移除封面</button>
          </div>
        </div>
      </div>
      <div class="field">
        <label for="pl-name-input">歌单名称</label>
        <input id="pl-name-input" spellcheck="false" placeholder="例如：睡前、通勤" value="${escapeAttr(playlist?.name || '')}" />
      </div>
      <div class="field">
        <label for="pl-desc-input">简介</label>
        <textarea id="pl-desc-input" spellcheck="false" placeholder="可选，简单写一句">${escapeHtml(playlist?.description || '')}</textarea>
      </div>
    </div>
    <div class="dialog-foot">
      <button class="ghost" data-act="cancel">取消</button>
      <button class="primary" data-act="save">${editing ? '保存' : '创建'}</button>
    </div>`;
  host.appendChild(card);

  const preview = card.querySelector('#pl-dialog-cover');
  const paintCover = () => {
    preview.innerHTML = '';
    if (!coverValue) {
      preview.innerHTML = window.iconHtml('music');
      return;
    }
    const img = document.createElement('img');
    img.src = coverUrl(coverValue);
    img.onerror = () => {
      img.remove();
      preview.innerHTML = window.iconHtml('music');
    };
    preview.appendChild(img);
  };
  paintCover();

  const close = () => {
    host.classList.add('hidden');
    host.innerHTML = '';
  };

  card.addEventListener('click', async (ev) => {
    const btn = ev.target.closest('[data-act]');
    if (!btn) return;
    const act = btn.dataset.act;
    if (act === 'cancel') {
      close();
      return;
    }
    if (act === 'clear-cover') {
      coverValue = '';
      paintCover();
      return;
    }
    if (act === 'pick-cover') {
      const picker = document.createElement('input');
      picker.type = 'file';
      picker.accept = 'image/*';
      picker.onchange = async () => {
        const file = picker.files?.[0];
        if (!file) return;
        try {
          const res = await fetch('/api/cover/upload', {
            method: 'POST',
            headers: { 'x-file-name': encodeURIComponent(file.name), 'content-type': 'application/octet-stream' },
            body: file,
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok || data.ok === false) throw new Error(data.error || '上传失败');
          coverValue = data.cover;
          paintCover();
        } catch (e) {
          toast(e.message, true);
        }
      };
      picker.click();
      return;
    }
    if (act === 'save') {
      const name = card.querySelector('#pl-name-input').value.trim();
      const description = card.querySelector('#pl-desc-input').value.trim();
      if (!name) {
        toast('请输入歌单名称', true);
        return;
      }
      try {
        let saved;
        if (editing) {
          const { playlist: p } = await api(`/api/playlists/${playlist.id}`, {
            method: 'PATCH',
            body: { name, description, cover: coverValue },
          });
          saved = p;
        } else {
          const { playlist: p } = await api('/api/playlists', {
            method: 'POST',
            body: { name, description, cover: coverValue },
          });
          saved = p;
        }
        const idsToAdd = [...(addTrackIds || [])];
        if (addTrackId) idsToAdd.unshift(addTrackId);
        for (const id of idsToAdd) {
          await api(`/api/playlists/${saved.id}/tracks`, { method: 'POST', body: { trackId: id } });
        }
        state.view = `playlist:${saved.id}`;
        close();
        await loadLibrary();
        notifyLibraryChanged();
        toast(editing ? '歌单已更新' : `已创建歌单「${name}」`);
      } catch (e) {
        toast(e.message, true);
      }
    }
  });
  setTimeout(() => card.querySelector('#pl-name-input')?.focus(), 30);
}

function escapeAttr(s) {
  return String(s || '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
}

/** 往歌单里挑歌的对话框 */
function openAddSongsDialog(playlist) {
  const host = $('#dialog-host');
  host.innerHTML = '';
  host.classList.remove('hidden');

  const card = el('div', 'dialog dialog-wide');
  card.setAttribute('role', 'dialog');
  card.setAttribute('aria-modal', 'true');
  card.innerHTML = `
    <div class="dialog-head">
      <span class="dialog-ico">${window.iconHtml('plus')}</span>
      <div>
        <div class="dialog-title">添加到「${escapeHtml(playlist.name)}」</div>
        <div class="dialog-desc">点击右侧按钮即可加入，可连续添加。</div>
      </div>
    </div>
    <div class="dialog-body">
      <div class="field">
        <input id="pl-pick-search" placeholder="搜索歌名或歌手" spellcheck="false" aria-label="搜索" />
      </div>
      <div class="pl-pick-list" id="pl-pick-list"></div>
    </div>
    <div class="dialog-foot">
      <button class="primary" data-act="done">完成</button>
    </div>`;
  host.appendChild(card);

  const close = () => {
    host.classList.add('hidden');
    host.innerHTML = '';
  };
  const listBox = card.querySelector('#pl-pick-list');
  const searchInput = card.querySelector('#pl-pick-search');
  const currentIds = () => {
    const latest = state.playlists.find((p) => p.id === playlist.id);
    return new Set(latest?.trackIds || []);
  };

  const renderPick = () => {
    const q = searchInput.value.trim().toLowerCase();
    const inPl = currentIds();
    const list = state.tracks.filter((t) => !q || `${t.title} ${t.artist}`.toLowerCase().includes(q));
    listBox.innerHTML = '';
    if (!list.length) {
      listBox.appendChild(el('div', 'lyr-empty', '没有匹配的歌曲'));
      return;
    }
    for (const t of list) {
      const row = el('div', 'pl-pick-row');
      const cover = el('div', 'pl-pick-cover');
      if (t.cover) {
        const img = document.createElement('img');
        img.src = coverUrl(t.cover);
        img.onerror = () => img.remove();
        cover.appendChild(img);
      } else cover.innerHTML = window.iconHtml('music');
      const text = el('div', 'pl-pick-text');
      text.appendChild(el('div', 'pl-pick-title', t.title || '未命名'));
      text.appendChild(el('div', 'pl-pick-artist', t.artist || ''));
      const added = inPl.has(t.id);
      const btn = el('button', `ghost small pl-pick-btn${added ? ' added' : ''}`, added ? '已在歌单' : '添加');
      btn.disabled = added;
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        btn.textContent = '添加中…';
        try {
          await api(`/api/playlists/${playlist.id}/tracks`, { method: 'POST', body: { trackId: t.id } });
          await loadLibrary();
          notifyLibraryChanged();
          renderPick();
        } catch (e) {
          toast(e.message, true);
          btn.disabled = false;
          btn.textContent = '添加';
        }
      });
      row.append(cover, text, btn);
      listBox.appendChild(row);
    }
  };
  renderPick();
  searchInput.addEventListener('input', renderPick);
  card.querySelector('[data-act="done"]').addEventListener('click', close);
  setTimeout(() => searchInput.focus(), 30);
}

/* ---------------- 批量操作 ---------------- */

function batchTracks() {
  return state.tracks.filter((t) => state.checked.has(t.id));
}

function toggleBatchMode(force) {
  state.batch = force === undefined ? !state.batch : Boolean(force);
  state.checked.clear();
  renderList();
}

function updateBatchBar() {
  const bar = $('#batch-bar');
  const btn = $('#btn-batch');
  if (btn) btn.textContent = state.batch ? '退出批量' : '批量';
  if (!bar) return;
  bar.classList.toggle('hidden', !state.batch);
  const count = $('#batch-count');
  if (count) count.textContent = `已选 ${state.checked.size} 首`;
  const visible = visibleTracks();
  const all = visible.length > 0 && visible.every((t) => state.checked.has(t.id));
  const allBtn = $('#batch-all');
  if (allBtn) allBtn.textContent = all ? '取消全选' : '全选';
}

function toggleChecked(id) {
  if (state.checked.has(id)) state.checked.delete(id);
  else state.checked.add(id);
  renderList();
}

function addManyToQueue(tracks) {
  if (!tracks.length) return;
  const wasEmpty = state.queue.length === 0;
  let added = 0;
  for (const t of tracks) {
    if (!state.queue.includes(t.id)) {
      state.queue.push(t.id);
      added += 1;
    }
  }
  if (wasEmpty) state.queueTitle = '播放队列';
  renderQueue();
  if (wasEmpty && (!state.activeId || !libAudio.src)) {
    const first = state.tracks.find((t) => t.id === state.queue[0]);
    if (first) playTrack(first, { keepQueue: true });
    return;
  }
  toast(added ? `已加入播放队列 ${added} 首` : '所选歌曲已在播放队列中');
}

async function batchAddToPlaylist(plId) {
  const tracks = batchTracks();
  if (!tracks.length) return;
  for (const t of tracks) {
    await api(`/api/playlists/${plId}/tracks`, { method: 'POST', body: { trackId: t.id } });
  }
  await loadLibrary();
  notifyLibraryChanged();
  toast(`已把 ${tracks.length} 首加入歌单`);
}

function batchNewPlaylist() {
  const tracks = batchTracks();
  if (!tracks.length) {
    toast('请先选择歌曲', true);
    return;
  }
  openPlaylistDialog(null, '', tracks.map((t) => t.id));
}

/** 桌面端不需要；安卓端把导出结果复制到公共下载目录 */
function handoffExport(out) {
  if (!out?.file) return;
  const name = String(out.file).split(/[\\/]/).pop();
  window.daze?.file?.saveToDownloads?.(out.file, out.format || '', name);
}

async function batchExport(tracks) {
  if (!tracks.length) return;
  toast(`开始导出 ${tracks.length} 首…`);
  let ok = 0;
  let failed = 0;
  for (const t of tracks) {
    try {
      const out = await api('/api/export', {
        method: 'POST',
        body: { trackId: t.id, format: state.config.exportFormat || 'm4a', mode: state.config.exportMode || 'fast' },
      });
      handoffExport(out);
      ok += 1;
      toast(`正在导出 ${ok}/${tracks.length}…`);
    } catch {
      failed += 1;
    }
  }
  await loadLibrary();
  toast(`导出完成：${ok} 首${failed ? `，失败 ${failed} 首` : ''}`, failed > 0);
}

async function batchDelete(tracks) {
  if (!tracks.length) return;
  const ok = await confirmDialog({
    title: `删除 ${tracks.length} 首歌曲`,
    message: '会同时从歌单和播放队列移除，本地文件不受影响。',
    confirmText: '删除',
    danger: true,
  });
  if (!ok) return;
  for (const t of tracks) {
    await api(`/api/tracks/${t.id}`, { method: 'DELETE' });
    if (state.activeId === t.id) stopPlayback();
  }
  state.checked.clear();
  await loadLibrary();
  notifyLibraryChanged();
  toast(`已删除 ${tracks.length} 首`);
}

/** 加入歌单的弹出菜单 */
function addToPlaylistMenu(track, x, y) {
  const items = state.playlists.map((pl) => ({
    label: `添加到「${pl.name}」`,
    action: async () => {
      await api(`/api/playlists/${pl.id}/tracks`, { method: 'POST', body: { trackId: track.id } });
      toast(`已添加到「${pl.name}」`);
      await loadLibrary();
    },
  }));
  items.push({
    label: '新建歌单并加入…',
    action: () => openPlaylistDialog(null, track.id),
  });
  showMenu(x, y, items);
}

async function removeTrack(track) {
  const ok = await confirmDialog({
    title: '从曲库移除',
    message: '同时移出所有歌单，本地文件不受影响。',
    confirmText: '移除',
    danger: true,
  });
  if (!ok) return;
  await api(`/api/tracks/${track.id}`, { method: 'DELETE' });
  if (state.activeId === track.id) stopPlayback();
  await loadLibrary();
  notifyLibraryChanged();
}

async function toggleFavorite(id) {
  const t = state.tracks.find((x) => x.id === id);
  if (!t) return;
  await api(`/api/tracks/${id}`, { method: 'PATCH', body: { favorite: !t.favorite } });
  t.favorite = !t.favorite;
  renderSidebar();
  renderList();
  updatePlaybarLike();
  pushTaskbarLyric();
  notifyMediaState();
  toast(t.favorite ? '已加入「我喜欢」' : '已从「我喜欢」中移除');
}

/* ---------------- 播放 ---------------- */

/** 给 range 滑杆画上已填充进度（配合 CSS 的 --fill 变量） */
function paintRange(input) {
  if (!input) return;
  const min = Number(input.min || 0);
  const max = Number(input.max || 100);
  const val = Number(input.value || 0);
  const pct = max > min ? ((val - min) / (max - min)) * 100 : 0;
  input.style.setProperty('--fill', `${Math.max(0, Math.min(100, pct))}%`);
}

function setVolume(v, persist = true) {
  state.volume = Math.max(0, Math.min(1, Number(v) || 0));
  edAudio.volume = state.volume;
  libAudio.volume = state.volume;
  const slider = $('#vol');
  if (slider) {
    slider.value = String(Math.round(state.volume * 100));
    paintRange(slider);
  }
  localStorage.setItem('xj.volume', String(state.volume));
  if (persist) savePref({ volume: state.volume });
  const ico = $('#vol-ico');
  if (ico) ico.innerHTML = window.iconHtml(state.volume === 0 ? 'volumeMute' : state.volume < 0.5 ? 'volumeLow' : 'volume');
}

function openNowView() {
  renderNowView();
  showView('now');
}

function buildQueue() {
  state.queue = visibleTracks().map((t) => t.id);
  state.queueTitle = currentListTitle();
}

function currentTrack() {
  return state.tracks.find((t) => t.id === state.activeId) || null;
}

/* ---------------- 播放队列 ---------------- */

function queueTracks() {
  return state.queue.map((id) => state.tracks.find((t) => t.id === id)).filter(Boolean);
}

function renderQueue() {
  const list = $('#queue-list');
  if (!list) return;
  saveSessionSoon();
  const all = queueTracks();
  const q = (state.queueFilter || '').trim().toLowerCase();
  const shown = q ? all.filter((t) => `${t.title} ${t.artist}`.toLowerCase().includes(q)) : all;
  const countEl = $('#queue-count');
  if (countEl) countEl.textContent = `${all.length} 首`;
  const srcEl = $('#queue-source');
  if (srcEl) srcEl.textContent = `来源：${state.queueTitle || currentListTitle()} · 拖动可调整顺序`;
  list.innerHTML = '';
  if (!shown.length) {
    const empty = el('div', 'q-empty');
    empty.innerHTML = all.length
      ? '没有匹配的歌曲'
      : '队列是空的。<br>在曲库里双击一首歌，或右键「加入播放队列」。';
    list.appendChild(empty);
    return;
  }
  shown.forEach((t) => {
    const row = el('div', 'q-row');
    row.dataset.id = t.id;
    if (t.id === state.activeId) row.classList.add('active');
    const idx = el('div', 'q-idx');
    if (t.id === state.activeId) idx.innerHTML = window.iconHtml('play');
    else idx.textContent = String(all.indexOf(t) + 1);
    const cover = el('div', 'q-cover');
    if (t.cover) {
      const img = document.createElement('img');
      img.src = coverUrl(t.cover);
      img.onerror = () => img.remove();
      cover.appendChild(img);
    } else cover.innerHTML = window.iconHtml('music');
    const text = el('div', 'q-text');
    text.appendChild(el('div', 'q-title', t.title || '未命名'));
    text.appendChild(el('div', 'q-artist', t.artist || ''));
    const dur = el('div', 'q-dur', fmt(t.length || t.end - t.start));
    const rm = el('button', 'q-remove');
    rm.title = '从队列移除';
    rm.innerHTML = window.iconHtml('close');
    rm.addEventListener('click', (ev) => {
      ev.stopPropagation();
      removeFromQueue(t.id);
    });
    row.append(idx, cover, text, dur, rm);
    row.addEventListener('click', () => playTrack(t, { keepQueue: true }));
    // 队列内拖拽排序
    row.draggable = true;
    row.addEventListener('dragstart', (ev) => {
      state.dragQueueId = t.id;
      try {
        ev.dataTransfer.effectAllowed = 'move';
        ev.dataTransfer.setData('text/plain', t.id);
      } catch {
        /* ignore */
      }
      row.classList.add('dragging');
    });
    row.addEventListener('dragend', () => {
      state.dragQueueId = null;
      row.classList.remove('dragging');
    });
    row.addEventListener('dragover', (ev) => {
      if (!state.dragQueueId || state.dragQueueId === t.id) return;
      ev.preventDefault();
      if (ev.dataTransfer) ev.dataTransfer.dropEffect = 'move';
    });
    row.addEventListener('drop', (ev) => {
      ev.preventDefault();
      const fromId = state.dragQueueId || ev.dataTransfer?.getData('text/plain');
      const from = state.queue.indexOf(fromId);
      const to = state.queue.indexOf(t.id);
      state.dragQueueId = null;
      if (from < 0 || to < 0 || from === to) return;
      const ids = [...state.queue];
      const [moved] = ids.splice(from, 1);
      ids.splice(to, 0, moved);
      state.queue = ids;
      renderQueue();
      toast('已调整播放顺序');
    });
    list.appendChild(row);
  });
}

/** 把一首歌加入播放队列；next=true 时插到当前曲目后面 */
function addToQueue(track, opts = {}) {
  if (!track) return;
  if (opts.next) {
    state.queue = state.queue.filter((id) => id !== track.id);
    const cur = state.activeId ? state.queue.indexOf(state.activeId) : -1;
    state.queue.splice(cur >= 0 ? cur + 1 : state.queue.length, 0, track.id);
    renderQueue();
    toast(`下一首播放：${track.title || '未命名'}`);
    return;
  }
  if (state.queue.includes(track.id)) {
    toast('已在播放队列中');
    return;
  }
  const wasEmpty = state.queue.length === 0;
  state.queue.push(track.id);
  if (wasEmpty) state.queueTitle = '播放队列';
  renderQueue();
  if (!state.activeId || !libAudio.src) {
    playTrack(track, { keepQueue: true });
  } else {
    toast(`已加入播放队列：${track.title || '未命名'}`);
  }
}

/** 双击曲库里的歌：加入播放队列并立即播放 */
function addAndPlay(track) {
  if (!track) return;
  const wasEmpty = state.queue.length === 0;
  if (!state.queue.includes(track.id)) state.queue.push(track.id);
  if (wasEmpty) state.queueTitle = '播放队列';
  playTrack(track, { keepQueue: true });
}

function removeFromQueue(id) {
  const i = state.queue.indexOf(id);
  if (i < 0) return;
  state.queue.splice(i, 1);
  if (state.activeId === id) {
    const nextId = state.queue[i] || state.queue[i - 1] || '';
    const nextTrack = nextId ? state.tracks.find((t) => t.id === nextId) : null;
    renderQueue();
    if (nextTrack) playTrack(nextTrack, { keepQueue: true });
    else stopPlayback();
    return;
  }
  renderQueue();
}

function clearQueue() {
  state.queue = [];
  state.queueIndex = -1;
  stopPlayback();
  renderQueue();
}

function toggleQueuePanel(force) {
  const panel = $('#queue-panel');
  if (!panel) return;
  const show = force === undefined ? panel.classList.contains('hidden') : force;
  panel.classList.toggle('hidden', !show);
  if (show) {
    state.queueFilter = '';
    const input = $('#queue-search');
    if (input) input.value = '';
    renderQueue();
  }
}

let lastMediaNotifyAt = 0;

/** 安卓系统媒体卡片需要的信息（封面用绝对地址，供原生层下载） */
function androidMediaPayload() {
  const t = currentTrack();
  const hasTrack = Boolean(t && libAudio.src);
  const start = t?.start || 0;
  const end = t?.end || t?.duration || 0;
  const duration = t ? Math.max(0.1, end - start) : 0;
  const raw = hasTrack ? (libAudio.currentTime || 0) - start : 0;
  const position = Math.max(0, Math.min(duration, raw));
  let cover = '';
  if (t?.cover) {
    try {
      cover = new URL(coverUrl(t.cover), location.origin).href;
    } catch {
      cover = '';
    }
  }
  return {
    hasTrack,
    title: t?.title || '',
    artist: t?.artist || '',
    album: t?.album || '',
    cover,
    playing: hasTrack && !libAudio.paused,
    position,
    duration,
    favorite: Boolean(t?.favorite),
  };
}

function notifyMediaState() {
  if (!document.documentElement.classList.contains('android')) return;
  try {
    window.TingMuniAndroid?.mediaState?.(JSON.stringify(androidMediaPayload()));
  } catch {}
}

/** 把播放状态告诉主进程（托盘提示与菜单要用），安卓端同时更新系统媒体卡片 */
function notifyPlayerState() {
  if (WINDOW_MODE !== 'library') return;
  const t = currentTrack();
  window.daze?.player?.notify?.({
    title: t?.title || '',
    artist: t?.artist || '',
    playing: Boolean(libAudio.src && !libAudio.paused),
  });
  notifyMediaState();
}

/** 其他播放器正在播放时，暂停本地曲库与编辑器试听 */
function yieldToExternal(forceNotice = false) {
  let wasPlaying = false;
  try {
    if (libAudio.src && !libAudio.paused) {
      wasPlaying = true;
      libAudio.pause();
    }
  } catch {}
  try {
    if (!edAudio.paused) {
      wasPlaying = true;
      edAudio.pause();
    }
  } catch {}
  if (wasPlaying || forceNotice) toast('其他播放器正在播放，已暂停');
}

/* ---------------- 听歌统计 ---------------- */

let lastListenTick = 0;
let listenTrackId = '';
let playCompleted = false;

/** 一首歌播到结尾时记一次播放；同一次播放只记一次（循环重播会重新计） */
function recordPlayComplete() {
  if (playCompleted) return;
  playCompleted = true;
  if (WINDOW_MODE !== 'library') return;
  const t = currentTrack();
  if (!t || !libAudio.src) return;
  api('/api/stats/play', { method: 'POST', body: { trackId: t.id } }).catch(() => {});
}

/** 把最近几秒的实际播放时长记到统计里（暂停/切歌时用 force 再补一次） */
function flushListenTick(force = false) {
  if (WINDOW_MODE !== 'library') return;
  const now = performance.now();
  const last = lastListenTick;
  if (force) lastListenTick = 0;
  else lastListenTick = now;
  if (!last) return;
  const dt = Math.min(15, (now - last) / 1000);
  if (dt <= 0) return;
  const t = state.tracks.find((x) => x.id === listenTrackId) || currentTrack();
  if (!t) return;
  if (!force && libAudio.paused) return;
  api('/api/stats/listen', { method: 'POST', body: { trackId: t.id, seconds: Math.round(dt * 10) / 10 } }).catch(() => {});
}

function fmtHumanDuration(sec) {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  if (s < 60) return `${s} 秒`;
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h >= 1) return m ? `${h} 小时 ${m} 分` : `${h} 小时`;
  return `${m} 分钟`;
}

async function openStatsDialog() {
  let s;
  try {
    s = await api('/api/stats?days=30');
  } catch (e) {
    toast(e.message, true);
    return;
  }
  const host = $('#dialog-host');
  host.innerHTML = '';
  host.classList.remove('hidden');

  const card = el('div', 'dialog dialog-wide stats-dialog');
  card.setAttribute('role', 'dialog');
  card.setAttribute('aria-modal', 'true');
  const cardData = [
    { num: fmtHumanDuration(s.totalSeconds), label: '累计听歌时长' },
    { num: `${s.totalPlays} 次`, label: '累计播放' },
    { num: `${s.distinctTracks} 首`, label: '听过的歌曲' },
    {
      num: s.activeDay ? `${s.activeDay.date.slice(5)} · ${fmtHumanDuration(s.activeDay.seconds)}` : '—',
      label: '最活跃的一天',
    },
    { num: fmtHumanDuration(s.todaySeconds), label: '今日已听' },
    { num: fmtHumanDuration(s.weekSeconds), label: '最近 7 天' },
  ];
  const cardsHtml = cardData
    .map((c) => `<div class="stat-card"><div class="stat-num">${escapeHtml(c.num)}</div><div class="stat-label">${escapeHtml(c.label)}</div></div>`)
    .join('');

  const maxDay = Math.max(1, ...s.days.map((d) => d.seconds));
  const barsHtml = s.days
    .map((d, i, arr) => {
      const pct = d.seconds > 0 ? Math.max(4, Math.round((d.seconds / maxDay) * 100)) : 0;
      const fullLabel = d.date.slice(5);
      // 靠近末尾时跳过每周刻度，避免和最后一天的日期挤在一起
      const label = i === 0 || i === arr.length - 1 || (i % 7 === 0 && arr.length - 1 - i > 2) ? fullLabel : '';
      const tip = `${fullLabel} · ${fmtHumanDuration(d.seconds)} · ${d.plays} 次播放`;
      return `<div class="stat-bar-col" title="${escapeHtml(tip)}"><div class="stat-bar-track"><div class="stat-bar-fill" style="height:${pct}%"></div></div><div class="stat-bar-date">${label}</div></div>`;
    })
    .join('');

  const trackRows = s.topTracks.length
    ? s.topTracks
        .map(
          (t, i) =>
            `<div class="stat-row"><span class="stat-rank">${i + 1}</span><span class="stat-name">${escapeHtml(t.title)}${t.artist ? `<span class="stat-artist"> — ${escapeHtml(t.artist)}</span>` : ''}</span><span class="stat-meta">${escapeHtml(fmtHumanDuration(t.seconds))} · ${t.plays} 次</span></div>`,
        )
        .join('')
    : '<div class="lyr-empty">暂无数据</div>';

  const empty = s.totalSeconds === 0 && s.totalPlays === 0;
  card.innerHTML = `
    <div class="dialog-head">
      <span class="dialog-ico">${window.iconHtml('chart')}</span>
      <div>
        <div class="dialog-title">听歌统计</div>
        <div class="dialog-desc">根据本机的实际播放记录统计，数据只保存在本地。</div>
      </div>
    </div>
    <div class="dialog-body">
      <div class="stat-cards">${cardsHtml}</div>
      <div class="stat-section">
        <div class="stat-section-title">近 30 天</div>
        <div class="stat-bars">${barsHtml}</div>
      </div>
      <div class="stat-section"><div class="stat-section-title">最常听的歌曲</div>${trackRows}</div>
      ${empty ? '<div class="stat-empty">还没有听歌记录，播放一首歌后这里就会出现统计。</div>' : ''}
    </div>
    <div class="dialog-foot"><button class="primary" data-act="close">关闭</button></div>`;
  host.appendChild(card);
  card.querySelector('[data-act="close"]').addEventListener('click', () => {
    host.classList.add('hidden');
    host.innerHTML = '';
  });
  host.addEventListener('mousedown', (ev) => {
    if (ev.target === host) {
      host.classList.add('hidden');
      host.innerHTML = '';
    }
  });
}

function playTrack(track, opts = {}) {
  if (!track) return;
  if (!opts.keepQueue) {
    buildQueue();
    state.queueIndex = state.queue.indexOf(track.id);
  }
  const autoplay = opts.autoplay !== false;
  const clipLen = Math.max(0.001, (track.end || track.duration || 0) - (track.start || 0));
  const startAt = Math.max(0, Math.min(clipLen, Number(opts.startAt) || 0));
  state.activeId = track.id;
  state.lyricIndex = -1;

  libAudio.pause();
  libAudio.src = `/api/stream/${track.id}?t=${Date.now()}`;
  libAudio.playbackRate = state.rate;

  $('#pb-title').textContent = track.title || '未命名';
  $('#pb-sub').textContent = [track.artist, fmt(track.length || track.end - track.start)].filter(Boolean).join(' · ');
  $('#pb-len').textContent = fmt(track.length || track.end - track.start);
  const cover = $('#pb-cover');
  cover.innerHTML = '';
  if (track.cover) {
    const img = document.createElement('img');
    img.src = coverUrl(track.cover);
    img.onerror = () => {
      img.remove();
      cover.innerHTML = window.iconHtml('music');
    };
    cover.appendChild(img);
  } else cover.innerHTML = window.iconHtml('music');

  updatePlaybarLike();
  renderList();
  renderNowView();
  renderQueue();

  const jump = () => {
    try {
      libAudio.currentTime = (track.start || 0) + startAt;
    } catch {
      /* ignore */
    }
  };
  if (libAudio.readyState >= 1) jump();
  else libAudio.addEventListener('loadedmetadata', jump, { once: true });

  if (!autoplay) {
    setIcon('#pb-play', 'play');
    const pct = Math.max(0, Math.min(100, (startAt / clipLen) * 100));
    $('#pb-fill').style.width = `${pct}%`;
    $('#pb-dot').style.left = `${pct}%`;
    $('#pb-now').textContent = fmt(startAt);
    notifyPlayerState();
    pushTaskbarLyric();
    return;
  }
  libAudio.play().catch((e) => {
    if (!opts.silent) toast(`播放失败：${e.message}`, true);
  });
  // 记一笔播放历史（失败不影响播放）
  api(`/api/tracks/${track.id}/touch`, { method: 'POST' }).catch(() => {});
  playCompleted = false;
  notifyPlayerState();
  pushTaskbarLyric();
}

function stopPlayback() {
  libAudio.pause();
  libAudio.removeAttribute('src');
  playCompleted = false;
  state.activeId = null;
  state.lyricIndex = -1;
  setIcon('#pb-play', 'play');
  $('#pb-title').textContent = '尚未播放';
  $('#pb-sub').textContent = '从曲库里选一首';
  $('#pb-fill').style.width = '0%';
  $('#pb-now').textContent = '0:00';
  renderList();
  renderNowView();
  renderQueue();
  notifyPlayerState();
  pushTaskbarLyric();
}

function playNext(auto = false) {
  const q = state.queue.length ? state.queue : visibleTracks().map((t) => t.id);
  if (!q.length) return;
  if (state.mode === 'shuffle') {
    const pick = q[Math.floor(Math.random() * q.length)];
    const t = state.tracks.find((x) => x.id === pick);
    if (t) playTrack(t, { keepQueue: true });
    return;
  }
  let idx = q.indexOf(state.activeId);
  if (idx < 0) idx = -1;
  const next = idx + 1;
  if (next >= q.length) {
    if (!auto || state.mode === 'loop-all') {
      const t = state.tracks.find((x) => x.id === q[0]);
      if (t) playTrack(t, { keepQueue: true });
      return;
    }
    stopPlayback();
    return;
  }
  const t = state.tracks.find((x) => x.id === q[next]);
  if (t) playTrack(t, { keepQueue: true });
}

function playPrev() {
  const q = state.queue.length ? state.queue : visibleTracks().map((t) => t.id);
  if (!q.length) return;
  let idx = q.indexOf(state.activeId);
  if (idx <= 0) idx = q.length;
  const t = state.tracks.find((x) => x.id === q[idx - 1]);
  if (t) playTrack(t, { keepQueue: true });
}

function onClipEnd() {
  recordPlayComplete();
  if (state.mode === 'loop-one' || state.ed.loop) {
    const t = currentTrack();
    if (t) {
      libAudio.currentTime = t.start;
      libAudio.play().catch(() => {});
      playCompleted = false;
    }
    return;
  }
  playNext(true);
}

function updatePlaybarLike() {
  const t = currentTrack();
  const btn = $('#pb-like');
  setIcon(btn, t?.favorite ? 'heartFill' : 'heart');
  btn.classList.toggle('on', Boolean(t?.favorite));
}

function applyMode(persist = true) {
  const m = MODES.find((x) => x.id === state.mode) || MODES[1];
  setIcon('#pb-mode', m.icon);
  $('#pb-mode').title = `播放模式：${m.label}（点击切换）`;
  localStorage.setItem('xj.mode', state.mode);
  if (persist) savePref({ playMode: state.mode });
}

/* ---------------- 正在播放 / 歌词 ---------------- */


function renderNowView() {
  const t = currentTrack();
  const cover = $('#now-cover');
  $('#now-title').textContent = t?.title || '尚未播放';
  $('#now-artist').textContent = [t?.artist, t?.album].filter(Boolean).join(' · ');
  cover.innerHTML = '';
  if (t?.cover) {
    const img = document.createElement('img');
    img.src = coverUrl(t.cover);
    img.onerror = () => img.remove();
    cover.appendChild(img);
  } else cover.innerHTML = window.iconHtml('music');

  renderNowQuality(t);

  const box = $('#now-lyrics');
  box.innerHTML = '';
  if (!t?.lyrics?.lines?.length) {
    const empty = el('div', 'lyr-empty');
    empty.innerHTML = document.documentElement.classList.contains('android')
      ? '这首歌还没有歌词。<br>在曲目中点击「编辑」，即可获取在线歌词或粘贴 LRC / SRT。'
      : '这首歌还没有歌词。<br>在曲目中点击「编辑」，即可获取在线歌词、运行本地识别，或粘贴 LRC / SRT。';
    box.appendChild(empty);
    return;
  }
  t.lyrics.lines.forEach((line, i) => {
    const node = el('div', 'lyr-line');
    const chars = Array.from(line.text || '');
    if (chars.length) {
      for (const ch of chars) node.appendChild(el('span', 'lyr-char', ch));
    } else {
      node.appendChild(el('span', 'lyr-char', '\u00a0'));
    }
    node.dataset.i = String(i);
    node.addEventListener('click', () => {
      libAudio.currentTime = (t.start || 0) + line.t;
    });
    box.appendChild(node);
  });
  highlightLyric(state.lyricIndex, true);
  if (libAudio.src && !libAudio.paused) startLyricLoop();
}

async function renderNowQuality(track) {
  const sel = $('#pb-quality');
  const wrap = $('#pb-quality-wrap');
  if (!sel || !wrap) return;
  if (!track) {
    wrap.classList.add('hidden');
    return;
  }
  wrap.classList.remove('hidden');
  let qualities = track.qualities || [];
  if (!qualities.length) {
    const res = await fetchQualities(track.source);
    qualities = res.qualities;
    if (qualities.length) {
      track.qualities = qualities;
      api(`/api/tracks/${track.id}`, { method: 'PATCH', body: { qualities } }).catch(() => {});
    }
  }
  // 当前正在播放的歌可能已经切换过，重新读一次
  const cur = currentTrack();
  if (cur && cur.id !== track.id) return;
  const current = cur?.quality || track.quality || 'auto';
  const shown = current === 'auto' ? resolveQualityId(qualities, 'auto') : current;
  fillQualitySelect(sel, qualities, shown);
}

/** 曲目右键菜单里的「音质」子菜单 */
async function openQualityMenu(track, x, y) {
  let qualities = track.qualities || [];
  if (!qualities.length) {
    const res = await fetchQualities(track.source);
    qualities = res.qualities;
    if (qualities.length) {
      track.qualities = qualities;
      api(`/api/tracks/${track.id}`, { method: 'PATCH', body: { qualities } }).catch(() => {});
    }
  }
  const items = qualities.length
    ? qualities.map((q) => ({
        label: `${q.label}${track.quality === q.id ? '（当前）' : ''}`,
        action: () => changeTrackQuality(track, q.id),
      }))
    : [{ label: '只有默认音质', action: () => {} }];
  items.push({ label: `自动（最高可用）${track.quality === 'auto' ? '（当前）' : ''}`, action: () => changeTrackQuality(track, 'auto') });
  showMenu(x, y, items);
}

async function changeTrackQuality(track, qualityId) {
  try {
    const { track: updated } = await api(`/api/tracks/${track.id}`, { method: 'PATCH', body: { quality: qualityId } });
    track.quality = updated.quality;
    const q = (track.qualities || []).find((x) => x.id === qualityId);
    toast(`音质：${q ? q.label : '自动（最高可用）'}`);
    if (state.activeId === track.id) reloadActiveQuality();
    renderNowView();
  } catch (e) {
    toast(e.message, true);
  }
}

/** 切换当前播放曲目的音质，并保持播放位置 */
function reloadActiveQuality() {
  const t = currentTrack();
  if (!t || !libAudio.src) return;
  const pos = libAudio.currentTime || t.start || 0;
  const wasPlaying = !libAudio.paused;
  libAudio.src = `/api/stream/${t.id}?t=${Date.now()}`;
  libAudio.addEventListener(
    'loadedmetadata',
    () => {
      try {
        libAudio.currentTime = pos;
      } catch {
        /* ignore */
      }
      if (wasPlaying) libAudio.play().catch(() => {});
    },
    { once: true },
  );
}

/** 当前歌词行的逐字进度（按下一句时间或阅读速度估算） */
function lyricProgressAt(track, idx, posInClip) {
  const lines = track?.lyrics?.lines || [];
  const line = lines[idx];
  if (!line) return null;
  const nextT = lines[idx + 1]?.t;
  const clipEnd = Number(track?.end || track?.duration || 0) - Number(track?.start || 0);
  const rawGap = Number.isFinite(nextT) && nextT > line.t ? nextT - line.t : Math.max(1, clipEnd - line.t);
  const len = Array.from(line.text || '').length || 1;
  const maxRead = Math.max(1.6, Math.min(8, len * 0.3));
  const gap = rawGap > 0 ? rawGap : maxRead;
  const duration = Math.max(0.6, Math.min(gap, maxRead));
  const progress = Math.max(0, Math.min(1, (posInClip - line.t) / duration));
  return { line, progress, duration, len };
}

/** 更新当前句的逐字填充进度（每个字用 --cp 控制从左到右填满） */
function updateLyricProgress(posInClip) {
  const box = $('#now-lyrics');
  if (!box) return;
  const info = lyricProgressAt(currentTrack(), state.lyricIndex, posInClip);
  if (!info) return;
  const active = box.querySelectorAll('.lyr-line')[state.lyricIndex];
  if (!active) return;
  const chars = active.querySelectorAll('.lyr-char');
  const p = info.progress * chars.length;
  chars.forEach((c, i) => {
    c.style.setProperty('--cp', Math.max(0, Math.min(1, p - i)).toFixed(3));
  });
}

function highlightLyric(index, force = false) {
  const box = $('#now-lyrics');
  if (!box) return;
  const nodes = box.querySelectorAll('.lyr-line');
  if (!nodes.length) return;
  if (index === state.lyricIndex && !force) return;
  state.lyricIndex = index;
  nodes.forEach((n, i) => {
    n.classList.toggle('active', i === index);
  });
  const active = nodes[Math.max(0, index)];
  if (active) {
    // 按歌词框的可视区域居中：用 getBoundingClientRect 算相对滚动内容的位置，
    // 不能依赖 offsetTop（它的参照祖先不一定是歌词框，手机上会滚错位置）
    const boxRect = box.getBoundingClientRect();
    const activeRect = active.getBoundingClientRect();
    const lineTop = activeRect.top - boxRect.top + box.scrollTop;
    const top = lineTop - box.clientHeight / 2 + activeRect.height / 2;
    box.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
  }
  const t = currentTrack();
  updateLyricProgress(Math.max(0, (libAudio.currentTime || 0) - (t?.start || 0)));
  pushTaskbarLyric();
}

/** 把当前歌词与逐字进度推给主进程，用于任务栏歌词小窗 */
function pushTaskbarLyric() {
  const bridge = window.daze?.taskbar;
  if (!bridge?.update) return;
  const t = currentTrack();
  const lines = t?.lyrics?.lines || [];
  const idx = state.lyricIndex;
  const line = lines[idx];
  const pos = Math.max(0, (libAudio.currentTime || 0) - (t?.start || 0));
  const info = line ? lyricProgressAt(t, idx, pos) : null;
  const lyricText = line && line.text ? line.text : '';
  // 没有歌词（或还没到第一句）时直接显示歌名和歌手
  const fallback = t ? [t.title, t.artist].filter(Boolean).join(' - ') : '';
  bridge.update({
    text: lyricText || fallback,
    title: t?.title || '',
    artist: t?.artist || '',
    playing: Boolean(libAudio.src && !libAudio.paused),
    favorite: Boolean(t?.favorite),
    lyric: Boolean(lyricText),
    progress: lyricText && info ? info.progress : 1,
  });
}

let lyricRaf = 0;
let lastTaskbarPush = 0;

/** 播放时用 rAF 平滑推进逐字填充，任务栏大约 16fps 同步一次 */
function startLyricLoop() {
  if (lyricRaf) return;
  const step = () => {
    lyricRaf = 0;
    if (!libAudio.src || libAudio.paused) return;
    const t = currentTrack();
    if (t?.lyrics?.lines?.length) {
      const pos = Math.max(0, (libAudio.currentTime || 0) - (t.start || 0));
      const idx = lyricIndexAt(t, pos);
      if (idx !== state.lyricIndex) highlightLyric(idx);
      else updateLyricProgress(pos);
      const now = performance.now();
      if (now - lastTaskbarPush > 60) {
        lastTaskbarPush = now;
        pushTaskbarLyric();
      }
    }
    lyricRaf = requestAnimationFrame(step);
  };
  lyricRaf = requestAnimationFrame(step);
}

function stopLyricLoop() {
  if (lyricRaf) cancelAnimationFrame(lyricRaf);
  lyricRaf = 0;
}

function lyricIndexAt(track, posInClip) {
  const lines = track?.lyrics?.lines;
  if (!lines?.length) return -1;
  let idx = -1;
  for (let i = 0; i < lines.length; i += 1) {
    if (lines[i].t <= posInClip + 0.18) idx = i;
    else break;
  }
  return idx;
}

/* ---------------- 歌单 ---------------- */

async function createPlaylistPrompt() {
  openPlaylistDialog(null);
}

/* ---------------- 编辑器 ---------------- */

async function openFromUrl(raw) {
  const url = String(raw || '').trim();
  if (!url) {
    toast('请先粘贴链接，或填写本地文件的完整路径', true);
    return;
  }
  setEditorBusy('正在解析…');
  try {
    const data = await api('/api/resolve', { method: 'POST', body: { url } });
    await openResolved(data);
  } catch (e) {
    hideEditorBusy();
    toast(e.message, true);
  }
}

/**
 * 智能解析：根据输入内容自动判断类型，不用手动切标签
 *  - http(s) 链接 / BV 号 → 解析链接
 *  - 本地文件路径 → 直接导入
 *  - 其他文字 → 当作关键词，切到「查找」并自动搜索
 */
async function smartSubmit() {
  const raw = $('#url-input').value.trim();
  if (!raw) {
    toast('粘贴链接、本地文件路径，或输入关键词', true);
    return;
  }
  const cleaned = raw.replace(/^["'“”‘’]+|["'“”‘’]+$/g, '').trim();
  if (/^https?:\/\//i.test(cleaned)) {
    await openFromUrl(cleaned);
    return;
  }
  const bvid = (cleaned.match(/BV[0-9A-Za-z]{10}/) || [])[0];
  if (bvid) {
    await openFromUrl(`https://www.bilibili.com/video/${bvid}`);
    return;
  }
  const looksPath = /^[a-zA-Z]:[\\/]/.test(cleaned) || cleaned.startsWith('\\\\') || cleaned.startsWith('/');
  if (looksPath) {
    setEditorBusy('正在读取本地文件…');
    try {
      const data = await api('/api/import', { method: 'POST', body: { path: cleaned } });
      await openResolved(data);
    } catch (e) {
      hideEditorBusy();
      toast(e.message, true);
    }
    return;
  }
  setSourceMode('search');
  $('#search-input').value = cleaned;
  await doSearch();
}

/* ---------------- 音质 ---------------- */

const LEVEL_RANK = { lossless: 3, high: 2, standard: 1 };

function sortQualitiesClient(list) {
  return [...(list || [])].sort((a, b) => {
    const d = (LEVEL_RANK[b.level] || 0) - (LEVEL_RANK[a.level] || 0);
    return d || (b.kbps || 0) - (a.kbps || 0);
  });
}

/** 把「默认音质偏好」落到某个具体档位 id 上 */
function resolveQualityId(qualities, pref) {
  const sorted = sortQualitiesClient(qualities);
  if (!sorted.length) return 'auto';
  if (!pref || pref === 'auto') return sorted[0].id;
  if (sorted.some((q) => q.id === pref)) return pref;
  if (pref === 'lossless') return (sorted.find((q) => q.level === 'lossless') || sorted[0]).id;
  if (pref === 'high') return (sorted.find((q) => q.level === 'high') || sorted[0]).id;
  if (pref === 'standard') {
    return ([...sorted].reverse().find((q) => q.level === 'standard') || sorted[sorted.length - 1]).id;
  }
  return sorted[0].id;
}

function fillQualitySelect(select, qualities, selectedId) {
  if (!select) return;
  select.innerHTML = '';
  const sorted = sortQualitiesClient(qualities);
  if (!sorted.length) {
    const o = document.createElement('option');
    o.value = 'auto';
    o.textContent = '默认音质';
    select.appendChild(o);
    select.value = 'auto';
    return;
  }
  for (const q of sorted) {
    const o = document.createElement('option');
    o.value = q.id;
    o.textContent = q.label;
    select.appendChild(o);
  }
  select.value = sorted.some((q) => q.id === selectedId) ? selectedId : sorted[0].id;
}

/** 拉取某条音源实际可用的音质档位 */
async function fetchQualities(source) {
  try {
    const r = await api('/api/qualities', { method: 'POST', body: { source } });
    return { qualities: sortQualitiesClient(r.qualities || []), defaultQuality: r.defaultQuality || 'auto', error: r.error || '' };
  } catch (e) {
    return { qualities: [], defaultQuality: 'auto', error: e.message };
  }
}

/** 编辑窗口：检测可用音质并填充下拉框 */
async function loadEditorQualities(source, preferred) {
  const ed = state.ed;
  ed.qualities = [];
  const sel = $('#quality-select');
  if (sel) {
    sel.innerHTML = '<option value="auto">正在检测…</option>';
    sel.disabled = true;
  }
  const res = await fetchQualities(source);
  ed.qualities = res.qualities;
  const pref = preferred || res.defaultQuality || 'auto';
  ed.quality = resolveQualityId(ed.qualities, pref);
  fillQualitySelect(sel, ed.qualities, ed.quality);
  if (sel) sel.disabled = false;
  if (res.error) toast(`音质检测失败：${res.error}`, true);
  return ed.quality;
}

/** 切换编辑窗口的试听音质（保持当前位置） */
function applyEditorQuality(qualityId) {
  const ed = state.ed;
  ed.quality = qualityId || 'auto';
  const sel = $('#quality-select');
  if (sel) sel.value = ed.quality;
  if (!ed.token) return;
  const pos = edAudio.currentTime || 0;
  edAudio.pause();
  edAudio.src = `/api/stream?src=${encodeURIComponent(ed.token)}&q=${encodeURIComponent(ed.quality)}`;
  edAudio.addEventListener(
    'loadedmetadata',
    () => {
      try {
        edAudio.currentTime = Math.min(pos, edAudio.duration || pos);
      } catch {
        /* ignore */
      }
    },
    { once: true },
  );
  edAudio.playbackRate = state.rate;
}

async function openResolved(data, opts = {}) {
  const ed = state.ed;
  ed.source = data.source;
  ed.meta = data.meta || {};
  ed.token = data.srcToken;
  ed.duration = Number(data.meta?.duration || 0);
  ed.start = 0;
  ed.end = ed.duration;
  ed.peaks = null;
  ed.trackId = null;
  ed.loop = false;
  $('#lyrics-panel').classList.add('hidden');
  $('#export-panel').classList.add('hidden');
  $('#btn-loop').classList.remove('primary');
  $('#editor-empty')?.classList.add('hidden');
  $('#search-results')?.classList.add('hidden');
  $('#editor-modal')?.classList.remove('hidden');
  showView('editor');

  $('#title-input').value = ed.meta.title || '';
  $('#artist-input').value = ed.meta.artist || '';
  const hint = [ed.meta.album, ed.meta.fileName, data.probe?.audio ? `${data.probe.audio.codec} ${data.probe.audio.sampleRate}Hz` : '']
    .filter(Boolean)
    .join(' · ');

  const hintEl = $('#meta-hint');
  hintEl.textContent = '';
  if (ed.meta.pages?.length > 1) {
    const sel = document.createElement('select');
    sel.className = 'p-select';
    sel.title = '这个视频有多个分 P，切换后重新解析';
    for (const p of ed.meta.pages) {
      const opt = document.createElement('option');
      opt.value = String(p.page);
      opt.textContent = `P${p.page} ${p.part || ''}`.trim();
      sel.appendChild(opt);
    }
    sel.value = String(ed.source?.page || 1);
    sel.addEventListener('change', () => {
      openFromUrl(`https://www.bilibili.com/video/${ed.meta.bvid}?p=${sel.value}`);
    });
    hintEl.appendChild(sel);
  }
  if (hint) hintEl.appendChild(el('span', '', hint));

  const cover = $('#cover');
  if (ed.meta.cover) {
    cover.src = coverUrl(ed.meta.cover);
    cover.style.display = '';
  } else {
    cover.removeAttribute('src');
    cover.style.display = 'none';
  }

  edAudio.pause();
  edAudio.removeAttribute('src');
  ed.quality = 'auto';
  ed.qualities = [];
  refreshEditorUi();
  drawWave();
  // 音质检测与波形分析并行，互不阻塞
  await Promise.all([loadEditorQualities(ed.source, opts.quality || null), loadWaveform()]);
  applyEditorQuality(ed.quality);
}

async function loadWaveform() {
  const ed = state.ed;
  if (!ed.token) return;
  $('#wave-status').classList.remove('hidden');
  try {
    const w = await api(`/api/waveform?src=${encodeURIComponent(ed.token)}`);
    ed.peaks = w.peaks || [];
    if (w.duration) ed.duration = w.duration;
    if (!ed.end || ed.end > ed.duration) ed.end = ed.duration;
    if (ed.start > ed.duration) ed.start = 0;
  } catch (e) {
    ed.peaks = null;
    toast(`波形分析失败：${e.message}`, true);
  } finally {
    $('#wave-status').classList.add('hidden');
    refreshEditorUi();
    drawWave();
  }
}

function setEditorBusy(text) {
  $('#wave-status').textContent = text || '处理中…';
  $('#wave-status').classList.remove('hidden');
  showView('editor');
}
function hideEditorBusy() {
  $('#wave-status').classList.add('hidden');
  $('#wave-status').textContent = '正在分析波形…';
}

function refreshEditorUi() {
  const ed = state.ed;
  $('#dur-label').textContent = ed.duration ? `总长 ${fmt(ed.duration)}` : '总长未知';
  $('#t-total').textContent = fmt(ed.duration, true);
  const hasSel = ed.end > ed.start;
  $('#sel-label').innerHTML = hasSel
    ? `<b>${fmt(ed.start, true)}</b> → <b>${fmt(ed.end, true)}</b> · 片段 <b>${fmt(ed.end - ed.start, true)}</b>`
    : '未选区段（在波形上拖一段）';
  // 按钮里有 SVG 图标，只改文字节点，别把图标覆盖掉
  const saveText = [...$('#btn-save').childNodes].find((n) => n.nodeType === 3);
  if (saveText) saveText.textContent = ed.trackId ? ' 保存修改' : ' 保存为歌曲';
  $('#btn-save').disabled = !hasSel || !ed.source;
  $('#btn-export').disabled = !hasSel || !ed.source;
}

/* ---------------- 波形 ---------------- */

const canvas = () => $('#wave');
const wrapEl = () => $('#wave-wrap');

function layout() {
  const c = canvas();
  const wrap = wrapEl();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const W = Math.max(1, wrap.clientWidth);
  const H = Math.max(1, wrap.clientHeight);
  c.width = Math.round(W * dpr);
  c.height = Math.round(H * dpr);
  const ctx = c.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, W, H };
}

function timeToX(t, W) {
  const d = state.ed.duration || 1;
  return Math.max(0, Math.min(W, (t / d) * W));
}
function xToTime(x, W) {
  const d = state.ed.duration || 0;
  return Math.max(0, Math.min(d, (x / W) * d));
}

function drawWave() {
  const { ctx, W, H } = layout();
  const C = themeColors || (themeColors = readThemeColors());
  const ed = state.ed;
  ctx.clearRect(0, 0, W, H);
  const mid = H * 0.52;
  const half = H * 0.36;

  ctx.strokeStyle = C.grid;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, mid + 0.5);
  ctx.lineTo(W, mid + 0.5);
  ctx.stroke();

  const dur = ed.duration || 0;
  const selX0 = timeToX(ed.start, W);
  const selX1 = timeToX(ed.end, W);
  $('#wave-tip').style.opacity = ed.peaks?.length ? '0' : '1';

  if (ed.peaks?.length && dur > 0) {
    const n = ed.peaks.length;
    const step = Math.max(1, Math.floor(n / W));
    const bars = [];
    for (let i = 0; i < n; i += step) {
      let m = 0;
      for (let j = i; j < Math.min(n, i + step); j += 1) if (ed.peaks[j] > m) m = ed.peaks[j];
      bars.push(m);
    }
    const bw = W / bars.length;
    const gap = bw > 2.2 ? 1 : 0;
    for (let i = 0; i < bars.length; i += 1) {
      const x = i * bw;
      const h = Math.max(1, bars[i] * half);
      const inSel = x + bw >= selX0 && x <= selX1;
      ctx.fillStyle = inSel ? C.barSel : C.bar;
      ctx.fillRect(x, mid - h, Math.max(1, bw - gap), h * 2);
    }
    ctx.fillStyle = C.mask;
    if (selX0 > 0) ctx.fillRect(0, 0, selX0, H);
    if (selX1 < W) ctx.fillRect(selX1, 0, W - selX1, H);

    ctx.strokeStyle = C.barSel;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(selX0 + 0.5, 0);
    ctx.lineTo(selX0 + 0.5, H);
    ctx.moveTo(selX1 - 0.5, 0);
    ctx.lineTo(selX1 - 0.5, H);
    ctx.stroke();
    ctx.fillStyle = C.barSel;
    for (const x of [selX0, selX1]) {
      ctx.beginPath();
      ctx.arc(x, mid, 4.5, 0, Math.PI * 2);
      ctx.fill();
    }
    drawTicks(ctx, W, H, dur);
  } else {
    ctx.fillStyle = C.tick;
    ctx.font = '13px "Microsoft YaHei", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(dur ? '波形还在算…' : '还没有载入音源', W / 2, mid + 5);
  }

  if (dur > 0) {
    const px = timeToX(edAudio.currentTime || 0, W);
    ctx.strokeStyle = C.head;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(px, 0);
    ctx.lineTo(px, H);
    ctx.stroke();
  }
}

function drawTicks(ctx, W, H, dur) {
  const C = themeColors || (themeColors = readThemeColors());
  const targets = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600];
  let step = targets[targets.length - 1];
  for (const s of targets) {
    if (dur / s <= 14) {
      step = s;
      break;
    }
  }
  ctx.fillStyle = C.tick;
  ctx.font = '10px "Segoe UI", sans-serif';
  ctx.textAlign = 'left';
  for (let t = 0; t <= dur; t += step) {
    const x = timeToX(t, W);
    if (x > W - 30) break;
    ctx.fillRect(x, H - 12, 1, 5);
    ctx.fillText(fmt(t), x + 3, H - 4);
  }
}

function pointerTime(ev) {
  const rect = wrapEl().getBoundingClientRect();
  const W = rect.width;
  return { x: ev.clientX - rect.left, t: xToTime(ev.clientX - rect.left, W), W };
}

function initWaveEvents() {
  const wrap = wrapEl();

  wrap.addEventListener('pointerdown', (ev) => {
    const ed = state.ed;
    if (!ed.duration) return;
    const { x, t, W } = pointerTime(ev);
    const x0 = timeToX(ed.start, W);
    const x1 = timeToX(ed.end, W);
    const near = 7;

    if (Math.abs(x - x0) <= near) state.drag = { mode: 'in' };
    else if (Math.abs(x - x1) <= near) state.drag = { mode: 'out' };
    else if (x > x0 && x < x1) state.drag = { mode: 'move', grab: t - ed.start, moved: false };
    else {
      state.drag = { mode: 'new', anchor: t, moved: false, prev: { start: ed.start, end: ed.end } };
      ed.start = t;
      ed.end = t;
    }
    wrap.setPointerCapture(ev.pointerId);
    refreshEditorUi();
    drawWave();
  });

  wrap.addEventListener('pointermove', (ev) => {
    const ed = state.ed;
    const drag = state.drag;
    if (!drag || !ed.duration) return;
    const { t } = pointerTime(ev);
    const minLen = 0.08;

    if (drag.mode === 'in') {
      ed.start = Math.min(t, ed.end - minLen);
      drag.moved = true;
    } else if (drag.mode === 'out') {
      ed.end = Math.max(t, ed.start + minLen);
      drag.moved = true;
    } else if (drag.mode === 'new') {
      ed.start = Math.min(drag.anchor, t);
      ed.end = Math.max(drag.anchor, t);
      drag.moved = Math.abs(ed.end - ed.start) > minLen;
    } else if (drag.mode === 'move') {
      const len = ed.end - ed.start;
      const s = Math.max(0, Math.min(ed.duration - len, t - drag.grab));
      ed.start = s;
      ed.end = s + len;
      drag.moved = true;
    }
    ed.start = Math.max(0, Math.min(ed.start, ed.duration));
    ed.end = Math.max(0, Math.min(ed.end, ed.duration));
    refreshEditorUi();
    drawWave();
  });

  const endDrag = (ev) => {
    const ed = state.ed;
    const drag = state.drag;
    if (!drag) return;
    state.drag = null;
    const { t } = pointerTime(ev);
    if (!drag.moved) {
      if (drag.prev) {
        ed.start = drag.prev.start;
        ed.end = drag.prev.end;
      }
      seekEditor(t);
    }
    refreshEditorUi();
    drawWave();
  };
  wrap.addEventListener('pointerup', endDrag);
  wrap.addEventListener('pointercancel', () => {
    state.drag = null;
  });
  window.addEventListener('resize', () => {
    if (!$('#editor').classList.contains('hidden')) drawWave();
  });
}

function seekEditor(t) {
  if (!state.ed.duration) return;
  try {
    edAudio.currentTime = Math.max(0, Math.min(state.ed.duration - 0.05, t));
  } catch {
    /* 还没 metadata */
  }
  requestDraw();
}

let rafId = 0;
function requestDraw() {
  if (rafId) return;
  rafId = requestAnimationFrame(() => {
    rafId = 0;
    if (!$('#editor').classList.contains('hidden')) drawWave();
    $('#t-cur').textContent = fmt(edAudio.currentTime || 0, true);
  });
}

/* ---------------- 编辑器操作 ---------------- */

function edPlayPause() {
  if (!state.ed.source) return;
  if (edAudio.paused) edAudio.play().catch((e) => toast(`播放失败：${e.message}`, true));
  else edAudio.pause();
}

function setInOutAt(kind) {
  const t = edAudio.currentTime || 0;
  const ed = state.ed;
  if (kind === 'in') ed.start = Math.min(t, ed.end - 0.1);
  else ed.end = Math.max(t, ed.start + 0.1);
  refreshEditorUi();
  drawWave();
}

async function saveTrack() {
  const ed = state.ed;
  if (!ed.source) return;
  const title = $('#title-input').value.trim() || ed.meta?.title || '未命名';
  const artist = $('#artist-input').value.trim();
  const album = ed.meta?.album || '';
  try {
    if (ed.trackId) {
      const { track } = await api(`/api/tracks/${ed.trackId}`, {
        method: 'PATCH',
        body: {
          title,
          artist,
          album,
          start: ed.start,
          end: ed.end,
          quality: ed.quality,
          qualities: ed.qualities,
        },
      });
      ed.trackId = track.id;
    toast('已保存修改');
    } else {
      const { track } = await api('/api/tracks', {
        method: 'POST',
        body: {
          source: ed.source,
          meta: ed.meta,
          title,
          artist,
          album,
          cover: ed.meta?.cover || '',
          start: ed.start,
          end: ed.end,
          duration: ed.duration,
          quality: ed.quality,
          qualities: ed.qualities,
        },
      });
      ed.trackId = track.id;
      toast('已保存到曲库');
      // 音乐平台来源：保存后顺手抓一次在线歌词
      if (['netease', 'qq', 'kugou'].includes(ed.source?.type)) {
        autoFetchLyrics(track.id);
      }
    }
    await loadLibrary();
    await refreshLyricsPanel();
    notifyLibraryChanged();
  } catch (e) {
    toast(e.message, true);
  }
}

/** 保存后自动抓在线歌词（静默，失败不打扰） */
async function autoFetchLyrics(trackId) {
  try {
    const r = await api(`/api/tracks/${trackId}/lyrics/fetch`, { method: 'POST' });
    if (!r?.lyrics?.lines?.length) return;
    await loadLibrary();
    await refreshLyricsPanel();
    notifyLibraryChanged();
    toast(`已自动填入歌词（${r.lyrics.lines.length} 行）`);
  } catch {
    /* 没有歌词就算了 */
  }
}

function toggleExportPanel() {
  const panel = $('#export-panel');
  panel.classList.toggle('hidden');
  if (!panel.classList.contains('hidden')) {
    $('#exp-format').value = state.config.exportFormat || 'm4a';
    $('#exp-mode').value = state.config.exportMode || 'fast';
    $('#exp-dir').value = state.config.downloadDir || '';
    $('#exp-status').textContent = '';
  }
}

async function doExport() {
  const ed = state.ed;
  const btn = $('#btn-do-export');
  const status = $('#exp-status');
  if (!ed.source) return;
  btn.disabled = true;
  status.textContent = '正在剪切…';
  try {
    const body = {
      source: ed.source,
      start: ed.start,
      end: ed.end,
      title: $('#title-input').value.trim() || ed.meta?.title || 'clip',
      artist: $('#artist-input').value.trim() || ed.meta?.artist || '',
      format: $('#exp-format').value,
      mode: $('#exp-mode').value,
      dir: $('#exp-dir').value.trim() || undefined,
      quality: ed.quality,
    };
    if (ed.trackId) body.trackId = ed.trackId;
    const out = await api('/api/export', { method: 'POST', body });
    handoffExport(out);
    status.textContent = `完成：${(out.size / 1024 / 1024).toFixed(2)} MB${out.lrc ? ' + 歌词' : ''}`;
    toast('导出完成，可点「打开」定位文件');
    if (out.file) {
      $('#exp-dir').value = out.file.replace(/[\\/][^\\/]+$/, '');
      status.dataset.file = out.file;
    }
    await loadLibrary();
  } catch (e) {
    status.textContent = '';
    toast(e.message, true);
  } finally {
    btn.disabled = false;
  }
}

function exportTrack(track) {
  // 曲库窗口里「导出」直接用默认设置快速导一次，不再跳去编辑器
  if (WINDOW_MODE === 'library') {
    (async () => {
      try {
        const out = await api('/api/export', { method: 'POST', body: { trackId: track.id } });
        handoffExport(out);
        const name = String(out.file || '').split(/[\\/]/).pop();
        toast(`已导出：${name || out.file}`);
        await loadLibrary();
      } catch (e) {
        toast(e.message, true);
      }
    })();
    return;
  }
  state.ed.source = track.source;
  state.ed.meta = { title: track.title, artist: track.artist, cover: track.cover, album: track.album };
  state.ed.start = track.start;
  state.ed.end = track.end;
  state.ed.trackId = track.id;
  state.ed.duration = track.duration;
  showView('editor');
  const panel = $('#export-panel');
  panel.classList.remove('hidden');
  $('#exp-format').value = state.config.exportFormat || 'm4a';
  $('#exp-mode').value = state.config.exportMode || 'fast';
  $('#exp-dir').value = state.config.downloadDir || '';
  $('#exp-status').textContent = `将从曲库导出《${track.title}》`;
  panel.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

async function editTrack(id) {
  await loadTrackIntoEditor(id);
}

async function loadTrackIntoEditor(id) {
  try {
    const data = await api(`/api/tracks/${id}`);
    const t = data.track;
    await openResolved(
      {
        provider: t.source.type,
        source: t.source,
        meta: { title: t.title, artist: t.artist, cover: t.cover, duration: t.duration, album: t.album },
        srcToken: data.srcToken,
      },
      { quality: t.quality || 'auto' },
    );
    state.ed.trackId = t.id;
    state.ed.start = t.start;
    state.ed.end = t.end;
    $('#title-input').value = t.title;
    $('#artist-input').value = t.artist;
    refreshEditorUi();
    drawWave();
    await refreshLyricsPanel();
  } catch (e) {
    toast(e.message, true);
  }
}

/* ---------------- 封面 ---------------- */

async function applyCover(cover) {
  const ed = state.ed;
  ed.meta = ed.meta || {};
  ed.meta.cover = cover;
  const img = $('#cover');
  if (cover) {
    img.src = coverUrl(cover);
    img.style.display = '';
  } else {
    img.removeAttribute('src');
    img.style.display = 'none';
  }
  if (ed.trackId) {
    await api(`/api/tracks/${ed.trackId}`, { method: 'PATCH', body: { cover } });
    await loadLibrary();
  }
  renderNowView();
  toast(cover ? '封面已更新' : '已移除封面');
}

function openCoverDialog() {
  const ed = state.ed;
  if (!ed.source) {
    toast('请先载入音源，再设置封面', true);
    return;
  }

  const host = $('#dialog-host');
  host.innerHTML = '';
  host.classList.remove('hidden');

  const card = el('div', 'dialog dialog-wide');
  card.setAttribute('role', 'dialog');
  card.setAttribute('aria-modal', 'true');
  card.innerHTML = `
    <div class="dialog-head">
      <span class="dialog-ico">${window.iconHtml('image')}</span>
      <div>
        <div class="dialog-title">更换封面</div>
        <div class="dialog-desc">只影响这条曲目。</div>
      </div>
    </div>
    <div class="dialog-body">
      <div class="cover-editor">
        <div class="cover-preview" id="cover-preview"></div>
        <div class="cover-actions">
          <button class="ghost" data-act="frame">从现在的位置截一帧</button>
          <button class="ghost" data-act="file">选择本地图片</button>
          <button class="ghost" data-act="url">使用图片地址</button>
          <button class="ghost" data-act="remove">移除封面</button>
        </div>
      </div>
      <div class="field hidden" id="cover-url-field">
        <label for="cover-url">图片地址</label>
        <input id="cover-url" placeholder="https://example.com/cover.jpg" spellcheck="false" />
        <div class="field-hint">远程图片会由后端下载并缓存，避免图床防盗链导致显示空白。</div>
      </div>
    </div>
    <div class="dialog-foot">
      <button class="ghost" data-act="cancel">关闭</button>
      <button class="primary hidden" data-act="apply-url">使用这个地址</button>
    </div>
  `;
  host.appendChild(card);

  const preview = card.querySelector('#cover-preview');
  const paintPreview = (cover) => {
    preview.innerHTML = '';
    if (!cover) {
      preview.textContent = '暂无封面';
      return;
    }
    const img = document.createElement('img');
    img.src = coverUrl(cover);
    img.onerror = () => {
      preview.textContent = '图片无法显示';
    };
    preview.appendChild(img);
  };
  paintPreview(ed.meta?.cover || '');

  const close = () => {
    host.classList.add('hidden');
    host.innerHTML = '';
  };

  card.addEventListener('click', async (ev) => {
    const btn = ev.target.closest('[data-act]');
    if (!btn) return;
    const act = btn.dataset.act;

    if (act === 'cancel') {
      close();
      return;
    }
    if (act === 'remove') {
      await applyCover('');
      close();
      return;
    }
    if (act === 'frame') {
      const at = edAudio.currentTime || ed.start || 0;
      const label = btn.textContent;
      btn.disabled = true;
      btn.textContent = '正在截取…';
      try {
        const { cover } = await api('/api/cover/frame', { method: 'POST', body: { source: ed.source, at } });
        await applyCover(cover);
        close();
      } catch (e) {
        btn.disabled = false;
        btn.textContent = label;
        toast(e.message, true);
      }
      return;
    }
    if (act === 'file') {
      const picker = document.createElement('input');
      picker.type = 'file';
      picker.accept = 'image/*';
      picker.onchange = async () => {
        const file = picker.files?.[0];
        if (!file) return;
        try {
          const res = await fetch('/api/cover/upload', {
            method: 'POST',
            headers: { 'x-file-name': encodeURIComponent(file.name), 'content-type': 'application/octet-stream' },
            body: file,
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok || data.ok === false) throw new Error(data.error || `上传失败（HTTP ${res.status}）`);
          await applyCover(data.cover);
          close();
        } catch (e) {
          toast(e.message, true);
        }
      };
      picker.click();
      return;
    }
    if (act === 'url') {
      card.querySelector('#cover-url-field').classList.remove('hidden');
      card.querySelector('[data-act="apply-url"]').classList.remove('hidden');
      card.querySelector('#cover-url').focus();
      return;
    }
    if (act === 'apply-url') {
      const value = card.querySelector('#cover-url').value.trim();
      if (!value) {
        toast('请填写图片地址', true);
        return;
      }
      try {
        const { cover } = await api('/api/cover/url', { method: 'POST', body: { url: value } });
        await applyCover(cover);
        close();
      } catch (e) {
        toast(e.message, true);
      }
    }
  });
}

async function revealPath(p) {
  try {
    await api('/api/reveal', { method: 'POST', body: { path: p } });
  } catch (e) {
    toast(e.message, true);
  }
}

/* ---------------- 歌词面板 ---------------- */

async function refreshLyricsPanel(forceText = false) {
  const ed = state.ed;
  const track = ed.trackId ? state.tracks.find((t) => t.id === ed.trackId) : null;
  const preview = $('#lyr-preview');
  const text = $('#lyr-text');
  const status = $('#lyr-status');
  if (!track) {
    preview.textContent = '请先「保存为歌曲」，歌词会随该曲目一起保存。';
    return;
  }
  if (track.lyrics?.lines?.length) {
    const lines = track.lyrics.lines;
    status.textContent = `已有 ${lines.length} 行（来源：${lyricSourceLabel(track.lyrics.source)}）`;
    preview.innerHTML = lines
      .slice(0, 6)
      .map((l) => `<b>${fmt(l.t)}</b> ${escapeHtml(l.text)}`)
      .join('<br>') + (lines.length > 6 ? '<br>…' : '');
    if (forceText || !text.value.trim()) text.value = toLrcText(lines);
  } else {
    status.textContent = '';
    preview.textContent = '该曲目还没有歌词。可以获取当前平台歌词、搜其他平台歌词、运行本地识别，或粘贴 LRC / SRT。';
    if (!text.value.trim()) text.value = '';
  }
}

function lyricSourceLabel(s) {
  return (
    {
      bilibili: 'B站字幕',
      netease: '网易云歌词',
      qq: 'QQ 音乐歌词',
      kugou: '酷狗歌词',
      asr: '本地识别',
      manual: '手动',
      import: '导入',
    }[s] || '在线歌词'
  );
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
}

/* ---------------- 主题化下拉菜单（替代原生 select 弹层） ---------------- */

const selectSyncers = [];

function syncSelects() {
  for (const fn of selectSyncers) fn();
}

/** 把每个原生 select 换成主题化的按钮 + 弹出菜单，原 select 保留并照常触发 change */
function enhanceSelects() {
  document.querySelectorAll('select').forEach((sel) => {
    if (sel.dataset.daze === '1') return;
    sel.dataset.daze = '1';
    const wrap = document.createElement('span');
    wrap.className = 'daze-select';
    const inPlain = Boolean(sel.closest('.plain-select'));
    if (inPlain) wrap.classList.add('is-plain');
    if (sel.classList.contains('hidden')) wrap.classList.add('hidden');
    sel.parentNode.insertBefore(wrap, sel);
    wrap.appendChild(sel);
    sel.classList.add('daze-native');

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `daze-select-btn${inPlain ? ' plain' : ''}`;
    const label = el('span', 'daze-select-label');
    btn.appendChild(label);
    if (!inPlain) {
      const arrow = el('span', 'daze-select-arrow');
      arrow.innerHTML = window.iconHtml('chevronDown');
      btn.appendChild(arrow);
    }
    wrap.appendChild(btn);

    const sync = () => {
      const opt = sel.selectedOptions && sel.selectedOptions[0];
      const text = opt ? opt.textContent : '';
      if (label.textContent !== text) label.textContent = text;
      const hidden = sel.classList.contains('hidden');
      if (wrap.classList.contains('hidden') !== hidden) wrap.classList.toggle('hidden', hidden);
      if (btn.disabled !== sel.disabled) btn.disabled = sel.disabled;
    };
    selectSyncers.push(sync);
    sync();
    sel.addEventListener('change', sync);
    new MutationObserver(sync).observe(sel, {
      attributes: true,
      attributeFilter: ['class', 'disabled', 'style'],
      childList: true,
      subtree: true,
    });

    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      sync();
      const rect = btn.getBoundingClientRect();
      const items = [...sel.options].map((o) => ({
        label: o.textContent,
        current: o.selected,
        disabled: o.disabled,
        action: () => {
          if (o.disabled) return;
          sel.value = o.value;
          sel.dispatchEvent(new Event('change', { bubbles: true }));
          sync();
        },
      }));
      showMenu(0, 0, items, {
        compact: true,
        anchor: rect,
        minWidth: Math.min(Math.max(rect.width, 96), 240),
      });
    });
  });
}

function toLrcText(lines) {
  return lines
    .map((l) => {
      const m = Math.floor(l.t / 60);
      const s = (l.t % 60).toFixed(2).padStart(5, '0');
      return `[${String(m).padStart(2, '0')}:${s}]${l.text}`;
    })
    .join('\n');
}

async function fetchLyricsFromBilibili() {
  const ed = state.ed;
  if (!ed.trackId) {
    toast('请先保存为歌曲，再为该曲目获取歌词', true);
    return;
  }
  const status = $('#lyr-status');
  status.textContent = '正在获取歌词…';
  try {
    const r = await api(`/api/tracks/${ed.trackId}/lyrics/fetch`, { method: 'POST' });
    status.textContent = `拿到 ${r.lyrics.lines.length} 行（${r.lyrics.lanDoc || r.lyrics.lan || '歌词'}）`;
    await loadLibrary();
    $('#lyr-text').value = toLrcText(r.lyrics.lines);
    $('#lyr-from-source').checked = false;
    await refreshLyricsPanel(true);
    toast('歌词已对齐到当前片段，可在下方核对');
  } catch (e) {
    status.textContent = '';
    toast(e.message, true);
  }
}

function lyricProviderLabel(p) {
  return { kugou: '酷狗', netease: '网易云', qq: 'QQ 音乐' }[p] || '在线歌词';
}

/** 按歌名/歌手从其他音乐平台搜歌词，只取歌词不改音源 */
function openOtherLyricsDialog() {
  const ed = state.ed;
  if (!ed.trackId) {
    toast('请先保存为歌曲，再查找歌词', true);
    return;
  }
  const track = state.tracks.find((t) => t.id === ed.trackId) || {
    title: ed.meta?.title || '',
    artist: ed.meta?.artist || '',
  };
  const host = $('#dialog-host');
  host.innerHTML = '';
  host.classList.remove('hidden');
  const card = el('div', 'dialog dialog-wide lyr-search-dialog');
  card.setAttribute('role', 'dialog');
  card.setAttribute('aria-modal', 'true');
  card.innerHTML = `
    <div class="dialog-head">
      <span class="dialog-ico">${window.iconHtml('lyrics')}</span>
      <div>
        <div class="dialog-title">从其他平台找歌词</div>
        <div class="dialog-desc">按歌名和歌手搜索网易云 / QQ 音乐 / 酷狗的歌词；只取歌词，不改动当前音源。</div>
      </div>
    </div>
    <div class="dialog-body">
      <div class="field">
        <label for="lyr-search-keyword">歌名 / 歌手</label>
        <input id="lyr-search-keyword" spellcheck="false" placeholder="例如：稻香 周杰伦" />
        <div class="field-hint">B站标题太长时，改成歌名和歌手更容易搜到。</div>
      </div>
      <div class="field">
        <label>搜索平台</label>
        <div class="lyr-provider-tabs">
          <button type="button" class="lyr-provider active" data-provider="all">全部</button>
          <button type="button" class="lyr-provider" data-provider="kugou">酷狗</button>
          <button type="button" class="lyr-provider" data-provider="netease">网易云</button>
          <button type="button" class="lyr-provider" data-provider="qq">QQ 音乐</button>
        </div>
      </div>
      <div class="lyr-search-results" id="lyr-search-results"></div>
      <div class="field-hint" id="lyr-search-status"></div>
    </div>
    <div class="dialog-foot">
      <button class="ghost" data-act="cancel">关闭</button>
      <button class="primary" id="btn-lyr-search">搜索</button>
    </div>
  `;
  host.appendChild(card);

  const keywordInput = card.querySelector('#lyr-search-keyword');
  const resultsEl = card.querySelector('#lyr-search-results');
  const statusEl = card.querySelector('#lyr-search-status');
  const searchBtn = card.querySelector('#btn-lyr-search');
  keywordInput.value = [track.title, track.artist].filter(Boolean).join(' ').trim();
  let provider = 'all';
  let busy = false;
  let searchSeq = 0;

  const onKey = (ev) => {
    if (ev.key === 'Escape') {
      ev.preventDefault();
      ev.stopPropagation();
      close();
    }
  };
  const onHostDown = (ev) => {
    if (ev.target === host) close();
  };
  function close() {
    document.removeEventListener('keydown', onKey, true);
    host.removeEventListener('mousedown', onHostDown);
    host.classList.add('hidden');
    host.innerHTML = '';
  }
  document.addEventListener('keydown', onKey, true);
  host.addEventListener('mousedown', onHostDown);

  const setBusy = (v) => {
    busy = v;
    searchBtn.disabled = v;
    card.querySelectorAll('.lyr-search-item').forEach((n) => n.classList.toggle('disabled', v));
  };

  const renderResults = (results) => {
    resultsEl.innerHTML = '';
    if (!results.length) {
      resultsEl.appendChild(el('div', 'lyr-search-empty', '没有找到匹配的歌曲，换个关键词试试'));
      return;
    }
    for (const r of results) {
      const item = el('div', 'lyr-search-item');
      item.appendChild(el('div', 'lyr-search-name', r.title || '未命名'));
      const sub = [r.artist, lyricProviderLabel(r.provider || r.source?.type), r.hint, r.duration ? fmt(r.duration) : '']
        .filter(Boolean)
        .join(' · ');
      item.appendChild(el('div', 'lyr-search-sub', sub));
      item.addEventListener('click', async () => {
        if (busy) return;
        setBusy(true);
        statusEl.textContent = `正在从${lyricProviderLabel(r.provider || r.source?.type)}获取歌词…`;
        try {
          const res = await api(`/api/tracks/${ed.trackId}/lyrics/candidate`, {
            method: 'POST',
            body: {
              source: r.source,
              title: r.title,
              artist: r.artist,
              duration: r.duration,
              provider: r.provider,
            },
          });
          close();
          await loadLibrary();
          $('#lyr-text').value = toLrcText(res.lyrics.lines);
          $('#lyr-from-source').checked = false;
          await refreshLyricsPanel(true);
          $('#lyr-status').textContent = `已从${lyricProviderLabel(res.lyrics.source)}获取 ${res.lyrics.lines.length} 行`;
          toast('歌词已更新，可在下方核对');
        } catch (e) {
          statusEl.textContent = e.message;
          toast(e.message, true);
          setBusy(false);
        }
      });
      resultsEl.appendChild(item);
    }
  };

  const runSearch = async () => {
    if (busy) return;
    const keyword = keywordInput.value.trim();
    if (!keyword) {
      statusEl.textContent = '请输入歌名或歌手';
      keywordInput.focus();
      return;
    }
    const seq = ++searchSeq;
    statusEl.textContent = '正在搜索…';
    resultsEl.innerHTML = '<div class="lyr-search-empty">正在搜索…</div>';
    searchBtn.disabled = true;
    try {
      const res = await api(`/api/tracks/${ed.trackId}/lyrics/search`, {
        method: 'POST',
        body: { keyword, provider },
      });
      if (seq !== searchSeq) return;
      statusEl.textContent = `找到 ${res.results.length} 条，点击一条替换当前歌词`;
      renderResults(res.results);
    } catch (e) {
      if (seq !== searchSeq) return;
      resultsEl.innerHTML = '';
      resultsEl.appendChild(el('div', 'lyr-search-empty', e.message));
      statusEl.textContent = '';
    } finally {
      if (seq === searchSeq) searchBtn.disabled = false;
    }
  };

  card.addEventListener('click', (ev) => {
    const btn = ev.target.closest('[data-act]');
    if (!btn) return;
    if (btn.dataset.act === 'cancel') close();
  });
  card.querySelectorAll('.lyr-provider').forEach((btn) => {
    btn.addEventListener('click', () => {
      provider = btn.dataset.provider;
      card.querySelectorAll('.lyr-provider').forEach((b) => b.classList.toggle('active', b === btn));
      runSearch();
    });
  });
  searchBtn.addEventListener('click', runSearch);
  keywordInput.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter') {
      ev.preventDefault();
      runSearch();
    }
  });
  setTimeout(() => keywordInput.focus(), 30);
  runSearch();
}

async function runAsr() {
  const ed = state.ed;
  if (!ed.trackId) {
    toast('请先保存为歌曲，识别结果会保存到该曲目', true);
    return;
  }
  const status = $('#lyr-status');
  const btn = $('#btn-lyr-asr');
  btn.disabled = true;
  status.textContent = '正在准备识别环境：首次使用需安装依赖并下载模型，耗时较长';
  try {
    const { jobId } = await api(`/api/tracks/${ed.trackId}/lyrics/asr`, { method: 'POST' });
    let ok = false;
    for (let i = 0; i < 900; i += 1) {
      await new Promise((r) => setTimeout(r, 1500));
      const { job } = await api(`/api/jobs/${jobId}`);
      status.textContent = `${job.message || '识别中…'}${job.progress ? `（${job.progress}%）` : ''}`;
      if (job.status === 'done') {
        ok = true;
        break;
      }
      if (job.status === 'error') throw new Error(job.error || '识别失败');
    }
    if (!ok) throw new Error('等待识别超时');
    await loadLibrary();
    await refreshLyricsPanel();
    status.textContent = '识别完成';
    toast('本地识别完成');
  } catch (e) {
    status.textContent = e.message;
    toast(e.message, true);
  } finally {
    btn.disabled = false;
  }
}

async function applyLyrics() {
  const ed = state.ed;
  if (!ed.trackId) {
    toast('请先保存为歌曲', true);
    return;
  }
  const text = $('#lyr-text').value;
  if (!text.trim()) {
    toast('请先在文本框中填入歌词', true);
    return;
  }
  const status = $('#lyr-status');
  status.textContent = '解析中…';
  try {
    const r = await api(`/api/tracks/${ed.trackId}/lyrics`, {
      method: 'POST',
      body: { text, relativeToSource: $('#lyr-from-source').checked, source: 'manual' },
    });
    status.textContent = `已保存 ${r.lyrics.lines.length} 行`;
    await loadLibrary();
    await refreshLyricsPanel();
    toast('歌词已更新');
  } catch (e) {
    status.textContent = '';
    toast(e.message, true);
  }
}

async function clearLyrics() {
  const ed = state.ed;
  if (!ed.trackId) return;
  const ok = await confirmDialog({
    title: '清除歌词',
    message: '清除后不可恢复。',
    confirmText: '清除',
    danger: true,
  });
  if (!ok) return;
  await api(`/api/tracks/${ed.trackId}/lyrics`, { method: 'DELETE' });
  $('#lyr-text').value = '';
  await loadLibrary();
  await refreshLyricsPanel();
  toast('歌词已清除');
}

function syncEditorTrack() {
  const ed = state.ed;
  if (!ed.trackId) return;
  const t = state.tracks.find((x) => x.id === ed.trackId);
  if (!t) {
    ed.trackId = null;
    return;
  }
  refreshEditorUi();
}

/* ---------------- 视图切换 ---------------- */

function showView(name) {
  const editorView = $('#editor');
  const listView = $('#view-list');
  const nowView = $('#view-now');
  editorView.classList.toggle('hidden', name !== 'editor');
  // 主窗口里编辑器是弹窗，打开时不要隐藏底下的曲库/歌词页
  if (WINDOW_MODE !== 'library' || name !== 'editor') {
    listView.classList.toggle('hidden', name !== 'list');
    nowView.classList.toggle('hidden', name !== 'now');
    document.body.classList.toggle('now-mode', name === 'now');
  }
  const hint = $('#tb-hint');
  if (hint) hint.textContent = { list: '曲库', editor: '片段编辑', now: '正在播放' }[name] || '音乐切片';
  // 安卓端整页滚动：切换列表/正在播放时回到顶部，避免停在上一页的滚动位置
  if (document.documentElement.classList.contains('android') && name !== 'editor') {
    try {
      document.body.scrollTop = 0;
      window.scrollTo(0, 0);
    } catch {}
  }
  saveSessionSoon();
}

/** 关闭「编辑片段」弹窗，回到添加音源的界面 */
function closeEditorModal() {
  const modal = $('#editor-modal');
  if (!modal || modal.classList.contains('hidden')) return;
  modal.classList.add('hidden');
  try {
    edAudio.pause();
  } catch {}
  if (WINDOW_MODE === 'library') {
    // 底层列表/歌词页在打开编辑弹窗时没有被隐藏，这里只在确实为空时兜底恢复
    if ($('#view-list').classList.contains('hidden') && $('#view-now').classList.contains('hidden')) showView('list');
  } else if (sourceMode !== 'search') {
    $('#editor-empty')?.classList.remove('hidden');
  }
}

/* ---------------- 界面背景 ---------------- */

function updateBgButtons() {
  const sel = $('#set-bg');
  const active = sel?.value || 'none';
  const isTheme = active.startsWith('theme:');
  const del = $('#btn-delete-bg');
  if (del) {
    del.disabled = !isTheme;
    del.title = isTheme ? '删除当前背景主题' : '先选择一个自定义背景主题';
  }
  const ren = $('#btn-rename-bg');
  if (ren) {
    ren.disabled = !isTheme;
    ren.title = isTheme ? '重命名当前背景主题' : '先选择一个自定义背景主题';
  }
}

function renderBgSelect(active) {
  const sel = $('#set-bg');
  if (!sel) return;
  sel.innerHTML = '';
  const none = document.createElement('option');
  none.value = 'none';
  none.textContent = '无';
  sel.appendChild(none);
  for (const theme of state.bgThemes || []) {
    const opt = document.createElement('option');
    opt.value = `theme:${theme.id}`;
    opt.textContent = theme.name || '未命名背景';
    sel.appendChild(opt);
  }
  const value = active && active !== 'none' ? String(active) : 'none';
  if (value !== 'none' && ![...sel.options].some((o) => o.value === value)) {
    const opt = document.createElement('option');
    opt.value = value;
    opt.textContent = value === 'photo' ? '当前背景图' : '已选背景';
    sel.appendChild(opt);
  }
  sel.value = value;
  updateBgButtons();
}

async function loadBgThemes() {
  try {
    const data = await api('/api/backdrop/themes');
    state.bgThemes = Array.isArray(data.themes) ? data.themes : [];
    return data;
  } catch {
    state.bgThemes = [];
    return null;
  }
}

function applyBg(mode = 'none', persist = true) {
  const value = mode && mode !== 'none' ? String(mode) : 'none';
  const usePhoto = value !== 'none';
  document.body.dataset.bg = usePhoto ? 'photo' : 'none';
  if (usePhoto) {
    const id = value.startsWith('theme:') ? value.slice('theme:'.length) : '';
    const url = id
      ? `/api/backdrop/theme/${encodeURIComponent(id)}?t=${Date.now()}`
      : `/api/backdrop?t=${Date.now()}`;
    document.body.style.setProperty('--bg-image', `url("${url}")`);
  } else {
    document.body.style.removeProperty('--bg-image');
  }
  localStorage.setItem('xj.bg', value);
  if (persist) savePref({ background: value });
  const sel = $('#set-bg');
  if (sel) {
    if (![...sel.options].some((o) => o.value === value)) {
      const opt = document.createElement('option');
      opt.value = value;
      opt.textContent = value === 'photo' ? '当前背景图' : '已选背景';
      sel.appendChild(opt);
    }
    sel.value = value;
  }
  updateBgButtons();
}

/** 亚克力强度：0 = 几乎实心，100 = 最通透 */
function applyGlass(value, persist = true) {
  const pct = Math.max(0, Math.min(100, Number(value) || 0));
  const s = pct / 100;
  const root = document.documentElement;
  root.style.setProperty('--glass-blur', `${Math.round(4 + s * 30)}px`);
  root.style.setProperty('--glass-alpha', `${Math.round(94 - s * 64)}%`);
  root.style.setProperty('--glass-alpha-photo', `${Math.round(88 - s * 64)}%`);
  localStorage.setItem('xj.glass', String(Math.round(pct)));
  if (persist) savePref({ glass: Math.round(pct) });
  const range = $('#set-glass');
  if (range) {
    range.value = String(Math.round(pct));
    paintRange(range);
  }
  const label = $('#set-glass-val');
  if (label) label.textContent = `${Math.round(pct)}%`;
}

async function pickBackdrop() {
  const pick = window.daze?.backdrop?.pick;
  if (!pick) {
    toast('背景图需要在桌面版里设置', true);
    return;
  }
  const res = await pick();
  if (res?.canceled) return;
  if (!res?.ok) {
    toast(res?.error || '没能读取这张图片', true);
    return;
  }
  if (!res?.dataUrl) {
    toast('没能读取这张图片', true);
    return;
  }
  openBgCropDialog(res.dataUrl, res.name || '我的背景');
}

function openBgCropDialog(dataUrl, originalName) {
  const host = $('#bg-crop-modal');
  if (!host) return;
  host.innerHTML = '';
  host.classList.remove('hidden');
  const baseName = String(originalName || '我的背景').replace(/\.[^.]+$/, '').trim().slice(0, 40) || '我的背景';
  const card = el('div', 'dialog bg-crop-dialog');
  card.setAttribute('role', 'dialog');
  card.setAttribute('aria-modal', 'true');
  card.innerHTML = `
    <div class="dialog-head">
      <span class="dialog-ico">${window.iconHtml('image')}</span>
      <div>
        <div class="dialog-title">裁剪背景并保存为主题</div>
        <div class="dialog-desc">拖动图片调整位置，用滑块缩放。框内就是最终显示范围。</div>
      </div>
    </div>
    <div class="dialog-body">
      <div class="bg-crop-stage" id="bg-crop-stage"><img id="bg-crop-img" alt="" draggable="false" /></div>
      <div class="field">
        <label for="bg-crop-zoom">缩放<span class="field-val" id="bg-crop-zoom-val">100%</span></label>
        <input id="bg-crop-zoom" type="range" min="1" max="3" step="0.01" value="1" />
      </div>
      <div class="field">
        <label for="bg-crop-name">主题名称</label>
        <input id="bg-crop-name" maxlength="40" spellcheck="false" placeholder="例如：海边日落" value="${escapeHtml(baseName)}" />
        <div class="field-hint">保存后会出现在背景下拉菜单，可随时切换或删除。</div>
      </div>
    </div>
    <div class="dialog-foot">
      <button class="ghost" data-act="cancel">取消</button>
      <button class="primary" data-act="save">保存主题</button>
    </div>`;
  host.appendChild(card);

  const stage = card.querySelector('#bg-crop-stage');
  const img = card.querySelector('#bg-crop-img');
  const zoomInput = card.querySelector('#bg-crop-zoom');
  const zoomVal = card.querySelector('#bg-crop-zoom-val');
  const nameInput = card.querySelector('#bg-crop-name');
  const saveBtn = card.querySelector('[data-act="save"]');
  const cancelBtn = card.querySelector('[data-act="cancel"]');
  let closed = false;
  let imgW = 0;
  let imgH = 0;
  let baseScale = 1;
  let zoom = 1;
  let dx = 0;
  let dy = 0;
  let dragging = false;
  let startX = 0;
  let startY = 0;
  let startDx = 0;
  let startDy = 0;

  const aspect = Math.max(0.8, Math.min(2.4, window.innerWidth / Math.max(1, window.innerHeight)));
  let frameW = Math.min(660, Math.max(320, window.innerWidth - 140));
  let frameH = frameW / aspect;
  if (frameH > 360) {
    frameH = 360;
    frameW = frameH * aspect;
  }
  stage.style.width = `${frameW}px`;
  stage.style.height = `${frameH}px`;

  function apply() {
    img.style.transform = `translate(${dx}px, ${dy}px) scale(${baseScale * zoom})`;
  }

  function clampPan() {
    const dw = imgW * baseScale * zoom;
    const dh = imgH * baseScale * zoom;
    dx = Math.min(0, Math.max(frameW - dw, dx));
    dy = Math.min(0, Math.max(frameH - dh, dy));
  }

  function setZoom(z) {
    const next = Math.max(1, Math.min(3, Number(z) || 1));
    zoomInput.value = String(next);
    zoomVal.textContent = `${Math.round(next * 100)}%`;
    paintRange(zoomInput);
    if (!imgW) {
      zoom = next;
      return;
    }
    const oldScale = baseScale * zoom;
    const cx = (frameW / 2 - dx) / oldScale;
    const cy = (frameH / 2 - dy) / oldScale;
    zoom = next;
    const newScale = baseScale * zoom;
    dx = frameW / 2 - cx * newScale;
    dy = frameH / 2 - cy * newScale;
    clampPan();
    apply();
  }

  img.onload = () => {
    imgW = img.naturalWidth || 0;
    imgH = img.naturalHeight || 0;
    if (!imgW || !imgH) {
      toast('图片无法读取', true);
      close();
      return;
    }
    baseScale = Math.max(frameW / imgW, frameH / imgH);
    zoom = 1;
    dx = (frameW - imgW * baseScale) / 2;
    dy = (frameH - imgH * baseScale) / 2;
    img.style.width = `${imgW}px`;
    img.style.height = `${imgH}px`;
    apply();
    zoomInput.value = '1';
    zoomVal.textContent = '100%';
    paintRange(zoomInput);
  };
  img.onerror = () => {
    toast('图片无法读取', true);
    close();
  };
  img.src = dataUrl;

  stage.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    dragging = true;
    startX = e.clientX;
    startY = e.clientY;
    startDx = dx;
    startDy = dy;
    try {
      stage.setPointerCapture(e.pointerId);
    } catch {}
    stage.classList.add('dragging');
    e.preventDefault();
  });
  stage.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    dx = startDx + (e.clientX - startX);
    dy = startDy + (e.clientY - startY);
    clampPan();
    apply();
  });
  const endDrag = (e) => {
    dragging = false;
    stage.classList.remove('dragging');
    try {
      if (e?.pointerId !== undefined) stage.releasePointerCapture(e.pointerId);
    } catch {}
  };
  stage.addEventListener('pointerup', endDrag);
  stage.addEventListener('pointercancel', endDrag);
  stage.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      setZoom(zoom + (e.deltaY < 0 ? 0.08 : -0.08));
    },
    { passive: false },
  );
  zoomInput.addEventListener('input', () => setZoom(Number(zoomInput.value)));

  function onKey(e) {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close();
    }
  }
  const onHostDown = (e) => {
    if (e.target === host) close();
  };
  function close() {
    if (closed) return;
    closed = true;
    document.removeEventListener('keydown', onKey, true);
    host.removeEventListener('mousedown', onHostDown);
    host.classList.add('hidden');
    host.innerHTML = '';
  }
  document.addEventListener('keydown', onKey, true);
  host.addEventListener('mousedown', onHostDown);
  cancelBtn.addEventListener('click', close);

  saveBtn.addEventListener('click', async () => {
    if (!imgW || !imgH) return;
    const name = nameInput.value.trim().slice(0, 40);
    if (!name) {
      toast('请填写主题名称', true);
      nameInput.focus();
      return;
    }
    const scale = baseScale * zoom;
    const sx = Math.max(0, -dx / scale);
    const sy = Math.max(0, -dy / scale);
    const sw = Math.min(imgW - sx, frameW / scale);
    const sh = Math.min(imgH - sy, frameH / scale);
    const outW = Math.max(1, Math.min(2560, Math.round(sw)));
    const outH = Math.max(1, Math.round(outW * (sh / sw)));
    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, outW, outH);
    saveBtn.disabled = true;
    saveBtn.textContent = '正在保存…';
    try {
      const blob = await new Promise((resolve, reject) => {
        canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('生成裁剪图片失败'))), 'image/jpeg', 0.92);
      });
      const res = await fetch('/api/backdrop/themes', {
        method: 'POST',
        headers: {
          'content-type': 'image/jpeg',
          'x-file-name': 'backdrop.jpg',
          'x-theme-name': encodeURIComponent(name),
        },
        body: blob,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.ok === false) throw new Error(data.error || `保存失败（HTTP ${res.status}）`);
      state.bgThemes = data.themes || [];
      const active = data.background || 'none';
      close();
      renderBgSelect(active);
      applyBg(active, true);
      toast('背景主题已保存');
    } catch (e) {
      saveBtn.disabled = false;
      saveBtn.textContent = '保存主题';
      toast(e.message, true);
    }
  });
}

/* ---------------- 编辑窗口（独立 BrowserWindow） ---------------- */

/** 打开「新增歌曲」模态面板（主窗口变暗并暂停交互） */
function openAddModal() {
  const modal = $('#add-modal');
  if (!modal) return;
  const urlInput = $('#url-input');
  if (urlInput) urlInput.value = '';
  $('#search-results')?.classList.add('hidden');
  modal.classList.remove('hidden');
  setSourceMode('url');
}

function closeAddModal() {
  $('#add-modal')?.classList.add('hidden');
  $('#search-results')?.classList.add('hidden');
}

function openEditorWindow(trackId = '') {
  const bridge = window.daze?.editor;
  if (bridge?.open) {
    bridge.open(trackId);
    return;
  }
  // 没有 Electron 时的兜底：开一个弹窗
  const url = `/?win=editor${trackId ? `&track=${encodeURIComponent(trackId)}` : ''}`;
  const w = window.open(url, 'daze-editor', 'width=1120,height=880,menubar=no,toolbar=no,location=no,status=no');
  if (!w) toast('浏览器拦截了弹出窗口，请允许后重试', true);
}

const libraryChannel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('daze-library') : null;

/** 编辑窗口改了曲库后，通知主窗口刷新 */
function notifyLibraryChanged() {
  libraryChannel?.postMessage({ type: 'changed' });
}

if (libraryChannel && WINDOW_MODE === 'library') {
  libraryChannel.onmessage = (ev) => {
    if (ev.data?.type === 'changed') loadLibrary().catch(() => {});
  };
}

/* ---------------- 自绘标题栏 ---------------- */

function setupTitlebar() {
  const bridge = window.daze;
  const win = bridge?.window;

  const setMaxIcon = (maximized) => {
    const btn = $('#tb-max');
    if (!btn) return;
    btn.innerHTML = window.iconHtml(maximized ? 'winRestore' : 'winMax');
    btn.title = maximized ? '还原' : '最大化';
    btn.setAttribute('aria-label', btn.title);
  };

  $('#tb-min').addEventListener('click', () => win?.minimize());
  $('#tb-max').addEventListener('click', () => win?.toggleMax());
  $('#tb-close').addEventListener('click', () => win?.close());

  $('#titlebar').addEventListener('dblclick', (ev) => {
    if (!ev.target.closest('.tb-btn')) win?.toggleMax();
  });

  win?.onState?.((s) => setMaxIcon(Boolean(s?.maximized)));
  win?.isMaximized?.().then((r) => setMaxIcon(Boolean(r?.maximized))).catch(() => {});
}

/* ---------------- 设置 ---------------- */

function updateTaskbarPreview() {
  const widthEl = $('#set-taskbar-width');
  const fontEl = $('#set-taskbar-font-scale');
  const iconEl = $('#set-taskbar-icon-scale');
  if (!widthEl || !fontEl || !iconEl) return;
  const width = Math.max(260, Math.min(760, Number(widthEl.value) || 380));
  const font = Math.max(0.8, Math.min(2, Number(fontEl.value) || 1.5));
  const icon = Math.max(0.7, Math.min(1.3, Number(iconEl.value) || 1.15));
  paintRange(widthEl);
  paintRange(fontEl);
  paintRange(iconEl);
  $('#set-taskbar-width-val').textContent = `${width}px`;
  $('#set-taskbar-font-scale-val').textContent = `${Math.round(font * 100)}% · ${(font * 15).toFixed(1)}px`;
  $('#set-taskbar-icon-scale-val').textContent = `${Math.round(icon * 100)}% · ${(icon * 22.5).toFixed(1)}px`;
  const range = $('#tb-preview-range');
  if (range) {
    range.style.width = `${(width / 760) * 100}%`;
    range.style.setProperty('--tb-preview-font-scale', String(font));
  }
  const iconPreview = $('#tb-icon-preview');
  if (iconPreview) iconPreview.style.setProperty('--tb-preview-icon-scale', String(icon));
}

async function checkForUpdates() {
  const status = $('#update-status');
  const btn = $('#btn-check-update');
  if (btn) btn.disabled = true;
  if (status) status.textContent = '正在检查…';
  try {
    const bridge = window.daze?.update;
    if (!bridge?.check) {
      if (status) status.textContent = '仅桌面版支持检查更新';
      return;
    }
    const res = await bridge.check();
    if (!res?.ok) {
      if (status) status.textContent = res?.error || '检查更新失败';
      return;
    }
    if (!res.hasUpdate) {
      if (status) status.textContent = `已是最新版本 v${res.current}`;
      return;
    }
    if (status) status.textContent = `发现新版本 v${res.latest}`;
    const notes = String(res.notes || '').trim().slice(0, 800);
    const message = `当前版本 v${res.current}，最新版本 v${res.latest}。${notes ? `<br><br>${escapeHtml(notes).replace(/\n/g, '<br>')}` : ''}`;
    const ok = await openDialog({
      title: '发现新版本',
      message,
      icon: 'info',
      confirmText: '下载并安装',
      cancelText: '稍后',
    });
    if (!ok) return;
    if (!res.assetUrl) {
      if (status) status.textContent = '这个版本没有可下载的安装包';
      return;
    }
    if (status) status.textContent = '正在下载安装包…';
    const install = await bridge.install(res);
    if (!install?.ok) {
      if (status) status.textContent = install?.error || '下载或启动安装失败';
      return;
    }
    if (status) status.textContent = '安装程序已启动，程序即将退出';
    toast('已开始安装新版本');
  } catch (e) {
    if (status) status.textContent = e.message;
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function openSettings() {
  const cfg = (await api('/api/config')).config;
  const bgData = await loadBgThemes();
  $('#set-dir').value = cfg.downloadDir || '';
  $('#set-format').value = cfg.exportFormat || 'm4a';
  $('#set-mode').value = cfg.exportMode || 'fast';
  $('#set-cookie').value = cfg.bilibiliCookie || '';
  $('#set-netease-cookie').value = cfg.neteaseCookie || '';
  $('#set-qq-cookie').value = cfg.qqCookie || '';
  $('#set-kugou-cookie').value = cfg.kugouCookie || '';
  $('#set-quality').value = cfg.defaultQuality || 'auto';
  $('#set-asrmodel').value = cfg.asrModel || 'base';
  $('#set-closetray').value = cfg.closeToTray === false ? 'quit' : 'tray';
  $('#set-yield').checked = cfg.yieldToOtherPlayers !== false;
  $('#set-taskbar').checked = cfg.taskbarLyrics === true;
  renderBgSelect(bgData?.background || cfg.background || 'none');
  const tbw = Math.max(260, Math.min(760, Number(cfg.taskbarLyricWidth) || 380));
  $('#set-taskbar-width').value = String(tbw);
  const tbf = Math.max(0.8, Math.min(2, Number(cfg.taskbarLyricFontScale) || 1.5));
  $('#set-taskbar-font-scale').value = String(tbf);
  const tbi = Math.max(0.7, Math.min(1.3, Number(cfg.taskbarLyricIconScale) || 1.15));
  $('#set-taskbar-icon-scale').value = String(tbi);
  updateTaskbarPreview();
  $('#set-theme').value = localStorage.getItem('xj.theme') || 'auto';
  applyAccent(localStorage.getItem('xj.accent') || cfg.themeColor || 'blue', false);
  const health = await api('/api/health');
  const ff = health.ffmpeg?.ffmpeg ? `ffmpeg：${health.ffmpeg.ffmpeg}` : `ffmpeg 未就绪：${health.ffmpeg?.error || '未知'}`;
  const asr = health.asr?.ready ? '本地识别：已就绪' : '本地识别：未安装';
  const env = $('#set-env');
  env.innerHTML = '';
  for (const line of [`版本：${health.version || '1.0.0'}`, ff, asr, `数据目录：${health.dataDir || '—'}`]) {
    const row = document.createElement('div');
    row.textContent = line;
    env.appendChild(row);
  }
  const updateStatus = $('#update-status');
  if (updateStatus) updateStatus.textContent = '';
  switchSettingsTab('general');
  $('#settings-modal').classList.remove('hidden');
}

function switchSettingsTab(tab) {
  document.querySelectorAll('.set-tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
  document.querySelectorAll('.settings-panel').forEach((p) => p.classList.toggle('hidden', p.dataset.panel !== tab));
}

async function saveSettings() {
  try {
    const { config } = await api('/api/config', {
      method: 'POST',
      body: {
        downloadDir: $('#set-dir').value.trim(),
        exportFormat: $('#set-format').value,
        exportMode: $('#set-mode').value,
        bilibiliCookie: $('#set-cookie').value.trim(),
        neteaseCookie: $('#set-netease-cookie').value.trim(),
        qqCookie: $('#set-qq-cookie').value.trim(),
        kugouCookie: $('#set-kugou-cookie').value.trim(),
        defaultQuality: $('#set-quality').value,
        themeColor: accentColor,
        theme: $('#set-theme').value,
        background: $('#set-bg').value,
        glass: Number($('#set-glass').value),
        volume: state.volume,
        playMode: state.mode,
        rate: state.rate,
        asrModel: $('#set-asrmodel').value,
        closeToTray: $('#set-closetray').value !== 'quit',
        yieldToOtherPlayers: $('#set-yield').checked,
        taskbarLyrics: $('#set-taskbar').checked,
        taskbarLyricWidth: Number($('#set-taskbar-width').value),
        taskbarLyricFontScale: Number($('#set-taskbar-font-scale').value),
        taskbarLyricIconScale: Number($('#set-taskbar-icon-scale').value),
      },
    });
    state.config = { ...state.config, ...config };
    applyTheme($('#set-theme').value);
    applyAccent(accentColor);
    window.daze?.taskbar?.set?.($('#set-taskbar').checked);
    window.daze?.yield?.setEnabled?.($('#set-yield').checked);
    window.daze?.taskbar?.setWidth?.(Number($('#set-taskbar-width').value));
    window.daze?.taskbar?.setFontScale?.(Number($('#set-taskbar-font-scale').value));
    window.daze?.taskbar?.setIconScale?.(Number($('#set-taskbar-icon-scale').value));
    $('#settings-modal').classList.add('hidden');
    toast('设置已保存');
  } catch (e) {
    toast(e.message, true);
  }
}

/* ---------------- 搜索 / 导入 ---------------- */

async function doSearch() {
  const q = $('#search-input').value.trim();
  if (!q) return;
  const provider = $('#search-provider').value;
  const box = $('#search-results');
  box.classList.remove('hidden');
  $('#editor-empty')?.classList.add('hidden');
  box.innerHTML = '';
  box.appendChild(el('div', 'sr-item', '正在搜索…'));
  try {
    const { results } = await api(`/api/search?provider=${encodeURIComponent(provider)}&q=${encodeURIComponent(q)}`);
    box.innerHTML = '';
    if (!results.length) {
      box.appendChild(el('div', 'sr-item', '没有找到匹配结果'));
      return;
    }
    for (const r of results.slice(0, 20)) {
      const item = el('div', 'sr-item');
      const text = el('div');
      text.appendChild(el('div', 'sr-name', r.title || ''));
      const sub = [r.artist, r.duration ? fmt(r.duration) : '', r.hint, r.playableHint === false ? '需会员' : '']
        .filter(Boolean)
        .join(' · ');
      text.appendChild(el('div', 'sr-sub', sub));
      item.appendChild(text);
      item.addEventListener('click', async () => {
        box.classList.add('hidden');
        await openFromSource(r);
      });
      box.appendChild(item);
    }
  } catch (e) {
    box.innerHTML = '';
    box.appendChild(el('div', 'sr-item', e.message));
  }
}

function searchUrlFor(item) {
  const s = item.source || {};
  if (s.type === 'bilibili') return `https://www.bilibili.com/video/${s.bvid}`;
  if (s.type === 'netease') return `https://music.163.com/#/song?id=${s.id}`;
  if (s.type === 'qq') return `https://y.qq.com/n/ryqq/songDetail/${s.mid}`;
  return '';
}

async function openFromSource(item) {
  const url = searchUrlFor(item);
  if (url) {
    await openFromUrl(url);
    return;
  }
  setEditorBusy('正在载入…');
  try {
    const data = await api('/api/resolve', {
      method: 'POST',
      body: { source: item.source, meta: { title: item.title, artist: item.artist, cover: item.cover, duration: item.duration } },
    });
    await openResolved(data);
  } catch (e) {
    hideEditorBusy();
    toast(e.message, true);
  }
}

async function uploadLocalFile(file) {
  if (!file) return;
  setEditorBusy(`正在读取本地文件（${(file.size / 1048576).toFixed(1)} MB）…`);
  try {
    const res = await fetch('/api/upload', {
      method: 'POST',
      headers: { 'x-file-name': encodeURIComponent(file.name), 'content-type': 'application/octet-stream' },
      body: file,
    });
    const data = await res.json();
    if (!res.ok || data.ok === false) throw new Error(data.error || `HTTP ${res.status}`);
    await openResolved(data);
  } catch (e) {
    hideEditorBusy();
    toast(e.message, true);
  }
}

/* ---------------- 新增歌曲：三态切换（链接 / 文件 / 搜索） ---------------- */

let sourceMode = 'url';

function setSourceMode(mode) {
  sourceMode = mode;
  document.body.dataset.sourceMode = mode;
  document.querySelectorAll('.source-tab').forEach((b) => b.classList.toggle('active', b.dataset.mode === mode));
  document.querySelectorAll('.source-panel').forEach((p) => p.classList.toggle('hidden', p.dataset.panel !== mode));
  if (mode !== 'search') {
    $('#search-results')?.classList.add('hidden');
    if ($('#editor-modal')?.classList.contains('hidden')) $('#editor-empty')?.classList.remove('hidden');
  }
  const emptyTitle = document.querySelector('.editor-empty-title');
  if (emptyTitle) {
    emptyTitle.textContent =
      { url: '粘贴一个链接开始', file: '把音视频文件拖进来，或点击选择', search: '搜索歌曲或视频' }[mode] || '';
  }
  if (mode === 'url') setTimeout(() => $('#url-input')?.focus(), 30);
  if (mode === 'search') setTimeout(() => $('#search-input')?.focus(), 30);
}

/** 拖进来的文件：Electron 下有真实路径就直接读取，否则走上传 */
async function openDroppedFile(file) {
  if (!file) return;
  let p = '';
  try {
    p = window.daze?.dialog?.pathForFile?.(file) || '';
  } catch {
    p = '';
  }
  if (p) {
    await importLocalPath(p);
    return;
  }
  await uploadLocalFile(file);
}

/** 直接按绝对路径打开本地文件（桌面版选文件走这里，不复制副本） */
async function importLocalPath(filePath, extra = {}) {
  setEditorBusy('正在读取本地文件…');
  try {
    const body = { path: filePath };
    for (const key of ['duration', 'title', 'artist', 'fileName']) {
      if (extra && extra[key] !== undefined) body[key] = extra[key];
    }
    const data = await api('/api/import', { method: 'POST', body });
    await openResolved(data);
  } catch (e) {
    hideEditorBusy();
    toast(e.message, true);
  }
}

/* ---------------- 音频事件 ---------------- */

function bindAudio() {
  edAudio.addEventListener('timeupdate', () => {
    const ed = state.ed;
    if (ed.loop && ed.end > ed.start && edAudio.currentTime >= ed.end - 0.02) edAudio.currentTime = ed.start;
    requestDraw();
  });
  edAudio.addEventListener('play', () => {
    if (!libAudio.paused) libAudio.pause();
    if (state.externalPlaying) {
      edAudio.pause();
      yieldToExternal(true);
      return;
    }
    setIcon('#btn-play', 'pause');
    $('#btn-play').classList.add('primary');
  });
  edAudio.addEventListener('pause', () => {
    setIcon('#btn-play', 'play');
    $('#btn-play').classList.remove('primary');
  });
  edAudio.addEventListener('error', () => {
    if (state.ed.source) toast('当前环境无法直接播放这条音频流，可先导出为本地文件再播放', true);
  });
  edAudio.addEventListener('loadedmetadata', () => {
    if (!state.ed.duration && edAudio.duration) {
      state.ed.duration = edAudio.duration;
      if (!state.ed.end) state.ed.end = edAudio.duration;
      refreshEditorUi();
      drawWave();
    }
  });
}

function bindLibAudio() {
  libAudio.addEventListener('timeupdate', () => {
    const t = currentTrack();
    if (!t) return;
    // 播放进度每 5 秒落盘一次，避免关闭窗口时丢掉当前位置
    if (sessionReady && Math.abs((libAudio.currentTime || 0) - lastSessionPos) >= 5) {
      lastSessionPos = libAudio.currentTime || 0;
      saveSessionSoon(0);
    }
    const start = t.start || 0;
    const end = t.end || t.duration;
    const len = Math.max(0.001, end - start);
    if (libAudio.currentTime >= end - 0.03) {
      onClipEnd();
      return;
    }
  const pos = Math.max(0, libAudio.currentTime - start);
  const pct = Math.max(0, Math.min(100, (pos / len) * 100));
  $('#pb-fill').style.width = `${pct}%`;
  $('#pb-dot').style.left = `${pct}%`;
  $('#pb-now').textContent = fmt(pos);

  // 系统媒体卡片的进度：播放中每 2 秒校正一次（卡片本身会按速度自动走）
  const nowMs = Date.now();
  if (!libAudio.paused && nowMs - lastMediaNotifyAt >= 2000) {
    lastMediaNotifyAt = nowMs;
    notifyMediaState();
  }

    if (t.lyrics?.lines?.length) {
      const idx = lyricIndexAt(t, pos);
      if (idx !== state.lyricIndex) highlightLyric(idx);
      else {
        updateLyricProgress(pos);
        pushTaskbarLyric();
      }
    }
  });
  libAudio.addEventListener('play', () => {
    if (!edAudio.paused) edAudio.pause();
    if (state.externalPlaying) {
      libAudio.pause();
      yieldToExternal(true);
      return;
    }
    playCompleted = false;
    setIcon('#pb-play', 'pause');
    listenTrackId = state.activeId;
    lastListenTick = performance.now();
    notifyPlayerState();
    pushTaskbarLyric();
    startLyricLoop();
    saveSessionSoon();
  });
  libAudio.addEventListener('pause', () => {
    stopLyricLoop();
    setIcon('#pb-play', 'play');
    flushListenTick(true);
    notifyPlayerState();
    pushTaskbarLyric();
    saveSessionSoon();
  });
  libAudio.addEventListener('ended', () => {
    recordPlayComplete();
    stopLyricLoop();
    setIcon('#pb-play', 'play');
    flushListenTick(true);
    notifyPlayerState();
    saveSessionSoon();
  });
  libAudio.addEventListener('seeked', () => {
    saveSessionSoon();
    notifyMediaState();
  });
  libAudio.addEventListener('error', () => {
    if (libAudio.src) toast('暂时无法播放：音源可能已失效，请在该曲目的「编辑」中重新解析', true);
  });
}

/* ---------------- 事件绑定 ---------------- */

function bindEvents() {
  // 关闭/隐藏窗口前强制落盘一次会话（sendBeacon 不依赖页面存活）
  window.addEventListener('beforeunload', () => saveSessionNow(true));
  window.addEventListener('pagehide', () => saveSessionNow(true));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') saveSessionNow(true);
  });
  $('#btn-resolve').addEventListener('click', () => smartSubmit());
  $('#url-input').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') smartSubmit();
  });

  $('#btn-new').addEventListener('click', () => {
    if (WINDOW_MODE === 'library') {
      openAddModal();
      return;
    }
    $('#url-input').focus();
    $('#url-input').select();
  });

  $('#btn-close-add')?.addEventListener('click', closeAddModal);
  $('#add-modal')?.addEventListener('mousedown', (ev) => {
    if (ev.target === $('#add-modal')) closeAddModal();
  });

  document.querySelectorAll('.nav-item').forEach((n) => {
    n.addEventListener('click', () => {
      state.view = n.dataset.view;
      state.checked.clear();
      renderSidebar();
      renderList();
      showView('list');
    });
  });

  $('#btn-new-playlist').addEventListener('click', () => createPlaylistPrompt().catch((e) => toast(e.message, true)));
  $('#btn-stats').addEventListener('click', () => openStatsDialog().catch((e) => toast(e.message, true)));
  $('#pl-play').addEventListener('click', () => {
    const list = visibleTracks();
    if (!list.length) {
      toast('歌单里还没有歌曲', true);
      return;
    }
    playTrack(list[0]);
  });
  $('#pl-edit').addEventListener('click', () => {
    const pl = currentPlaylist();
    if (pl) openPlaylistDialog(pl);
  });
  $('#pl-add-songs').addEventListener('click', () => {
    const pl = currentPlaylist();
    if (pl) openAddSongsDialog(pl);
  });
  $('#pl-delete').addEventListener('click', async () => {
    const pl = currentPlaylist();
    if (!pl) return;
    const ok = await confirmDialog({
      title: `删除歌单「${pl.name}」`,
      message: '歌单里的歌仍会保留在「全部歌曲」中。',
      confirmText: '删除歌单',
      danger: true,
    });
    if (!ok) return;
    await api(`/api/playlists/${pl.id}`, { method: 'DELETE' });
    state.view = 'all';
    await loadLibrary();
  });

  $('#list-search').addEventListener('input', (e) => {
    state.filter = e.target.value;
    renderList();
  });
  $('#list-sort').addEventListener('change', (e) => {
    state.sort = e.target.value;
    renderList();
    saveSessionSoon();
  });

  // 批量操作
  $('#btn-batch').addEventListener('click', () => toggleBatchMode());
  $('#batch-done').addEventListener('click', () => toggleBatchMode(false));
  $('#batch-all').addEventListener('click', () => {
    const visible = visibleTracks();
    const all = visible.length > 0 && visible.every((t) => state.checked.has(t.id));
    if (all) visible.forEach((t) => state.checked.delete(t.id));
    else visible.forEach((t) => state.checked.add(t.id));
    renderList();
  });
  $('#batch-add-pl').addEventListener('click', (e) => {
    if (!batchTracks().length) {
      toast('请先选择歌曲', true);
      return;
    }
    const items = state.playlists.map((pl) => ({
      label: `加入「${pl.name}」`,
      action: () => batchAddToPlaylist(pl.id).catch((err) => toast(err.message, true)),
    }));
    if (!items.length) items.push({ label: '还没有歌单，先新建一个', action: () => batchNewPlaylist() });
    const r = e.currentTarget.getBoundingClientRect();
    showMenu(r.left, r.bottom + 4, items);
  });
  $('#batch-new-pl').addEventListener('click', () => batchNewPlaylist());
  $('#batch-queue').addEventListener('click', () => {
    const tracks = batchTracks();
    if (!tracks.length) {
      toast('请先选择歌曲', true);
      return;
    }
    addManyToQueue(tracks);
  });
  $('#batch-export').addEventListener('click', () => {
    const tracks = batchTracks();
    if (!tracks.length) {
      toast('请先选择歌曲', true);
      return;
    }
    batchExport(tracks);
  });
  $('#batch-delete').addEventListener('click', () => {
    const tracks = batchTracks();
    if (!tracks.length) {
      toast('请先选择歌曲', true);
      return;
    }
    batchDelete(tracks);
  });

  // 编辑器
  $('#btn-play').addEventListener('click', edPlayPause);
  $('#btn-in').addEventListener('click', () => setInOutAt('in'));
  $('#btn-out').addEventListener('click', () => setInOutAt('out'));
  $('#btn-loop').addEventListener('click', (e) => {
    state.ed.loop = !state.ed.loop;
    e.currentTarget.classList.toggle('primary', state.ed.loop);
    if (state.ed.loop) {
      if (edAudio.currentTime < state.ed.start || edAudio.currentTime > state.ed.end) seekEditor(state.ed.start);
      edAudio.play().catch(() => {});
    }
    toast(state.ed.loop ? '已开启循环试听' : '已关闭循环试听');
  });
  $('#btn-save').addEventListener('click', saveTrack);
  $('#btn-export').addEventListener('click', toggleExportPanel);
  $('#btn-do-export').addEventListener('click', doExport);
  $('#btn-reveal-dir').addEventListener('click', () => {
    const f = $('#exp-status').dataset.file;
    const p = f || $('#exp-dir').value.trim();
    if (p) revealPath(p);
  });

  $('#btn-lyrics').addEventListener('click', async () => {
    const panel = $('#lyrics-panel');
    panel.classList.toggle('hidden');
    if (!panel.classList.contains('hidden')) await refreshLyricsPanel();
  });
  $('#btn-lyr-fetch').addEventListener('click', fetchLyricsFromBilibili);
  $('#btn-lyr-other').addEventListener('click', openOtherLyricsDialog);
  $('#btn-lyr-asr').addEventListener('click', runAsr);
  $('#btn-lyr-file').addEventListener('click', () => $('#lrc-input').click());
  $('#btn-lyr-apply').addEventListener('click', applyLyrics);
  $('#btn-lyr-clear').addEventListener('click', clearLyrics);
  $('#lrc-input').addEventListener('change', async (e) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    const text = await f.text();
    $('#lyr-text').value = text;
    $('#lyr-from-source').checked = false;
    toast('已读取歌词文件，点「应用歌词」生效');
  });

  // 播放条
  $('#pb-play').addEventListener('click', () => {
    if (!libAudio.src) {
      const first = visibleTracks()[0];
      if (first) playTrack(first);
      return;
    }
    if (libAudio.paused) libAudio.play().catch((e) => toast(e.message, true));
    else libAudio.pause();
  });
  $('#pb-prev').addEventListener('click', playPrev);
  $('#pb-next').addEventListener('click', () => playNext(false));
  $('#pb-like').addEventListener('click', () => {
    if (state.activeId) toggleFavorite(state.activeId);
  });
  $('#pb-mode').addEventListener('click', () => {
    const i = MODES.findIndex((m) => m.id === state.mode);
    state.mode = MODES[(i + 1) % MODES.length].id;
    applyMode();
    toast(`播放模式：${MODES.find((m) => m.id === state.mode).label}`);
  });
  $('#pb-download').addEventListener('click', () => {
    const t = currentTrack();
    if (t) exportTrack(t);
  });
  $('#now-back').addEventListener('click', () => showView('list'));
  $('#btn-queue').addEventListener('click', () => toggleQueuePanel());
  $('#queue-close').addEventListener('click', () => toggleQueuePanel(false));
  $('#queue-search').addEventListener('input', (e) => {
    state.queueFilter = e.target.value;
    renderQueue();
  });
  $('#queue-clear').addEventListener('click', async () => {
    if (!state.queue.length) return;
    const ok = await confirmDialog({
      title: '清空播放队列',
      message: '队列会被清空，正在播放的歌会停止。',
      confirmText: '清空',
      danger: true,
    });
    if (ok) clearQueue();
  });
  $('#pb-bar').addEventListener('click', (e) => {
    const t = currentTrack();
    if (!t) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const pct = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    libAudio.currentTime = (t.start || 0) + pct * ((t.end || t.duration) - (t.start || 0));
  });

  $('#vol').addEventListener('input', (e) => {
    setVolume(Number(e.target.value) / 100);
  });

  let lastVolume = state.volume > 0 ? state.volume : 0.9;
  $('#vol-ico').addEventListener('click', () => {
    if (state.volume > 0) {
      lastVolume = state.volume;
      setVolume(0);
    } else setVolume(lastVolume || 0.9);
  });

  $('#pb-cover').addEventListener('click', openNowView);
  $('.pb-meta').addEventListener('click', openNowView);

  let scrubbing = false;
  const bar = $('#pb-bar');
  const scrubTo = (ev) => {
    const t = currentTrack();
    if (!t) return;
    const rect = bar.getBoundingClientRect();
    const pct = Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width));
    try {
      libAudio.currentTime = (t.start || 0) + pct * ((t.end || t.duration) - (t.start || 0));
    } catch {}
  };
  bar.addEventListener('pointerdown', (ev) => {
    scrubbing = true;
    bar.classList.add('dragging');
    bar.setPointerCapture(ev.pointerId);
    scrubTo(ev);
  });
  bar.addEventListener('pointermove', (ev) => {
    if (scrubbing) scrubTo(ev);
  });
  const endScrub = () => {
    scrubbing = false;
    bar.classList.remove('dragging');
  };
  bar.addEventListener('pointerup', endScrub);
  bar.addEventListener('pointercancel', endScrub);

  $('#rate').addEventListener('change', (e) => {
    state.rate = Number(e.target.value);
    edAudio.playbackRate = state.rate;
    libAudio.playbackRate = state.rate;
    localStorage.setItem('xj.rate', String(state.rate));
    savePref({ rate: state.rate });
  });

  $('#btn-upload').addEventListener('click', async () => {
    const picker = window.daze?.dialog?.pickFile;
    if (picker) {
      try {
        const picked = await picker();
        if (picked?.ok && picked.path) await importLocalPath(picked.path, picked);
        return;
      } catch (e) {
        toast(e.message, true);
        return;
      }
    }
    $('#file-input').click();
  });
  $('#editor-close').addEventListener('click', closeEditorModal);
  $('#editor-modal').addEventListener('mousedown', (ev) => {
    if (ev.target === $('#editor-modal')) closeEditorModal();
  });
  $('#cover-box').addEventListener('click', openCoverDialog);

  // 新增歌曲：三态切换与拖拽
  document.querySelectorAll('.source-tab').forEach((b) => {
    b.addEventListener('click', () => setSourceMode(b.dataset.mode));
  });
  const dropZone = $('#drop-zone');
  const editorWindow = $('#add-modal') || $('#editor-window');
  const hasFiles = (ev) => [...(ev.dataTransfer?.types || [])].includes('Files');
  if (editorWindow && dropZone) {
    dropZone.addEventListener('click', (ev) => {
      if (ev.target.closest('#btn-upload')) return;
      $('#btn-upload')?.click();
    });
    ['dragenter', 'dragover'].forEach((type) => {
      editorWindow.addEventListener(type, (ev) => {
        if (!hasFiles(ev)) return;
        ev.preventDefault();
        if (ev.dataTransfer) ev.dataTransfer.dropEffect = 'copy';
        dropZone.classList.add('drag-over');
        if (sourceMode !== 'file') setSourceMode('file');
        $('#editor-window .source-tab[data-mode="file"]')?.classList.add('active');
      });
    });
    editorWindow.addEventListener('dragleave', (ev) => {
      if (ev.target === editorWindow) dropZone.classList.remove('drag-over');
    });
    editorWindow.addEventListener('drop', async (ev) => {
      if (!hasFiles(ev)) return;
      ev.preventDefault();
      dropZone.classList.remove('drag-over');
      const file = ev.dataTransfer?.files?.[0];
      if (file) await openDroppedFile(file);
      setSourceMode('file');
      document.querySelectorAll('.source-tab').forEach((b) => b.classList.toggle('active', b.dataset.mode === 'file'));
    });
  }
  $('#file-input').addEventListener('change', (e) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    uploadLocalFile(f);
  });

  $('#btn-search').addEventListener('click', doSearch);
  $('#search-input').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') doSearch();
  });
  document.addEventListener('click', (e) => {
    if (!e.target.closest('.source-bar')) $('#search-results').classList.add('hidden');
  });

  $('#tb-settings').addEventListener('click', () => openSettings().catch((e) => toast(e.message, true)));
  $('#btn-pick-bg').addEventListener('click', () => pickBackdrop().catch((e) => toast(e.message, true)));
  $('#btn-rename-bg').addEventListener('click', async () => {
    const sel = $('#set-bg');
    const value = sel?.value || 'none';
    if (!value.startsWith('theme:')) return;
    const id = value.slice('theme:'.length);
    const theme = (state.bgThemes || []).find((t) => t.id === id);
    const name = await askText({
      title: '重命名背景主题',
      message: '输入新的主题名称。',
      icon: 'image',
      confirmText: '保存',
      cancelText: '取消',
      input: {
        label: '主题名称',
        value: theme?.name || '',
        placeholder: '例如：海边日落',
        maxlength: 40,
      },
    });
    if (typeof name !== 'string') return;
    const next = name.trim().slice(0, 40);
    if (!next) {
      toast('请填写主题名称', true);
      return;
    }
    try {
      const data = await api(`/api/backdrop/themes/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: { name: next },
      });
      state.bgThemes = data.themes || [];
      renderBgSelect(data.background || value);
      toast('主题已重命名');
    } catch (e) {
      toast(e.message, true);
    }
  });
  $('#btn-delete-bg').addEventListener('click', async () => {
    const sel = $('#set-bg');
    const value = sel?.value || 'none';
    if (!value.startsWith('theme:')) return;
    const id = value.slice('theme:'.length);
    const theme = (state.bgThemes || []).find((t) => t.id === id);
    const ok = await openDialog({
      title: '删除背景主题',
      message: `确定删除「${escapeHtml(theme?.name || '这个主题')}」吗？`,
      icon: 'trash',
      danger: true,
      confirmText: '删除',
      cancelText: '取消',
    });
    if (!ok) return;
    try {
      const data = await api(`/api/backdrop/themes/${encodeURIComponent(id)}`, { method: 'DELETE' });
      state.bgThemes = data.themes || [];
      const active = data.background || 'none';
      renderBgSelect(active);
      applyBg(active, true);
      toast('背景主题已删除');
    } catch (e) {
      toast(e.message, true);
    }
  });
  $('#set-bg').addEventListener('change', () => applyBg($('#set-bg').value));
  $('#set-glass').addEventListener('input', (e) => applyGlass(e.target.value));
  $('#set-taskbar-width').addEventListener('input', (e) => {
    const w = Math.max(260, Math.min(760, Number(e.target.value) || 380));
    updateTaskbarPreview();
    window.daze?.taskbar?.setWidth?.(w);
    savePref({ taskbarLyricWidth: w });
  });
  $('#set-taskbar-font-scale').addEventListener('input', (e) => {
    const s = Math.max(0.8, Math.min(2, Number(e.target.value) || 1.5));
    updateTaskbarPreview();
    window.daze?.taskbar?.setFontScale?.(s);
    savePref({ taskbarLyricFontScale: s });
  });
  $('#set-taskbar-icon-scale').addEventListener('input', (e) => {
    const s = Math.max(0.7, Math.min(1.3, Number(e.target.value) || 1.15));
    updateTaskbarPreview();
    window.daze?.taskbar?.setIconScale?.(s);
    savePref({ taskbarLyricIconScale: s });
  });
  $('#quality-select').addEventListener('change', (e) => {
    applyEditorQuality(e.target.value);
    if (state.ed.trackId) {
      api(`/api/tracks/${state.ed.trackId}`, { method: 'PATCH', body: { quality: state.ed.quality } }).catch(() => {});
    }
  });
  $('#pb-quality').addEventListener('change', (e) => {
    const t = currentTrack();
    if (t) changeTrackQuality(t, e.target.value);
  });
  $('#settings-modal').addEventListener('mousedown', (e) => {
    if (e.target.id === 'settings-modal') $('#settings-modal').classList.add('hidden');
  });
  $('#btn-save-settings').addEventListener('click', saveSettings);
  $('#btn-check-update').addEventListener('click', () => checkForUpdates());
  $('#btn-close-settings').addEventListener('click', () => $('#settings-modal').classList.add('hidden'));
  $('#btn-open-config').addEventListener('click', async () => {
    try {
      if (window.daze?.config?.open) await window.daze.config.open();
      else toast('请在程序目录里打开 config.json', true);
    } catch (e) {
      toast(e.message, true);
    }
  });
  document.querySelectorAll('.set-tab').forEach((btn) => {
    btn.addEventListener('click', () => switchSettingsTab(btn.dataset.tab));
  });
  document.querySelectorAll('.swatch').forEach((btn) => {
    btn.addEventListener('click', () => setAccent(btn.dataset.color));
  });

  window.addEventListener('hashchange', () => {
    if (location.hash !== '#now') return;
    renderNowView();
    showView('now');
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      $('#search-results')?.classList.add('hidden');
      if (!$('#editor-modal').classList.contains('hidden')) closeEditorModal();
      else if (!$('#settings-modal').classList.contains('hidden')) $('#settings-modal').classList.add('hidden');
      else if (!$('#add-modal').classList.contains('hidden')) closeAddModal();
      else if (!['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) toggleQueuePanel(false);
      return;
    }
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
    if (e.key === ' ') {
      e.preventDefault();
      if (!$('#editor').classList.contains('hidden') && state.ed.source) edPlayPause();
      else if (libAudio.src) {
        if (libAudio.paused) libAudio.play();
        else libAudio.pause();
      }
    } else if (e.key === 'i' || e.key === 'I') setInOutAt('in');
    else if (e.key === 'o' || e.key === 'O') setInOutAt('out');
    else if (e.key === 'l' || e.key === 'L') {
      if (state.activeId) toggleFavorite(state.activeId);
    } else if (e.key === 'n' || e.key === 'N') playNext(false);
    else if (e.key === 'p' || e.key === 'P') playPrev();
  });
}

/* ---------------- 启动 ---------------- */

async function boot() {
  bindEvents();
  bindAudio();
  bindLibAudio();
  window.daze?.player?.onExternalState?.((s) => {
    state.externalPlaying = Boolean(s?.playing);
    if (state.externalPlaying) yieldToExternal();
  });
  window.daze?.player?.getExternalState?.()
    .then((s) => {
      state.externalPlaying = Boolean(s?.playing);
    })
    .catch(() => {});
  initWaveEvents();
  setupTitlebar();
  // 托盘菜单发来的指令
  window.daze?.player?.onCommand?.((action) => {
    if (action === 'toggle') {
      if (!libAudio.src) {
        const first = visibleTracks()[0];
        if (first) playTrack(first);
        return;
      }
      if (libAudio.paused) libAudio.play().catch(() => {});
      else libAudio.pause();
    } else if (action === 'next') {
      playNext(false);
    } else if (action === 'prev') {
      playPrev();
    } else if (action === 'like') {
      if (state.activeId) toggleFavorite(state.activeId);
    }
  });
  if (window.hydrateIcons) window.hydrateIcons();
  enhanceSelects();
  setInterval(() => syncSelects(), 600);
  applyMode(false);
  applyTheme(localStorage.getItem('xj.theme') || 'auto', false);
  applyAccent(localStorage.getItem('xj.accent') || 'blue', false);
  applyBg(localStorage.getItem('xj.bg') || 'none', false);
  applyGlass(localStorage.getItem('xj.glass') ?? 60, false);
  // 听歌时长：每 5 秒把实际播放的秒数记到统计里
  if (WINDOW_MODE === 'library') {
    setInterval(() => {
      if (libAudio.src && !libAudio.paused) flushListenTick(false);
      else lastListenTick = 0;
    }, 5000);
  }
  // 桌面版以 config.json 为准（本地服务端口可能变化，localStorage 会按端口隔离）
  api('/api/config')
    .then(({ config }) => {
      state.config = { ...state.config, ...config };
      if (USE_CONFIG_PREFS) {
        const migrate = !config.prefsVersion;
        const prefs = migrate
          ? {
              theme: localStorage.getItem('xj.theme') || 'auto',
              themeColor: localStorage.getItem('xj.accent') || config.themeColor || 'blue',
              background: localStorage.getItem('xj.bg') || 'none',
              glass: Number(localStorage.getItem('xj.glass') ?? 60),
              volume: Number(localStorage.getItem('xj.volume') ?? 0.9),
              playMode: localStorage.getItem('xj.mode') || 'loop-all',
              rate: Number(localStorage.getItem('xj.rate') || 1),
            }
          : {
              theme: config.theme || 'auto',
              themeColor: config.themeColor || 'blue',
              background: config.background || 'none',
              glass: config.glass ?? 60,
              volume: config.volume ?? 0.9,
              playMode: config.playMode || 'loop-all',
              rate: Number(config.rate) || 1,
            };
        applyTheme(prefs.theme, false);
        applyAccent(prefs.themeColor, false);
        applyBg(prefs.background, false);
        applyGlass(prefs.glass, false);
        setVolume(prefs.volume, false);
        state.mode = prefs.playMode;
        applyMode(false);
        state.rate = prefs.rate;
        edAudio.playbackRate = state.rate;
        libAudio.playbackRate = state.rate;
        $('#rate').value = String(state.rate);
        localStorage.setItem('xj.theme', prefs.theme);
        localStorage.setItem('xj.accent', prefs.themeColor);
        localStorage.setItem('xj.bg', prefs.background);
        localStorage.setItem('xj.glass', String(prefs.glass));
        localStorage.setItem('xj.volume', String(prefs.volume));
        localStorage.setItem('xj.mode', prefs.playMode);
        localStorage.setItem('xj.rate', String(prefs.rate));
        if (migrate) {
          savePref({
            theme: prefs.theme,
            themeColor: prefs.themeColor,
            background: prefs.background,
            glass: prefs.glass,
            volume: prefs.volume,
            playMode: prefs.playMode,
            rate: prefs.rate,
          });
        }
      } else if (!localStorage.getItem('xj.accent') && config.themeColor) {
        applyAccent(config.themeColor, false);
      }
      if (config.taskbarLyrics) window.daze?.taskbar?.set?.(true);
      pushTaskbarLyric();
    })
    .catch(() => {});
  setVolume(state.volume, false);
  edAudio.playbackRate = state.rate;
  libAudio.playbackRate = state.rate;
  $('#rate').value = String(state.rate);
  if (WINDOW_MODE === 'editor') {
    $('#tb-hint').textContent = '新增歌曲';
    $('#add-modal').classList.remove('hidden');
    try {
      await loadLibrary();
    } catch (e) {
      console.error('editor loadLibrary failed', e);
      toast(e.message, true);
    }
    const trackId = PAGE_PARAMS.get('track');
    if (trackId) await loadTrackIntoEditor(trackId);
    else {
      setSourceMode('url');
      const urlInput = $('#url-input');
      if (urlInput) urlInput.value = '';
      setTimeout(() => $('#url-input')?.focus(), 120);
    }
  } else {
    showView('list');
    if (!document.documentElement.classList.contains('android')) renderSkeleton();
    try {
      await loadLibrary();
    } catch (e) {
      console.error('library loadLibrary failed', e);
      toast(e.message, true);
    }
    await restoreSession();
    notifyPlayerState();
    // 从编辑窗口切回来时顺手刷新一次，避免看到旧数据
    window.addEventListener('focus', () => {
      if (WINDOW_MODE === 'library') loadLibrary().catch(() => {});
    });
  }
  api('/api/health')
    .then((h) => {
      if (!h.ffmpeg?.ffmpeg) toast('没找到 ffmpeg，播放和选段能用，但波形与导出会失败', true);
    })
    .catch(() => {});
}

boot();
