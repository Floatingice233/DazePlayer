'use strict';

const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('daze', {
  desktop: true,
  window: {
    minimize: () => ipcRenderer.invoke('win:minimize'),
    toggleMax: () => ipcRenderer.invoke('win:toggle-max'),
    close: () => ipcRenderer.invoke('win:close'),
    isMaximized: () => ipcRenderer.invoke('win:is-max'),
    onState: (cb) => {
      const handler = (_evt, state) => cb(state);
      ipcRenderer.on('win:state', handler);
      return () => ipcRenderer.removeListener('win:state', handler);
    },
  },
  player: {
    /** 把「当前在放什么」告诉主进程（托盘提示与菜单要用） */
    notify: (state) => ipcRenderer.send('player:state', state),
    /** 接收托盘菜单发来的指令：toggle / prev / next */
    onCommand: (cb) => {
      const handler = (_evt, action) => cb(action);
      ipcRenderer.on('player:cmd', handler);
      return () => ipcRenderer.removeListener('player:cmd', handler);
    },
    /** 其他播放器开始/停止播放（Windows 媒体会话检测） */
    onExternalState: (cb) => {
      const handler = (_evt, state) => cb(state);
      ipcRenderer.on('player:external', handler);
      return () => ipcRenderer.removeListener('player:external', handler);
    },
    getExternalState: () => ipcRenderer.invoke('player:external-state'),
  },
  yield: {
    setEnabled: (enabled) => ipcRenderer.invoke('yield:set-enabled', enabled),
  },
  update: {
    check: () => ipcRenderer.invoke('update:check'),
    install: (info) => ipcRenderer.invoke('update:install', info),
  },
  dialog: {
    pickFile: () => ipcRenderer.invoke('dialog:pick-file'),
    pathForFile: (file) => {
      try {
        return webUtils.getPathForFile(file) || '';
      } catch {
        return '';
      }
    },
  },
  backdrop: {
    pick: () => ipcRenderer.invoke('backdrop:pick'),
  },
  editor: {
    open: (trackId) => ipcRenderer.invoke('editor:open', trackId || ''),
  },
  config: {
    open: () => ipcRenderer.invoke('config:open'),
  },
  theme: {
    set: (color) => ipcRenderer.invoke('theme:set', color),
  },
  taskbar: {
    set: (enabled) => ipcRenderer.invoke('taskbar:set', enabled),
    setWidth: (width) => ipcRenderer.invoke('taskbar:set-width', width),
    setFontScale: (scale) => ipcRenderer.invoke('taskbar:set-font-scale', scale),
    setIconScale: (scale) => ipcRenderer.invoke('taskbar:set-icon-scale', scale),
    update: (data) => ipcRenderer.send('taskbar:update', data),
    /** 任务栏歌词上的上一首 / 播放暂停 / 下一首 */
    command: (action) => ipcRenderer.send('taskbar:command', action),
    onLyric: (cb) => {
      const handler = (_evt, data) => cb(data);
      ipcRenderer.on('taskbar:lyric', handler);
      return () => ipcRenderer.removeListener('taskbar:lyric', handler);
    },
  },
});
