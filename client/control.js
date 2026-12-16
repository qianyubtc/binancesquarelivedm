/*
 * 币安广场直播弹幕助手 (Binance Square Live Danmu Client)
 * Author: 芊羽Wing (https://bnb.fm | https://qianyuwing.com)
 * Copyright (c) 2026 芊羽Wing. All Rights Reserved.
 * Source-Available for Security Audit Only — 未经授权禁止复制、修改、二次打包或商业使用。
 */

'use strict';
(() => {
  const $ = id => document.getElementById(id), Core = window.DanmakuCore, api = window.api;
  let snapshot, preferences, updateState = null, activeTab = 'room', allMessages = [], creators = [], searchToken = 0, searchTimer, filter = 'live', pending = false, audio, saveTimer, pendingStyle;
  const seenSounds = new Set();
  let streamRevision = -1, streamVersion = -1;
  let creatorsUpdatedAt = 0, searching = false, pendingTarget, progressKind = '', progressLabel = '', progressMessage = '', slowConnection = false, connectionTimer;
  function requestMessage() {
    const step = snapshot?.state?.connectionStep;
    const text = progressKind === 'connect' && step === 'syncing' ? '正在同步弹幕与打赏数据…' : progressMessage || '正在验证直播间并连接…';
    return text + (slowConnection ? ' 服务响应较慢，仍在请求，请稍候。' : '');
  }
  function renderRequestUI() {
    const state = snapshot?.state || {}, live = ['live', 'reconnecting'].includes(state.phase), busy = pending || state.connecting === true;
    const room = state.room || preferences?.lastRoom;
    $('connection').dataset.phase = busy ? 'connecting' : state.phase || 'idle';
    $('connection-text').textContent = busy ? requestMessage() : state.phase === 'live' ? state.gap ? '已恢复连接，部分历史弹幕可能未同步' : '已连接 · ' + when(state.updatedAt) + ' 同步' : state.phase === 'reconnecting' ? '正在重连 · ' + (state.error || '请稍候') : state.phase === 'offline' ? '直播已结束' : snapshot?.overlayVisible ? '效果预览 · 尚未连接直播间' : '等待连接直播间';
    $('main-action').textContent = busy ? progressLabel || '正在连接…' : live ? snapshot.overlayVisible ? '隐藏悬浮窗' : '显示悬浮窗' : room && state.phase !== 'offline' ? '连接上次房间' : '选择直播间';
    $('main-action').disabled = busy;
    $('main-action').classList.toggle('is-requesting', busy);
    $('main-action').setAttribute('aria-busy', String(busy));
    $('choose-room').disabled = busy;
    $('disconnect').hidden = !live; $('disconnect').disabled = busy;
    $('room-search').disabled = busy; $('search-submit').disabled = busy;
    $('search-submit').textContent = busy && directInput() ? '连接中…' : directInput() ? '连接' : '搜索';
    $('search-submit').classList.toggle('is-requesting', busy && directInput());
    $('search-submit').setAttribute('aria-busy', String(busy && directInput()));
    $('refresh-rooms').disabled = busy || searching;
    $('refresh-rooms').classList.toggle('is-requesting', searching && !busy);
    $('refresh-rooms').setAttribute('aria-busy', String(searching && !busy));
    $('search-status').classList.toggle('is-requesting', busy || searching);
    if (busy) searchStatus(requestMessage());
    for (const button of document.querySelectorAll('[data-filter], .favorite-button')) button.disabled = busy;
    for (const button of $('room-picker').open ? document.querySelectorAll('.result-connect') : []) {
      const selected = !!(pending && pendingTarget && ((pendingTarget.square_uid && button.dataset.uid === pendingTarget.square_uid) || button.dataset.roomId === pendingTarget.content_id));
      button.disabled = busy || button.dataset.connectable === 'false';
      button.classList.toggle('is-pending', selected);
      button.setAttribute('aria-busy', String(selected));
      const action = button.querySelector('.room-action');
      if (action) { action.classList.toggle('is-requesting', selected); action.textContent = selected ? progressLabel : button.dataset.action; }
      else if (button.dataset.direct) { button.classList.toggle('is-requesting', selected); button.textContent = selected ? progressLabel : '验证并连接此直播间 →'; }
    }
  }
  function setProgress(kind, label, message) { progressKind = kind; progressLabel = label; progressMessage = message; renderRequestUI(); }
  function notice(text = '', error = false) { $('notice').textContent = text; $('notice').classList.toggle('error', error); }
  function avatar(element, url) {
    element.replaceChildren(); element.classList.add('avatar-empty');
    const safe = Core.avatarURL(url); if (!safe) return;
    const image = document.createElement('img'); image.alt = ''; image.loading = 'lazy'; image.src = safe; image.referrerPolicy = 'no-referrer';
    image.onload = () => element.classList.remove('avatar-empty'); image.onerror = () => { image.remove(); element.classList.add('avatar-empty'); }; element.append(image);
  }
  function currentStyle() { return pendingStyle || preferences?.style || Core.DEFAULT_STYLE; }
  function selectTab(name) {
    activeTab = name;
    for (const tab of ['room', 'appearance', 'tips']) { $('tab-' + tab).setAttribute('aria-selected', String(tab === name)); $('pane-' + tab).hidden = tab !== name; }
  }
  function renderPreferences() {
    const style = currentStyle();
    $('overlay-locked').checked = preferences?.overlayLocked === true;
    $('reset-bounds').disabled = preferences?.overlayLocked === true;
    for (const key of Object.keys(Core.DEFAULT_STYLE)) {
      const input = $(key); if (!input || document.activeElement === input) continue;
      if (input.type === 'checkbox') input.checked = style[key]; else input.value = style[key];
    }
    $('fontSize-value').textContent = style.fontSize + ' px'; $('opacity-value').textContent = style.opacity + '%'; $('volume-value').textContent = style.volume + '%';
  }
  function when(value) { return value ? new Date(value).toLocaleTimeString('zh-CN', { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' }) : ''; }
  function renderState(value) {
    if ((value.revision ?? 0) < streamRevision) return;
    const reset = streamRevision !== (value.revision ?? 0);
    preferences = value.preferences || preferences || { style: Core.style(), recents: [], favorites: [], lastRoom: null };
    snapshot = { ...snapshot, ...value, preferences };
    $('app-version').textContent = 'v' + value.version;
    if (reset) { streamRevision = value.revision ?? 0; streamVersion = -1; allMessages = []; snapshot.messages = allMessages; renderMessages(); }
    if (Array.isArray(value.messages) && (value.messageVersion ?? 0) >= streamVersion) { allMessages = value.messages; streamVersion = value.messageVersion ?? 0; renderMessages(); }
    const state = value.state || {}, live = ['live', 'reconnecting'].includes(state.phase), room = state.room || preferences.lastRoom;
    $('room-name').textContent = room?.name || '选择你的直播间';
    $('room-subtitle').textContent = room ? state.phase === 'offline' ? '本场直播已结束，可更换房间' : live ? (room.title || 'ID ' + room.content_id) : '上次连接 · 点击核对直播状态' : '搜索主播 / 输入 ID 或直播链接';
    $('room-action').textContent = room ? '更换 ›' : '选择 ›';
    const roomAvatar = room?.avatar || '';
    if ($('room-avatar').dataset.avatar !== roomAvatar) { avatar($('room-avatar'), roomAvatar); $('room-avatar').dataset.avatar = roomAvatar; }
    const stats = state.stats || {};
    $('online').textContent = live && stats.online !== null && stats.online !== undefined ? Number(stats.online).toLocaleString('zh-CN') : '—';
    $('online-note').textContent = live ? stats.updated_at ? when(stats.updated_at) + ' 采集' : '等待在线人数更新' : '连接直播间后显示';
    $('tip-total').textContent = live ? Core.formatAmount(state.tipTotal) : '—';
    $('tip-note').textContent = live ? state.tipsError ? '打赏暂未更新' : state.tipUpdatedAt ? when(state.tipUpdatedAt) + ' 采集' : '等待打赏数据' : '连接直播间后显示';
    renderRequestUI();
    if (state.connectionError && !pending) notice(state.connectionError, true);
    renderPreferences();
  }
  function renderMessages() {
    const preview = $('preview'), follow = preview.scrollHeight - preview.scrollTop - preview.clientHeight < 35;
    preview.replaceChildren(); $('message-count').textContent = allMessages.length ? '最近 ' + allMessages.length + ' 条' : '最近 300 条';
    if (!allMessages.length) { const empty = document.createElement('div'); empty.className = 'empty-state'; empty.textContent = snapshot?.state?.room ? '等待直播间的新弹幕' : '选择直播间后，新弹幕会显示在这里'; preview.append(empty); return; }
    const fragment = document.createDocumentFragment();
    for (const message of allMessages) {
      const row = document.createElement('div'); row.className = 'preview-line' + (message.type === 'tip' ? ' tip' : '') + (message.test ? ' test' : '');
      const name = document.createElement('b'); name.textContent = message.type === 'tip' ? '新增打赏' : message.name;
      row.append(name, document.createTextNode(message.type === 'tip' ? (message.name || '打赏总额') + ' +' + Core.formatAmount(message.amount) : message.content)); fragment.append(row);
    }
    preview.append(fragment); if (follow) preview.scrollTop = preview.scrollHeight;
  }
  function appendPreview(batch) {
    const preview = $('preview'), follow = preview.scrollHeight - preview.scrollTop - preview.clientHeight < 35;
    const top = preview.getBoundingClientRect().top;
    const anchor = !follow ? Array.from(preview.children).find(row => row.getBoundingClientRect().bottom > top) : null;
    const anchorTop = anchor?.getBoundingClientRect().top;
    preview.querySelector('.empty-state')?.remove(); const fragment = document.createDocumentFragment();
    for (const message of batch) {
      const row = document.createElement('div'); row.className = 'preview-line' + (message.type === 'tip' ? ' tip' : '') + (message.test ? ' test' : '');
      const name = document.createElement('b'); name.textContent = message.type === 'tip' ? '新增打赏' : message.name;
      row.append(name, document.createTextNode(message.type === 'tip' ? (message.name || '打赏总额') + ' +' + Core.formatAmount(message.amount) : message.content)); fragment.append(row);
    }
    preview.append(fragment);
    while (preview.children.length > 300) preview.firstElementChild.remove();
    if (follow) preview.scrollTop = preview.scrollHeight; else if (anchor?.isConnected) preview.scrollTop += anchor.getBoundingClientRect().top - anchorTop;
    $('message-count').textContent = '最近 ' + allMessages.length + ' 条';
  }
  async function unlockAudio() {
    if (!currentStyle().soundEnabled) return;
    try { audio ||= new AudioContext(); await audio.resume(); } catch (_) { notice('提示音未能开启，请再次点击开关重试', true); }
  }
  function playTip(message) {
    const style = currentStyle();
    if (!style.tipEnabled || !style.soundEnabled || style.volume === 0 || !audio || audio.state !== 'running' || seenSounds.has(message.id)) return;
    seenSounds.add(message.id); while (seenSounds.size > 500) seenSounds.delete(seenSounds.values().next().value);
    [660, 880, 1100].forEach((frequency, index) => {
      const oscillator = audio.createOscillator(), gain = audio.createGain(), at = audio.currentTime + index * .09;
      oscillator.frequency.value = frequency; gain.gain.setValueAtTime(0, at); gain.gain.linearRampToValueAtTime(style.volume / 100 * .12, at + .012); gain.gain.exponentialRampToValueAtTime(.0001, at + .25);
      oscillator.connect(gain); gain.connect(audio.destination); oscillator.start(at); oscillator.stop(at + .28); oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); };
    });
  }
  function isFavorite(room) { return preferences.favorites.some(item => room.square_uid ? item.square_uid === room.square_uid : item.content_id === room.content_id); }
  async function toggleFavorite(room) {
    const favorites = isFavorite(room) ? preferences.favorites.filter(item => room.square_uid ? item.square_uid !== room.square_uid : item.content_id !== room.content_id) : [room, ...preferences.favorites].slice(0, 50);
    try { preferences = await api.updatePreferences({ favorites }); renderResults(); } catch (error) { notice(error.message, true); }
  }
  function directInput() { const value = $('room-search').value.trim(); return /^\d+$/.test(value) || /^https?:\/\//i.test(value); }
  function searchStatus(text, error = false) { $('search-status').textContent = text; $('search-status').classList.toggle('error', error); }
  function renderResults() {
    const list = $('room-results'), query = $('room-search').value.trim().toLowerCase(); list.replaceChildren();
    $('search-submit').textContent = directInput() ? '连接' : '搜索';
    document.querySelectorAll('[data-filter]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.filter === filter)));
    if (directInput()) {
      const button = document.createElement('button'); button.className = 'result-connect'; button.type = 'button'; button.dataset.direct = 'true'; button.dataset.roomId = Core.parseRoomInput($('room-search').value.trim()) || ''; button.textContent = '验证并连接此直播间 →'; button.onclick = () => connect($('room-search').value.trim()); list.append(button); renderRequestUI(); return;
    }
    let rooms;
    if (filter === 'live') rooms = creators.filter(room => room.is_live);
    else rooms = (filter === 'favorite' ? preferences.favorites : preferences.recents).map(saved => creators.find(room => saved.square_uid ? room.square_uid === saved.square_uid : room.content_id === saved.content_id) || { ...saved, is_live: false, unchecked: true });
    rooms = rooms.filter(room => !query || (room.name + ' ' + room.title).toLowerCase().includes(query));
    for (const room of rooms) {
      const row = document.createElement('div'); row.className = 'result-row';
      const button = document.createElement('button'); button.className = 'result-connect'; button.type = 'button'; button.disabled = pending || (!room.is_live && !room.unchecked);
      const image = document.createElement('span'); image.className = 'avatar'; avatar(image, room.avatar);
      const copy = document.createElement('span'); copy.className = 'room-copy'; const name = document.createElement('strong'); name.textContent = room.name;
      const subtitle = document.createElement('small'); subtitle.textContent = room.unchecked ? '点击核对最新直播状态' : room.is_live ? (room.title || '正在直播') : '当前未开播'; copy.append(name, subtitle);
      const action = document.createElement('span'); action.className = 'room-action'; action.textContent = room.unchecked ? '核对并连接' : room.is_live ? '连接' : '未开播'; button.append(image, copy, action);
      button.dataset.roomId = room.content_id; button.dataset.uid = room.square_uid || ''; button.dataset.connectable = String(room.is_live || room.unchecked === true); button.dataset.action = action.textContent;
      button.onclick = () => connectCandidate(room); const favorite = document.createElement('button'); favorite.className = 'favorite-button'; favorite.type = 'button'; favorite.textContent = isFavorite(room) ? '★' : '☆'; favorite.setAttribute('aria-label', (isFavorite(room) ? '取消收藏 ' : '收藏 ') + room.name); favorite.setAttribute('aria-pressed', String(isFavorite(room))); favorite.onclick = () => toggleFavorite(room); row.append(button, favorite); list.append(row);
    }
    if (!rooms.length) { const empty = document.createElement('div'); empty.className = 'empty-state'; empty.textContent = filter === 'favorite' ? '点击主播旁的 ☆ 添加收藏' : filter === 'recent' ? '连接过的主播会保存在这里' : '没有找到在播主播，可输入 ID 或直播链接'; list.append(empty); }
    renderRequestUI();
  }
  function cancelSearch() { clearTimeout(searchTimer); searchToken++; searching = false; renderRequestUI(); api.cancelSearch().catch(() => {}); }
  async function search() {
    if (pending) return;
    const token = ++searchToken; if (!$('room-picker').open) return;
    if (directInput()) { api.cancelSearch().catch(() => {}); renderResults(); searchStatus('已识别 ID / 链接，点击「连接」验证。'); return; }
    searching = true; searchStatus('正在获取最新主播列表…'); renderRequestUI();
    const slowTimer = setTimeout(() => { if (token === searchToken && $('room-picker').open) searchStatus('连接耗时较长，正在检查可用通道…'); }, 5000);
    let deadline;
    if (!creators.length && filter === 'live') { $('room-results').replaceChildren(); for (let i = 0; i < 3; i++) { const skeleton = document.createElement('div'); skeleton.className = 'skeleton'; skeleton.setAttribute('aria-hidden', 'true'); $('room-results').append(skeleton); } }
    try {
      const response = await Promise.race([
        api.search({ query: $('room-search').value.trim(), liveOnly: filter === 'live' }),
        new Promise((_, reject) => { deadline = setTimeout(() => { if (token === searchToken) api.cancelSearch().catch(() => {}); reject(new Error('获取主播列表超时，请检查网络后重试')); }, 18000); })
      ]); if (token !== searchToken || !$('room-picker').open) return;
      if (!Array.isArray(response.creators)) throw new Error('主播列表数据无效，请刷新重试');
      creators = response.creators.map(Core.room).filter(Boolean);
      if (response.creators.some(room => room?.is_live === true) && !creators.some(room => room.is_live)) throw new Error('主播目录缺少有效的直播间 ID，请联系管理员检查接口');
      creatorsUpdatedAt = Date.now();
      renderResults(); searchStatus('找到 ' + creators.filter(room => room.is_live).length + ' 位在播主播 · ' + when(Date.now()) + ' 更新');
    } catch (error) { if (token === searchToken && $('room-picker').open) { creators = []; renderResults(); searchStatus(error.message + '，可点击刷新重试。', true); } }
    finally { clearTimeout(slowTimer); clearTimeout(deadline); if (token === searchToken) { searching = false; renderRequestUI(); } }
  }
  function openPicker() { if (pending) return; notice(); $('room-picker').showModal(); $('room-search').focus(); search(); }
  async function connect(input, candidate = null) {
    if (pending) return; if (!Core.parseRoomInput(input)) { searchStatus('请输入有效的直播间 ID 或币安直播链接。', true); return; }
    unlockAudio(); cancelSearch(); pending = true; pendingTarget = candidate || { content_id: Core.parseRoomInput(input) }; slowConnection = false; notice();
    setProgress('connect', '正在连接…', '正在验证直播间并连接弹幕…');
    connectionTimer = setTimeout(() => { slowConnection = true; renderRequestUI(); }, 5000);
    let failure = '';
    try {
      let current = candidate;
      if (candidate?.square_uid && (candidate.unchecked || Date.now() - creatorsUpdatedAt > 60000)) {
        setProgress('lookup', '正在核对…', '正在核对主播的最新直播间…');
        const response = await api.search({ uid: candidate.square_uid });
        current = response.creators?.map(Core.room).filter(Boolean).find(item => item.square_uid === candidate.square_uid);
        if (!current) throw new Error('这位主播当前未开播，请刷新列表后重试');
      }
      if (current && !current.is_live && !current.unchecked) throw new Error('这位主播当前未开播，请选择其他直播间');
      const target = current?.content_id || input;
      setProgress('connect', '正在连接…', '正在验证直播间并连接弹幕…');
      if (snapshot?.state?.phase === 'live' && Core.parseRoomInput(target) === snapshot.state.room?.content_id) await api.setOverlayVisible(true);
      else await api.connect(target);
      $('room-picker').close(); notice('已连接，只显示连接后的新消息');
    } catch (error) { failure = error.message; }
    finally {
      clearTimeout(connectionTimer); pending = false; pendingTarget = null; progressKind = ''; progressLabel = ''; progressMessage = ''; slowConnection = false;
      if (snapshot) renderState(snapshot); else renderRequestUI(); renderResults();
      if (failure) { searchStatus(failure, true); notice(failure, true); }
    }
  }
  function connectCandidate(room) { return connect(room.content_id, room); }
  async function controlAction(kind, label, message, action) {
    if (pending) return;
    pending = true; notice(); setProgress(kind, label, message);
    let failure = '';
    try { await action(); } catch (error) { failure = error.message; }
    finally {
      pending = false; progressKind = ''; progressLabel = ''; progressMessage = '';
      if (snapshot) renderState(snapshot); else renderRequestUI();
      if (failure) notice(failure, true);
    }
  }
  for (const tab of ['room', 'appearance', 'tips']) $('tab-' + tab).onclick = () => selectTab(tab);
  $('choose-room').onclick = openPicker; $('close-picker').onclick = () => $('room-picker').close(); $('room-picker').addEventListener('close', () => { if (!pending) cancelSearch(); });
  $('room-search').addEventListener('input', () => { cancelSearch(); if (directInput()) { renderResults(); searchStatus('已识别 ID / 链接，点击「连接」验证。'); } else searchTimer = setTimeout(search, 240); });
  $('search-form').addEventListener('submit', event => { event.preventDefault(); directInput() ? connect($('room-search').value.trim()) : search(); });
  $('refresh-rooms').onclick = search;
  document.querySelectorAll('[data-filter]').forEach(button => { button.onclick = () => { filter = button.dataset.filter; renderResults(); search(); }; });
  $('open-draw').onclick = () => api.openDraw().catch(error => notice(error.message, true));
  function formatBytes(bytes) {
    if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB';
    return bytes < 1024 * 1024 ? (bytes / 1024).toFixed(1) + ' KB' : (bytes / (1024 * 1024)).toFixed(1) + ' MB';
  }
  function renderUpdate(value) {
    if (!value) return;
    updateState = value;
    const rel = value.release, pkg = rel?.pkg, isMac = (value.platform || snapshot?.platform) === 'darwin';
    const showBanner = value.hasUpdate && (!value.dismissed || ['downloading', 'verifying', 'ready'].includes(value.status));
    $('update-banner').hidden = !showBanner;
    $('update-banner').classList.toggle('is-forced', Boolean(value.forceUpdate));
    if (showBanner && rel) {
      $('update-banner-text').textContent =
        value.status === 'downloading' ? `正在下载 v${rel.latestVersion} · ${value.progress?.percent || 0}%`
        : value.status === 'verifying' ? `正在校验 v${rel.latestVersion} 安装包…`
        : value.status === 'ready' ? `v${rel.latestVersion} 已校验就绪`
        : value.forceUpdate ? `需要升级至 v${rel.latestVersion}` : `发现新版本 v${rel.latestVersion}`;
      $('open-update-dialog').textContent = value.status === 'ready' ? (isMac ? '打开安装 ›' : '立即安装 ›') : '查看更新 ›';
    }
    const checkBtn = $('check-update');
    checkBtn.disabled = value.status === 'checking' || value.status === 'downloading' || value.status === 'verifying';
    checkBtn.textContent = value.status === 'checking' ? '检查中…' : value.hasUpdate ? '发现新版本' : '检查更新';
    checkBtn.classList.toggle('has-update', Boolean(value.hasUpdate));

    if (!rel) return;
    $('update-title').textContent = value.forceUpdate ? '重要版本升级' : '发现新版本';
    $('update-version-badge').textContent = `v${value.currentVersion} → v${rel.latestVersion}`;
    const metaParts = [];
    if (rel.releaseDate) metaParts.push('发布于 ' + rel.releaseDate);
    if (pkg?.sizeLabel) metaParts.push(pkg.sizeLabel);
    metaParts.push('SHA-256 校验保护');
    $('update-meta').textContent = metaParts.join(' · ');

    $('update-notice').hidden = !rel.notice;
    $('update-notice').textContent = rel.notice || '';

    const notesEl = $('update-notes');
    notesEl.replaceChildren();
    for (const line of (rel.notes?.length ? rel.notes : ['优化稳定性与连接表现'])) {
      const li = document.createElement('li'); li.textContent = line; notesEl.append(li);
    }

    const activeProgress = ['downloading', 'verifying', 'ready'].includes(value.status);
    $('update-progress-wrap').hidden = !activeProgress;
    if (activeProgress) {
      const pct = Math.max(0, Math.min(100, Number(value.progress?.percent || 0)));
      $('update-progress-fill').value = pct;
      $('update-progress-value').textContent = pct + '%';
      $('update-progress-label').textContent =
        value.status === 'verifying' ? '正在校验 SHA-256 完整性…'
        : value.status === 'ready' ? 'SHA-256 校验通过，安装包已就绪'
        : `正在下载 ${formatBytes(value.progress?.received)} / ${formatBytes(value.progress?.total || pkg?.sizeBytes || 0)}`;
    }

    $('update-error').hidden = !value.error;
    $('update-error').textContent = value.error || '';

    const primary = $('update-primary');
    if (value.status === 'downloading') {
      primary.disabled = false;
      primary.textContent = '取消下载';
      primary.classList.remove('is-requesting');
    } else if (value.status === 'verifying') {
      primary.disabled = true;
      primary.textContent = '正在校验安装包…';
      primary.classList.add('is-requesting');
    } else if (value.status === 'ready') {
      primary.disabled = false;
      primary.textContent = isMac ? '打开安装包（.dmg）' : '立即安装并重启';
      primary.classList.remove('is-requesting');
    } else if (!pkg) {
      primary.disabled = false;
      primary.textContent = '前往官网下载新版 ↗';
      primary.classList.remove('is-requesting');
    } else {
      primary.disabled = false;
      primary.textContent = value.status === 'error' ? '重新下载更新' : '立即下载更新';
      primary.classList.remove('is-requesting');
    }

    $('update-skip').hidden = Boolean(value.forceUpdate) || ['downloading', 'verifying', 'ready'].includes(value.status);
  }
  function openUpdateDialog() {
    if (!updateState?.release) return;
    renderUpdate(updateState);
    if (!$('update-dialog').open) $('update-dialog').showModal();
  }
  $('open-diagnostics').onclick = async () => { try { $('diagnostic-output').textContent = await api.diagnostics(); $('diagnostic-status').textContent = ''; $('diagnostic-dialog').showModal(); } catch (error) { notice(error.message, true); } };
  $('close-diagnostics').onclick = () => $('diagnostic-dialog').close();
  $('copy-diagnostics').onclick = async () => { try { $('diagnostic-output').textContent = await api.copyDiagnostics(); $('diagnostic-status').textContent = '诊断信息已复制，可粘贴给开发者排查。'; } catch (error) { $('diagnostic-status').textContent = error.message; } };
  $('open-update-dialog').onclick = openUpdateDialog;
  $('close-update').onclick = () => $('update-dialog').close();
  $('check-update').onclick = async () => {
    try {
      const next = await api.checkUpdate();
      renderUpdate(next);
      if (next.hasUpdate) openUpdateDialog();
      else notice(`当前已是最新版本（v${next.currentVersion}）`);
    } catch (error) {
      notice(error.message || '检查更新失败，请稍后重试', true);
    }
  };
  $('update-primary').onclick = async () => {
    if (!updateState) return;
    try {
      if (updateState.status === 'downloading') {
        renderUpdate(await api.cancelUpdate());
      } else if (updateState.status === 'ready') {
        const res = await api.installUpdate();
        if (res?.action === 'dmg-opened') {
          notice('已打开 macOS 安装镜像，请将应用拖入「应用程序」文件夹替换旧版');
          $('update-dialog').close();
        }
      } else if (!updateState.release?.pkg) {
        await api.openDownloadPage();
      } else {
        renderUpdate(await api.downloadUpdate());
      }
    } catch (error) {
      if (updateState) { updateState = { ...updateState, error: error.message }; renderUpdate(updateState); }
      notice(error.message, true);
    }
  };
  $('update-skip').onclick = async () => {
    try {
      renderUpdate(await api.skipUpdate());
      $('update-dialog').close();
      notice('已跳过此版本提醒，可随时点击底部「检查更新」获取');
    } catch (error) { notice(error.message, true); }
  };
  $('update-manual').onclick = () => api.openDownloadPage().catch(error => notice(error.message, true));
  $('main-action').onclick = () => {
    if (pending) return;
    if (['live', 'reconnecting'].includes(snapshot?.state?.phase)) {
      const visible = !snapshot.overlayVisible;
      controlAction('overlay', visible ? '正在显示…' : '正在隐藏…', visible ? '正在显示悬浮窗…' : '正在隐藏悬浮窗…', () => api.setOverlayVisible(visible));
    }
    else if (preferences?.lastRoom && snapshot?.state?.phase !== 'offline') connectCandidate({ ...preferences.lastRoom, unchecked: true }); else openPicker();
  };
  $('disconnect').onclick = () => controlAction('disconnect', '正在断开…', '正在断开直播间…', () => api.disconnect());
  $('overlay-locked').onchange = () => api.setOverlayLocked($('overlay-locked').checked).catch(error => { renderPreferences(); notice(error.message, true); });
  $('reset-bounds').onclick = () => api.resetBounds().then(() => notice('已恢复悬浮窗位置与大小')).catch(error => notice(error.message, true));
  for (const [id, kind] of [['test-chat', 'chat'], ['test-tip', 'tip']]) $(id).onclick = () => { unlockAudio(); api.test(kind).then(() => notice(kind === 'chat' ? '已发送测试弹幕' : '已发送测试打赏，不计入本场金额')).catch(error => notice(error.message, true)); };
  for (const key of Object.keys(Core.DEFAULT_STYLE)) {
    const input = $(key); input.addEventListener(input.type === 'number' ? 'change' : 'input', () => {
      pendingStyle = Core.style({ ...currentStyle(), [key]: input.type === 'checkbox' ? input.checked : input.type === 'number' || input.type === 'range' ? Number(input.value) : input.value });
      if (key === 'soundEnabled') unlockAudio(); renderPreferences(); clearTimeout(saveTimer);
      const sent = pendingStyle;
      saveTimer = setTimeout(() => api.updatePreferences({ style: sent }).then(value => { preferences = value; if (pendingStyle === sent) pendingStyle = null; renderPreferences(); }).catch(error => notice(error.message, true)), 100);
    });
  }
  api.onState(renderState); api.onNotice(text => notice(text, true)); api.onUpdate(renderUpdate);
  api.onMessages(delivery => {
    if (delivery.revision !== streamRevision || delivery.messageVersion <= streamVersion) return;
    streamVersion = delivery.messageVersion; const batch = delivery.messages; allMessages = allMessages.concat(batch).slice(-300);
    if (snapshot) { snapshot.messages = allMessages; snapshot.messageVersion = streamVersion; }
    appendPreview(batch); const tip = batch.filter(message => message.type === 'tip').at(-1); if (tip) playTip(tip);
  });
  api.getState().then(value => { renderState(value); selectTab(activeTab); }).catch(error => notice(error.message, true));
  api.getUpdateState().then(renderUpdate).catch(() => {});
})();
