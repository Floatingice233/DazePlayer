/* TingMuni Android WebView 适配层：桌面端不会加载这里的逻辑 */
(function () {
  const isAndroid =
    document.documentElement.classList.contains('android') ||
    new URLSearchParams(location.search).has('android');
  if (!isAndroid) return;
  document.documentElement.classList.add('android');

  const bridge = window.TingMuniAndroid || null;
  const noop = () => {};
  const noopPromise = () => Promise.resolve();

  function webLog(message) {
    try {
      bridge?.log?.(String(message));
    } catch (e) {}
  }
  window.addEventListener('error', (e) => {
    webLog(`window.error ${e.message} @ ${e.filename}:${e.lineno}:${e.colno}`);
  });
  window.addEventListener('unhandledrejection', (e) => {
    webLog(`unhandledrejection ${e.reason?.stack || e.reason}`);
  });
  const originalConsoleError = console.error.bind(console);
  console.error = (...args) => {
    webLog(`console.error ${args.map((a) => (a && a.stack) || String(a)).join(' ')}`);
    originalConsoleError(...args);
  };
  function pickFile() {
    return new Promise((resolve) => {
      if (!bridge || typeof bridge.pickAudio !== 'function') {
        resolve({ ok: false, error: '系统文件选择器不可用' });
        return;
      }
      let settled = false;
      window.__androidPickResolve = (result) => {
        if (settled) return;
        settled = true;
        window.__androidPickResolve = null;
        resolve(result || { ok: false, error: '没有返回文件' });
      };
      try {
        bridge.pickAudio();
      } catch (e) {
        settled = true;
        window.__androidPickResolve = null;
        resolve({ ok: false, error: e.message || '无法打开文件选择器' });
      }
    });
  }

  const MIME = {
    m4a: 'audio/mp4',
    mp3: 'audio/mpeg',
    flac: 'audio/flac',
    wav: 'audio/wav',
    lrc: 'text/plain',
  };

  window.daze = {
    desktop: true,
    window: {
      minimize: noop,
      toggleMax: noop,
      close: noop,
      onState: noop,
      isMaximized: () => Promise.resolve({ maximized: false }),
    },
    theme: { set: noop },
    dialog: {
      pickFile,
      pathForFile: () => '',
    },
    taskbar: {
      set: noop,
      setWidth: noop,
      setFontScale: noop,
      setIconScale: noop,
      update: noop,
      command: noop,
      onLyric: noop,
    },
    backdrop: {
      pick: pickBackdropImage,
    },
    player: {
      notify: noop,
      onExternalState: noop,
      getExternalState: () => Promise.resolve({ playing: false }),
      onCommand: noop,
    },
    config: { open: noop },
    yield: { setEnabled: noop },
    file: {
      saveToDownloads(path, format, name) {
        if (!bridge || typeof bridge.saveToDownloads !== 'function') return;
        try {
          bridge.saveToDownloads(String(path || ''), MIME[format] || 'application/octet-stream', String(name || ''));
        } catch (e) {
          // 原生层会自己提示错误
        }
      },
    },
  };

  window.__androidSaved = noop;

  // 自建壁纸主题：原生选图后返回 data URL，交给 app.js 的裁剪对话框
  let imagePickResolve = null;
  window.__androidImagePickResolve = (json) => {
    try {
      const res = typeof json === 'string' ? JSON.parse(json) : json;
      const resolve = imagePickResolve;
      imagePickResolve = null;
      resolve?.(res);
    } catch (e) {
      webLog(`image pick resolve failed ${e}`);
    }
  };

  function pickBackdropImage() {
    return new Promise((resolve) => {
      if (!bridge || typeof bridge.pickImage !== 'function') {
        resolve({ ok: false, error: '当前设备不支持选择图片' });
        return;
      }
      imagePickResolve = resolve;
      try {
        bridge.pickImage();
      } catch (e) {
        imagePickResolve = null;
        resolve({ ok: false, error: String(e?.message || e) });
      }
    });
  }

  // 安卓系统媒体卡片（通知栏 / 锁屏 / 控制中心）发来的操作
  window.__androidMediaAction = (action) => {
    try {
      if (action === 'play') {
        if (!libAudio.src) {
          const first = visibleTracks()[0];
          if (first) playTrack(first);
        } else if (libAudio.paused) {
          libAudio.play().catch((e) => toast(`播放失败：${e.message}`, true));
        }
      } else if (action === 'pause') {
        libAudio.pause();
      } else if (action === 'next') {
        playNext(false);
      } else if (action === 'prev') {
        playPrev();
      } else if (action === 'stop') {
        stopPlayback();
      } else if (action === 'like') {
        if (state.activeId) toggleFavorite(state.activeId);
      }
    } catch (e) {
      webLog(`media action failed ${e}`);
    }
  };

  window.__androidMediaSeek = (seconds) => {
    try {
      const t = currentTrack();
      if (!t || !libAudio.src) return;
      const start = t.start || 0;
      const len = Math.max(0.001, (t.end || t.duration || 0) - start);
      const pos = Math.max(0, Math.min(len - 0.05, Number(seconds) || 0));
      libAudio.currentTime = start + pos;
      notifyMediaState();
    } catch (e) {
      webLog(`media seek failed ${e}`);
    }
  };

  function setupMobileUi() {
    const root = document.documentElement;
    const body = document.body;

    function openDrawer() {
      root.classList.add('sidebar-open');
    }
    function closeDrawer() {
      root.classList.remove('sidebar-open');
    }

  const mask = document.createElement('div');
  mask.id = 'android-drawer-mask';
  mask.addEventListener('click', closeDrawer);
  // 遮罩必须和侧栏在同一个层叠上下文里：背景主题下 .app 会形成独立层叠上下文，
  // 若把遮罩挂在 body 上，它会盖住整个 .app（包括侧栏），导致抽屉变暗且无法点击
  (document.querySelector('.app') || body).appendChild(mask);

    const tbLeft = document.querySelector('.tb-left');
    const staticMenu = document.getElementById('android-menu-btn');
    const toggleDrawer = () => {
      if (root.classList.contains('sidebar-open')) {
        closeDrawer();
        return;
      }
      // 在歌词页点菜单：先退出歌词页回到列表，再打开抽屉
      if (document.body.classList.contains('now-mode')) {
        try {
          if (typeof showView === 'function') showView('list');
        } catch (e) {}
      }
      openDrawer();
    };
    if (tbLeft && !document.getElementById('android-menu-btn')) {
      const menu = document.createElement('button');
      menu.id = 'android-menu-btn';
      menu.className = 'tb-btn';
      menu.title = '菜单';
      menu.setAttribute('aria-label', '菜单');
      menu.innerHTML =
        '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 7h16M4 12h16M4 17h16"/></svg>';
      menu.addEventListener('click', toggleDrawer);
      tbLeft.insertBefore(menu, tbLeft.firstChild);
    }
    staticMenu?.addEventListener('click', toggleDrawer);

    const tbRight = document.querySelector('.tb-right');
    const staticAdd = document.getElementById('android-add-btn');
    if (tbRight && !document.getElementById('android-add-btn')) {
      const add = document.createElement('button');
      add.id = 'android-add-btn';
      add.className = 'tb-btn';
      add.title = '新增歌曲';
      add.setAttribute('aria-label', '新增歌曲');
      add.innerHTML = window.iconHtml ? window.iconHtml('plus') : '+';
      add.addEventListener('click', () => {
        const btn = document.querySelector('#btn-new');
        if (btn) btn.click();
      });
      const settings = document.querySelector('#tb-settings');
      if (settings) tbRight.insertBefore(add, settings);
      else tbRight.appendChild(add);
    }
    staticAdd?.addEventListener('click', () => {
      const btn = document.querySelector('#btn-new');
      if (btn) btn.click();
    });

    function hide(selector) {
      document.querySelectorAll(selector).forEach((el) => el.classList.add('android-hide'));
    }
    function hideField(selector) {
      document.querySelectorAll(selector).forEach((el) => {
        const field = el.closest('.field');
        if (field) field.classList.add('android-hide');
        else el.classList.add('android-hide');
      });
    }
    function hideRow(selector) {
      document.querySelectorAll(selector).forEach((el) => {
        const row = el.closest('.panel-row');
        if (row) row.classList.add('android-hide');
        else el.classList.add('android-hide');
      });
    }

    // 桌面端专属设置：托盘、任务栏歌词、下载目录、本地 ASR、更新
    hideField(
      '#set-closetray, #set-yield, #set-dir, #set-taskbar, #set-taskbar-width, #set-taskbar-font-scale, #set-taskbar-icon-scale, .tb-preview-wrap, .tb-icon-preview, #set-asrmodel, #btn-check-update',
    );
    hide('#btn-open-config, #btn-lyr-asr');
    hideRow('#exp-dir, #btn-reveal-dir');
    hide('.set-tab[data-tab="lyrics"], .settings-panel[data-panel="lyrics"]');

    document.querySelectorAll('.field-hint').forEach((el) => {
      if (el.textContent.includes('同时改变窗口与托盘图标配色')) {
        el.textContent = '同时改变应用主题色。';
      }
    });
    const dropTitle = document.querySelector('#add-modal .drop-title');
    if (dropTitle) dropTitle.textContent = '选择手机里的音频或视频';

    document.addEventListener(
      'click',
      (e) => {
        if (
          e.target.closest(
            '.sidebar .nav-item, .sidebar #btn-new, .sidebar #btn-stats, .sidebar #btn-new-playlist, .sidebar .pl-item',
          )
        ) {
          closeDrawer();
        }
      },
      true,
    );

    // 单击曲目直接播放；长按弹出操作菜单
    let suppressClickUntil = 0;
    document.addEventListener(
      'click',
      (e) => {
        if (Date.now() < suppressClickUntil) return;
        const row = e.target.closest('#track-table .tr');
        if (!row) return;
        if (e.target.closest('.tr-acts, .tr-check')) return;
        if (typeof state !== 'undefined' && state.batch) return;
        if (typeof playTrack !== 'function') return;
        const track = state.tracks.find((t) => t.id === row.dataset.id);
        if (!track) return;
        e.preventDefault();
        e.stopPropagation();
        playTrack(track);
      },
      true,
    );

    let pressTimer = 0;
    document.addEventListener(
      'touchstart',
      (e) => {
        const row = e.target.closest('#track-table .tr');
        if (!row) return;
        if (typeof state !== 'undefined' && state.batch) return;
        const touch = e.touches[0];
        clearTimeout(pressTimer);
        pressTimer = setTimeout(() => {
          suppressClickUntil = Date.now() + 800;
          try {
            if (navigator.vibrate) navigator.vibrate(12);
          } catch (err) {}
          row.dispatchEvent(
            new MouseEvent('contextmenu', {
              bubbles: true,
              cancelable: true,
              clientX: touch.clientX,
              clientY: touch.clientY,
            }),
          );
        }, 480);
      },
      { passive: true },
    );
    const cancelPress = () => clearTimeout(pressTimer);
    document.addEventListener('touchend', cancelPress, { passive: true });
    document.addEventListener('touchmove', cancelPress, { passive: true });
    document.addEventListener('touchcancel', cancelPress, { passive: true });

    // 左右滑动歌曲行：露出移除按钮（歌单 → 移出歌单；我喜欢 → 取消喜欢；全部歌曲 → 删除；播放队列 → 移除）
    const SWIPE_REVEAL = 84;
    let swipeRow = null;
    let swipeBtn = null;
    let swipeDrag = null;

    function closeSwipeRow() {
      if (swipeRow) {
        const el = swipeRow;
        el.style.transition = 'transform .16s ease';
        el.style.transform = '';
        setTimeout(() => {
          if (!swipeRow) el.style.transition = '';
        }, 200);
        swipeRow = null;
      }
      if (swipeBtn) {
        swipeBtn.remove();
        swipeBtn = null;
      }
    }

    function swipeInfo(row) {
      if (!row) return null;
      if (row.matches('#queue-list .q-row')) {
        const id = row.dataset.id;
        return id ? { kind: 'queue', id, label: '移除' } : null;
      }
      if (row.matches('#track-table .tr')) {
        const id = row.dataset.id;
        const view = state.view || 'all';
        if (!id) return null;
        if (view.startsWith('playlist:')) return { kind: 'playlist', id, label: '移出歌单' };
        if (view === 'fav') return { kind: 'fav', id, label: '取消喜欢' };
        if (view === 'recent') return null;
        return { kind: 'library', id, label: '删除' };
      }
      return null;
    }

    function runSwipe(info) {
      try {
        if (info.kind === 'queue') {
          removeFromQueue(info.id);
        } else if (info.kind === 'playlist') {
          const plId = String(state.view || '').slice('playlist:'.length);
          removeFromPlaylist(plId, info.id)
            .then(() => toast('已移出歌单'))
            .catch((e) => toast(e.message, true));
        } else if (info.kind === 'fav') {
          toggleFavorite(info.id);
        } else if (info.kind === 'library') {
          const t = state.tracks.find((x) => x.id === info.id);
          if (t) removeTrack(t);
        }
      } catch (e) {
        webLog(`swipe action failed ${e}`);
      }
    }

    function showSwipeButton(info, rect, dir) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'swipe-action';
      btn.textContent = info.label;
      btn.style.top = `${rect.top}px`;
      btn.style.height = `${rect.height}px`;
      btn.style.width = `${SWIPE_REVEAL}px`;
      btn.style.left = `${dir < 0 ? rect.right - SWIPE_REVEAL : rect.left}px`;
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const infoNow = swipeInfo(swipeRow) || info;
        closeSwipeRow();
        runSwipe(infoNow);
      });
      document.body.appendChild(btn);
      swipeBtn = btn;
    }

    document.addEventListener(
      'pointerdown',
      (ev) => {
        if (ev.pointerType === 'mouse' && ev.button !== 0) return;
        const target = ev.target;
        if (!target || !target.closest) return;
        if (target.closest('.swipe-action')) return;
        const row = target.closest('#track-table .tr, #queue-list .q-row');
        if (!row) {
          closeSwipeRow();
          return;
        }
        if (swipeRow && swipeRow !== row) closeSwipeRow();
        if (target.closest('button, input, select, a, .tr-acts, .tr-check, .q-remove')) return;
        const info = swipeInfo(row);
        if (!info) return;
        swipeDrag = {
          row,
          info,
          id: ev.pointerId,
          startX: ev.clientX,
          startY: ev.clientY,
          rect: row.getBoundingClientRect(),
          active: false,
          dir: 0,
          off: 0,
        };
      },
      { passive: true },
    );

    document.addEventListener(
      'pointermove',
      (ev) => {
        const d = swipeDrag;
        if (!d || d.id !== ev.pointerId) return;
        const dx = ev.clientX - d.startX;
        const dy = ev.clientY - d.startY;
        if (!d.active) {
          if (Math.abs(dx) < 12 || Math.abs(dx) < Math.abs(dy) * 1.2) {
            if (Math.abs(dy) > 14) swipeDrag = null;
            return;
          }
          d.active = true;
          d.dir = dx < 0 ? -1 : 1;
          if (swipeRow && swipeRow !== d.row) closeSwipeRow();
          try {
            d.row.setPointerCapture(ev.pointerId);
          } catch (e) {}
          d.row.style.transition = 'none';
        }
        let off = dx;
        if (d.dir < 0) off = Math.max(-SWIPE_REVEAL - 20, Math.min(0, dx));
        else off = Math.min(SWIPE_REVEAL + 20, Math.max(0, dx));
        d.off = off;
        d.row.style.transform = `translateX(${off}px)`;
      },
      { passive: true },
    );

    const endSwipeDrag = (ev) => {
      const d = swipeDrag;
      if (!d || (ev && d.id !== ev.pointerId)) return;
      swipeDrag = null;
      if (!d.active) return;
      suppressClickUntil = Date.now() + 500;
      if (Math.abs(d.off) >= 48) {
        d.row.style.transition = 'transform .16s ease';
        d.row.style.transform = `translateX(${d.dir * SWIPE_REVEAL}px)`;
        swipeRow = d.row;
        showSwipeButton(d.info, d.rect, d.dir);
      } else {
        d.row.style.transition = 'transform .16s ease';
        d.row.style.transform = '';
        setTimeout(() => {
          d.row.style.transition = '';
        }, 200);
      }
    };
    document.addEventListener('pointerup', endSwipeDrag, { passive: true });
    document.addEventListener('pointercancel', endSwipeDrag, { passive: true });

    // 把长按菜单限制在屏幕内，避免右侧操作被裁掉
    const originalShowMenu = window.showMenu;
    if (typeof originalShowMenu === 'function') {
      window.showMenu = function (x, y, items, opts) {
        const w = window.innerWidth || 360;
        const h = window.innerHeight || 640;
        const safeX = Math.max(8, Math.min(x, w - 170));
        const safeY = Math.max(8, Math.min(y, h - 260));
        return originalShowMenu(safeX, safeY, items, opts);
      };
    }

    window.__androidBack = function () {
      if (root.classList.contains('sidebar-open')) {
        closeDrawer();
        return true;
      }
      const queue = document.querySelector('#queue-panel:not(.hidden)');
      if (queue) {
        document.querySelector('#queue-close')?.click();
        return true;
      }
      const settings = document.querySelector('#settings-modal:not(.hidden)');
      if (settings) {
        document.querySelector('#btn-close-settings')?.click();
        return true;
      }
      const add = document.querySelector('#add-modal:not(.hidden)');
      if (add) {
        document.querySelector('#btn-close-add')?.click();
        return true;
      }
      const editor = document.querySelector('#editor-modal:not(.hidden)');
      if (editor) {
        document.querySelector('#editor-close')?.click();
        return true;
      }
      const crop = document.querySelector('#bg-crop-modal:not(.hidden)');
      if (crop) {
        crop.classList.add('hidden');
        return true;
      }
      const dialog = document.querySelector('#dialog-host:not(.hidden)');
      if (dialog) {
        const cancel =
          dialog.querySelector('.dialog-foot button:not(.primary)') ||
          dialog.querySelector('[data-act="cancel"]');
        if (cancel) cancel.click();
        else dialog.classList.add('hidden');
        return true;
      }
      if (body.classList.contains('now-mode')) {
        document.querySelector('#now-back')?.click();
        return true;
      }
      return false;
    };

    const setScreen = (on) => {
      try {
        bridge?.setKeepScreenOn?.(Boolean(on));
      } catch (e) {}
    };
    document.addEventListener(
      'play',
      () => {
        setScreen(true);
      },
      true,
    );
    document.addEventListener(
      'pause',
      () => {
        setScreen(false);
      },
      true,
    );
    document.addEventListener('ended', () => setScreen(false), true);

  }

  // 脚本在 body 末尾，DOM 已就绪；直接初始化，避免个别 WebView 不触发 DOMContentLoaded
  setupMobileUi();
})();
