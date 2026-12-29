'use strict';

/**
 * 桌面版入口（Electron 主进程）
 * - 把 lib/ 里的 HTTP 服务在这个进程里跑起来（127.0.0.1，随机可用端口）
 * - 开一个窗口加载它自己的界面
 * - 数据默认写在 exe 旁边的 data/（绿色版），不可写就退回 %APPDATA%
 */

const { app, BrowserWindow, shell, Menu, ipcMain } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const net = require('node:net');
const { pathToFileURL } = require('node:url');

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
    title: '听懵你',
    icon: path.join(APP_DIR, 'icon.ico'),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false,
      preload: path.join(APP_DIR, 'preload.js'),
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
  win.on('maximize', () => win.webContents.send('win:state', { maximized: true }));
  win.on('unmaximize', () => win.webContents.send('win:state', { maximized: false }));
  win.on('enter-full-screen', () => win.webContents.send('win:state', { maximized: true, fullscreen: true }));
  win.on('leave-full-screen', () => win.webContents.send('win:state', { maximized: false, fullscreen: false }));
  return win;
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
      })`);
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
      clearTimeout(timer);
      const res = await fetch(`${serverInfo.url}api/health`).then((r) => r.json());
      // 顺手截一张窗口图，方便确认「窗口里真的画出界面了」
      try {
        const shot = await win.webContents.capturePage();
        fs.writeFileSync(path.join(EXE_DIR, 'window.png'), shot.toPNG());
      } catch {
        /* 截图失败不算冒烟失败 */
      }
      report({ ok: true, ...probe, dialogCheck, winCtrl, ffmpeg: res.ffmpeg && res.ffmpeg.ffmpeg, url: serverInfo.url }, 0);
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
function setupIpc() {
  ipcMain.handle('win:minimize', () => {
    if (win && !win.isDestroyed()) win.minimize();
    return { ok: true };
  });
  ipcMain.handle('win:toggle-max', () => {
    if (!win || win.isDestroyed()) return { ok: false };
    if (win.isMaximized()) win.unmaximize();
    else win.maximize();
    return { ok: true, maximized: win.isMaximized() };
  });
  ipcMain.handle('win:close', () => {
    if (win && !win.isDestroyed()) win.close();
    return { ok: true };
  });
  ipcMain.handle('win:is-max', () => ({
    ok: true,
    maximized: Boolean(win && !win.isDestroyed() && win.isMaximized()),
  }));

}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });

  app.whenReady().then(async () => {
    app.setAppUserModelId('com.daze.player');
    try {
      const { url } = await boot();
      setupIpc();
      createWindow(url);
      if (SMOKE) await smokeCheck();
    } catch (err) {
      console.error('启动失败：', err);
      if (SMOKE) {
        console.log(`SMOKE ${JSON.stringify({ ok: false, error: String(err && err.message) })}`);
        app.exit(1);
      } else {
        const { dialog } = require('electron');
        dialog.showErrorBox('听懵你 启动失败', String((err && err.stack) || err));
        app.quit();
      }
    }
  });

  app.on('window-all-closed', () => {
    app.quit();
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0 && serverInfo) createWindow(serverInfo.url);
  });
}
