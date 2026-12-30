/** 歌单功能自检：新建 → 加歌 → 改名 → 删除。用法：node tools/cdp-playlist-test.mjs [截图前缀] */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PREFIX = process.argv[2] || 'tools/playlist';
const APP = 'http://127.0.0.1:8787/';
const PORT = 9339;
const CHROME = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
].find((p) => fs.existsSync(p));

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-pl-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const child = spawn(CHROME, [
  '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`,
  '--no-first-run', '--disable-gpu', '--autoplay-policy=no-user-gesture-required',
  '--window-size=1440,900', '--hide-scrollbars', 'about:blank',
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
const evalJs = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r?.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || 'JS 执行失败');
  return r?.result?.value;
};
const shot = async (name) => {
  const r = await send('Page.captureScreenshot', { format: 'png' });
  const file = `${PREFIX}-${name}.png`;
  fs.writeFileSync(file, Buffer.from(r.data, 'base64'));
  console.log('📸', file);
};

const results = [];
const check = (label, ok, extra = '') => {
  results.push({ label, ok });
  console.log(`${ok ? '✅' : '❌'} ${label}${extra ? ` — ${extra}` : ''}`);
};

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

  // 新建歌单
  await evalJs(`document.querySelector('#btn-new-playlist').click()`);
  await sleep(400);
  const dlgShown = await evalJs(`!!document.querySelector('#dialog-host:not(.hidden) #pl-name-input')`);
  check('新建歌单对话框', dlgShown);
  await evalJs(`(() => {
    document.querySelector('#pl-name-input').value = '自检歌单';
    document.querySelector('#pl-desc-input').value = '这是自检用的简介';
    document.querySelector('#dialog-host [data-act="save"]').click();
    return 1;
  })()`);
  await sleep(1200);
  const created = await evalJs(`({
    view: state.view,
    heroVisible: !document.querySelector('#playlist-hero').classList.contains('hidden'),
    name: document.querySelector('#pl-hero-name').textContent,
    desc: document.querySelector('#pl-hero-desc').textContent,
    count: state.playlists.length,
    sidebarThumb: !!document.querySelector('.pl-item .pl-thumb'),
  })`);
  check('创建歌单并进入详情页', created.view.startsWith('playlist:') && created.heroVisible && created.name === '自检歌单', `${created.name} / ${created.desc}`);
  check('侧栏显示歌单缩略图', created.sidebarThumb);
  await shot('hero-empty');

  // 加歌
  await evalJs(`document.querySelector('#pl-add-songs').click()`);
  await sleep(400);
  const pickRows = await evalJs(`document.querySelectorAll('#pl-pick-list .pl-pick-row').length`);
  check('选歌对话框列出曲库歌曲', pickRows > 0, `${pickRows} 首`);
  await shot('add-songs');
  await evalJs(`document.querySelector('#pl-pick-list .pl-pick-btn').click()`);
  await sleep(900);
  const afterAdd = await evalJs(`(() => {
    const pl = currentPlaylist();
    return { n: pl.trackIds.length, heroRows: document.querySelectorAll('#track-table .tr').length };
  })()`);
  check('往歌单添加歌曲', afterAdd.n === 1 && afterAdd.heroRows === 1, `${afterAdd.n} 首`);
  await evalJs(`document.querySelector('#dialog-host [data-act="done"]').click()`);
  await sleep(500);

  // 再添加 2 首，方便看列表
  await evalJs(`document.querySelector('#pl-add-songs').click()`);
  await sleep(400);
  await evalJs(`(() => {
    const btns = [...document.querySelectorAll('#pl-pick-list .pl-pick-btn')].filter(b => !b.disabled);
    btns[0]?.click();
    return 1;
  })()`);
  await sleep(900);
  await evalJs(`(() => {
    const btns = [...document.querySelectorAll('#pl-pick-list .pl-pick-btn')].filter(b => !b.disabled);
    btns[0]?.click();
    return 1;
  })()`);
  await sleep(900);
  await evalJs(`document.querySelector('#dialog-host [data-act="done"]').click()`);
  await sleep(600);
  await shot('hero');

  // 扩写：API 校验 + 改名 + 删除
  const pid = await evalJs(`currentPlaylist().id`);
  await evalJs(`document.querySelector('#pl-edit').click()`);
  await sleep(400);
  await evalJs(`(() => {
    document.querySelector('#pl-name-input').value = '自检歌单-改';
    document.querySelector('#dialog-host [data-act="save"]').click();
    return 1;
  })()`);
  await sleep(1000);
  const renamed = await evalJs(`({ name: currentPlaylist().name, hero: document.querySelector('#pl-hero-name').textContent })`);
  check('编辑歌单改名', renamed.name === '自检歌单-改' && renamed.hero === '自检歌单-改', renamed.name);

  // 调换顺序（直接调用函数，验证 PATCH trackIds）
  const orderBefore = await evalJs(`currentPlaylist().trackIds.join(',')`);
  await evalJs(`moveInPlaylist(currentPlaylist().id, currentPlaylist().trackIds[0], 1)`);
  await sleep(800);
  const orderAfter = await evalJs(`currentPlaylist().trackIds.join(',')`);
  check('调整歌单内歌曲顺序', orderBefore !== orderAfter, `${orderBefore.slice(0, 20)}… → ${orderAfter.slice(0, 20)}…`);

  // 删除歌单
  await evalJs(`document.querySelector('#pl-delete').click()`);
  await sleep(400);
  await evalJs(`document.querySelector('#dialog-host .dialog-foot button.btn-danger').click()`);
  await sleep(1200);
  const gone = await evalJs(`({ view: state.view })`);
  const exists = await evalJs(`state.playlists.some(p => p.id === ${JSON.stringify(pid)})`);
  check('删除歌单', exists === false && gone.view === 'all', `view=${gone.view}`);

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${failed.length ? '❌' : '✅'} ${results.length - failed.length}/${results.length} 项通过`);
}

try {
  await main();
} catch (e) {
  console.error('❌ 测试异常:', e.message);
  process.exitCode = 1;
} finally {
  try { ws?.close(); } catch {}
  try { child.kill(); } catch {}
  await sleep(300);
  fs.rmSync(profile, { recursive: true, force: true });
}
