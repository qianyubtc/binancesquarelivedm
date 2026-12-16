/*
 * 币安广场直播弹幕助手 (Binance Square Live Danmu Client)
 * Author: 芊羽Wing (https://bnb.fm | https://qianyuwing.com)
 * Copyright (c) 2026 芊羽Wing. All Rights Reserved.
 * Source-Available for Security Audit Only — 未经授权禁止复制、修改、二次打包或商业使用。
 */

const { contextBridge, ipcRenderer } = require('electron');
const invoke = channel => async value => { const result = await ipcRenderer.invoke(channel, value); if (!result.ok) throw new Error(result.error); return result.data; };
contextBridge.exposeInMainWorld('overlayAPI', {
  getState: invoke('assistant:get-state'), onState: callback => ipcRenderer.on('state', (_event, value) => callback(value)), onMessages: callback => ipcRenderer.on('messages', (_event, value) => callback(value)),
  setInteractive: value => ipcRenderer.send('overlay:interactive', value), hide: () => invoke('assistant:overlay')(false), showControl: invoke('assistant:show-control'), setBounds: invoke('overlay:bounds'), getBounds: invoke('overlay:get-bounds'), resetBounds: invoke('assistant:reset-bounds'), setOverlayLocked: invoke('assistant:overlay-lock')
});
