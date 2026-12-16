/*
 * 币安广场直播弹幕助手 (Binance Square Live Danmu Client)
 * Author: 芊羽Wing (https://bnb.fm | https://qianyuwing.com)
 * Copyright (c) 2026 芊羽Wing. All Rights Reserved.
 * Source-Available for Security Audit Only — 未经授权禁止复制、修改、二次打包或商业使用。
 */

(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.OverlayInteraction = api;
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  'use strict';
  const LOCK_TAB = Object.freeze({ left: 0, top: 8, width: 28, height: 36 });
  function lockTabBounds(bounds, workArea) {
    // Keep the small unlock tab reachable when part of the overlay is offscreen.
    const left = Math.max(0, Math.min(bounds.width - LOCK_TAB.width, workArea.x - bounds.x));
    const top = Math.max(LOCK_TAB.top, Math.min(bounds.height - LOCK_TAB.height, workArea.y - bounds.y + LOCK_TAB.top));
    return { ...LOCK_TAB, left, top };
  }
  function acceptsInput({ x, y, width, height, locked = false, capture = false, tab = LOCK_TAB }) {
    const inside = x >= 0 && x < width && y >= 0 && y < height;
    // Locking must win over stale history/gesture capture from the renderer.
    if (locked) return inside && x >= tab.left && x < tab.left + tab.width && y >= tab.top && y < tab.top + tab.height;
    if (capture) return true;
    return inside && (y < 44 || (x >= width - 40 && y >= height - 40));
  }
  return { LOCK_TAB, lockTabBounds, acceptsInput };
});
