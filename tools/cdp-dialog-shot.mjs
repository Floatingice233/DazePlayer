/** 截一张「自建对话框」的图：node tools/cdp-dialog-shot.mjs [输出png] */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const OUT = process.argv[2] || 'tools/shot-dialog.png';
const APP = 'http://127.0.0.1:8787/';
const PORT = 9337;
const CHROME = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
].find((p) => fs.existsSync(p));

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-dlg-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const child = spawn(CHROME, [
  '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`,
  '--no-first-run', '--disable-gpu', '--window-size=1440,900', '--hide-scrollbars', 'about:blank',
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
  await send('Page.navigate', { url: APP });
  await sleep(1800);

  await send('Runtime.evaluate', {
    expression: `openDialog({
      title: '从曲库移除',
      message: '同时移出所有歌单，本地文件不受影响。',
      confirmText: '移除',
      cancelText: '取消',
      danger: true
    })`,
    awaitPromise: false,
  });
  await sleep(700);
  const shot = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(OUT, Buffer.from(shot.data, 'base64'));
  console.log('📸', OUT);

  // 再截一张封面对话框：先进编辑器，再打开
  await send('Runtime.evaluate', {
    expression: `(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await new Promise(r => setTimeout(r, 300));
      editTrack(state.tracks[0].id);
      await new Promise(r => setTimeout(r, 1500));
      openCoverDialog();
      return 1;
    })()`,
    awaitPromise: true,
  });
  await sleep(900);
  const shot2 = await send('Page.captureScreenshot', { format: 'png' });
  const coverOut = OUT.replace(/\.png$/, '-cover.png');
  fs.writeFileSync(coverOut, Buffer.from(shot2.data, 'base64'));
  console.log('📸', coverOut);

  // 设置面板
  await send('Page.navigate', { url: APP });
  await sleep(1600);
  await send('Runtime.evaluate', {
    expression: `document.querySelector('#tb-settings').click()`,
    awaitPromise: false,
  });
  await sleep(1200);
  const shot3 = await send('Page.captureScreenshot', { format: 'png' });
  const setOut = OUT.replace(/\.png$/, '-settings.png');
  fs.writeFileSync(setOut, Buffer.from(shot3.data, 'base64'));
  console.log('📸', setOut);

  // 设置里的「外观」与「音源与音质」两页
  for (const [tab, suffix] of [['appearance', 'settings-appearance'], ['source', 'settings-source']]) {
    await send('Runtime.evaluate', { expression: `switchSettingsTab('${tab}')`, awaitPromise: false });
    await sleep(500);
    const s = await send('Page.captureScreenshot', { format: 'png' });
    const out = OUT.replace(/\.png$/, `-${suffix}.png`);
    fs.writeFileSync(out, Buffer.from(s.data, 'base64'));
    console.log('📸', out);
  }

  // 换一个主题色（紫色）截一张，确认配色生效后再还原成海蓝
  await send('Runtime.evaluate', {
    expression: `(async () => {
      document.querySelector('#btn-close-settings').click();
      applyAccent('purple');
      return 1;
    })()`,
    awaitPromise: true,
  });
  await sleep(700);
  const themed = await send('Page.captureScreenshot', { format: 'png' });
  const themedOut = OUT.replace(/\.png$/, '-theme-purple.png');
  fs.writeFileSync(themedOut, Buffer.from(themed.data, 'base64'));
  console.log('📸', themedOut);
  await send('Runtime.evaluate', { expression: `applyAccent('blue')`, awaitPromise: true });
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
