/*
 * 币安广场直播弹幕助手 (Binance Square Live Danmu Client)
 * Author: 芊羽Wing (https://bnb.fm | https://qianyuwing.com)
 * Copyright (c) 2026 芊羽Wing. All Rights Reserved.
 * Source-Available for Security Audit Only — 未经授权禁止复制、修改、二次打包或商业使用。
 */

const { contextBridge, ipcRenderer } = require('electron');
const invoke = channel => async value => {
  const result = await ipcRenderer.invoke(channel, value);
  if (!result.ok) { const error = new Error(result.error); error.status = result.status; error.retryAfter = result.retryAfter; throw error; }
  return result.data;
};
const listen = channel => callback => { const handler = (_event, value) => callback(value); ipcRenderer.on(channel, handler); return () => ipcRenderer.removeListener(channel, handler); };
contextBridge.exposeInMainWorld('api', {
  getState: invoke('assistant:get-state'), search: invoke('assistant:search'), cancelSearch: invoke('assistant:cancel-search'), connect: invoke('assistant:connect'), disconnect: invoke('assistant:disconnect'),
  updatePreferences: invoke('assistant:preferences'), setOverlayVisible: invoke('assistant:overlay'), setOverlayLocked: invoke('assistant:overlay-lock'), resetBounds: invoke('assistant:reset-bounds'), openDraw: invoke('assistant:open-draw'), test: invoke('assistant:test'),
  diagnostics: invoke('assistant:diagnostics'), copyDiagnostics: invoke('assistant:copy-diagnostics'),
  getUpdateState: invoke('assistant:update-state'), checkUpdate: invoke('assistant:check-update'), downloadUpdate: invoke('assistant:download-update'), cancelUpdate: invoke('assistant:cancel-update'), installUpdate: invoke('assistant:install-update'), skipUpdate: invoke('assistant:skip-update'), openDownloadPage: invoke('assistant:open-download-page'),
  onState: listen('state'), onMessages: listen('messages'), onNotice: listen('notice'), onUpdate: listen('update')
});
