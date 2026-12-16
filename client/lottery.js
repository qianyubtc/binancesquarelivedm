/*
 * 币安广场直播弹幕助手 (Binance Square Live Danmu Client)
 * Author: 芊羽Wing (https://bnb.fm | https://qianyuwing.com)
 * Copyright (c) 2026 芊羽Wing. All Rights Reserved.
 * Source-Available for Security Audit Only — 未经授权禁止复制、修改、二次打包或商业使用。
 */

'use strict';
const { WebSocket, WebSocketServer } = require('ws');
const http = require('http');
// Preserve the existing wheel protocol for local companion tools.
function createLotteryBridge() {
  const source = '币安', sources = new Set();
  let host = false, closed = false, server, sockets, peer, retry, flushTimer, buffer = [], keyword = '猪脚饭';
  const state = { collecting: false, participants: [], round: 1 }, participants = new Set();
  const broadcast = data => { const payload = JSON.stringify(data); sockets?.clients.forEach(client => { if (client.readyState === WebSocket.OPEN && client.role !== 'peer') client.send(payload); }); };
  const flush = () => { clearTimeout(flushTimer); flushTimer = null; if (!buffer.length) return; broadcast({ type: 'join_batch', entries: buffer, total: state.participants.length }); buffer = []; };
  function chat(username, text, from = source) {
    if (!state.collecting || typeof username !== 'string' || username.length > 160 || typeof text !== 'string' || text.length > 4096 || !text.includes(keyword) || participants.has(username) || participants.size >= 50000) return;
    participants.add(username); const item = { username, source: from }; state.participants.push(item); buffer.push(item);
    if (!flushTimer) flushTimer = setTimeout(flush, 150);
  }
  function client() {
    if (closed) return;
    peer = new WebSocket('ws://127.0.0.1:3000');
    peer.on('open', () => peer.send(JSON.stringify({ type: 'identify', source })));
    peer.on('error', () => {}); peer.on('close', () => { peer = null; if (!closed) retry = setTimeout(start, 2000); });
  }
  function start() {
    if (closed) return;
    server = http.createServer({ headersTimeout: 5000, requestTimeout: 10000 }, (_request, response) => { response.writeHead(404); response.end(); });
    sockets = new WebSocketServer({ server, maxPayload: 65536, perMessageDeflate: false, verifyClient: info => (!info.origin || ['http://127.0.0.1:3000', 'http://localhost:3000'].includes(info.origin)) && sockets.clients.size < 16 });
    server.once('error', error => { host = false; sockets.close(); if (error.code === 'EADDRINUSE' && process.env.DANMAKU_LEGACY_PEER === '1') client(); else console.warn('[抽奖联动]', error.message); });
    server.listen(3000, '127.0.0.1', () => { host = true; sources.add(source); });
    sockets.on('connection', socket => {
      socket.role = 'browser';
      const timer = setTimeout(() => {
        if (socket.readyState !== WebSocket.OPEN || socket.role !== 'browser') return;
        socket.send(JSON.stringify({ type: 'state', ...state, keyword }));
        sources.forEach(from => socket.send(JSON.stringify({ type: 'source_status', source: from, connected: true, role: from === source ? 'host' : 'peer' })));
      }, 80);
      socket.on('message', raw => {
        let data; try { data = JSON.parse(raw); } catch (_) { return; }
        if (!data || typeof data !== 'object') return;
        if (data.type === 'identify') { clearTimeout(timer); socket.role = 'peer'; socket.source = String(data.source || 'unknown').slice(0, 80); sources.add(socket.source); broadcast({ type: 'source_status', source: socket.source, connected: true, role: 'peer' }); return; }
        if (data.type === 'chat' && socket.role === 'peer') { chat(data.username, data.text, socket.source); return; }
        if (socket.role !== 'browser') return;
        if (['start', 'set_keyword'].includes(data.type) && typeof data.keyword === 'string' && data.keyword.trim()) { keyword = data.keyword.slice(0, 200); broadcast({ type: 'keyword', keyword }); }
        if (data.type === 'start' || data.type === 'stop') { if (data.type === 'stop') flush(); state.collecting = data.type === 'start'; broadcast({ type: 'state_change', collecting: state.collecting }); }
        if (data.type === 'new_round') { clearTimeout(flushTimer); flushTimer = null; buffer = []; participants.clear(); state.participants = []; state.collecting = false; state.round++; broadcast({ type: 'new_round', round: state.round }); }
      });
      socket.on('error', () => {});
      socket.on('close', () => { clearTimeout(timer); if (socket.role === 'peer' && socket.source) { sources.delete(socket.source); broadcast({ type: 'source_status', source: socket.source, connected: false }); } });
    });
  }
  return {
    start,
    forward(username, text) { if (host) chat(username, text); else if (peer?.readyState === WebSocket.OPEN) peer.send(JSON.stringify({ type: 'chat', username, text })); },
    close() { closed = true; clearTimeout(retry); clearTimeout(flushTimer); peer?.terminate(); sockets?.clients.forEach(socket => socket.terminate()); sockets?.close(); try { server?.close(); } catch (_) {} }
  };
}
module.exports = { createLotteryBridge };
