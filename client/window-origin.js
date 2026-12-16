/*
 * 币安广场直播弹幕助手 (Binance Square Live Danmu Client)
 * Author: 芊羽Wing (https://bnb.fm | https://qianyuwing.com)
 * Copyright (c) 2026 芊羽Wing. All Rights Reserved.
 * Source-Available for Security Audit Only — 未经授权禁止复制、修改、二次打包或商业使用。
 */

'use strict';
const path = require('node:path');
const { fileURLToPath } = require('node:url');
function isTrustedPage(value, expectedPath, platform = process.platform) {
  try {
    const url = new URL(value);
    if (url.protocol !== 'file:' || url.search || url.hash) return false;
    // Node and Chromium encode valid filename characters differently (notably
    // '~' in Windows short paths). Compare decoded local paths, not URL text.
    const actualPath = fileURLToPath(url, { windows: platform === 'win32' });
    return platform === 'win32'
      ? path.win32.normalize(actualPath).toLowerCase() === path.win32.normalize(expectedPath).toLowerCase()
      : path.posix.normalize(actualPath) === path.posix.normalize(expectedPath);
  } catch (_) { return false; }
}
module.exports = { isTrustedPage };
