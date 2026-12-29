'use strict';

const { contextBridge, ipcRenderer } = require('electron');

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
});
