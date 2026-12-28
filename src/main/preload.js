'use strict';
const { contextBridge, ipcRenderer, webUtils } = require('electron');
const CALLS = new Set(['look', 'update:pick', 'update:start', 'graphics:adapt', 'preflight', 'schedule:outlook', 'recover', 'library:list', 'library:watch', 'library:hash', 'library:history', 'report:save', 'monitor:gpu', 'monitor:displays', 'monitor:fullscreen', 'monitor:show', 'init', 'about', 'channel:lock', 'channel:add', 'channel:remove', 'channel:patch', 'cmd', 'watch', 'listen', 'media:pick', 'media:add', 'media:frame', 'media:info', 'folder:list', 'desk:show', 'desk:init', 'desk:channels', 'desk:save', 'desk:send', 'desk:done', 'pick:folder', 'pick:file', 'group:save', 'group:load', 'playlist:inspect', 'playlist:versions', 'playlist:recover', 'playlist:open', 'playlist:save', 'targets:save', 'targets:read', 'graphics:save', 'graphics:load', 'devices', 'addresses', 'ndi:find', 'image:read', 'settings', 'logs:open', 'captions:status', 'captions:make', 'captions:cancel', 'captions:read', 'captions:write', 'ffmpeg:recheck', 'ffmpeg:install']);
const EVENTS = new Set(['look', 'library:changed', 'backup:error', 'monitor:list', 'status', 'preview', 'clean', 'inputPreview', 'sound', 'system', 'captions', 'log', 'asrun', 'incoming', 'ffmpegInstall']);
contextBridge.exposeInMainWorld('api', {
  call: (name, arg) => CALLS.has(name) ? ipcRenderer.invoke(name, arg) : Promise.reject(new Error('Unknown call')),
  on: (name, f) => { if (EVENTS.has(name)) ipcRenderer.on(name, (e, d) => f(d)); },
  pathOf: file => webUtils.getPathForFile(file)
});
