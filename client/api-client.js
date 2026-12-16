/*
 * 币安广场直播弹幕助手 (Binance Square Live Danmu Client)
 * Author: 芊羽Wing (https://bnb.fm | https://qianyuwing.com)
 * Copyright (c) 2026 芊羽Wing. All Rights Reserved.
 * Source-Available for Security Audit Only — 未经授权禁止复制、修改、二次打包或商业使用。
 */

'use strict';
const API_BASE = 'https://bnb.fm/api/danmaku/';
const CLIENT_ORIGIN = 'https://bnb.fm';
const headerValue = (headers, name) => { const value = headers[name]; return Array.isArray(value) ? value[0] : value; };
function createApiClient(net, override, networkSession, compatibility = {}) {
  const base = new URL(override || API_BASE);
  if (base.username || base.password || base.hash || base.search) throw new Error('无效的云端服务地址');
  if (base.protocol !== 'https:' && !(base.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(base.hostname))) throw new Error('云端服务地址必须使用 HTTPS');
  if (!base.pathname.endsWith('/')) base.pathname += '/';
  let preferDirect = compatibility.preferDirect === true && !!compatibility.transport;
  const perform = (transport, url, options, timeout, usingDirect) => new Promise((resolve, reject) => {
    const started = Date.now(), transportName = usingDirect ? 'direct-https' : 'chromium-system';
    const route = url.pathname.split('/').at(-1);
    const report = (stage, details = {}) => { try { compatibility.onEvent?.({ route, transport: transportName, stage, elapsedMs: Date.now() - started, ...details }); } catch (_) {} };
    report('start');
    let settled = false, chunks = [], size = 0;
    let request;
    try { request = transport.request({ method: options.method || 'GET', url: url.href, redirect: 'error', useSessionCookies: false, ...(!usingDirect && networkSession ? { session: networkSession } : {}) }); }
    catch (error) { error.transportFailure = true; report('error', { error: error.message }); return reject(error); }
    const finish = (error, result) => { if (settled) return; settled = true; clearTimeout(timer); options.signal?.removeEventListener('abort', abort); report(error ? error.name === 'AbortError' ? 'cancelled' : 'error' : 'success', error ? { error: error.message, code: error.code, status: error.status } : {}); error ? reject(error) : resolve(result); };
    const abort = () => { const error = new Error('请求已取消'); error.name = 'AbortError'; finish(error); request.abort(); };
    const networkFailure = error => { error.transportFailure = true; finish(error); };
    const timer = setTimeout(() => { const error = new Error('云端连接超时，请检查网络后重试（ETIMEDOUT）'); error.code = 'ETIMEDOUT'; networkFailure(error); request.abort(); }, timeout);
    request.setHeader('accept', 'application/json'); request.setHeader('origin', CLIENT_ORIGIN);
    if (usingDirect) request.setHeader('accept-encoding', 'gzip');
    request.on('socket', socket => {
      report('socket', { reused: request.reusedSocket === true });
      if (request.reusedSocket) return;
      socket.once('lookup', (error, _address, family) => report('dns', { family, ...(error ? { code: error.code } : {}) }));
      socket.once('connect', () => report('tcp-connected'));
      socket.once('secureConnect', () => report('tls-connected'));
    });
    if (options.body) request.setHeader('content-type', 'application/json');
    request.on('response', response => {
      report('headers', { status: response.statusCode });
      const compressed = usingDirect && String(headerValue(response.headers, 'content-encoding') || '').toLowerCase() === 'gzip';
      const stream = compressed ? response.pipe(require('node:zlib').createGunzip()) : response;
      if (compressed) stream.on('error', error => { finish(new Error('云端压缩数据异常：' + error.message)); request.abort(); });
      stream.on('data', chunk => { if (settled) return; size += chunk.length; if (size > (options.binary ? 2 : 8) * 1024 * 1024) { finish(new Error('云端响应过大')); request.abort(); if (compressed) stream.destroy(); return; } chunks.push(Buffer.from(chunk)); });
      response.on('error', networkFailure);
      response.on('aborted', () => networkFailure(new Error('云端连接中断，请刷新重试')));
      stream.on('end', () => {
        if (settled) return;
        const body = Buffer.concat(chunks, size); chunks = [];
        if (options.binary && response.statusCode === 200) {
          const type = String(headerValue(response.headers, 'content-type') || '').split(';')[0].trim().toLowerCase();
          if (!body.length || !['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/avif'].includes(type)) return finish(new Error('头像格式无效'));
          return finish(null, { bytes: body, contentType: type });
        }
        let data; try { data = JSON.parse(body.toString('utf8')); if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error(); } catch (_) { if (response.statusCode >= 200 && response.statusCode < 300) return finish(new Error('云端服务返回异常，请稍后重试')); data = {}; }
        if (response.statusCode < 200 || response.statusCode >= 300) {
          const error = new Error(response.statusCode === 404 ? '云端弹幕服务尚未更新，请联系管理员发布新版接口' : String(data.error || `连接失败，请重试（HTTP ${response.statusCode}）`).slice(0, 300));
          error.status = response.statusCode; error.retryAfter = Math.min(3600, Math.max(0, Number(headerValue(response.headers, 'retry-after')) || 0)); return finish(error);
        }
        finish(null, data);
      });
    });
    request.on('error', networkFailure);
    if (options.signal?.aborted) return abort();
    options.signal?.addEventListener('abort', abort, { once: true });
    if (options.body) request.write(JSON.stringify(options.body)); request.end();
  });
  const client = async (route, options = {}) => {
    const url = new URL(route, base);
    if (url.origin !== base.origin || !url.pathname.startsWith(base.pathname)) throw new Error('无效的云端服务路径');
    const directory = url.pathname === base.pathname + 'creators';
    const firstTimeout = directory ? (compatibility.directoryTimeout ?? 5000) : 15000;
    const directTimeout = directory ? (compatibility.directDirectoryTimeout ?? 10000) : 20000;
    const primaryDirect = preferDirect;
    const attempt = usingDirect => perform(usingDirect ? compatibility.transport : net, url, options, usingDirect ? directTimeout : compatibility.transport ? firstTimeout : 35000, usingDirect);
    try { return await attempt(primaryDirect); }
    catch (error) {
      // Only replay read operations, never HTTP errors, cancellations, or TLS
      // validation failures. Both transports enforce the same origin and limits.
      const readOnly = !options.method || options.method === 'GET' || (options.method === 'POST' && url.pathname === base.pathname + 'resolve');
      const certificateError = /CERT|SSL|TLS/i.test(String(error.code || '') + ' ' + error.message);
      if (!compatibility.transport || !readOnly || !error.transportFailure || error.name === 'AbortError' || options.signal?.aborted || certificateError) throw error;
      const data = await attempt(!primaryDirect);
      preferDirect = !primaryDirect;
      return data;
    }
  };
  client.transport = () => preferDirect ? 'direct-https' : 'chromium';
  client.origin = base.origin;
  client.avatar = source => client('avatar?url=' + encodeURIComponent(source), { binary: true });
  return client;
}
module.exports = { createApiClient, API_BASE, CLIENT_ORIGIN };
