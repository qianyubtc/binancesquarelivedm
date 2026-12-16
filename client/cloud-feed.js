/*
 * 币安广场直播弹幕助手 (Binance Square Live Danmu Client)
 * Author: 芊羽Wing (https://bnb.fm | https://qianyuwing.com)
 * Copyright (c) 2026 芊羽Wing. All Rights Reserved.
 * Source-Available for Security Audit Only — 未经授权禁止复制、修改、二次打包或商业使用。
 */

'use strict';
const { EventEmitter } = require('events');
const Core = require('./core');

class CloudFeed extends EventEmitter {
  constructor(request, options = {}) {
    super(); this.request = request; this.delay = options.delay || 2000;
    this.state = { phase: 'idle', room: null, error: '', updatedAt: 0, tipsError: '' };
    this.generation = 0; this.connectionGeneration = 0; this.timer = null; this.controller = null; this.connectController = null;
    this.cursor = '0'; this.tipCursor = ''; this.seenTips = new Set();
    this.failures = 0; this.random = options.random || Math.random;
  }
  publish(update) { Object.assign(this.state, update); this.emit('state', { ...this.state }); }
  async connect(input) {
    const id = Core.parseRoomInput(input); if (!id) throw new Error('请输入有效的直播间 ID 或币安直播链接');
    const token = ++this.connectionGeneration; this.connectController?.abort();
    const controller = new AbortController(); this.connectController = controller;
    this.publish({ connecting: true, connectionStep: 'resolving', connectionError: '' });
    try {
      const resolved = await this.request('resolve', { method: 'POST', body: { input: id }, signal: controller.signal });
      const room = Core.room(resolved.room); if (!room) throw new Error('直播间信息无效，请重试');
      if (!room.is_live) throw new Error('这个直播间已下播，请选择正在直播的房间');
      if (token !== this.connectionGeneration) return null;
      this.publish({ connectionStep: 'syncing' });
      const data = await this.request(`rooms/${id}/feed?tail=1`, { signal: controller.signal });
      if (token !== this.connectionGeneration) return null;
      if (!Core.validCursor(data.cursor) || !/^[a-f0-9]{16}:\d{1,20}$/.test(data.tip_cursor || '')) throw new Error('云端弹幕服务数据格式异常，请联系管理员');
      this.cancelPoll(); this.generation++; this.failures = 0; this.cursor = Core.validCursor(data.cursor) ? data.cursor : '0';
      this.tipCursor = typeof data.tip_cursor === 'string' ? data.tip_cursor : ''; this.seenTips.clear();
      this.state = { phase: 'live', room, error: '', connecting: false, connectionStep: '', connectionError: '', updatedAt: Number(data.updated_at) || Date.now(), tipsError: data.tips_error || '', stats: Core.stats(data.stats) || room.stats, tipTotal: data.tip_total ?? null, tipUpdatedAt: data.tip_updated_at || 0 };
      this.emit('reset', { room, ...data }); this.publish({}); this.schedule(this.delay);
      return room;
    } catch (error) {
      if (token === this.connectionGeneration && error.name !== 'AbortError') this.publish({ connecting: false, connectionStep: '', connectionError: error.message });
      throw error;
    } finally { if (this.connectController === controller) this.connectController = null; }
  }
  schedule(delay) { clearTimeout(this.timer); this.timer = setTimeout(() => this.poll(), delay); }
  cancelPoll() { clearTimeout(this.timer); this.timer = null; this.controller?.abort(); this.controller = null; }
  async poll() {
    const room = this.state.room; if (!room || !['live', 'reconnecting'].includes(this.state.phase)) return;
    const generation = this.generation, controller = new AbortController(); this.controller = controller;
    let delay = this.delay;
    try {
      const data = await this.request(`rooms/${room.content_id}/feed?after=${this.cursor}&tips_after=${encodeURIComponent(this.tipCursor)}`, { signal: controller.signal });
      if (generation !== this.generation) return;
      if (!Core.validCursor(data.cursor) || !/^[a-f0-9]{16}:\d{1,20}$/.test(data.tip_cursor || '') || !Array.isArray(data.messages) || !Array.isArray(data.tips)) throw new Error('云端数据格式异常，正在重试');
      this.failures = 0;
      delay = data.has_more ? 500 : this.delay;
      if (data.tip_reset) this.seenTips.clear();
      const feed = Core.applyFeed(this.cursor, data); this.cursor = feed.cursor;
      const tips = data.tip_reset ? [] : Core.tipEvents(data, this.seenTips);
      if (typeof data.tip_cursor === 'string') this.tipCursor = data.tip_cursor;
      this.publish({ phase: 'live', error: '', updatedAt: Number(data.updated_at) || Date.now(), stats: Core.stats(data.stats), tipsError: data.tips_error || '', tipTotal: data.tip_total ?? null, tipUpdatedAt: Number(data.tip_updated_at) || 0, gap: data.gap === true, tipGap: data.tip_gap === true });
      if (feed.messages.length || tips.length) this.emit('messages', [...feed.messages, ...tips]);
    } catch (error) {
      if (generation !== this.generation || error.name === 'AbortError') return;
      if (error.status === 409) { this.publish({ phase: 'offline', error: '直播已结束', connecting: false }); return; }
      this.failures++;
      const backoff = Math.min(60000, 4000 * 2 ** Math.min(4, this.failures - 1));
      delay = Math.max(Math.round(backoff * (1 + this.random() * .25)), Math.min(3600000, Number(error.retryAfter || 0) * 1000));
      this.publish({ phase: 'reconnecting', error: error.message });
    } finally {
      if (this.controller === controller) this.controller = null;
      if (generation === this.generation && ['live', 'reconnecting'].includes(this.state.phase)) this.schedule(delay);
    }
  }
  disconnect() {
    this.connectionGeneration++; this.connectController?.abort(); this.connectController = null;
    this.generation++; this.cancelPoll(); this.publish({ phase: 'idle', connecting: false, connectionStep: '', connectionError: '', error: '' });
  }
  resume() { if (['live', 'reconnecting'].includes(this.state.phase)) { this.generation++; this.cancelPoll(); this.failures = 0; this.schedule(0); } }
}
module.exports = { CloudFeed };
