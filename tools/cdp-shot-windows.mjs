/** 截「曲库窗口」和「编辑窗口」两张图：node tools/cdp-shot-windows.mjs [输出前缀] */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PREFIX = process.argv[2] || 'tools/shot';
const APP = 'http://127.0.0.1:8787';
const PORT = 9338;
const CHROME = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
].find((p) => fs.existsSync(p));

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-win-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const child = spawn(CHROME, [
  '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`,
  '--no-first-run', '--disable-gpu', '--autoplay-policy=no-user-gesture-required', '--window-size=1440,900', '--hide-scrollbars', 'about:blank',
], { stdio: 'ignore', windowsHide: true });

let ws;
let id = 0;
const pending = new Map();
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const mid = ++id;
  pending.set(mid, { resolve, reject });
  ws.send(JSON.stringify({ id: mid, method, params }));
  setTimeout(() => pending.has(mid) && (pending.delete(mid), reject(new Error('CDP 超时'))), 30000);
});

async function main() {
  let wsUrl = '';
  for (let i = 0; i < 60 && !wsUrl; i += 1) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      wsUrl = list.find((t) => t.type === 'page')?.webSocketDebuggerUrl || '';
    } catch {}
    if (!wsUrl) await sleep(250);
  }
  ws = new WebSocket(wsUrl);
  await new Promise((res, rej) => {
    ws.addEventListener('open', res, { once: true });
    ws.addEventListener('error', rej, { once: true });
  });
  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result);
    }
  });
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

  // 曲库窗口
  await send('Page.navigate', { url: `${APP}/` });
  await sleep(2000);
  let shot = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(`${PREFIX}-library.png`, Buffer.from(shot.data, 'base64'));
  console.log('📸', `${PREFIX}-library.png`);

  // 播放一首：截一下顶边进度条 + 音量滑杆
  await send('Runtime.evaluate', { expression: `document.querySelector('#track-table .tr')?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))` });
  await sleep(2600);
  shot = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(`${PREFIX}-library-playing.png`, Buffer.from(shot.data, 'base64'));
  console.log('📸', `${PREFIX}-library-playing.png`);

  // 进度条悬停：头部出现小圆点
  await send('Runtime.evaluate', { expression: `document.querySelector('#pb-bar').classList.add('dragging')` });
  await sleep(400);
  shot = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(`${PREFIX}-library-playing-dot.png`, Buffer.from(shot.data, 'base64'));
  console.log('📸', `${PREFIX}-library-playing-dot.png`);
  await send('Runtime.evaluate', { expression: `document.querySelector('#pb-bar').classList.remove('dragging')` });

  // 播放队列面板
  await send('Runtime.evaluate', { expression: `document.querySelector('#btn-queue').click()` });
  await sleep(700);
  shot = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(`${PREFIX}-queue.png`, Buffer.from(shot.data, 'base64'));
  console.log('📸', `${PREFIX}-queue.png`);
  await send('Runtime.evaluate', { expression: `document.querySelector('#queue-close').click()` });

  // 开了图片背景 + 亚克力的样子
  await send('Runtime.evaluate', { expression: `localStorage.setItem('xj.bg','photo')` });
  await send('Page.reload');
  await sleep(2200);
  shot = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(`${PREFIX}-library-photo.png`, Buffer.from(shot.data, 'base64'));
  console.log('📸', `${PREFIX}-library-photo.png`);
  // 深色 + 背景
  await send('Runtime.evaluate', { expression: `localStorage.setItem('xj.theme','dark')` });
  await send('Page.reload');
  await sleep(2000);
  shot = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(`${PREFIX}-library-photo-dark.png`, Buffer.from(shot.data, 'base64'));
  console.log('📸', `${PREFIX}-library-photo-dark.png`);
  await send('Runtime.evaluate', { expression: `localStorage.setItem('xj.theme','auto')` });
  await send('Runtime.evaluate', { expression: `localStorage.setItem('xj.bg','none')` });

  // 新增歌曲模态（主窗口变暗 + 居中面板）
  await send('Page.navigate', { url: `${APP}/` });
  await sleep(2000);
  await send('Runtime.evaluate', { expression: `document.querySelector('#btn-new').click()` });
  await sleep(600);
  shot = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(`${PREFIX}-add-modal.png`, Buffer.from(shot.data, 'base64'));
  console.log('📸', `${PREFIX}-add-modal.png`);

  // 三态切换：传入文件 / 查找
  for (const [mode, suffix] of [['file', 'editor-file'], ['search', 'editor-search']]) {
    await send('Runtime.evaluate', { expression: `document.querySelector('.source-tab[data-mode="${mode}"]').click()` });
    await sleep(500);
    shot = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(`${PREFIX}-${suffix}.png`, Buffer.from(shot.data, 'base64'));
    console.log('📸', `${PREFIX}-${suffix}.png`);
  }
  await send('Runtime.evaluate', { expression: `document.querySelector('#btn-close-add').click()` });

  // 深色 + 图片背景下的新增歌曲模态
  await send('Runtime.evaluate', { expression: `localStorage.setItem('xj.bg','photo'); localStorage.setItem('xj.theme','dark')` });
  await send('Page.reload');
  await sleep(2200);
  await send('Runtime.evaluate', { expression: `document.querySelector('#btn-new').click()` });
  await sleep(600);
  shot = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(`${PREFIX}-add-modal-photo-dark.png`, Buffer.from(shot.data, 'base64'));
  console.log('📸', `${PREFIX}-add-modal-photo-dark.png`);
  await send('Runtime.evaluate', { expression: `localStorage.setItem('xj.theme','auto'); localStorage.setItem('xj.bg','none')` });

  // 旧版独立编辑窗口载入曲目（保留给回归测试）
  const lib = await (await fetch(`${APP}/api/library`)).json();
  const firstId = lib.tracks?.[0]?.id;
  if (firstId) {
    await send('Emulation.setDeviceMetricsOverride', { width: 1000, height: 760, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url: `${APP}/?win=editor&track=${encodeURIComponent(firstId)}` });
    await sleep(3200);
    shot = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(`${PREFIX}-editor-track.png`, Buffer.from(shot.data, 'base64'));
    console.log('📸', `${PREFIX}-editor-track.png`);
  }
}

try {
  await main();
} catch (e) {
  console.error('❌', e.message);
  process.exitCode = 1;
} finally {
  try { ws?.close(); } catch {}
  try { child.kill(); } catch {}
  await sleep(300);
  fs.rmSync(profile, { recursive: true, force: true });
}
