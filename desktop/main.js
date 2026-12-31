'use strict';

/**
 * 桌面版入口（Electron 主进程）
 * - 把 lib/ 里的 HTTP 服务在这个进程里跑起来（127.0.0.1，随机可用端口）
 * - 开一个窗口加载它自己的界面
 * - 数据默认写在 exe 旁边的 data/（绿色版），不可写就退回 %APPDATA%
 */

const { app, BrowserWindow, shell, Menu, ipcMain, Tray, nativeImage, dialog, screen } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const net = require('node:net');
const { pathToFileURL } = require('node:url');
const { spawn } = require('node:child_process');
const { classifyMediaSessions } = require('./yield.js');

// 某些终端环境会带 ELECTRON_RUN_AS_NODE=1，那会让 Electron 退化成纯 Node，界面起不来。
// 检测到这种情况就清掉标记、重新拉起自己（XJ_RELAUNCHED 防死循环）。
if (process.env.ELECTRON_RUN_AS_NODE && !process.env.XJ_RELAUNCHED) {
  const { spawn } = require('node:child_process');
  const env = { ...process.env, XJ_RELAUNCHED: '1' };
  delete env.ELECTRON_RUN_AS_NODE;
  try {
    spawn(process.execPath, process.argv.slice(1), { env, detached: true, stdio: 'ignore' }).unref();
  } catch {
    /* 拉不起来就继续，下面会报错 */
  }
  process.exit(0);
}

const APP_DIR = __dirname; // resources/app
const EXE_DIR = path.dirname(process.execPath);
const SMOKE = process.argv.includes('--smoke');

let win = null;
let serverInfo = null;
let tray = null;
let userDirPath = '';
let quitting = false;
let trayHintShown = false;
let editorWin = null;
let taskbarWin = null;
let taskbarEnabled = false;
let taskbarData = { text: '', title: '', artist: '', playing: false, favorite: false, lyric: false, progress: 0 };
const TASKBAR_DEFAULT_WIDTH = 380;
const TASKBAR_MIN_WIDTH = 260;
const TASKBAR_MAX_WIDTH = 760;
let taskbarWidth = TASKBAR_DEFAULT_WIDTH;
const TASKBAR_DEFAULT_FONT_SCALE = 1.5;
const TASKBAR_MIN_FONT_SCALE = 0.8;
const TASKBAR_MAX_FONT_SCALE = 2;
let taskbarFontScale = TASKBAR_DEFAULT_FONT_SCALE;
const TASKBAR_DEFAULT_ICON_SCALE = 1.15;
const TASKBAR_MIN_ICON_SCALE = 0.7;
const TASKBAR_MAX_ICON_SCALE = 1.3;
let taskbarIconScale = TASKBAR_DEFAULT_ICON_SCALE;
const UPDATE_REPO = 'Floatingice233/DazePlayer';
function clampTaskbarWidth(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return TASKBAR_DEFAULT_WIDTH;
  return Math.max(TASKBAR_MIN_WIDTH, Math.min(TASKBAR_MAX_WIDTH, Math.round(n)));
}
function clampTaskbarFontScale(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return TASKBAR_DEFAULT_FONT_SCALE;
  return Math.max(TASKBAR_MIN_FONT_SCALE, Math.min(TASKBAR_MAX_FONT_SCALE, Math.round(n * 100) / 100));
}
function clampTaskbarIconScale(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return TASKBAR_DEFAULT_ICON_SCALE;
  return Math.max(TASKBAR_MIN_ICON_SCALE, Math.min(TASKBAR_MAX_ICON_SCALE, Math.round(n * 100) / 100));
}
let taskbarTheme = 'dark';
let taskbarThemeCheckedAt = 0;
let taskbarLayout = null;
let taskbarLayoutKey = '';
let taskbarLayoutPending = null;
let taskbarLayoutPendingKey = '';
let taskbarLayoutTimer = null;
let taskbarTopTimer = null;
let taskbarHwnd = '';
let taskbarTopFile = '';
let mediaWatch = null;
let mediaWatchTimer = null;
let externalMediaPlaying = false;
let externalMediaSm = false;
let externalMediaAudio = false;
let externalMediaRaw = false;
let externalMediaTimer = null;
let yieldEnabled = true;

/** 可写目录：优先 exe 旁边（绿色版），失败则退回用户数据目录 */
function pickUserDir() {
  const portable = path.join(EXE_DIR, 'data');
  try {
    fs.mkdirSync(portable, { recursive: true });
    const probe = path.join(portable, '.write-test');
    fs.writeFileSync(probe, 'ok');
    fs.rmSync(probe, { force: true });
    return EXE_DIR;
  } catch {
    const fallback = app.getPath('userData');
    fs.mkdirSync(fallback, { recursive: true });
    return fallback;
  }
}

function findFreePort(start = 8787) {
  return new Promise((resolve) => {
    let port = start;
    const attempt = () => {
      const tester = net.createServer();
      tester.once('error', () => {
        port += 1;
        if (port > start + 80) resolve(start);
        else attempt();
      });
      tester.once('listening', () => tester.close(() => resolve(port)));
      tester.listen(port, '127.0.0.1');
    };
    attempt();
  });
}

async function boot() {
  const userDir = pickUserDir();
  userDirPath = userDir;
  process.env.XJ_USER_DIR = userDir;

  const port = await findFreePort();
  process.env.XJ_PORT = String(port);

  const entry = pathToFileURL(path.join(APP_DIR, 'server.mjs')).href;
  const { startServer } = await import(entry);
  serverInfo = await startServer({ port, host: '127.0.0.1' });
  return { userDir, url: serverInfo.url };
}

function createWindow(url) {
  win = new BrowserWindow({
    width: 1320,
    height: 880,
    minWidth: 980,
    minHeight: 620,
    show: !SMOKE,
    frame: false,
    roundedCorners: true,
    backgroundColor: '#0d0e12',
    autoHideMenuBar: true,
    title: 'TingMuni',
    icon: iconPath(),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false,
      preload: path.join(APP_DIR, 'preload.js'),
      // 窗口隐藏到托盘后不要节流，否则计时器/进度回调会被降频
      backgroundThrottling: false,
    },
  });

  Menu.setApplicationMenu(null);
  win.loadURL(url);

  // 页面里的外链（比如 B站原视频）交给系统浏览器
  win.webContents.setWindowOpenHandler(({ url: target }) => {
    if (/^https?:/i.test(target)) shell.openExternal(target);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event, target) => {
    if (!target.startsWith(url)) {
      event.preventDefault();
      if (/^https?:/i.test(target)) shell.openExternal(target);
    }
  });

  // F12 开开发者工具，Ctrl+R 刷新（菜单被隐藏了，留个后门）
  win.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    if (input.key === 'F12') win.webContents.toggleDevTools();
    if (input.key === 'F5' || (input.control && input.key.toLowerCase() === 'r')) win.webContents.reload();
  });

  win.on('closed', () => {
    win = null;
  });
  // 点击任务栏时 Windows 可能把任务栏提到歌词窗之上，失焦时立刻重新置顶
  win.on('blur', reassertTaskbarTop);

  // 关闭窗口 = 缩到托盘继续放（可在设置里关掉）
  win.on('close', (ev) => {
    if (quitting) return;
    if (readSetting('closeToTray', true) === false) return;
    ev.preventDefault();
    win.hide();
    if (!trayHintShown && tray) {
      trayHintShown = true;
      try {
        tray.displayBalloon({
          title: 'TingMuni',
          content: '已缩到托盘，音乐继续播放。右键托盘图标可以退出。',
          iconType: 'info',
        });
      } catch {
        /* 某些系统不支持气泡提示 */
      }
    }
  });
  attachWindowState(win);
  return win;
}

/** 把最大化状态推给对应窗口（标题栏按钮要用） */
function attachWindowState(target) {
  const send = (state) => {
    if (target && !target.isDestroyed()) target.webContents.send('win:state', state);
  };
  target.on('maximize', () => send({ maximized: true }));
  target.on('unmaximize', () => send({ maximized: false }));
  target.on('enter-full-screen', () => send({ maximized: true, fullscreen: true }));
  target.on('leave-full-screen', () => send({ maximized: false, fullscreen: false }));
}

/** 编辑窗口：新增歌曲 / 修改已有歌曲都在这里做，主窗口只留曲库 */
function createEditorWindow(trackId = '') {
  if (!serverInfo) return;
  const base = serverInfo.url.replace(/\/$/, '');
  const target = `${base}/?win=editor${trackId ? `&track=${encodeURIComponent(trackId)}` : ''}`;

  if (editorWin && !editorWin.isDestroyed()) {
    editorWin.loadURL(target);
    if (editorWin.isMinimized()) editorWin.restore();
    editorWin.show();
    editorWin.focus();
    return;
  }

  editorWin = new BrowserWindow({
    width: 1000,
    height: 760,
    minWidth: 860,
    minHeight: 600,
    show: true,
    frame: false,
    roundedCorners: true,
    backgroundColor: '#0d0e12',
    autoHideMenuBar: true,
    title: 'TingMuni · 编辑',
    icon: iconPath(),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false,
      preload: path.join(APP_DIR, 'preload.js'),
      backgroundThrottling: false,
    },
  });
  attachWindowState(editorWin);
  editorWin.loadURL(target);
  editorWin.webContents.setWindowOpenHandler(({ url: t }) => {
    if (/^https?:/i.test(t)) shell.openExternal(t);
    return { action: 'deny' };
  });
  editorWin.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    if (input.key === 'F12') editorWin.webContents.toggleDevTools();
    if (input.key === 'F5' || (input.control && input.key.toLowerCase() === 'r')) editorWin.webContents.reload();
  });
  editorWin.on('closed', () => {
    editorWin = null;
  });
}

/* ---------------- 托盘 ---------------- */

function readSetting(key, fallback) {
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(userDirPath, 'config.json'), 'utf8'));
    return raw[key] === undefined ? fallback : raw[key];
  } catch {
    return fallback;
  }
}

/** 按主题色取图标文件；没有对应配色就退回默认蓝色 */
function iconPath(color) {
  const c = color || readSetting('themeColor', 'blue');
  const p = path.join(APP_DIR, 'icons', `icon-${c}.ico`);
  return fs.existsSync(p) ? p : path.join(APP_DIR, 'icon.ico');
}

/** 运行中切换主题色：主窗口、编辑窗口、托盘图标一起换 */
function updateIcons(color) {
  const p = iconPath(color);
  if (win && !win.isDestroyed()) win.setIcon(p);
  if (editorWin && !editorWin.isDestroyed()) editorWin.setIcon(p);
  if (tray) {
    let image = nativeImage.createFromPath(p);
    if (!image.isEmpty()) tray.setImage(image.resize({ width: 16, height: 16 }));
  }
}

function sendPlayerCmd(action) {
  if (win && !win.isDestroyed()) win.webContents.send('player:cmd', action);
}

function showMainWindow() {
  if (!win || win.isDestroyed()) {
    if (serverInfo) createWindow(serverInfo.url);
    return;
  }
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

function updateTrayMenu(state = {}) {
  if (!tray) return;
  const playing = Boolean(state.playing);
  const label = state.title ? `${state.title}${state.artist ? ` - ${state.artist}` : ''}` : 'TingMuni';
  tray.setToolTip(label);
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: '显示主界面', click: () => showMainWindow() },
      { type: 'separator' },
      { label: playing ? '暂停' : '播放', click: () => sendPlayerCmd('toggle') },
      { label: '上一首', click: () => sendPlayerCmd('prev') },
      { label: '下一首', click: () => sendPlayerCmd('next') },
      { type: 'separator' },
      {
        label: '退出TingMuni',
        click: () => {
          quitting = true;
          app.quit();
        },
      },
    ]),
  );
}

/* ---------------- 任务栏歌词 ---------------- */

/** 读取 Windows 任务栏的明暗设置（0 深色 / 1 浅色） */
function detectTaskbarTheme() {
  try {
    const { execFileSync } = require('node:child_process');
    const out = execFileSync(
      'reg',
      ['query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize', '/v', 'SystemUsesLightTheme'],
      { encoding: 'utf8', windowsHide: true, timeout: 1500 },
    );
    const m = /SystemUsesLightTheme\s+REG_DWORD\s+0x([0-9a-f]+)/i.exec(out);
    if (m) return parseInt(m[1], 16) === 1 ? 'light' : 'dark';
  } catch {
    /* 读不到就按深色任务栏处理 */
  }
  return 'dark';
}

function sendTaskbarData() {
  if (!taskbarWin || taskbarWin.isDestroyed()) return;
  try {
    taskbarWin.webContents.send('taskbar:lyric', {
      ...taskbarData,
      theme: taskbarTheme,
      fontScale: taskbarFontScale,
      iconScale: taskbarIconScale,
    });
  } catch {}
}

function refreshTaskbarTheme(force = false) {
  const now = Date.now();
  if (!force && now - taskbarThemeCheckedAt < 15000) return;
  taskbarThemeCheckedAt = now;
  const next = detectTaskbarTheme();
  if (next === taskbarTheme && !force) return;
  taskbarTheme = next;
  sendTaskbarData();
}

function parseTaskbarLayout(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const parts = raw.split(';');
  const barPart = parts[0] || '';
  const b = barPart.split(',').map(Number);
  if (b.length < 4 || b.some((n) => !Number.isFinite(n))) return null;
  const items = [];
  for (const part of parts.slice(1)) {
    if (!part) continue;
    const [cls, rect] = part.split('|');
    const r = (rect || '').split(',').map(Number);
    if (r.length === 4 && r.every((n) => Number.isFinite(n))) items.push({ cls, l: r[0], t: r[1], r: r[2], b: r[3] });
  }
  return {
    bounds: { x: b[0], y: b[1], width: b[2] - b[0], height: b[3] - b[1] },
    items,
  };
}

function handleTaskbarLayout(raw) {
  const next = parseTaskbarLayout(raw);
  const key = next ? JSON.stringify(next) : '';
  if (next && taskbarLayoutKey) {
    const hasTray = next.items.some((i) => i.cls === 'TrayNotifyWnd');
    const hasTasks = next.items.some((i) => /ReBarWindow32|MSTaskSwWClass/.test(i.cls));
    if (!hasTray || !hasTasks) return;
  }
  if (key === taskbarLayoutKey) {
    // 回到当前布局：取消尚未生效的临时变化（例如打开开始菜单时任务栏按钮暂时隐藏）
    taskbarLayoutPendingKey = '';
    taskbarLayoutPending = null;
    clearTimeout(taskbarLayoutTimer);
    taskbarLayoutTimer = null;
    return;
  }
  if (key === taskbarLayoutPendingKey) return;
  taskbarLayoutPendingKey = key;
  taskbarLayoutPending = next;
  clearTimeout(taskbarLayoutTimer);
  taskbarLayoutTimer = setTimeout(() => {
    taskbarLayoutTimer = null;
    if (!taskbarLayoutPendingKey) return;
    taskbarLayoutKey = taskbarLayoutPendingKey;
    taskbarLayout = taskbarLayoutPending;
    taskbarLayoutPendingKey = '';
    taskbarLayoutPending = null;
    if (taskbarWin && !taskbarWin.isDestroyed()) repositionTaskbarWindow();
  }, 400);
}

/** 根据任务栏上应用按钮/系统托盘的实际位置，找一块空闲区域放歌词 */
function taskbarBounds() {
  const d = screen.getPrimaryDisplay();
  const { bounds, workArea } = d;
  const bottomH = bounds.y + bounds.height - (workArea.y + workArea.height);
  const topH = workArea.y - bounds.y;
  let bar = null;
  if (bottomH > 0) {
    bar = { x: bounds.x, y: workArea.y + workArea.height, width: bounds.width, height: bottomH };
  } else if (topH > 0) {
    bar = { x: bounds.x, y: bounds.y, width: bounds.width, height: topH };
  } else {
    // 任务栏自动隐藏或在左右两侧时，不悬浮一个假的任务栏条
    return null;
  }
  if (taskbarLayout?.bounds) {
    const lb = taskbarLayout.bounds;
    if (lb.width > 20 && lb.height > 20 && Math.abs(lb.y - bar.y) < 4 && Math.abs(lb.height - bar.height) < 4) {
      bar = lb;
    }
  }
  let gap = null;
  if (taskbarLayout?.items?.length) {
    const intervals = [];
    for (const it of taskbarLayout.items) {
      const w = it.r - it.l;
      if (w < 24 || w > bar.width * 0.8) continue;
      const l = Math.max(bar.x, it.l);
      const r = Math.min(bar.x + bar.width, it.r);
      if (r - l > 24) intervals.push([l, r]);
    }
    intervals.sort((a, b) => a[0] - b[0]);
    const merged = [];
    for (const iv of intervals) {
      const last = merged[merged.length - 1];
      if (last && iv[0] <= last[1] + 2) last[1] = Math.max(last[1], iv[1]);
      else merged.push([...iv]);
    }
    const gaps = [];
    let cursor = bar.x;
    for (const [l, r] of merged) {
      if (l - cursor > 80) gaps.push({ left: cursor, right: l, width: l - cursor });
      cursor = Math.max(cursor, r);
    }
    const end = bar.x + bar.width;
    if (end - cursor > 80) gaps.push({ left: cursor, right: end, width: end - cursor });
    gaps.sort((a, b) => b.width - a.width);
    if (gaps.length) {
      const g = gaps[0];
      const marginLeft = Math.min(28, Math.max(12, Math.round(g.width * 0.035)));
      const marginRight = Math.min(16, Math.max(8, Math.round(g.width * 0.018)));
      gap = { x: g.left + marginLeft, width: Math.max(80, g.width - marginLeft - marginRight) };
    }
  }
  if (!gap) {
    // 读不到任务栏布局时，退回右侧留出系统托盘的默认位置
    const w = Math.min(620, Math.max(340, Math.round(workArea.width * 0.38)));
    gap = { x: bar.x + bar.width - w - 230, width: w };
  }
  // 歌词区域限宽并贴右，给任务栏其他内容留出空间
  const width = Math.min(gap.width, taskbarWidth);
  return { x: gap.x + gap.width - width, y: bar.y, width, height: bar.height };
}

function windowHandleString(w) {
  try {
    const buf = w.getNativeWindowHandle();
    if (!buf || !buf.length) return '';
    if (buf.length >= 8) return buf.readBigInt64LE(0).toString();
    return String(buf.readUInt32LE(0));
  } catch {
    return '';
  }
}

function writeTaskbarTopState(show) {
  if (!taskbarTopFile) return;
  try {
    fs.writeFileSync(taskbarTopFile, JSON.stringify({ show: Boolean(show), hwnd: taskbarHwnd }), 'utf8');
  } catch {}
}

function reassertTaskbarTop() {
  if (!taskbarWin || taskbarWin.isDestroyed()) return;
  const shouldShow = taskbarEnabled && Boolean(taskbarData.text) && Boolean(taskbarBounds());
  if (!shouldShow) {
    if (taskbarWin.isVisible()) taskbarWin.hide();
    return;
  }
  if (!taskbarWin.isVisible()) {
    try {
      taskbarWin.showInactive();
    } catch {}
    return;
  }
  try {
    taskbarWin.setAlwaysOnTop(true, 'screen-saver');
    taskbarWin.moveTop();
  } catch {}
}

function updateTaskbarVisibility() {
  if (!taskbarWin || taskbarWin.isDestroyed()) return;
  const b = taskbarBounds();
  const show = taskbarEnabled && Boolean(taskbarData.text) && Boolean(b);
  if (show) {
    const cur = taskbarWin.getBounds();
    if (cur.x !== b.x || cur.y !== b.y || cur.width !== b.width || cur.height !== b.height) taskbarWin.setBounds(b);
    if (!taskbarWin.isVisible()) taskbarWin.showInactive();
    writeTaskbarTopState(true);
    setTimeout(reassertTaskbarTop, 30);
  } else {
    writeTaskbarTopState(false);
    taskbarWin.hide();
  }
}

function repositionTaskbarWindow() {
  if (!taskbarWin || taskbarWin.isDestroyed()) return;
  refreshTaskbarTheme(true);
  updateTaskbarVisibility();
}

function createTaskbarWindow() {
  if (taskbarWin && !taskbarWin.isDestroyed()) return taskbarWin;
  if (!serverInfo) return null;
  const b = taskbarBounds() || { x: 0, y: 0, width: 1, height: 1 };
  taskbarWin = new BrowserWindow({
    x: b.x,
    y: b.y,
    width: b.width,
    height: b.height,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    resizable: false,
    movable: false,
    focusable: false,
    skipTaskbar: true,
    hasShadow: false,
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      preload: path.join(APP_DIR, 'preload.js'),
      backgroundThrottling: false,
    },
  });
  taskbarWin.setAlwaysOnTop(true, 'screen-saver');
  taskbarWin.setSkipTaskbar(true);
  // 需要接收鼠标悬停与按钮点击；窗口只覆盖任务栏的空闲区域
  taskbarWin.setIgnoreMouseEvents(false);
  taskbarHwnd = windowHandleString(taskbarWin);
  taskbarWin.on('show', reassertTaskbarTop);
  taskbarWin.loadURL(`${serverInfo.url}taskbar.html`);
  taskbarWin.webContents.once('did-finish-load', () => {
    refreshTaskbarTheme(true);
    sendTaskbarData();
    updateTaskbarVisibility();
  });
  taskbarWin.on('closed', () => {
    clearInterval(taskbarTopTimer);
    taskbarTopTimer = null;
    taskbarHwnd = '';
    writeTaskbarTopState(false);
    taskbarWin = null;
  });
  clearInterval(taskbarTopTimer);
  taskbarTopTimer = setInterval(reassertTaskbarTop, 400);
  try {
    screen.on('display-metrics-changed', repositionTaskbarWindow);
    screen.on('display-added', repositionTaskbarWindow);
    screen.on('display-removed', repositionTaskbarWindow);
  } catch {
    /* 忽略 */
  }
  return taskbarWin;
}

/* ---------------- 其他播放器让路（Windows 媒体会话 SMTC） ---------------- */

function broadcastToWindows(channel, payload) {
  for (const w of [win, editorWin]) {
    if (w && !w.isDestroyed()) {
      try {
        w.webContents.send(channel, payload);
      } catch {}
    }
  }
}

function resetExternalMedia() {
  clearTimeout(externalMediaTimer);
  externalMediaTimer = null;
  externalMediaRaw = false;
  externalMediaSm = false;
  externalMediaAudio = false;
  if (externalMediaPlaying) {
    externalMediaPlaying = false;
    broadcastToWindows('player:external', { playing: false });
  }
}

function handleMediaSessions(sessions, audioRaw) {
  if (!yieldEnabled) {
    resetExternalMedia();
    return;
  }
  const info = classifyMediaSessions(sessions, audioRaw);
  const externalSm = Boolean(info.externalSm);
  const externalAudio = Boolean(info.externalAudio);
  if (externalSm === externalMediaSm && externalAudio === externalMediaAudio) return;
  externalMediaSm = externalSm;
  externalMediaAudio = externalAudio;
  const external = externalSm || externalAudio;
  if (external === externalMediaRaw) return;
  externalMediaRaw = external;
  clearTimeout(externalMediaTimer);
  externalMediaTimer = null;
  if (external) {
    // 持续播放 1.5 秒才算真正的播放器，忽略提示音等短音频
    const detail = { smtc: info.smtcApps, audio: info.audioApps };
    externalMediaTimer = setTimeout(() => {
      externalMediaTimer = null;
      if (!externalMediaRaw || externalMediaPlaying) return;
      externalMediaPlaying = true;
      try {
        fs.mkdirSync(path.join(userDirPath, 'data'), { recursive: true });
        fs.appendFileSync(
          path.join(userDirPath, 'data', 'yield.log'),
          `${JSON.stringify({ at: new Date().toISOString(), ...detail, externalSm, externalAudio })}\n`,
        );
      } catch {}
      broadcastToWindows('player:external', { playing: true });
    }, 1500);
  } else if (externalMediaPlaying) {
    externalMediaPlaying = false;
    broadcastToWindows('player:external', { playing: false });
  }
}

function startMediaWatch() {
  if (mediaWatch && !mediaWatch.killed) return;
  const script = path.join(APP_DIR, 'media-watch.ps1');
  if (!fs.existsSync(script)) return;
  if (!taskbarTopFile) taskbarTopFile = path.join(app.getPath('temp'), 'tingmuni-taskbar-top.json');
  writeTaskbarTopState(false);
  const ps = process.env.SystemRoot
    ? path.join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
    : 'powershell.exe';
  try {
    mediaWatch = spawn(
      ps,
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', script, '-TopFile', taskbarTopFile],
      { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] },
    );
  } catch {
    mediaWatch = null;
    return;
  }
  let buf = '';
  mediaWatch.stdout.setEncoding('utf8');
  mediaWatch.stdout.on('data', (chunk) => {
    buf += chunk;
    let idx;
    while ((idx = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, idx).trim();
      buf = buf.slice(idx + 1);
      if (!line) continue;
      try {
        const data = JSON.parse(line);
        const sessions = Array.isArray(data?.sessions) ? data.sessions : data?.sessions ? [data.sessions] : [];
        handleMediaSessions(sessions, data?.audio);
        if (data && data.taskbar !== undefined) handleTaskbarLayout(data.taskbar);
      } catch {}
    }
  });
  mediaWatch.on('error', () => {
    mediaWatch = null;
  });
  mediaWatch.on('exit', () => {
    mediaWatch = null;
    if (!quitting) {
      clearTimeout(mediaWatchTimer);
      mediaWatchTimer = setTimeout(startMediaWatch, 4000);
    }
  });
}

function stopMediaWatch() {
  clearTimeout(mediaWatchTimer);
  mediaWatchTimer = null;
  if (mediaWatch && !mediaWatch.killed) {
    try {
      mediaWatch.kill();
    } catch {}
  }
  mediaWatch = null;
}

function setupTray() {
  if (tray) return;
  let image = nativeImage.createFromPath(iconPath());
  if (!image.isEmpty()) image = image.resize({ width: 16, height: 16 });
  tray = new Tray(image);
  updateTrayMenu({ playing: false });
  tray.on('click', () => showMainWindow());
  tray.on('double-click', () => showMainWindow());
}

async function smokeCheck() {
  const report = (obj, code) => {
    console.log(`SMOKE ${JSON.stringify(obj)}`);
    // GUI 子系统程序的控制台输出在部分终端里看不到，落一份文件最稳
    try {
      fs.writeFileSync(path.join(EXE_DIR, 'smoke-result.json'), JSON.stringify({ ...obj, at: new Date().toISOString() }, null, 2), 'utf8');
    } catch {
      /* 忽略 */
    }
    app.exit(code);
  };
  const timer = setTimeout(() => report({ ok: false, error: 'timeout' }, 2), 25000);

  win.webContents.once('did-finish-load', async () => {
    try {
      await new Promise((r) => setTimeout(r, 1500));
      const probe = await win.webContents.executeJavaScript(`({
        tracks: document.querySelectorAll('#track-table .tr').length,
        hasWave: !!document.querySelector('#wave'),
        title: document.title,
        api: typeof state !== 'undefined',
        tableRows: document.querySelectorAll('#track-table .tr').length,
        bridge: typeof window.daze === 'object',
        titlebar: !!document.querySelector('#titlebar'),
        controlsVisible: !document.querySelector('#tb-controls').classList.contains('hidden'),
        noEditorInLibrary: !document.querySelector('#editor-window').offsetParent,
        hasNewSongBtn: document.querySelector('#btn-new').textContent.includes('新增歌曲'),
        hasGear: !!document.querySelector('#tb-settings'),
        backdropApi: typeof window.daze.backdrop?.pick === 'function',
      })`);
      // 编辑窗口是否作为独立窗口打开
      let editorCheck = { created: false };
      try {
        await win.webContents.executeJavaScript(`window.daze.editor.open('')`);
        await new Promise((r) => setTimeout(r, 1800));
        const extra = BrowserWindow.getAllWindows().filter((w) => w !== win && !w.isDestroyed());
        editorCheck = { created: extra.length > 0 };
        if (extra[0]) {
          editorCheck.urlOk = extra[0].webContents.getURL().includes('win=editor');
          editorCheck.mode = await extra[0].webContents.executeJavaScript(`document.body.className`);
          editorCheck.hasSourceBar = await extra[0].webContents.executeJavaScript(
            `!!document.querySelector('#editor-window .source-bar')`,
          );
          extra[0].close();
        }
      } catch (e) {
        editorCheck = { error: e.message };
      }
      // 任务栏歌词小窗：开 → 推一条歌词 → 关闭
      let taskbarCheck = { created: false };
      try {
        await win.webContents.executeJavaScript(
          `window.daze.taskbar.set(true).then(() => { window.daze.taskbar.update({ text: '任务栏歌词自检：这是一句很长很长的歌词，用来验证超出长度限制后能够自动滚动显示完整内容', title: '自检', playing: true }); return true; })`,
        );
        await new Promise((r) => setTimeout(r, 1000));
        const tbWins = BrowserWindow.getAllWindows().filter(
          (w) => !w.isDestroyed() && w.webContents.getURL().includes('taskbar.html'),
        );
        taskbarCheck.created = tbWins.length > 0;
        if (tbWins[0]) {
          taskbarCheck.visible = tbWins[0].isVisible();
          taskbarCheck.ui = await tbWins[0].webContents.executeJavaScript(`(() => ({
            icon: (document.getElementById('app-icon')?.naturalWidth || 0) > 0,
            controls: !!document.getElementById('btn-prev') && !!document.getElementById('btn-play') && !!document.getElementById('btn-next') && !!document.getElementById('btn-like'),
            command: typeof window.daze?.taskbar?.command === 'function',
            widthApi: typeof window.daze?.taskbar?.setWidth === 'function',
            fontApi: typeof window.daze?.taskbar?.setFontScale === 'function',
            iconApi: typeof window.daze?.taskbar?.setIconScale === 'function',
            scrolling: document.getElementById('wrap')?.classList.contains('scrolling') || false,
          }))()`);
        }
        await win.webContents.executeJavaScript(`window.daze.taskbar.set(false)`);
        await new Promise((r) => setTimeout(r, 300));
      } catch (e) {
        taskbarCheck.error = e.message;
      }
      // 对话框自检：打开 → 检查已挂载 → 点确认关闭
      const dialogCheck = await win.webContents.executeJavaScript(`(async () => {
        const p = openDialog({ title: '自检', message: '这是一次界面自检', confirmText: '好的' });
        await new Promise(r => setTimeout(r, 150));
        const shown = !!document.querySelector('#dialog-host:not(.hidden) .dialog');
        document.querySelector('#dialog-host .dialog-foot button:last-child').click();
        const value = await p;
        const closed = document.querySelector('#dialog-host').classList.contains('hidden');
        return { shown, value, closed };
      })()`);
      // 自绘标题栏的窗口按钮是否真的接上了 IPC
      let winCtrl = null;
      try {
        const maxed = await win.webContents.executeJavaScript(
          `window.daze.window.toggleMax().then(r => r && r.maximized)`,
        );
        winCtrl = { maximizedViaApi: Boolean(maxed), isMaximized: win.isMaximized() };
        await win.webContents.executeJavaScript(`window.daze.window.toggleMax()`);
      } catch (e) {
        winCtrl = { error: e.message };
      }
      // 托盘 & 关闭即隐藏
      const trayCheck = {
        created: Boolean(tray),
        ipcReady: ipcMain.listenerCount('player:state') > 0,
      };
      try {
        win.close();
        await new Promise((r) => setTimeout(r, 400));
        trayCheck.hiddenAfterClose = !win.isDestroyed() && !win.isVisible();
        win.show();
      } catch (e) {
        trayCheck.error = e.message;
      }
      // 后台播放：隐藏窗口后音频时间是否还在推进
      try {
        const before = await win.webContents.executeJavaScript(`(async () => {
          if (!state.tracks.length) return null;
          playTrack(state.tracks[0]);
          await new Promise(r => setTimeout(r, 900));
          return libAudio.currentTime;
        })()`);
        if (before !== null) {
          win.hide();
          await new Promise((r) => setTimeout(r, 2200));
          const after = await win.webContents.executeJavaScript(`({ t: libAudio.currentTime, paused: libAudio.paused })`);
          win.show();
          trayCheck.backgroundPlayback = { advanced: after.t > before + 0.5, paused: after.paused, before, after: after.t };
        }
      } catch (e) {
        trayCheck.backgroundPlayback = { error: e.message };
      }
      clearTimeout(timer);
      const res = await fetch(`${serverInfo.url}api/health`).then((r) => r.json());
      // 顺手截一张窗口图，方便确认「窗口里真的画出界面了」
      try {
        const shot = await win.webContents.capturePage();
        fs.writeFileSync(path.join(EXE_DIR, 'window.png'), shot.toPNG());
      } catch {
        /* 截图失败不算冒烟失败 */
      }
      report({ ok: true, ...probe, editorCheck, taskbarCheck, dialogCheck, winCtrl, trayCheck, ffmpeg: res.ffmpeg && res.ffmpeg.ffmpeg, url: serverInfo.url }, 0);
    } catch (e) {
      clearTimeout(timer);
      report({ ok: false, error: e.message }, 1);
    }
  });

  win.webContents.once('did-fail-load', (_e, code, desc) => {
    clearTimeout(timer);
    report({ ok: false, error: `did-fail-load ${code} ${desc}` }, 1);
  });
}

/** 只注册窗口控制相关的 IPC */
function compareVersions(a, b) {
  const pa = String(a || '').replace(/^v/i, '').split('.').map((x) => parseInt(x, 10) || 0);
  const pb = String(b || '').replace(/^v/i, '').split('.').map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < 3; i += 1) {
    const diff = (pa[i] || 0) - (pb[i] || 0);
    if (diff) return diff > 0 ? 1 : -1;
  }
  return 0;
}

async function checkForUpdate() {
  const current = app.getVersion();
  const res = await fetch(`https://api.github.com/repos/${UPDATE_REPO}/releases/latest`, {
    headers: { 'user-agent': `TingMuni/${current}`, accept: 'application/vnd.github+json' },
    signal: AbortSignal.timeout(15000),
  });
  if (res.status === 404) {
    return { ok: true, current, latest: current, hasUpdate: false, releaseUrl: `https://github.com/${UPDATE_REPO}/releases` };
  }
  if (!res.ok) throw new Error(`GitHub API HTTP ${res.status}`);
  const data = await res.json();
  const latest = String(data.tag_name || data.name || '').replace(/^v/i, '');
  if (!latest) throw new Error('最新版本信息不完整');
  const assets = Array.isArray(data.assets) ? data.assets : [];
  const installer =
    assets.find((a) => /^TingMuni-Setup-.*\.exe$/i.test(a.name || '')) || assets.find((a) => /\.exe$/i.test(a.name || ''));
  const checksum = assets.find((a) => /\.sha256$/i.test(a.name || ''));
  return {
    ok: true,
    current,
    latest,
    hasUpdate: compareVersions(latest, current) > 0,
    releaseUrl: data.html_url || '',
    notes: String(data.body || ''),
    publishedAt: data.published_at || '',
    assetUrl: installer?.browser_download_url || '',
    assetName: installer?.name || '',
    checksumUrl: checksum?.browser_download_url || '',
  };
}

async function downloadAndRunUpdate(info) {
  if (!info || !info.assetUrl) throw new Error('没有可下载的安装包');
  let assetUrl;
  try {
    assetUrl = new URL(info.assetUrl);
  } catch {
    throw new Error('下载地址无效');
  }
  if (assetUrl.protocol !== 'https:' || !['github.com', 'objects.githubusercontent.com', 'github-releases.githubusercontent.com'].includes(assetUrl.hostname)) {
    throw new Error('下载地址不是 GitHub Releases');
  }
  const name = path.basename(String(info.assetName || 'TingMuni-Setup.exe')).replace(/[^\w.\-]/g, '_');
  const dir = path.join(userDirPath, 'downloads', 'updates');
  fs.mkdirSync(dir, { recursive: true });
  const dest = path.join(dir, name);
  const res = await fetch(assetUrl, {
    headers: { 'user-agent': `TingMuni/${app.getVersion()}` },
    signal: AbortSignal.timeout(180000),
  });
  if (!res.ok) throw new Error(`下载失败 HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (info.checksumUrl) {
    const cr = await fetch(info.checksumUrl, {
      headers: { 'user-agent': `TingMuni/${app.getVersion()}` },
      signal: AbortSignal.timeout(20000),
    });
    if (!cr.ok) throw new Error(`校验文件下载失败 HTTP ${cr.status}`);
    const text = await cr.text();
    const expected = (text.trim().split(/\s+/)[0] || '').toLowerCase();
    const actual = crypto.createHash('sha256').update(buf).digest('hex');
    if (!/^[0-9a-f]{64}$/.test(expected) || expected !== actual) throw new Error('安装包校验失败，请重试');
  }
  fs.writeFileSync(dest, buf);
  const child = spawn(dest, ['/SILENT', '/SUPPRESSMSGBOXES', '/NORESTART', '/FORCECLOSEAPPLICATIONS'], {
    detached: true,
    stdio: 'ignore',
    windowsHide: false,
  });
  child.unref();
  setTimeout(() => app.quit(), 800);
  return { ok: true, path: dest, name };
}

function setupIpc() {
  // 所有窗口控制都按「发起请求的那个窗口」来，否则编辑窗口的按钮会操作主窗口
  const winOf = (evt) => BrowserWindow.fromWebContents(evt.sender);

  ipcMain.handle('win:minimize', (evt) => {
    winOf(evt)?.minimize();
    return { ok: true };
  });
  ipcMain.handle('win:toggle-max', (evt) => {
    const w = winOf(evt);
    if (!w) return { ok: false };
    if (w.isMaximized()) w.unmaximize();
    else w.maximize();
    return { ok: true, maximized: w.isMaximized() };
  });
  ipcMain.handle('win:close', (evt) => {
    winOf(evt)?.close();
    return { ok: true };
  });
  ipcMain.handle('win:is-max', (evt) => {
    const w = winOf(evt);
    return { ok: true, maximized: Boolean(w && w.isMaximized()) };
  });

  // 主窗口点「新增歌曲 / 修改」→ 开编辑窗口
  ipcMain.handle('editor:open', (_evt, trackId) => {
    createEditorWindow(String(trackId || ''));
    return { ok: true };
  });

  // 渲染进程把「当前在放什么」推过来，用来更新托盘提示与菜单
  ipcMain.on('player:state', (_evt, state) => {
    updateTrayMenu(state || {});
    if (state?.playing && externalMediaPlaying) {
      const w = BrowserWindow.fromWebContents(_evt.sender);
      if (w && !w.isDestroyed()) w.webContents.send('player:external', { playing: true });
    }
  });
  ipcMain.handle('player:external-state', () => ({ playing: externalMediaPlaying }));
  ipcMain.handle('yield:set-enabled', (_evt, enabled) => {
    yieldEnabled = Boolean(enabled);
    if (!yieldEnabled) resetExternalMedia();
    return { ok: true, enabled: yieldEnabled };
  });
  ipcMain.handle('update:check', async () => {
    try {
      return await checkForUpdate();
    } catch (e) {
      return { ok: false, error: e.message };
    }
  });
  ipcMain.handle('update:install', async (_evt, info) => {
    try {
      return await downloadAndRunUpdate(info);
    } catch (e) {
      return { ok: false, error: e.message };
    }
  });

  // 选本地文件：直接用系统文件框拿绝对路径，不复制副本
  ipcMain.handle('dialog:pick-file', async () => {
    const res = await dialog.showOpenDialog(win, {
      title: '选择音频或视频文件',
      properties: ['openFile'],
      filters: [
        {
          name: '音视频文件',
          extensions: ['mp3', 'm4a', 'aac', 'flac', 'wav', 'ogg', 'opus', 'wma', 'mp4', 'mkv', 'webm', 'mov', 'avi', 'flv', 'ts', 'm4s'],
        },
        { name: '所有文件', extensions: ['*'] },
      ],
    });
    if (res.canceled || !res.filePaths.length) return { ok: false, canceled: true };
    return { ok: true, path: res.filePaths[0] };
  });

  // 选一张图当界面背景：返回 data URL，由渲染进程裁剪、命名后再保存为主题
  ipcMain.handle('backdrop:pick', async () => {
    const res = await dialog.showOpenDialog(win, {
      title: '选择背景图片',
      properties: ['openFile'],
      filters: [{ name: '图片', extensions: ['jpg', 'jpeg', 'png', 'webp'] }],
    });
    if (res.canceled || !res.filePaths.length) return { ok: false, canceled: true };
    const file = res.filePaths[0];
    try {
      const buf = fs.readFileSync(file);
      if (buf.length > 24 * 1024 * 1024) return { ok: false, error: '图片太大（上限 24MB）' };
      const ext = path.extname(file).slice(1).toLowerCase();
      const mime = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' }[ext] || 'image/jpeg';
      return {
        ok: true,
        dataUrl: `data:${mime};base64,${buf.toString('base64')}`,
        name: path.basename(file),
      };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  });

  // 设置里「打开配置文件」：用系统默认编辑器打开 config.json
  ipcMain.handle('config:open', async () => {
    const file = path.join(userDirPath, 'config.json');
    const err = await shell.openPath(file);
    return { ok: !err, error: err || '' };
  });

  // 切换主题色时同步换掉窗口与托盘图标
  ipcMain.handle('theme:set', (_evt, color) => {
    updateIcons(String(color || 'blue'));
    return { ok: true };
  });

  // 任务栏歌词：开关 + 实时文本
  ipcMain.handle('taskbar:set', (_evt, enabled) => {
    taskbarEnabled = Boolean(enabled);
    if (taskbarEnabled) {
      createTaskbarWindow();
      refreshTaskbarTheme(true);
    }
    updateTaskbarVisibility();
    return { ok: true, enabled: taskbarEnabled };
  });
  ipcMain.handle('taskbar:set-width', (_evt, width) => {
    taskbarWidth = clampTaskbarWidth(width);
    repositionTaskbarWindow();
    return { ok: true, width: taskbarWidth };
  });
  ipcMain.handle('taskbar:set-font-scale', (_evt, scale) => {
    taskbarFontScale = clampTaskbarFontScale(scale);
    sendTaskbarData();
    return { ok: true, scale: taskbarFontScale };
  });
  ipcMain.handle('taskbar:set-icon-scale', (_evt, scale) => {
    taskbarIconScale = clampTaskbarIconScale(scale);
    sendTaskbarData();
    return { ok: true, scale: taskbarIconScale };
  });
  ipcMain.on('taskbar:update', (_evt, data) => {
    taskbarData = {
      text: String(data?.text || ''),
      title: String(data?.title || ''),
      artist: String(data?.artist || ''),
      playing: Boolean(data?.playing),
      favorite: Boolean(data?.favorite),
      lyric: Boolean(data?.lyric),
      progress: Math.max(0, Math.min(1, Number(data?.progress) || 0)),
    };
    refreshTaskbarTheme();
    sendTaskbarData();
    updateTaskbarVisibility();
  });
  ipcMain.on('taskbar:command', (_evt, action) => {
    if (['prev', 'next', 'toggle', 'like'].includes(action)) sendPlayerCmd(action);
  });

}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    // 已经缩到托盘时，再次双击 exe 就把窗口叫回来
    showMainWindow();
  });

  app.whenReady().then(async () => {
    app.setAppUserModelId('com.tingmuni.player');
    try {
      const { url } = await boot();
      setupIpc();
      createWindow(url);
      setupTray();
      yieldEnabled = readSetting('yieldToOtherPlayers', true) !== false;
      startMediaWatch();
      taskbarWidth = clampTaskbarWidth(readSetting('taskbarLyricWidth', TASKBAR_DEFAULT_WIDTH));
      taskbarFontScale = clampTaskbarFontScale(readSetting('taskbarLyricFontScale', TASKBAR_DEFAULT_FONT_SCALE));
      taskbarIconScale = clampTaskbarIconScale(readSetting('taskbarLyricIconScale', TASKBAR_DEFAULT_ICON_SCALE));
      if (readSetting('taskbarLyrics', false)) {
        taskbarEnabled = true;
        createTaskbarWindow();
      }
      if (SMOKE) await smokeCheck();
    } catch (err) {
      console.error('启动失败：', err);
      if (SMOKE) {
        console.log(`SMOKE ${JSON.stringify({ ok: false, error: String(err && err.message) })}`);
        app.exit(1);
      } else {
        const { dialog } = require('electron');
        dialog.showErrorBox('TingMuni 启动失败', String((err && err.stack) || err));
        app.quit();
      }
    }
  });

  app.on('window-all-closed', () => {
    app.quit();
  });

  app.on('before-quit', () => {
    quitting = true;
    clearTimeout(externalMediaTimer);
    externalMediaTimer = null;
    writeTaskbarTopState(false);
    stopMediaWatch();
    try {
      if (taskbarTopFile) fs.rmSync(taskbarTopFile, { force: true });
    } catch {}
  });

  app.on('activate', () => {
    showMainWindow();
  });
}
