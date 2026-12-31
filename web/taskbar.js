'use strict';

const wrap = document.getElementById('wrap');
const line = document.getElementById('line');
let lastText = null;

function renderChars(text, progress) {
  if (text !== lastText) {
    line.innerHTML = '';
    for (const ch of Array.from(text)) {
      const span = document.createElement('span');
      span.className = 'tb-char';
      span.textContent = ch;
      line.appendChild(span);
    }
    lastText = text;
  }
  const spans = line.querySelectorAll('.tb-char');
  const n = spans.length;
  const p = progress === undefined || progress === null
    ? n
    : Math.max(0, Math.min(n, Number(progress) * n));
  spans.forEach((span, i) => {
    span.style.setProperty('--cp', Math.max(0, Math.min(1, p - i)).toFixed(3));
  });
}

window.daze?.taskbar?.onLyric?.((data) => {
  document.documentElement.dataset.theme = data?.theme === 'light' ? 'light' : 'dark';
  const text = String((data && data.text) || '').trim();
  if (!text) {
    wrap.classList.remove('show');
    line.innerHTML = '';
    lastText = null;
    return;
  }
  renderChars(text, data?.progress);
  wrap.classList.add('show');
});
