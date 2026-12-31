/**
 * v2 界面冒烟：曲库 / 收藏 / 播放 / 编辑器 / 歌词 / 歌词窗口
 * 用法：node tools/cdp-v2.mjs [截图前缀]
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PREFIX = process.argv[2] || 'tools/v2';
const APP = 'http://127.0.0.1:8787/';
const PORT = 9336;

const CHROME = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
].find((p) => fs.existsSync(p));

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-v2-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const child = spawn(
  CHROME,
  [
    '--headless=new',
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${profile}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-gpu',
    '--autoplay-policy=no-user-gesture-required',
    '--window-size=1440,900',
    '--hide-scrollbars',
    'about:blank',
  ],
  { stdio: 'ignore', windowsHide: true },
);

let ws;
let msgId = 0;
const pending = new Map();
const send = (method, params = {}) =>
  new Promise((resolve, reject) => {
    const id = ++msgId;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
    setTimeout(() => {
      if (pending.has(id)) {
        pending.delete(id);
        reject(new Error(`CDP 超时 ${method}`));
      }
    }, 40000);
  });

async function connect() {
  for (let i = 0; i < 60; i += 1) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      const page = list.find((t) => t.type === 'page');
      if (page?.webSocketDebuggerUrl) return page.webSocketDebuggerUrl;
    } catch {}
    await sleep(250);
  }
  throw new Error('连不上 Chrome');
}

async function evalJs(expression) {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r?.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || 'JS 执行失败');
  return r?.result?.value;
}

async function shot(name) {
  const r = await send('Page.captureScreenshot', { format: 'png' });
  const file = `${PREFIX}-${name}.png`;
  fs.writeFileSync(file, Buffer.from(r.data, 'base64'));
  console.log('📸', file);
}

const results = [];
const check = (label, ok, extra = '') => {
  results.push({ label, ok });
  console.log(`${ok ? '✅' : '❌'} ${label}${extra ? ` — ${extra}` : ''}`);
};

async function main() {
  ws = new WebSocket(await connect());
  await new Promise((res, rej) => {
    ws.addEventListener('open', res, { once: true });
    ws.addEventListener('error', rej, { once: true });
  });
  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message));
      else resolve(msg.result);
    }
  });

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: APP });
  await sleep(1800);

  const rows = await evalJs(`document.querySelectorAll('#track-table .tr').length`);
  check('曲目表渲染', rows > 0, `${rows} 行`);

  // 自绘标题栏
  const tb = await evalJs(`({
    has: !!document.querySelector('#titlebar'),
    controlsVisible: !document.querySelector('#tb-controls').classList.contains('hidden'),
    hint: document.querySelector('#tb-hint').textContent,
  })`);
  check('自绘标题栏', tb.has && tb.controlsVisible, `hint=${tb.hint}`);

  // 自建对话框：打开 → 显示 → Esc 取消
  const dlg = await evalJs(`(async () => {
    const p = openDialog({ title: '对话框自检', message: '浏览器模式下也应该是自绘样式', confirmText: '继续' });
    await new Promise(r => setTimeout(r, 120));
    const shown = !!document.querySelector('#dialog-host:not(.hidden) .dialog');
    const styled = getComputedStyle(document.querySelector('#dialog-host .dialog')).borderRadius;
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    const value = await p;
    return { shown, styled, value, closed: document.querySelector('#dialog-host').classList.contains('hidden') };
  })()`);
  check('自建对话框', dlg.shown && dlg.value === false && dlg.closed, `圆角 ${dlg.styled}`);

  // 设置弹窗（同一个对话框体系）
  const settings = await evalJs(`(async () => {
    document.querySelector('#tb-settings').click();
    await new Promise(r => setTimeout(r, 1000));
    const shown = !document.querySelector('#settings-modal').classList.contains('hidden');
    const hasFields = !!document.querySelector('#set-dir') && !!document.querySelector('#set-asrmodel');
    const env = (document.querySelector('#set-env') || {}).textContent || '';
    document.querySelector('#btn-close-settings').click();
    await new Promise(r => setTimeout(r, 200));
    const closed = document.querySelector('#settings-modal').classList.contains('hidden');
    return { shown, hasFields, env, closed };
  })()`);
  check('设置弹窗', settings.shown && settings.hasFields && settings.closed, settings.env.slice(0, 46));

  // 新增歌曲：主窗口内模态，打开时主界面被遮罩挡住
  const addModal = await evalJs(`(async () => {
    const wait = (ms) => new Promise(r => setTimeout(r, ms));
    const modal = document.querySelector('#add-modal');
    const panel = document.querySelector('#editor-window');
    document.querySelector('#btn-new').click();
    await wait(400);
    const r = panel.getBoundingClientRect();
    const shown = !modal.classList.contains('hidden');
    const blocked = document.elementFromPoint(40, 300)?.id === 'add-modal';
    const focus = document.activeElement?.id;
    const editorOverlay = document.querySelector('#editor-modal');
    const editorAbove = !editorOverlay.closest('.app')
      && Number(getComputedStyle(editorOverlay).zIndex) > Number(getComputedStyle(modal).zIndex);
    const underlyingBefore = !document.querySelector('#view-list').classList.contains('hidden');
    showView('editor');
    const underlyingAfter = !document.querySelector('#view-list').classList.contains('hidden');
    showView('list');
    document.querySelector('#btn-close-add').click();
    await wait(200);
    const closed = modal.classList.contains('hidden');
    document.querySelector('#btn-new').click();
    await wait(200);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    const escClosed = modal.classList.contains('hidden');
    document.querySelector('#btn-new').click();
    await wait(200);
    modal.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    const backdropClosed = modal.classList.contains('hidden');
    return { shown, blocked, focus, w: Math.round(r.width), h: Math.round(r.height), closed, escClosed, backdropClosed, editorAbove, underlyingKept: underlyingBefore && underlyingAfter };
  })()`);
  check(
    '新增歌曲模态',
    addModal.shown && addModal.blocked && addModal.closed && addModal.escClosed && addModal.backdropClosed && addModal.editorAbove && addModal.underlyingKept,
    `${addModal.w}×${addModal.h} / 焦点 ${addModal.focus}`,
  );

  // 通用确认/选择框必须盖在新增歌曲、编辑片段、设置弹窗之上
  const layers = await evalJs(`(() => {
    const z = (sel) => Number(getComputedStyle(document.querySelector(sel)).zIndex) || 0;
    return { dialog: z('#dialog-host'), add: z('#add-modal'), editor: z('#editor-modal'), settings: z('#settings-modal') };
  })()`);
  check(
    '弹窗层级',
    layers.dialog > layers.add && layers.dialog > layers.editor && layers.dialog > layers.settings,
    `dialog=${layers.dialog} / add=${layers.add} / editor=${layers.editor} / settings=${layers.settings}`,
  );

  await shot('list');

  // 主题切换
  // 主题入口在设置里
  const themeBefore = await evalJs(`document.documentElement.dataset.theme`);
  const themeAfter = await evalJs(`(async () => {
    document.querySelector('#tb-settings').click();
    await new Promise(r => setTimeout(r, 900));
    const sel = document.querySelector('#set-theme');
    const options = [...sel.options].map(o => o.value);
    sel.value = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    document.querySelector('#btn-save-settings').click();
    await new Promise(r => setTimeout(r, 1000));
    const after = document.documentElement.dataset.theme;
    return { after, options };
  })()`);
  check(
    '设置里切主题',
    themeAfter.after !== themeBefore && themeAfter.options.includes('auto'),
    `${themeBefore} → ${themeAfter.after}`,
  );
  await shot('list-light');

  // 收藏第一首（断言「切换」而不是「+1」，重复跑也成立）
  const favBefore = await evalJs(`document.querySelector('#count-fav').textContent`);
  await evalJs(`document.querySelector('#track-table .tr .tr-acts button:nth-child(1)').click()`);
  await sleep(700);
  const favAfter = await evalJs(`document.querySelector('#count-fav').textContent`);
  check('收藏切换', Number(favAfter) !== Number(favBefore), `${favBefore} → ${favAfter}`);

  // 单击只选中，不切换播放
  await evalJs(`document.querySelector('#track-table .tr').click()`);
  await sleep(500);
  const single = await evalJs(`({ paused: libAudio.paused, selected: document.querySelector('#track-table .tr').classList.contains('selected'), active: state.activeId })`);
  check('单击只选中不切歌', single.paused === true && single.selected === true && single.active === null);

  // 双击加入播放队列，队列为空时开始播放
  await evalJs(`document.querySelector('#track-table .tr').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))`);
  await sleep(2600);
  const play = await evalJs(`({ paused: libAudio.paused, t: libAudio.currentTime, title: document.querySelector('#pb-title').textContent, err: libAudio.error ? libAudio.error.code : 0 })`);
  check('曲库播放', !play.paused && play.t > 0 && !play.err, `${play.title} @${play.t.toFixed(1)}s`);

  // 编辑器试听开始时应暂停曲库播放，避免两路音频同时响
  const yieldToEditor = await evalJs(`(async () => {
    const wait = (ms) => new Promise(r => setTimeout(r, ms));
    edAudio.src = libAudio.src;
    edAudio.currentTime = libAudio.currentTime;
    await edAudio.play().catch(() => {});
    await wait(500);
    const edPlaying = !edAudio.paused;
    const libPaused = libAudio.paused;
    edAudio.pause();
    return { edPlaying, libPaused };
  })()`);
  check('试听让路', yieldToEditor.edPlaying && yieldToEditor.libPaused);

  // 正在播放视图
  await evalJs(`document.querySelector('#pb-cover').click()`);
  await sleep(600);
  const nowVisible = await evalJs(`!document.querySelector('#view-now').classList.contains('hidden')`);
  check('正在播放视图', nowVisible === true);
  await shot('now');

  // 编辑器是独立窗口：直接用编辑页打开第一首
  const firstId = await evalJs(`state.tracks[0] ? state.tracks[0].id : ''`);
  await send('Page.navigate', { url: `${APP}?win=editor&track=${firstId}` });
  await sleep(3200);
  const ed = await evalJs(`({
    mode: document.body.className,
    visible: !document.querySelector('#editor').classList.contains('hidden'),
    peaks: state.ed.peaks ? state.ed.peaks.length : 0,
    sourceBar: !!document.querySelector('#editor-window .source-bar'),
  })`);
  check('编辑窗口载入曲目', ed.visible && ed.peaks > 0 && ed.sourceBar, `${ed.mode} / 波形 ${ed.peaks}`);

  // 音质下拉框：应列出至少一档，并且默认选中最高档
  const quality = await evalJs(`({
    count: document.querySelector('#quality-select')?.options.length || 0,
    value: document.querySelector('#quality-select')?.value || '',
    label: document.querySelector('#quality-select')?.selectedOptions[0]?.textContent || '',
  })`);
  check('编辑窗口音质选择', quality.count >= 1 && Boolean(quality.value), `${quality.count} 档 / 当前 ${quality.label}`);
  await evalJs(`document.querySelector('#btn-lyrics').click()`);
  await sleep(500);
  await evalJs(`(() => {
    document.querySelector('#lyr-text').value = "[00:02.00]第一句测试歌词\\n[00:07.50]第二句测试歌词\\n[00:13.00]第三句测试歌词";
    document.querySelector('#btn-lyr-apply').click();
    return 1;
  })()`);
  await sleep(1200);
  const lyr = await evalJs(`(() => {
    const t = state.tracks.find(x => x.id === state.ed.trackId);
    return { lines: t?.lyrics?.lines?.length || 0, status: document.querySelector('#lyr-status').textContent };
  })()`);
  check('歌词保存', lyr.lines === 3, `${lyr.lines} 行，状态：${lyr.status}`);
  await shot('editor-lyrics');

  // 封面对话框
  const coverDlg = await evalJs(`(async () => {
    openCoverDialog();
    await new Promise(r => setTimeout(r, 220));
    const shown = !!document.querySelector('#dialog-host:not(.hidden) .cover-editor');
    const acts = [...document.querySelectorAll('#dialog-host [data-act]')].map(b => b.dataset.act);
    document.querySelector('#dialog-host [data-act="cancel"]').click();
    await new Promise(r => setTimeout(r, 120));
    return { shown, acts, closed: document.querySelector('#dialog-host').classList.contains('hidden') };
  })()`);
  check(
    '封面对话框',
    coverDlg.shown && coverDlg.closed && coverDlg.acts.includes('frame') && coverDlg.acts.includes('file'),
    coverDlg.acts.join(' / '),
  );

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${failed.length ? '❌' : '✅'} ${results.length - failed.length}/${results.length} 项通过`);
}

try {
  await main();
} catch (e) {
  console.error('❌ 测试异常:', e.message);
  process.exitCode = 1;
} finally {
  try {
    ws?.close();
  } catch {}
  try {
    child.kill();
  } catch {}
  await sleep(400);
  fs.rmSync(profile, { recursive: true, force: true });
}
