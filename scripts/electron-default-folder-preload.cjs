'use strict';
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('fixture', { open: () => ipcRenderer.invoke('fixture:open') });
