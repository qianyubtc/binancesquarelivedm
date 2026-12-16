/*
 * 币安广场直播弹幕助手 (Binance Square Live Danmu Client)
 * Author: 芊羽Wing (https://bnb.fm | https://qianyuwing.com)
 * Copyright (c) 2026 芊羽Wing. All Rights Reserved.
 * Source-Available for Security Audit Only — 未经授权禁止复制、修改、二次打包或商业使用。
 */

'use strict';
const fs = require('node:fs');
const path = require('node:path');
function createDiagnostics(directory, metadata) {
  const file = path.join(directory, 'diagnostics.jsonl'), records = [];
  let pending = [], timer, saving;
  const schedule = () => { if (!timer && !saving) { timer = setTimeout(() => { flush(); }, 1000); timer.unref(); } };
  const flush = async () => {
    clearTimeout(timer); timer = null;
    if (saving) { await saving; if (pending.length) return flush(); return; }
    if (!pending.length) return;
    const batch = pending.join('\n') + '\n'; pending = [];
    saving = (async () => {
      await fs.promises.mkdir(directory, { recursive: true });
      const size = await fs.promises.stat(file).then(stat => stat.size, () => 0);
      if (size && size + Buffer.byteLength(batch) > 256 * 1024) await fs.promises.rename(file, file + '.previous');
      await fs.promises.appendFile(file, batch);
    })().catch(() => {}).finally(() => { saving = null; if (pending.length) schedule(); });
    return saving;
  };
  return {
    record(event, details = {}) {
      const safe = Object.fromEntries(Object.entries(details).filter(([, value]) => ['string', 'number', 'boolean'].includes(typeof value)).map(([key, value]) => [key, typeof value === 'string' ? value.slice(0, 1000) : value]));
      const record = { at: new Date().toISOString(), event: String(event).slice(0, 80), ...safe };
      records.push(record); if (records.length > 120) records.shift();
      pending.push(JSON.stringify(record)); if (pending.length > 64) pending.shift(); schedule();
    },
    flush,
    report(current) { return JSON.stringify({ ...metadata, ...current, events: records }, null, 2); }
  };
}
module.exports = { createDiagnostics };
