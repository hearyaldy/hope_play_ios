'use strict';
const { contextBridge, ipcRenderer, webUtils } = require('electron');
const CALLS = new Set(['init', 'about', 'channel:add', 'channel:remove', 'channel:patch', 'cmd', 'watch', 'listen', 'media:pick', 'media:add', 'media:frame', 'media:info', 'folder:list', 'desk:show', 'desk:init', 'desk:channels', 'desk:save', 'desk:send', 'desk:done', 'pick:folder', 'pick:file', 'playlist:open', 'playlist:save', 'devices', 'addresses', 'ndi:find', 'image:read', 'settings', 'logs:open', 'captions:status', 'captions:make', 'captions:cancel', 'captions:read', 'captions:write']);
const EVENTS = new Set(['status', 'preview', 'clean', 'inputPreview', 'sound', 'system', 'captions', 'log', 'asrun', 'incoming']);
contextBridge.exposeInMainWorld('api', {
  call: (name, arg) => CALLS.has(name) ? ipcRenderer.invoke(name, arg) : Promise.reject(new Error('Unknown call')),
  on: (name, f) => { if (EVENTS.has(name)) ipcRenderer.on(name, (e, d) => f(d)); },
  pathOf: file => webUtils.getPathForFile(file)
});
