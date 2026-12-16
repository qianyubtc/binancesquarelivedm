/*
 * 币安广场直播弹幕助手 (Binance Square Live Danmu Client)
 * Author: 芊羽Wing (https://bnb.fm | https://qianyuwing.com)
 * Copyright (c) 2026 芊羽Wing. All Rights Reserved.
 * Source-Available for Security Audit Only — 未经授权禁止复制、修改、二次打包或商业使用。
 */

(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.DanmakuCore = api;
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  'use strict';
  const DEFAULT_STYLE = Object.freeze({ mode: 'bubble', fontSize: 22, opacity: 72, textColor: '#f3f5f7', nickColor: '#f5c541', showAvatars: false, tipEnabled: true, soundEnabled: false, volume: 40, largeTipThreshold: 50 });
  const validCursor = value => typeof value === 'string' && /^\d{1,24}$/.test(value);
  const validID = value => typeof value === 'string' && /^[1-9]\d{0,23}$/.test(value);
  const clamp = (value, min, max, fallback) => Number.isFinite(Number(value)) ? Math.min(max, Math.max(min, Number(value))) : fallback;
  const color = (value, fallback) => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value : fallback;
  function style(input = {}) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) input = {};
    return {
      mode: input.mode === 'panel' ? 'panel' : 'bubble',
      fontSize: Math.round(clamp(input.fontSize, 14, 48, DEFAULT_STYLE.fontSize)),
      opacity: Math.round(clamp(input.opacity, 0, 100, DEFAULT_STYLE.opacity)),
      textColor: color(input.textColor, DEFAULT_STYLE.textColor), nickColor: color(input.nickColor, DEFAULT_STYLE.nickColor),
      showAvatars: input.showAvatars === true, tipEnabled: input.tipEnabled !== false,
      soundEnabled: input.soundEnabled === true, volume: Math.round(clamp(input.volume, 0, 100, DEFAULT_STYLE.volume)),
      largeTipThreshold: clamp(input.largeTipThreshold, 0, 1000000, DEFAULT_STYLE.largeTipThreshold)
    };
  }
  function parseRoomInput(value) {
    if (typeof value !== 'string' || value.length > 2048) return '';
    const raw = value.trim(); if (validID(raw)) return raw;
    try {
      const url = new URL(raw), host = url.hostname.toLowerCase();
      if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || !(host === 'binance.com' || host.endsWith('.binance.com')) || !/\/square\/(live|audio)(?:\/|$)/.test(url.pathname)) return '';
      const id = url.searchParams.get('id') || url.searchParams.get('contentId') || '';
      return validID(id) ? id : '';
    } catch (_) { return ''; }
  }
  function avatarSource(value) {
    try {
      const url = new URL(value);
      if (typeof value !== 'string' || value.length > 2048 || url.protocol !== 'https:' || url.username || url.password || url.port) return '';
      const host = url.hostname.toLowerCase();
      if (!['public.bnbstatic.com', 'public.nftstatic.com'].includes(host) || !/^\/(image|static\/nft)\//.test(url.pathname) || !/\.(?:png|jpe?g|gif|webp|avif)$/i.test(url.pathname)) return '';
      if (host === 'public.nftstatic.com') { if (!url.pathname.startsWith('/static/nft/')) return ''; url.hostname = 'public.bnbstatic.com'; }
      url.search = ''; url.hash = ''; return url.href;
    } catch (_) { return ''; }
  }
  function avatarSourceFromURL(value) {
    try { const url = new URL(value); if (url.protocol !== 'assistant-avatar:' || url.hostname !== 'image' || url.pathname !== '/' || url.username || url.password || url.port || [...url.searchParams].length !== 1) return ''; return avatarSource(url.searchParams.get('url')); } catch (_) { return ''; }
  }
  function avatarURL(value) {
    const source = avatarSource(value) || avatarSourceFromURL(value);
    return source ? 'assistant-avatar://image/?url=' + encodeURIComponent(source) : '';
  }
  function room(value) {
    if (!value || !validID(String(value.content_id || ''))) return null;
    return { content_id: String(value.content_id), square_uid: String(value.square_uid || '').slice(0, 100), name: String(value.name || '币安直播间').slice(0, 160), title: String(value.title || '').slice(0, 500), avatar: avatarURL(value.avatar), is_live: value.is_live === true, stats: stats(value.stats) };
  }
  function stats(value) { if (!value || typeof value !== 'object') return null; const result = {}; for (const key of ['online', 'chat_count', 'tip_amount', 'updated_at', 'tip_updated_at']) result[key] = typeof value[key] === 'number' && Number.isFinite(value[key]) && value[key] >= 0 ? value[key] : null; return result; }
  function applyFeed(cursor, response = {}) {
    if (!validCursor(cursor)) cursor = '0';
    let next = BigInt(cursor); const messages = [];
    const rows = (Array.isArray(response.messages) ? response.messages : []).filter(message => message && validCursor(message.seq) && BigInt(message.seq) > next).sort((a, b) => BigInt(a.seq) < BigInt(b.seq) ? -1 : BigInt(a.seq) > BigInt(b.seq) ? 1 : 0);
    for (const message of rows) {
      if (BigInt(message.seq) <= next) continue;
      next = BigInt(message.seq);
      messages.push({ seq: message.seq, name: String(message.name || message.username || '观众'), content: String(message.content || ''), user_id: String(message.user_id || ''), avatar: avatarURL(message.avatar), received_at: Date.now(), type: 'chat' });
    }
    if (validCursor(response.cursor) && BigInt(response.cursor) > next) next = BigInt(response.cursor);
    return { cursor: String(next), messages };
  }
  function formatAmount(value) {
    if (value === null || value === undefined || value === '') return '—';
    if (typeof value === 'string' && /^\d+(?:\.\d{1,18})?$/.test(value)) {
      const [integer, rawFraction = ''] = value.split('.');
      const whole = integer.replace(/^0+(?=\d)/, '').replace(/\B(?=(\d{3})+(?!\d))/g, ',');
      const fraction = rawFraction.replace(/0+$/, ''); return whole + (fraction ? '.' + fraction : '');
    }
    const number = Number(value); if (!Number.isFinite(number) || number < 0) return '—';
    return number.toLocaleString('zh-CN', { maximumFractionDigits: 8 });
  }
  function tipEvents(response, seen) {
    const output = [];
    for (const item of Array.isArray(response.tips) ? response.tips : []) {
      if (!item || typeof item !== 'object') continue;
      if (typeof item.id !== 'string' || !/^[a-f0-9]{16}:\d{1,20}$/.test(item.id) || seen.has(item.id) || !Number.isFinite(Number(item.amount)) || Number(item.amount) <= 0) continue;
      seen.add(item.id); output.push({ id: item.id, amount: String(item.amount), name: String(item.name || ''), avatar: avatarURL(item.avatar), type: 'tip', received_at: Number(item.observed_at) || Date.now() });
    }
    while (seen.size > 1000) seen.delete(seen.values().next().value);
    return output;
  }
  return { DEFAULT_STYLE, style, validCursor, validID, parseRoomInput, avatarURL, avatarSource, avatarSourceFromURL, stats, room, applyFeed, formatAmount, tipEvents };
});
