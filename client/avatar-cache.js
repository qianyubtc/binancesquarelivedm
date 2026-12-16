/*
 * 币安广场直播弹幕助手 (Binance Square Live Danmu Client)
 * Author: 芊羽Wing (https://bnb.fm | https://qianyuwing.com)
 * Copyright (c) 2026 芊羽Wing. All Rights Reserved.
 * Source-Available for Security Audit Only — 未经授权禁止复制、修改、二次打包或商业使用。
 */

'use strict';
const Core = require('./core');
function createAvatarCache(fetchImage, options = {}) {
  const cache = new Map(), pending = new Map(), failures = new Map(), queue = [];
  const maxBytes = options.maxBytes || 16 * 1024 * 1024;
  let bytes = 0, active = 0;
  function pump() {
    while (active < 4 && queue.length) {
      const job = queue.shift(); active++;
      Promise.resolve().then(() => fetchImage(job.source)).then(value => {
        if (!value?.bytes?.length || value.bytes.length > 2 * 1024 * 1024) throw new Error('头像无效');
        cache.set(job.source, { ...value, expires: Date.now() + 86400000 }); bytes += value.bytes.length;
        while (cache.size > 128 || bytes > maxBytes) { const key = cache.keys().next().value; bytes -= cache.get(key).bytes.length; cache.delete(key); }
        job.resolve(value);
      }).catch(error => { failures.set(job.source, Date.now() + 30000); while (failures.size > 256) failures.delete(failures.keys().next().value); job.reject(error); }).finally(() => { active--; pending.delete(job.source); pump(); });
    }
  }
  return {
    get(source) {
      const clean = Core.avatarSource(source); if (!clean) return Promise.reject(new Error('头像地址不受支持'));
      const hit = cache.get(clean);
      if (hit && hit.expires > Date.now()) { cache.delete(clean); cache.set(clean, hit); return Promise.resolve(hit); }
      if (hit) { bytes -= hit.bytes.length; cache.delete(clean); }
      if ((failures.get(clean) || 0) > Date.now()) return Promise.reject(new Error('头像暂时不可用'));
      if (pending.has(clean)) return pending.get(clean);
      if (queue.length >= 128) return Promise.reject(new Error('头像队列繁忙'));
      const task = new Promise((resolve, reject) => queue.push({ source: clean, resolve, reject })); pending.set(clean, task); pump(); return task;
    },
    stats: () => ({ entries: cache.size, bytes, active, queued: queue.length })
  };
}
module.exports = { createAvatarCache };
