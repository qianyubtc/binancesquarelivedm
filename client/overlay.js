/*
 * 币安广场直播弹幕助手 (Binance Square Live Danmu Client)
 * Author: 芊羽Wing (https://bnb.fm | https://qianyuwing.com)
 * Copyright (c) 2026 芊羽Wing. All Rights Reserved.
 * Source-Available for Security Audit Only — 未经授权禁止复制、修改、二次打包或商业使用。
 */

'use strict';
(() => {
  const $ = id => document.getElementById(id), Core = window.DanmakuCore, Interaction = window.OverlayInteraction, api = window.overlayAPI;
  const container = $('messages'), scroller = $('message-scroll');
  let style = Core.style(), history = false, scrolled = false, unread = 0, interactive = false, resizing = false, dragging = false, roomID, lastKey = '', pinnedTimer;
  let streamRevision = -1, streamVersion = -1, messageCount = 0, styleKey = '';
  let noticeUntil = 0;
  function overlayNotice(text, duration = 3000) { noticeUntil = Date.now() + duration; $('overlay-hint').textContent = text; }
  let locked = false, nativeDrag = false, resetting = false, lockBusy = false, focusAfterLock = null, stopGesture, lockTab = Interaction.LOCK_TAB;
  function setInteractive(value) { if (interactive === value) return; interactive = value; document.body.classList.toggle('interactive', value); }
  function syncCapture() { api.setInteractive(!locked && (history || resizing || dragging)); }
  const passthroughHint = () => locked ? '已锁定 · 鼠标穿透' : '鼠标穿透';
  function setLocked(value) {
    const changed = locked !== (value === true);
    const focusFromKeyboard = changed && (focusAfterLock === (value === true) || (locked ? $('lock-drawer-tab') : $('lock-overlay')).matches(':focus-visible'));
    locked = value === true;
    if (locked) { stopGesture?.(); if (history) latest(); setInteractive(false); }
    document.body.classList.toggle('is-locked', locked);
    $('drag-handle').inert = locked; $('drag-handle').setAttribute('aria-hidden', String(locked));
    $('lock-drawer-tab').hidden = !locked;
    $('lock-drawer').hidden = !locked;
    if (focusFromKeyboard) { focusAfterLock = null; requestAnimationFrame(() => (locked ? $('lock-drawer-tab') : $('lock-overlay')).focus({ preventScroll: true })); }
    $('lock-overlay').textContent = locked ? '解锁' : '锁定';
    $('lock-overlay').setAttribute('aria-pressed', String(locked));
    $('lock-overlay').setAttribute('aria-label', locked ? '解锁悬浮窗位置与大小' : '锁定悬浮窗位置与大小');
    $('lock-overlay').title = locked ? '已锁定位置与大小，点击解锁' : '锁定位置与大小，防止误触';
    $('drag-label').textContent = locked ? '已锁定' : '⠿ 拖动';
    $('drag-label').title = locked ? '点击右侧解锁后可拖动' : '按住这里拖动悬浮窗';
    $('resize-grip').hidden = locked; $('resize-grip').disabled = locked;
    $('reset-overlay').disabled = locked || resetting;
    $('reset-overlay').title = locked ? '请先解锁，再恢复默认位置与大小' : '恢复默认位置与大小';
  }
  async function changeLock(value) {
    if (lockBusy) return;
    const source = value ? $('lock-overlay') : $('lock-drawer-tab');
    focusAfterLock = source.matches(':focus-visible') ? value : null;
    lockBusy = true; source.disabled = true;
    try { await api.setOverlayLocked(value); } catch (error) { focusAfterLock = null; overlayNotice(error.message, 5000); }
    finally { lockBusy = false; $('lock-overlay').disabled = false; $('lock-drawer-tab').disabled = false; }
  }
  $('lock-overlay').onclick = () => changeLock(true);
  $('lock-drawer-tab').onclick = () => changeLock(false);
  $('reset-overlay').onclick = async () => {
    if (locked || resetting) return;
    resetting = true; $('reset-overlay').disabled = true; stopGesture?.();
    try { await api.resetBounds(); overlayNotice('已恢复默认位置与大小'); }
    catch (error) { overlayNotice(error.message, 5000); }
    finally { resetting = false; $('reset-overlay').disabled = locked; }
  };
  document.addEventListener('mousemove', event => { if (resizing || dragging || history) return; setInteractive(Interaction.acceptsInput({ x: event.clientX, y: event.clientY, width: innerWidth, height: innerHeight, locked, tab: lockTab })); });
  document.addEventListener('mouseleave', () => { if (!history && !resizing && !dragging) setInteractive(false); });
  function updateHistory() {
    $('history-toggle').setAttribute('aria-pressed', String(history)); $('return-latest').hidden = !history;
    $('return-latest').textContent = unread ? unread + ' 条新消息 · 回到最新' : '回到最新';
    $('overlay-hint').textContent = history ? '历史模式 · 暂停自动滚动' : passthroughHint();
    if (history) setInteractive(true);
    syncCapture();
  }
  function latest() { history = false; scrolled = false; unread = 0; updateHistory(); requestAnimationFrame(() => { scroller.scrollTop = scroller.scrollHeight; }); setInteractive(false); }
  $('history-toggle').onclick = () => { if (locked) return; if (history) latest(); else { history = true; updateHistory(); } };
  $('return-latest').onclick = latest; $('hide-overlay').onclick = () => api.hide(); $('show-control').onclick = () => api.showControl();
  scroller.addEventListener('scroll', () => { if (history) scrolled = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight > 30; });
  function setStyle(input) {
    const next = Core.style(input), key = JSON.stringify(next); if (styleKey === key) return; styleKey = key;
    style = next; $('overlay-shell').dataset.mode = style.mode;
    document.body.style.setProperty('--chat-font', style.fontSize + 'px'); document.body.style.setProperty('--chat-nick', style.nickColor); document.body.style.setProperty('--chat-text', style.textColor); document.body.style.setProperty('--chat-bg', `rgba(21,25,31,${style.opacity / 100})`);
    document.body.classList.toggle('show-avatars', style.showAvatars);
    container.querySelectorAll('.message.tip').forEach(row => { row.hidden = !style.tipEnabled; });
    container.querySelectorAll('.message:not(.tip)').forEach(row => {
      const existing = row.querySelector('.message-avatar');
      if (style.showAvatars && !existing) row.prepend(avatar(row.dataset.avatar));
      else if (!style.showAvatars && existing) existing.remove();
    });
    if (!style.tipEnabled) { $('pinned-tip').hidden = true; document.body.classList.remove('has-pinned'); clearTimeout(pinnedTimer); }
  }
  function avatar(url) {
    const element = document.createElement('span'); element.className = 'message-avatar avatar avatar-empty';
    const safe = Core.avatarURL(url); if (safe) { const image = document.createElement('img'); image.alt = ''; image.src = safe; image.referrerPolicy = 'no-referrer'; image.onload = () => element.classList.remove('avatar-empty'); image.onerror = () => image.remove(); element.append(image); } return element;
  }
  function addMessage(message, hydration = false) {
    const row = document.createElement('div'); row.className = 'message' + (message.type === 'tip' ? ' tip' : ''); row.dataset.key = message.id || message.seq || '';
    if (message.type !== 'tip') { row.dataset.avatar = message.avatar || ''; if (style.showAvatars) row.append(avatar(message.avatar)); }
    const copy = document.createElement('div'); copy.className = 'message-copy'; const name = document.createElement('span'); name.className = 'message-nick';
    if (message.type === 'tip') {
      name.textContent = '新增打赏'; const amount = document.createElement('strong'); amount.textContent = '+' + Core.formatAmount(message.amount); copy.append(name, document.createTextNode((message.name || '打赏总额增加') + ' '), amount); row.hidden = !style.tipEnabled;
      if (!hydration && style.tipEnabled && Number(message.amount) >= style.largeTipThreshold) {
        clearTimeout(pinnedTimer); $('pinned-tip').textContent = (message.name || '新增打赏') + ' +' + Core.formatAmount(message.amount) + (message.test ? ' · 测试' : ''); $('pinned-tip').hidden = false; document.body.classList.add('has-pinned');
        pinnedTimer = setTimeout(() => { $('pinned-tip').hidden = true; document.body.classList.remove('has-pinned'); }, 6000);
      }
    } else { name.textContent = message.name + '：'; copy.append(name, document.createTextNode(message.content)); }
    if (message.test) { const tag = document.createElement('span'); tag.className = 'test-tag'; tag.textContent = '测试'; copy.append(tag); }
    row.append(copy); return row;
  }
  function receive(batch, hydration = false) {
    const top = scroller.getBoundingClientRect().top;
    const anchor = history ? Array.from(container.children).find(row => row.classList.contains('message') && !row.hidden && row.getBoundingClientRect().bottom > top) : null;
    const anchorTop = anchor?.getBoundingClientRect().top;
    const fragment = document.createDocumentFragment();
    for (const message of batch.slice(-300)) { fragment.append(addMessage(message, hydration)); messageCount++; }
    container.append(fragment);
    while (messageCount > 300) { $('spacer').nextElementSibling.remove(); messageCount--; }
    $('stream-empty').hidden = container.querySelector('.message:not([hidden])') !== null;
    lastKey = container.lastElementChild?.dataset.key || '';
    if (history && !hydration) { unread += batch.filter(message => message.type !== 'tip' || style.tipEnabled).length; updateHistory(); if (anchor?.isConnected) scroller.scrollTop += anchor.getBoundingClientRect().top - anchorTop; }
    else if (!history && !scrolled) requestAnimationFrame(() => { scroller.scrollTop = scroller.scrollHeight; });
  }
  function renderState(value) {
    if ((value.revision ?? 0) < streamRevision) return;
    nativeDrag = value.platform === 'win32';
    document.body.classList.toggle('native-drag', nativeDrag);
    lockTab = value.overlayLockTab || Interaction.LOCK_TAB;
    for (const key of ['left', 'top', 'width', 'height']) document.body.style.setProperty('--lock-tab-' + key, lockTab[key] + 'px');
    setLocked(value.overlayLocked);
    if (value.preferences) setStyle(value.preferences.style); else if (!styleKey) setStyle(style);
    const state = value.state || {}, nextRoom = state.room?.content_id || '';
    if (streamRevision !== (value.revision ?? 0)) { container.querySelectorAll('.message').forEach(row => row.remove()); messageCount = 0; lastKey = ''; streamVersion = -1; latest(); clearTimeout(pinnedTimer); $('pinned-tip').hidden = true; document.body.classList.remove('has-pinned'); }
    streamRevision = value.revision ?? 0;
    roomID = nextRoom;
    if (Array.isArray(value.messages) && (value.messageVersion ?? 0) >= streamVersion) {
      const rows = value.messages, key = rows.at(-1)?.id || rows.at(-1)?.seq || '';
      if (key !== lastKey || messageCount === 0) { container.querySelectorAll('.message').forEach(row => row.remove()); messageCount = 0; receive(rows, true); }
      streamVersion = value.messageVersion ?? 0;
    }
    const online = state.stats?.online, onlineText = '在线 ' + (online === null || online === undefined ? '—' : Number(online) >= 10000 ? (Number(online) / 10000).toFixed(1) + '万' : online);
    for (const id of ['overlay-online', 'locked-online']) $(id).textContent = onlineText;
    const total = Core.formatAmount(state.tipTotal);
    $('overlay-total').textContent = '打赏 ' + total;
    $('locked-total').textContent = '打赏 ' + total;
    for (const id of ['overlay-status', 'locked-status']) {
      $(id).dataset.phase = state.phase;
      $(id).setAttribute('aria-label', state.phase === 'live' ? '已连接' : state.phase === 'reconnecting' ? '正在重连' : state.phase === 'offline' ? '已下播' : '未连接');
    }
    if (!history && Date.now() >= noticeUntil) $('overlay-hint').textContent = state.phase === 'reconnecting' ? '正在重连，保留已有弹幕' : state.phase === 'offline' ? '本场直播已结束' : state.tipsError ? passthroughHint() + ' · 打赏暂未更新' : state.gap ? '部分弹幕可能未同步' : passthroughHint();
    $('stream-empty').hidden = container.querySelector('.message:not([hidden])') !== null;
  }
  $('drag-handle').addEventListener('pointerdown', event => {
    if (nativeDrag || locked || event.button !== 0 || event.target.closest('button')) return;
    event.preventDefault(); dragging = true; setInteractive(true); syncCapture();
    const handle = $('drag-handle'), startX = event.screenX, startY = event.screenY;
    handle.setPointerCapture(event.pointerId);
    let bounds, latestX = startX, latestY = startY, frame;
    const apply = () => { frame = null; if (bounds && !locked) api.setBounds({ x: bounds.x + latestX - startX, y: bounds.y + latestY - startY }).catch(error => { overlayNotice(error.message, 5000); }); };
    const move = next => { latestX = next.screenX; latestY = next.screenY; if (!frame) frame = requestAnimationFrame(apply); };
    const done = () => { if (!dragging) return; dragging = false; stopGesture = null; cancelAnimationFrame(frame); apply(); handle.removeEventListener('pointermove', move); handle.removeEventListener('pointerup', done); handle.removeEventListener('pointercancel', done); handle.removeEventListener('lostpointercapture', done); syncCapture(); if (!history) setInteractive(false); };
    stopGesture = done;
    handle.addEventListener('pointermove', move); handle.addEventListener('pointerup', done); handle.addEventListener('pointercancel', done); handle.addEventListener('lostpointercapture', done);
    api.getBounds().then(value => { bounds = value; if (dragging) apply(); }).catch(done);
  });
  $('resize-grip').addEventListener('pointerdown', event => {
    if (locked || event.button !== 0) return;
    event.preventDefault(); resizing = true; setInteractive(true); syncCapture(); const startX = event.screenX, startY = event.screenY, width = innerWidth, height = innerHeight; $('resize-grip').setPointerCapture(event.pointerId);
    const move = next => { if (!locked) api.setBounds({ width: width + next.screenX - startX, height: height + next.screenY - startY }).catch(() => {}); };
    const done = () => { if (!resizing) return; resizing = false; stopGesture = null; $('resize-grip').removeEventListener('pointermove', move); $('resize-grip').removeEventListener('pointerup', done); $('resize-grip').removeEventListener('pointercancel', done); $('resize-grip').removeEventListener('lostpointercapture', done); syncCapture(); if (!history) setInteractive(false); };
    stopGesture = done;
    $('resize-grip').addEventListener('pointermove', move); $('resize-grip').addEventListener('pointerup', done); $('resize-grip').addEventListener('pointercancel', done); $('resize-grip').addEventListener('lostpointercapture', done);
  });
  api.onState(renderState); api.onMessages(delivery => { if (delivery.revision === streamRevision && delivery.messageVersion > streamVersion) { streamVersion = delivery.messageVersion; receive(delivery.messages); } }); api.getState().then(renderState);
})();
