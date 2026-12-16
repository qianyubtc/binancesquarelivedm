/*
 * 币安广场直播弹幕助手 (Binance Square Live Danmu Client)
 * Author: 芊羽Wing (https://bnb.fm | https://qianyuwing.com)
 * Copyright (c) 2026 芊羽Wing. All Rights Reserved.
 * Source-Available for Security Audit Only — 未经授权禁止复制、修改、二次打包或商业使用。
 */

'use strict';
function safeBounds(screen, value = {}, preserveSize = false) {
  if (!value || typeof value !== 'object') value = {};
  const primary = screen.getPrimaryDisplay().workArea;
  let width = Math.round(Math.max(280, Math.min(1600, Number.isFinite(value.width) ? value.width : 480)));
  let height = Math.round(Math.max(160, Math.min(1600, Number.isFinite(value.height) ? value.height : 410)));
  let x = Math.round(Number.isFinite(value.x) ? value.x : primary.x + primary.width - width - 36);
  let y = Math.round(Number.isFinite(value.y) ? value.y : primary.y + Math.max(36, primary.height - height - 70));
  const display = screen.getDisplayMatching({ x, y, width, height }).workArea;
  if (!preserveSize) { width = Math.min(width, display.width); height = Math.min(height, display.height); }
  // Keep the title bar reachable rather than requiring the whole window to fit.
  // The latter pins a formerly inflated/full-screen overlay in place.
  x = Math.max(display.x - width + 100, Math.min(display.x + display.width - 100, x));
  y = Math.max(display.y, Math.min(display.y + display.height - 44, y));
  return { x, y, width, height };
}
function createOverlayGeometry(window, screen, initialBounds) {
  let requested = { ...initialBounds };
  return {
    update(value) {
      if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('无效的悬浮窗位置');
      const changes = {};
      for (const key of ['x', 'y', 'width', 'height']) {
        if (!Object.hasOwn(value, key)) continue;
        if (!Number.isFinite(value[key])) throw new Error('无效的悬浮窗位置');
        changes[key] = value[key];
      }
      if (!Object.keys(changes).length) return;
      const resizing = Object.hasOwn(changes, 'width') || Object.hasOwn(changes, 'height');
      const { x, y } = window.getBounds();
      const next = safeBounds(screen, { ...requested, x, y, ...changes }, !resizing);
      if (Object.keys(next).every(key => next[key] === requested[key])) return;
      // Windows getBounds() can include rounded DPI/frame insets. Feeding that
      // size back on every move grows the window. setPosition() also internally
      // reads bounds, so always supply our last explicitly requested size.
      window.setBounds(next);
      requested = next;
    },
    reset() { const next = safeBounds(screen); window.setBounds(next); requested = next; },
    snapshot() {
      const { x, y } = window.getBounds();
      return { ...requested, x, y };
    }
  };
}
module.exports = { safeBounds, createOverlayGeometry };
