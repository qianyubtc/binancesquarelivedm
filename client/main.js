/*
 * 币安广场直播弹幕助手 (Binance Square Live Danmu Client)
 * Author: 芊羽Wing (https://bnb.fm | https://qianyuwing.com)
 * Copyright (c) 2026 芊羽Wing. All Rights Reserved.
 * Source-Available for Security Audit Only — 未经授权禁止复制、修改、二次打包或商业使用。
 */

'use strict';
const { app, BrowserWindow, ipcMain, screen, net, shell, session, protocol, powerMonitor, clipboard } = require('electron');
const fs = require('fs');
const path = require('path');
const Core = require('./core');
const { CloudFeed } = require('./cloud-feed');
const { createApiClient } = require('./api-client');
const { createLotteryBridge } = require('./lottery');
const { createAvatarCache } = require('./avatar-cache');
const { safeBounds, createOverlayGeometry } = require('./overlay-geometry');
const { createDirectTransport } = require('./direct-transport');
const { createDiagnostics } = require('./diagnostics');
const { isTrustedPage } = require('./window-origin');
const OverlayInteraction = require('./overlay-interaction');
const { createUpdater, isValidVersion } = require('./updater');
protocol.registerSchemesAsPrivileged([{ scheme: 'assistant-avatar', privileges: { standard: true, secure: true } }]);
const DRAW_URL = 'https://bnb.fm/cj';
if (process.env.DANMAKU_USER_DATA_DIR) app.setPath('userData', path.resolve(process.env.DANMAKU_USER_DATA_DIR));
let controlWindow, overlayWindow, overlayGeometry, feed, api, directTransport, diagnostics, lottery, updater, prefs, savingBounds;
let searchController, quitting = false, testSequence = 0;
let messages = [], overlayVisible = false;
let revision = 0;
let messageVersion = 0;
let overlayCapture = false, overlayIgnoringMouse = true;
let overlayLockTab = { ...OverlayInteraction.LOCK_TAB };
// Native drag regions do not reliably deliver mousemove while a transparent
// window ignores mouse events. Hit-test in the main process to make the handle
// reachable even before the renderer has received its first mouse event.
function updateOverlayHitTest() {
  if (!overlayWindow || overlayWindow.isDestroyed()) return;
  if (!overlayVisible) { if (!overlayIgnoringMouse) { overlayIgnoringMouse = true; overlayWindow.setIgnoreMouseEvents(true, { forward: true }); } return; }
  const bounds = overlayWindow.getBounds(), cursor = screen.getCursorScreenPoint();
  const x = cursor.x - bounds.x, y = cursor.y - bounds.y;
  if (prefs.overlayLocked) {
    const tab = OverlayInteraction.lockTabBounds(bounds, screen.getDisplayMatching(bounds).workArea);
    if (Object.keys(tab).some(key => tab[key] !== overlayLockTab[key])) { overlayLockTab = tab; send(overlayWindow, 'state', snapshot(false, false)); }
  }
  const ignore = !OverlayInteraction.acceptsInput({ x, y, width: bounds.width, height: bounds.height, locked: prefs.overlayLocked, capture: overlayCapture, tab: overlayLockTab });
  if (ignore !== overlayIgnoringMouse) { overlayIgnoringMouse = ignore; overlayWindow.setIgnoreMouseEvents(ignore, { forward: true }); }
}
const iconPath = path.join(__dirname, 'assets/app-icon.png');
const configPath = () => path.join(app.getPath('userData'), 'assistant-v4.json');
function loadPreferences() {
  let raw = {}; try { if (fs.statSync(configPath()).size <= 1024 * 1024) raw = JSON.parse(fs.readFileSync(configPath(), 'utf8')); } catch (_) {}
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) raw = {};
  const list = value => (Array.isArray(value) ? value : []).map(Core.room).filter(Boolean);
  return { style: Core.style(raw.style), overlayLocked: raw.overlayLocked === true, favorites: list(raw.favorites).slice(0, 50), recents: list(raw.recents).slice(0, 20), bounds: raw.bounds || null, lastRoom: Core.room(raw.lastRoom), skippedVersion: isValidVersion(raw.skippedVersion) ? String(raw.skippedVersion).trim() : '', hasSettings: raw.version === 4 };
}
function persist() {
  try { fs.mkdirSync(path.dirname(configPath()), { recursive: true }); fs.writeFileSync(configPath() + '.tmp', JSON.stringify({ version: 4, ...prefs }), 'utf8'); fs.renameSync(configPath() + '.tmp', configPath()); }
  catch (error) { console.warn('[设置保存失败]', error.message); send(controlWindow, 'notice', '设置未能保存，请检查用户目录权限'); }
}
function send(window, channel, payload) { if (window && !window.isDestroyed()) window.webContents.send(channel, payload); }
function snapshot(includeMessages = true, includePreferences = true) { return { ...(includePreferences ? { preferences: prefs } : {}), state: feed?.state || { phase: 'idle', room: null }, ...(includeMessages ? { messages } : {}), revision, messageVersion, overlayVisible, overlayLocked: prefs.overlayLocked, overlayLockTab, version: app.getVersion(), platform: process.platform }; }
function broadcastState(includePreferences = false) { const value = snapshot(false, includePreferences === true); send(controlWindow, 'state', value); send(overlayWindow, 'state', value); }
function secureWindow(window) {
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', event => event.preventDefault());
  window.webContents.on('preload-error', (_event, _file, error) => diagnostics?.record('preload-error', { error: error.message }));
}
function diagnosticReport() {
  return diagnostics.report({ transport: api.transport(), connectionPhase: feed.state.phase, overlay: { visible: overlayVisible, locked: prefs.overlayLocked, bounds: overlayGeometry?.snapshot(), nativeDrag: process.platform === 'win32', inputMode: prefs.overlayLocked ? 'unlock-tab-only' : 'toolbar-and-resize', mouseCapture: overlayCapture, lockTab: overlayLockTab }, displays: screen.getAllDisplays().map(display => ({ width: display.size.width, height: display.size.height, scaleFactor: display.scaleFactor })) });
}
function createControlWindow() {
  controlWindow = new BrowserWindow({ width: 410, height: 730, minWidth: 360, minHeight: 560, title: '币安弹幕助手', icon: iconPath, backgroundColor: '#15191f', autoHideMenuBar: true, webPreferences: { preload: path.join(__dirname, 'preload-control.js'), contextIsolation: true, nodeIntegration: false, sandbox: true } });
  secureWindow(controlWindow); controlWindow.setMenu(null); controlWindow.loadFile(path.join(__dirname, 'control.html'));
  controlWindow.on('closed', () => { controlWindow = null; app.quit(); });
}
function createOverlayWindow() {
  const bounds = safeBounds(screen, prefs.bounds);
  overlayWindow = new BrowserWindow({ ...bounds, minWidth: 280, minHeight: 160, transparent: true, frame: false, thickFrame: false, alwaysOnTop: true, resizable: !prefs.overlayLocked, movable: !prefs.overlayLocked, skipTaskbar: true, hasShadow: false, show: false, icon: iconPath, webPreferences: { preload: path.join(__dirname, 'preload-overlay.js'), contextIsolation: true, nodeIntegration: false, sandbox: true } });
  overlayGeometry = createOverlayGeometry(overlayWindow, screen, bounds);
  overlayLockTab = OverlayInteraction.lockTabBounds(bounds, screen.getDisplayMatching(bounds).workArea);
  secureWindow(overlayWindow);
  overlayCapture = false; overlayIgnoringMouse = true;
  overlayWindow.setIgnoreMouseEvents(true, { forward: true }); overlayWindow.setAlwaysOnTop(true, 'screen-saver');
  overlayWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true }); if (process.platform === 'darwin') app.dock?.show();
  overlayWindow.loadFile(path.join(__dirname, 'overlay.html'));
  overlayWindow.webContents.on('did-finish-load', () => { broadcastState(); if (overlayVisible) overlayWindow.showInactive(); });
  const saveBounds = () => { clearTimeout(savingBounds); savingBounds = setTimeout(() => { if (overlayWindow && !overlayWindow.isDestroyed()) { prefs.bounds = overlayGeometry.snapshot(); persist(); } }, 400); };
  overlayWindow.on('move', saveBounds); overlayWindow.on('resize', saveBounds);
  overlayWindow.on('closed', () => { overlayWindow = null; overlayGeometry = null; overlayVisible = false; broadcastState(); });
}
function showOverlay(visible) {
  overlayVisible = !!visible;
  if (visible && (!overlayWindow || overlayWindow.isDestroyed())) createOverlayWindow();
  if (overlayWindow) { if (visible && !overlayWindow.webContents.isLoading()) overlayWindow.showInactive(); else if (!visible) overlayWindow.hide(); }
  if (visible && process.platform === 'darwin') app.dock?.show();
  updateOverlayHitTest(); broadcastState(); return overlayVisible;
}
function deliver(batch, test = false) {
  const accepted = batch.filter(message => message.type !== 'chat' || message.content);
  if (!accepted.length) return;
  messages = messages.concat(accepted).slice(-300);
  if (!test) accepted.filter(message => message.type === 'chat').forEach(message => lottery?.forward(message.name, message.content));
  const delivery = { revision, messageVersion: ++messageVersion, messages: accepted.slice(-300) };
  send(controlWindow, 'messages', delivery); send(overlayWindow, 'messages', delivery);
}
function remember(room) {
  prefs.lastRoom = room;
  prefs.recents = [room, ...prefs.recents.filter(item => room.square_uid ? item.square_uid !== room.square_uid : item.content_id !== room.content_id)].slice(0, 20);
  persist();
  broadcastState(true);
}
function handle(channel, callback, allowOverlay = false) {
  ipcMain.handle(channel, async (event, value) => {
    try {
      const allowedControl = event.sender === controlWindow?.webContents;
      const allowedOverlay = allowOverlay && event.sender === overlayWindow?.webContents;
      const page = allowedControl ? 'control.html' : 'overlay.html';
      if ((!allowedControl && !allowedOverlay) || event.senderFrame !== event.sender.mainFrame || !isTrustedPage(event.senderFrame.url, path.join(__dirname, page))) throw new Error('无效的窗口请求');
      return { ok: true, data: await callback(value, event) };
    }
    catch (error) { diagnostics?.record('ipc-error', { channel, error: error.message }); return { ok: false, error: error.message, status: error.status, retryAfter: error.retryAfter }; }
  });
}
function registerIPC() {
  handle('assistant:get-state', () => snapshot(), true);
  handle('assistant:diagnostics', () => diagnosticReport());
  handle('assistant:copy-diagnostics', () => { const report = diagnosticReport(); clipboard.writeText(report); return report; });
  handle('assistant:search', async ({ query = '', uid = '', liveOnly = true } = {}) => {
    searchController?.abort(); searchController = new AbortController(); const controller = searchController;
    try { return await api(`creators?q=${encodeURIComponent(String(query).slice(0, 200))}&uid=${encodeURIComponent(String(uid).slice(0, 100))}&live=${!uid && liveOnly !== false}`, { signal: controller.signal }); }
    finally { if (searchController === controller) searchController = null; }
  });
  handle('assistant:cancel-search', () => { searchController?.abort(); searchController = null; });
  handle('assistant:connect', async value => {
    const room = await feed.connect(typeof value === 'string' ? value : ''); if (room) { remember(room); showOverlay(true); } return room;
  });
  handle('assistant:disconnect', () => { feed.disconnect(); showOverlay(false); });
  handle('assistant:preferences', value => {
    if (value?.style) prefs.style = Core.style({ ...prefs.style, ...value.style });
    if (Array.isArray(value?.favorites)) prefs.favorites = value.favorites.map(Core.room).filter(Boolean).slice(0, 50);
    prefs.hasSettings = true; persist(); broadcastState(true); return prefs;
  });
  handle('assistant:overlay', visible => showOverlay(visible), true);
  handle('assistant:overlay-lock', locked => {
    if (typeof locked !== 'boolean') throw new Error('无效的锁定状态');
    prefs.overlayLocked = locked;
    overlayCapture = false;
    if (overlayWindow) { overlayWindow.setMovable(!locked); overlayWindow.setResizable(!locked); }
    persist(); updateOverlayHitTest(); broadcastState(true); return locked;
  }, true);
  handle('assistant:reset-bounds', () => {
    if (prefs.overlayLocked) throw new Error('请先解锁悬浮窗，再恢复位置与大小');
    overlayGeometry?.reset(); prefs.bounds = overlayGeometry?.snapshot() || null; persist(); return prefs.bounds;
  }, true);
  handle('assistant:open-draw', async () => { await shell.openExternal(DRAW_URL); });
  handle('assistant:update-state', () => updater?.snapshot() || null);
  handle('assistant:check-update', () => updater.check({ manual: true }));
  handle('assistant:download-update', () => updater.download());
  handle('assistant:cancel-update', () => updater.cancelDownload());
  handle('assistant:install-update', () => updater.install());
  handle('assistant:skip-update', () => updater.skip());
  handle('assistant:open-download-page', () => updater.openDownloadPage());
  handle('assistant:show-control', () => { controlWindow?.show(); controlWindow?.focus(); }, true);
  handle('assistant:test', kind => {
    showOverlay(true); testSequence++;
    const batch = kind === 'tip' ? [{ id: `test:${testSequence}`, type: 'tip', name: '测试观众', amount: '5', received_at: Date.now(), test: true }] : [{ seq: `test:${testSequence}`, type: 'chat', name: '测试观众', content: '这是一条测试弹幕，长消息会自动换行。祝大家直播顺利！', received_at: Date.now(), test: true }];
    deliver(batch, true);
  });
  handle('overlay:bounds', (value, event) => { if (event.sender !== overlayWindow?.webContents || !overlayWindow) return; if (prefs.overlayLocked) throw new Error('悬浮窗已锁定，请先解锁'); overlayGeometry.update(value); }, true);
  handle('overlay:get-bounds', (_value, event) => { if (event.sender === overlayWindow?.webContents) return overlayWindow.getBounds(); }, true);
  ipcMain.on('overlay:interactive', (event, interactive) => { if (event.sender === overlayWindow?.webContents && event.senderFrame === event.sender.mainFrame && isTrustedPage(event.senderFrame.url, path.join(__dirname, 'overlay.html'))) { overlayCapture = !prefs.overlayLocked && interactive === true; updateOverlayHitTest(); } });
}
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { controlWindow?.show(); controlWindow?.focus(); });
  app.whenReady().then(async () => {
    const metadata = { version: app.getVersion(), platform: process.platform, arch: process.arch, system: require('node:os').release(), electron: process.versions.electron, node: process.versions.node };
    diagnostics = createDiagnostics(app.getPath('userData'), metadata); diagnostics.record('startup', metadata);
    prefs = loadPreferences();
    const network = session.fromPartition('danmaku-network'); await network.setProxy({ mode: 'system' });
    directTransport = createDirectTransport();
    api = createApiClient(net, process.env.DANMAKU_API_BASE, network, { transport: directTransport, preferDirect: process.platform === 'win32', onEvent: event => { if (event.route !== 'avatar' || event.stage === 'error') diagnostics.record('network', event); } }); feed = new CloudFeed(api);
    network.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] }, (details, callback) => { let allowed = false; try { allowed = new URL(details.url).origin === api.origin; } catch (_) {} callback({ cancel: !allowed }); });
    session.defaultSession.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] }, (_details, callback) => callback({ cancel: true }));
    const avatars = createAvatarCache(source => api.avatar(source));
    protocol.handle('assistant-avatar', async request => {
      const source = Core.avatarSourceFromURL(request.url);
      if (request.method !== 'GET' || !source) return new Response('', { status: 400 });
      try { const image = await avatars.get(source); return new Response(image.bytes, { headers: { 'Content-Type': image.contentType, 'Cache-Control': 'public, max-age=86400', 'X-Content-Type-Options': 'nosniff' } }); }
      catch (error) { if (!app.isPackaged) console.warn('[头像代理]', error.message); return new Response('', { status: 404 }); }
    });
    if (process.env.DANMAKU_ENABLE_LEGACY_LOTTERY === '1') { lottery = createLotteryBridge(); lottery.start(); }
    feed.on('reset', () => { revision++; messageVersion = 0; messages = []; broadcastState(); }); feed.on('messages', batch => deliver(batch)); feed.on('state', broadcastState);
    powerMonitor.on('resume', () => feed.resume());
    session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
    session.defaultSession.setPermissionCheckHandler(() => false); network.setPermissionCheckHandler(() => false);
    registerIPC();
    updater = createUpdater({
      api,
      currentVersion: app.getVersion(),
      platform: process.platform,
      net,
      directTransport,
      networkSession: network,
      onState: updateState => send(controlWindow, 'update', updateState),
      onLog: (stage, details) => diagnostics?.record('updater', { stage, ...details }),
      openExternal: url => shell.openExternal(url),
      openPath: filePath => shell.openPath(filePath),
      quitApp: () => app.quit(),
      getSkippedVersion: () => prefs?.skippedVersion || '',
      setSkippedVersion: version => {
        if (!prefs || !isValidVersion(version)) return;
        prefs.skippedVersion = version;
        persist();
      }
    });
    createControlWindow();
    if (process.env.DANMAKU_DISABLE_AUTO_UPDATE !== '1') updater.startAutoCheck();
    setInterval(updateOverlayHitTest, 50).unref();
    app.on('activate', () => { if (controlWindow) { controlWindow.show(); controlWindow.focus(); } else if (!quitting) createControlWindow(); });
  });
  app.on('before-quit', () => { quitting = true; clearTimeout(savingBounds); if (overlayWindow && !overlayWindow.isDestroyed()) { prefs.bounds = overlayGeometry.snapshot(); persist(); } updater?.stop(); feed?.disconnect(); searchController?.abort(); directTransport?.close(); lottery?.close(); });
  app.on('window-all-closed', () => app.quit());
}
