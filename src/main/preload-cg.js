'use strict';
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('cgApi', {
  onShow: f => ipcRenderer.on('cg:show', (e, d) => f(d)),
  onCaption: f => ipcRenderer.on('cg:caption', (e, d) => f(d)),
  onData: f => ipcRenderer.on('cg:data', (e, d) => f(d)),
  image: p => ipcRenderer.invoke('cg:image', p),
  text: p => ipcRenderer.invoke('cg:text', p),
  sprites: m => ipcRenderer.send('cg:sprites', m),
  error: m => ipcRenderer.send('cg:error', m)
});
