'use strict';

const wrap = document.getElementById('wrap');
const line = document.getElementById('line');

window.daze?.taskbar?.onLyric?.((data) => {
  document.documentElement.dataset.theme = data?.theme === 'light' ? 'light' : 'dark';
  const text = String((data && data.text) || '').trim();
  if (!text) {
    wrap.classList.remove('show');
    return;
  }
  line.textContent = text;
  wrap.classList.add('show');
});
