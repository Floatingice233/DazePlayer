'use strict';

const wrap = document.getElementById('wrap');
const viewport = document.getElementById('viewport');
const line = document.getElementById('line');
const run1 = document.getElementById('run1');
const run2 = document.getElementById('run2');
const btnPrev = document.getElementById('btn-prev');
const btnPlay = document.getElementById('btn-play');
const btnNext = document.getElementById('btn-next');
const btnLike = document.getElementById('btn-like');

const RUN_GAP = 48;
const SCROLL_SPEED = 48; // 像素 / 秒

let lastText = null;
let charCount = 0;
let lastProgress = 1;
let layoutRaf = 0;
let currentFontScale = 1.5;
let lastFontScale = 1.5;
let currentIconScale = 1.15;

function clamp01(n) {
  return Math.max(0, Math.min(1, Number(n) || 0));
}

/** 两段相同的文字首尾相接，第一段滚出后第二段接上，形成无缝循环 */
function buildText(text) {
  const chars = Array.from(text);
  run1.innerHTML = '';
  run2.innerHTML = '';
  for (const ch of chars) {
    for (const run of [run1, run2]) {
      const span = document.createElement('span');
      span.className = 'tb-char';
      span.textContent = ch;
      run.appendChild(span);
    }
  }
  charCount = chars.length;
}

function applyProgress(progress) {
  if (!charCount) return;
  const spans = line.querySelectorAll('.tb-char');
  const p = (progress === undefined || progress === null ? 1 : clamp01(progress)) * charCount;
  spans.forEach((span, i) => {
    const idx = i % charCount;
    span.style.setProperty('--cp', clamp01(p - idx).toFixed(3));
  });
}

function layout() {
  layoutRaf = 0;
  wrap.classList.remove('scrolling');
  line.style.removeProperty('--shift');
  line.style.removeProperty('--dur');
  // 先按「不滚动」布局，量出单段文字的真实宽度
  void line.offsetWidth;
  const viewWidth = viewport.clientWidth;
  const textWidth = run1.getBoundingClientRect().width;
  if (!viewWidth || !textWidth || textWidth <= viewWidth + 1) return;
  const shift = textWidth + RUN_GAP * currentFontScale;
  const duration = Math.max(4, shift / SCROLL_SPEED);
  line.style.setProperty('--shift', `${shift.toFixed(1)}px`);
  line.style.setProperty('--dur', `${duration.toFixed(2)}s`);
  void line.offsetWidth;
  wrap.classList.add('scrolling');
}

function scheduleLayout() {
  if (layoutRaf) return;
  layoutRaf = requestAnimationFrame(layout);
}

function command(action) {
  try {
    window.daze?.taskbar?.command?.(action);
  } catch {}
}

btnPrev.addEventListener('click', (ev) => {
  ev.preventDefault();
  ev.stopPropagation();
  command('prev');
});
btnPlay.addEventListener('click', (ev) => {
  ev.preventDefault();
  ev.stopPropagation();
  command('toggle');
});
btnNext.addEventListener('click', (ev) => {
  ev.preventDefault();
  ev.stopPropagation();
  command('next');
});
btnLike.addEventListener('click', (ev) => {
  ev.preventDefault();
  ev.stopPropagation();
  command('like');
});

window.daze?.taskbar?.onLyric?.((data) => {
  const theme = data?.theme === 'light' ? 'light' : 'dark';
  const playing = Boolean(data?.playing);
  const favorite = Boolean(data?.favorite);
  const fontScale = Math.max(0.8, Math.min(2, Number(data?.fontScale) || 1.5));
  const iconScale = Math.max(0.7, Math.min(1.3, Number(data?.iconScale) || 1.15));
  document.documentElement.dataset.theme = theme;
  document.documentElement.dataset.playing = playing ? 'true' : 'false';
  document.documentElement.dataset.favorite = favorite ? 'true' : 'false';
  if (fontScale !== lastFontScale) {
    lastFontScale = fontScale;
    currentFontScale = fontScale;
    document.documentElement.style.setProperty('--tb-font-scale', String(fontScale));
    scheduleLayout();
  }
  if (iconScale !== currentIconScale) {
    currentIconScale = iconScale;
    document.documentElement.style.setProperty('--tb-icon-scale', String(iconScale));
  }
  btnPlay.title = playing ? '暂停' : '播放';
  btnPlay.setAttribute('aria-label', playing ? '暂停' : '播放');
  btnLike.title = favorite ? '取消喜欢' : '添加到我喜欢';
  btnLike.setAttribute('aria-label', favorite ? '取消喜欢' : '添加到我喜欢的歌曲');

  const text = String((data && data.text) || '').trim();
  if (!text) {
    wrap.classList.remove('show', 'scrolling');
    run1.innerHTML = '';
    run2.innerHTML = '';
    lastText = null;
    charCount = 0;
    return;
  }
  lastProgress = data?.progress === undefined || data?.progress === null ? 1 : data.progress;
  if (text !== lastText) {
    lastText = text;
    buildText(text);
    applyProgress(lastProgress);
    scheduleLayout();
  } else {
    applyProgress(lastProgress);
  }
  wrap.classList.add('show');
});

new ResizeObserver(scheduleLayout).observe(viewport);
window.addEventListener('resize', scheduleLayout);
document.addEventListener('contextmenu', (ev) => ev.preventDefault());
document.addEventListener('dragstart', (ev) => ev.preventDefault());
