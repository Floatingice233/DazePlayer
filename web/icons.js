/* 内联 SVG 图标集：统一 24×24、stroke 用 currentColor，跟着主题走 */
(function () {
  const S = (inner, opts = '') =>
    `<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" ${opts}>${inner}</svg>`;

  window.ICONS = {
    // 播放控制
    play: S('<path d="M7.4 4.6v14.8L19.8 12z" fill="currentColor" stroke="none"/>'),
    pause: S('<rect x="7.4" y="4.8" width="3.6" height="14.4" rx="1.2" fill="currentColor" stroke="none"/><rect x="13" y="4.8" width="3.6" height="14.4" rx="1.2" fill="currentColor" stroke="none"/>'),
    prev: S('<path d="M18.2 5v14L8.4 12z" fill="currentColor" stroke="none"/><rect x="5.4" y="5" width="2.6" height="14" rx="1" fill="currentColor" stroke="none"/>'),
    next: S('<path d="M5.8 5v14L15.6 12z" fill="currentColor" stroke="none"/><rect x="16" y="5" width="2.6" height="14" rx="1" fill="currentColor" stroke="none"/>'),

    // 播放模式
    repeat: S('<path d="M17 3.5l3 3-3 3"/><path d="M20 6.5H8.5A4.5 4.5 0 0 0 4 11"/><path d="M7 20.5l-3-3 3-3"/><path d="M4 17.5h11.5A4.5 4.5 0 0 0 20 13"/>'),
    repeatOne: S('<path d="M17 3.5l3 3-3 3"/><path d="M20 6.5H8.5A4.5 4.5 0 0 0 4 11"/><path d="M7 20.5l-3-3 3-3"/><path d="M4 17.5h11.5A4.5 4.5 0 0 0 20 13"/><path d="M12 10.2l1.4-.9v4.4"/>'),
    shuffle: S('<path d="M16 3.5h4.5V8"/><path d="M20.5 3.5L14 10"/><path d="M16 20.5h4.5V16"/><path d="M20.5 20.5L14 14"/><path d="M3.5 3.5l5 5"/><path d="M3.5 20.5l16-17"/>'),
    order: S('<path d="M4 6.5h13"/><path d="M4 12h13"/><path d="M4 17.5h8"/><path d="M18.5 15l2.5 2.5-2.5 2.5" transform="translate(0 -2)"/>'),

    // 曲库 / 操作
    music: S('<path d="M9 18.5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0z"/><path d="M19 16.5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0z"/><path d="M9 18.5V7l10-2v11.5"/>'),
    heart: S('<path d="M12 20.2s-7.3-4.6-7.3-9.7A4.3 4.3 0 0 1 12 7.2a4.3 4.3 0 0 1 7.3 3.3c0 5.1-7.3 9.7-7.3 9.7z"/>'),
    heartFill: S('<path d="M12 20.2s-7.3-4.6-7.3-9.7A4.3 4.3 0 0 1 12 7.2a4.3 4.3 0 0 1 7.3 3.3c0 5.1-7.3 9.7-7.3 9.7z" fill="currentColor" stroke="none"/>'),
    clock: S('<circle cx="12" cy="12" r="8.2"/><path d="M12 7.5V12l3 1.8"/>'),
    disc: S('<circle cx="12" cy="12" r="8.2"/><circle cx="12" cy="12" r="2.4"/>'),
    plus: S('<path d="M12 5.5v13M5.5 12h13"/>'),
    edit: S('<path d="M4 20h4.2L19 9.2a2.1 2.1 0 0 0-3-3L5.2 17z"/><path d="M14.5 6.5l3 3"/>'),
    download: S('<path d="M12 4v10.5"/><path d="M8 11l4 4 4-4"/><path d="M5 20h14"/>'),
    folder: S('<path d="M3.5 7.5a2 2 0 0 1 2-2h3.6l2 2.2h7.4a2 2 0 0 1 2 2v7.8a2 2 0 0 1-2 2H5.5a2 2 0 0 1-2-2z"/>'),
    trash: S('<path d="M4.5 7h15"/><path d="M9.5 7V5.2h5V7"/><path d="M6.5 7l.9 12.3h9.2L17.5 7"/>'),
    search: S('<circle cx="11" cy="11" r="6.2"/><path d="M15.6 15.6L20 20"/>'),
    close: S('<path d="M6 6l12 12M18 6L6 18"/>'),

    // 界面
    sun: S('<circle cx="12" cy="12" r="4.2"/><path d="M12 2.8v2.2M12 19v2.2M4.6 4.6l1.6 1.6M17.8 17.8l1.6 1.6M2.8 12H5M19 12h2.2M4.6 19.4l1.6-1.6M17.8 6.2l1.6-1.6"/>'),
    moon: S('<path d="M20 14.4A8.2 8.2 0 1 1 9.6 4a6.6 6.6 0 0 0 10.4 10.4z"/>'),
    gear: S('<path fill="currentColor" fill-rule="evenodd" stroke="none" d="M10.7 2.5h2.6l.4 2.2 1.6.7 2-.9 1.8 1.8-1.1 1.9.7 1.6 2.2.4v2.6l-2.2.4-.7 1.6 1.1 1.9-1.8 1.8-2-.9-1.6.7-.4 2.2h-2.6l-.4-2.2-1.6-.7-2 .9-1.8-1.8 1.1-1.9-.7-1.6-2.2-.4v-2.6l2.2-.4.7-1.6-1.1-1.9 1.8-1.8 2 .9 1.6-.7zM12 8.7a3.3 3.3 0 1 0 0 6.6 3.3 3.3 0 0 0 0-6.6z"/>'),
    window: S('<rect x="3.5" y="5" width="17" height="14" rx="2.2"/><path d="M3.5 9.5h17M7 7.2h.01M9.6 7.2h.01"/>'),
    lyrics: S('<path d="M4 6.5h11M4 11.5h8M4 16.5h6"/><path d="M17.5 9.5v7.2"/><circle cx="16.2" cy="17.6" r="1.6"/>'),
    volume: S('<path d="M4.5 9.5h2.8L11 6.2v11.6l-3.7-3.3H4.5z"/><path d="M14.5 9.2a4 4 0 0 1 0 5.6"/><path d="M16.8 7a7 7 0 0 1 0 10"/>'),
    volumeLow: S('<path d="M4.5 9.5h2.8L11 6.2v11.6l-3.7-3.3H4.5z"/><path d="M14.5 9.2a4 4 0 0 1 0 5.6"/>'),
    volumeMute: S('<path d="M4.5 9.5h2.8L11 6.2v11.6l-3.7-3.3H4.5z"/><path d="M15 9.5l5 5M20 9.5l-5 5"/>'),
    check: S('<path d="M5 12.5l4.5 4.5L19 7.5"/>'),
    image: S('<rect x="3.5" y="5" width="17" height="14" rx="2.2"/><circle cx="9" cy="10" r="1.6"/><path d="M4.5 17.5l4.8-4.3 3.6 3.1 2.9-2.4 3.7 3.2"/>'),
    scissors: S('<circle cx="6.5" cy="7" r="2.3"/><circle cx="6.5" cy="17" r="2.3"/><path d="M8.4 8.5L19 16.3M8.4 15.5L19 7.7"/>'),
    queue: S('<path d="M4 6.5h11M4 12h11M4 17.5h7"/><path d="M16 13.2v6.6l5-3.3z" fill="currentColor" stroke="none"/>'),
    back: S('<path d="M14.5 5.5L8 12l6.5 6.5"/>'),
    chevronDown: S('<path d="M6.5 9.5L12 15l5.5-5.5"/>'),
    link: S('<path d="M10.5 13.5a4 4 0 0 0 5.7 0l2.1-2.1a4 4 0 0 0-5.7-5.7l-1.2 1.2"/><path d="M13.5 10.5a4 4 0 0 0-5.7 0l-2.1 2.1a4 4 0 0 0 5.7 5.7l1.2-1.2"/>'),
    upload: S('<path d="M12 16V5"/><path d="M7.5 9.5L12 5l4.5 4.5"/><path d="M4.5 18.5h15"/>'),
    chart: S('<path d="M4 20V4"/><path d="M4 20h16"/><rect x="7" y="11" width="3.2" height="6" rx="1" fill="currentColor" stroke="none"/><rect x="12.2" y="7" width="3.2" height="10" rx="1" fill="currentColor" stroke="none"/><rect x="17.4" y="13" width="3.2" height="4" rx="1" fill="currentColor" stroke="none"/>'),

    // 窗口控制（10×10 视觉重量，配 24 的框）
    winMin: S('<path d="M6 12.5h12"/>'),
    winMax: S('<rect x="6" y="6" width="12" height="12" rx="1.6"/>'),
    winRestore: S('<rect x="5.5" y="8.5" width="10" height="10" rx="1.4"/><path d="M8.5 8.5V6.6A1.1 1.1 0 0 1 9.6 5.5h7.8a1.1 1.1 0 0 1 1.1 1.1v7.8a1.1 1.1 0 0 1-1.1 1.1h-1.9"/>'),
    winClose: S('<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>'),

    // 对话框类
    warning: S('<path d="M12 4.8l8.3 14.4H3.7z"/><path d="M12 10v4.2M12 17.1v.1"/>'),
    info: S('<circle cx="12" cy="12" r="8.2"/><path d="M12 11v5.2M12 7.9v.1"/>'),
    trash2: S('<path d="M4.5 7h15"/><path d="M9.5 7V5.2h5V7"/><path d="M6.5 7l.9 12.3h9.2L17.5 7"/><path d="M10 11v5M14 11v5"/>'),
  };

  /** 把 data-icon 的占位元素填成 SVG */
  window.hydrateIcons = function (root = document) {
    root.querySelectorAll('[data-icon]').forEach((el) => {
      const name = el.dataset.icon;
      if (window.ICONS[name]) el.innerHTML = window.ICONS[name];
    });
  };

  /** 取图标 HTML 片段 */
  window.iconHtml = function (name) {
    return window.ICONS[name] || '';
  };
})();
