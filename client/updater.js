/*
 * 币安广场直播弹幕助手 (Binance Square Live Danmu Client)
 * Author: 芊羽Wing (https://bnb.fm | https://qianyuwing.com)
 * Copyright (c) 2026 芊羽Wing. All Rights Reserved.
 * Source-Available for Security Audit Only — 未经授权禁止复制、修改、二次打包或商业使用。
 */

'use strict';
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { CLIENT_ORIGIN } = require('./api-client');

const SEMVER_RE = /^(?:0|[1-9]\d{0,3})\.(?:0|[1-9]\d{0,3})\.(?:0|[1-9]\d{0,3})$/;
const SHA256_RE = /^[a-f0-9]{64}$/;
const ASCII_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{1,120}\.(exe|dmg)$/i;
const MAX_PACKAGE_BYTES = 512 * 1024 * 1024;
const IDLE_TIMEOUT_MS = 60_000;
const DEFAULT_DOWNLOAD_PAGE = 'https://bnb.fm/dm';

function compareVersions(a, b) {
  const left = String(a || '').trim();
  const right = String(b || '').trim();
  if (!SEMVER_RE.test(left) || !SEMVER_RE.test(right)) return 0;
  const pa = left.split('.').map(Number);
  const pb = right.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    if (pa[i] > pb[i]) return 1;
    if (pa[i] < pb[i]) return -1;
  }
  return 0;
}

function isValidVersion(value) {
  return SEMVER_RE.test(String(value || '').trim());
}

function sanitizeDownloadPageUrl(raw) {
  const text = String(raw || '').trim();
  if (!text) return DEFAULT_DOWNLOAD_PAGE;
  try {
    const parsed = new URL(text);
    if (parsed.protocol !== 'https:') return DEFAULT_DOWNLOAD_PAGE;
    const host = parsed.hostname.toLowerCase();
    if (host !== 'bnb.fm' && !host.endsWith('.bnb.fm')) return DEFAULT_DOWNLOAD_PAGE;
    return parsed.href;
  } catch (_) {
    return DEFAULT_DOWNLOAD_PAGE;
  }
}

function isLoopbackHost(hostname) {
  return ['127.0.0.1', 'localhost', '[::1]'].includes(String(hostname || '').toLowerCase());
}

function validatePackageUrl(rawUrl, allowedOrigin) {
  const parsed = new URL(String(rawUrl || '').trim());
  const allowed = new URL(allowedOrigin);
  if (parsed.username || parsed.password || parsed.hash) {
    throw new Error('更新包地址包含无效字段');
  }
  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && isLoopbackHost(parsed.hostname) && allowed.protocol === 'http:')) {
    throw new Error('更新包地址必须使用 HTTPS');
  }
  if (parsed.origin !== allowed.origin) {
    throw new Error('更新包地址超出受信域边界');
  }
  if (!parsed.pathname.startsWith('/dl/danmu/')) {
    throw new Error('更新包路径无效');
  }
  return parsed.href;
}

function normalizeRelease(raw, platform, allowedOrigin) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('云端版本数据格式异常');
  }
  const latestVersion = String(raw.latest_version || '').trim();
  if (!isValidVersion(latestVersion)) {
    throw new Error('云端最新版本号格式无效');
  }
  const rawMin = String(raw.min_supported_version || '').trim();
  const minSupportedVersion = isValidVersion(rawMin) ? rawMin : '0.0.0';
  const releaseDate = String(raw.release_date || '').trim().slice(0, 16);
  const forceUpdate = raw.force_update === true;
  const notice = String(raw.notice || '').trim().slice(0, 240);
  const notes = Array.isArray(raw.notes)
    ? raw.notes.map(item => String(item || '').trim().slice(0, 200)).filter(Boolean).slice(0, 12)
    : [];
  const downloadPageUrl = sanitizeDownloadPageUrl(raw.download_page_url);

  const platformKey = platform === 'darwin' ? 'darwin' : platform === 'win32' ? 'win32' : '';
  const rawPkg = platformKey && raw.platforms && typeof raw.platforms === 'object' ? raw.platforms[platformKey] : null;
  let pkg = null;
  if (rawPkg && typeof rawPkg === 'object') {
    const asciiFileName = String(rawPkg.ascii_file_name || '').trim();
    const extOk = platformKey === 'win32' ? /\.exe$/i.test(asciiFileName) : /\.dmg$/i.test(asciiFileName);
    const sha256 = String(rawPkg.sha256 || '').trim().toLowerCase();
    const sizeBytes = Math.floor(Number(rawPkg.size_bytes || 0));
    if (
      ASCII_NAME_RE.test(asciiFileName) &&
      !asciiFileName.includes('..') &&
      extOk &&
      SHA256_RE.test(sha256) &&
      Number.isFinite(sizeBytes) &&
      sizeBytes >= 1 &&
      sizeBytes <= MAX_PACKAGE_BYTES
    ) {
      const url = validatePackageUrl(rawPkg.url, allowedOrigin);
      const fileName = String(rawPkg.file_name || asciiFileName).replace(/[\r\n"/\\<>:*?|]/g, '').trim().slice(0, 140) || asciiFileName;
      const sizeLabel = String(rawPkg.size_label || '').trim().slice(0, 32) || formatSize(sizeBytes);
      pkg = { url, fileName, asciiFileName, sizeBytes, sizeLabel, sha256 };
    }
  }

  return {
    latestVersion,
    minSupportedVersion,
    releaseDate,
    forceUpdate,
    notice,
    notes,
    downloadPageUrl,
    pkg
  };
}

function formatSize(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '—';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
  return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
}

function hashFileSha256(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    let bytes = 0;
    const stream = fs.createReadStream(filePath);
    stream.on('data', chunk => { bytes += chunk.length; hash.update(chunk); });
    stream.on('error', reject);
    stream.on('end', () => resolve({ sha256: hash.digest('hex'), sizeBytes: bytes }));
  });
}

async function verifyExistingFile(filePath, expectedSha256, expectedSize) {
  try {
    const stat = await fs.promises.stat(filePath);
    if (!stat.isFile() || stat.size !== expectedSize) return false;
    const { sha256, sizeBytes } = await hashFileSha256(filePath);
    return sizeBytes === expectedSize && sha256 === expectedSha256;
  } catch (_) {
    return false;
  }
}

function streamDownloadOnce({ transport, usingDirect, networkSession, url, partPath, maxBytes, signal, onProgress }) {
  return new Promise((resolve, reject) => {
    let settled = false;
    let received = 0;
    let total = 0;
    let request = null;
    let writer = null;
    let idleTimer = null;
    const hash = crypto.createHash('sha256');

    const cleanupFile = () => {
      const unlinkLater = () => {
        fs.promises.unlink(partPath).catch(() => {});
      };
      if (writer && !writer.closed) {
        writer.once('close', unlinkLater);
        try { writer.destroy(); } catch (_) { unlinkLater(); }
      } else {
        try { writer?.destroy(); } catch (_) {}
        unlinkLater();
      }
    };

    const finish = (error, result) => {
      if (settled) return;
      settled = true;
      clearTimeout(idleTimer);
      signal?.removeEventListener('abort', onAbort);
      if (error) {
        try { request?.abort(); } catch (_) {}
        cleanupFile();
        reject(error);
      } else {
        resolve(result);
      }
    };

    const bumpIdle = () => {
      clearTimeout(idleTimer);
      idleTimer = setTimeout(() => {
        const err = new Error('安装包下载超时，请检查网络后重试');
        err.code = 'ETIMEDOUT';
        err.transportFailure = received === 0;
        finish(err);
      }, IDLE_TIMEOUT_MS);
    };

    const onAbort = () => {
      const err = new Error('已取消下载');
      err.name = 'AbortError';
      finish(err);
    };

    if (signal?.aborted) return onAbort();
    signal?.addEventListener('abort', onAbort, { once: true });
    bumpIdle();

    try {
      request = transport.request({
        method: 'GET',
        url,
        redirect: 'error',
        useSessionCookies: false,
        ...(!usingDirect && networkSession ? { session: networkSession } : {})
      });
    } catch (error) {
      error.transportFailure = true;
      return finish(error);
    }

    request.setHeader('origin', CLIENT_ORIGIN);
    request.setHeader('accept', 'application/octet-stream');

    request.on('error', error => {
      error.transportFailure = received === 0;
      finish(error);
    });

    request.on('response', response => {
      bumpIdle();
      const status = response.statusCode || 0;
      if (status !== 200) {
        const err = new Error(status === 404 ? '云端安装包尚未就绪，请稍后重试或前往官网下载' : `安装包下载失败（HTTP ${status}）`);
        err.status = status;
        return finish(err);
      }
      const rawLen = Array.isArray(response.headers['content-length'])
        ? response.headers['content-length'][0]
        : response.headers['content-length'];
      total = Number(rawLen) || maxBytes;
      if (total > MAX_PACKAGE_BYTES) {
        return finish(new Error('安装包体积超出安全限制'));
      }

      try {
        writer = fs.createWriteStream(partPath, { mode: 0o600 });
      } catch (error) {
        return finish(new Error('无法创建临时下载文件：' + error.message));
      }

      let writerClosed = false;
      writer.on('error', error => finish(new Error('写入临时安装包失败：' + error.message)));
      writer.on('finish', () => {
        writerClosed = true;
        finish(null, { received, sha256: hash.digest('hex') });
      });

      response.on('error', error => {
        error.transportFailure = received === 0;
        finish(error);
      });
      response.on('aborted', () => {
        const err = new Error('下载连接意外中断，请重试');
        err.transportFailure = received === 0;
        finish(err);
      });

      response.on('data', chunk => {
        if (settled) return;
        bumpIdle();
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        received += buf.length;
        if (received > maxBytes) {
          return finish(new Error('安装包体积超出声明大小，已中止下载'));
        }
        hash.update(buf);
        const ok = writer.write(buf);
        if (!ok && typeof response.pause === 'function') {
          response.pause();
          writer.once('drain', () => {
            if (!settled && typeof response.resume === 'function') response.resume();
          });
        }
        onProgress?.(received, total || maxBytes);
      });

      response.on('end', () => {
        if (settled || writerClosed) return;
        writer.end();
      });
    });

    request.end();
  });
}

function createUpdater(options) {
  const {
    api,
    currentVersion,
    platform = process.platform,
    net,
    directTransport,
    networkSession,
    downloadDir = path.join(os.tmpdir(), 'binance-danmaku-update'),
    onState = () => {},
    onLog = () => {},
    openExternal = () => Promise.resolve(),
    openPath = () => Promise.resolve(''),
    spawnInstaller = filePath => {
      const child = spawn(filePath, [], { detached: true, stdio: 'ignore' });
      child.unref();
    },
    quitApp = () => {},
    getSkippedVersion = () => '',
    setSkippedVersion = () => {}
  } = options;

  let state = {
    status: 'idle',
    currentVersion: String(currentVersion || '0.0.0'),
    platform,
    checkedAt: 0,
    manual: false,
    hasUpdate: false,
    forceUpdate: false,
    dismissed: false,
    release: null,
    progress: { received: 0, total: 0, percent: 0 },
    downloadedPath: '',
    error: ''
  };

  let checkPromise = null;
  let downloadController = null;
  let startupTimer = null;
  let intervalTimer = null;

  const snapshot = () => ({
    ...state,
    progress: { ...state.progress },
    release: state.release
      ? {
          ...state.release,
          notes: [...state.release.notes],
          pkg: state.release.pkg ? { ...state.release.pkg } : null
        }
      : null
  });

  const emit = () => {
    try { onState(snapshot()); } catch (_) {}
  };

  async function check({ manual = false } = {}) {
    if (state.status === 'downloading' || state.status === 'verifying') {
      return snapshot();
    }
    if (checkPromise) return checkPromise;

    const prevStatus = state.status;
    const prevRelease = state.release;
    const prevDownloadedPath = state.downloadedPath;
    state = { ...state, status: 'checking', manual: Boolean(manual), error: '' };
    emit();

    checkPromise = (async () => {
      try {
        const raw = await api('release');
        const release = normalizeRelease(raw, platform, api.origin);
        const hasUpdate = compareVersions(release.latestVersion, state.currentVersion) > 0;
        const belowMin = compareVersions(state.currentVersion, release.minSupportedVersion) < 0;
        const forceUpdate = hasUpdate && (release.forceUpdate || belowMin);
        const skipped = String(getSkippedVersion() || '').trim();
        const dismissed = hasUpdate && !forceUpdate && !manual && skipped === release.latestVersion;

        let nextStatus = hasUpdate ? 'available' : 'up-to-date';
        let readyPath = '';
        if (hasUpdate && release.pkg) {
          const candidatePath = path.join(downloadDir, release.pkg.asciiFileName);
          if (await verifyExistingFile(candidatePath, release.pkg.sha256, release.pkg.sizeBytes)) {
            nextStatus = 'ready';
            readyPath = candidatePath;
          } else if (prevStatus === 'ready' && prevDownloadedPath && prevRelease?.latestVersion === release.latestVersion) {
            readyPath = '';
          }
        }

        state = {
          ...state,
          status: nextStatus,
          checkedAt: Date.now(),
          manual: Boolean(manual),
          hasUpdate,
          forceUpdate,
          dismissed,
          release,
          progress: nextStatus === 'ready' && release.pkg
            ? { received: release.pkg.sizeBytes, total: release.pkg.sizeBytes, percent: 100 }
            : { received: 0, total: release.pkg?.sizeBytes || 0, percent: 0 },
          downloadedPath: readyPath,
          error: ''
        };
        onLog('check', { latestVersion: release.latestVersion, hasUpdate, forceUpdate, manual });
        emit();
        return snapshot();
      } catch (error) {
        onLog('check-error', { error: error.message, manual });
        if (manual) {
          state = {
            ...state,
            status: prevRelease && state.hasUpdate ? 'available' : 'error',
            checkedAt: Date.now(),
            manual: true,
            error: error.message || '检查更新失败，请稍后重试'
          };
          emit();
          throw error;
        }
        state = {
          ...state,
          status: prevStatus === 'checking' ? 'idle' : prevStatus,
          checkedAt: Date.now(),
          error: ''
        };
        emit();
        return snapshot();
      } finally {
        checkPromise = null;
      }
    })();

    return checkPromise;
  }

  async function download() {
    if (state.status === 'downloading' || state.status === 'verifying') return snapshot();
    const pkg = state.release?.pkg;
    if (!state.hasUpdate || !pkg) {
      throw new Error('当前平台暂无可直接下载的更新包，请前往官网下载');
    }

    fs.mkdirSync(downloadDir, { recursive: true });
    const finalPath = path.join(downloadDir, pkg.asciiFileName);
    if (await verifyExistingFile(finalPath, pkg.sha256, pkg.sizeBytes)) {
      state = {
        ...state,
        status: 'ready',
        downloadedPath: finalPath,
        progress: { received: pkg.sizeBytes, total: pkg.sizeBytes, percent: 100 },
        error: ''
      };
      emit();
      return snapshot();
    }

    const partPath = finalPath + '.' + process.pid + '.' + Date.now() + '.part';
    downloadController = new AbortController();
    const signal = downloadController.signal;
    state = {
      ...state,
      status: 'downloading',
      dismissed: false,
      downloadedPath: '',
      progress: { received: 0, total: pkg.sizeBytes, percent: 0 },
      error: ''
    };
    emit();

    let lastEmitAt = 0;
    let lastPercent = -1;
    const onProgress = (received, total) => {
      const safeTotal = total || pkg.sizeBytes;
      const percent = safeTotal > 0 ? Math.min(99, Math.floor((received / safeTotal) * 100)) : 0;
      const now = Date.now();
      if (percent !== lastPercent || now - lastEmitAt >= 150) {
        lastEmitAt = now;
        lastPercent = percent;
        state = { ...state, progress: { received, total: safeTotal, percent } };
        emit();
      }
    };

    const preferDirect = api.transport?.() === 'direct-https' && Boolean(directTransport);
    const attempt = usingDirect =>
      streamDownloadOnce({
        transport: usingDirect ? directTransport : net,
        usingDirect,
        networkSession,
        url: pkg.url,
        partPath,
        maxBytes: pkg.sizeBytes,
        signal,
        onProgress
      });

    try {
      let result;
      try {
        result = await attempt(preferDirect);
      } catch (error) {
        const certErr = /CERT|SSL|TLS/i.test(String(error.code || '') + ' ' + error.message);
        const canFallback =
          Boolean(directTransport) &&
          Boolean(net) &&
          error.transportFailure === true &&
          error.name !== 'AbortError' &&
          !signal.aborted &&
          !certErr;
        if (!canFallback) throw error;
        result = await attempt(!preferDirect);
      }

      state = {
        ...state,
        status: 'verifying',
        progress: { received: result.received, total: pkg.sizeBytes, percent: 100 }
      };
      emit();

      if (result.received !== pkg.sizeBytes || result.sha256 !== pkg.sha256) {
        try { fs.unlinkSync(partPath); } catch (_) {}
        throw new Error('安装包 SHA-256 校验失败，已自动删除损坏文件，请重试或前往官网下载');
      }

      fs.renameSync(partPath, finalPath);
      state = {
        ...state,
        status: 'ready',
        downloadedPath: finalPath,
        progress: { received: pkg.sizeBytes, total: pkg.sizeBytes, percent: 100 },
        error: ''
      };
      onLog('downloaded', { version: state.release.latestVersion, sizeBytes: pkg.sizeBytes });
      emit();
      return snapshot();
    } catch (error) {
      try { fs.unlinkSync(partPath); } catch (_) {}
      if (error.name === 'AbortError' || signal.aborted) {
        state = {
          ...state,
          status: 'available',
          progress: { received: 0, total: pkg.sizeBytes, percent: 0 },
          error: ''
        };
        emit();
        return snapshot();
      }
      state = {
        ...state,
        status: 'error',
        downloadedPath: '',
        error: error.message || '安装包下载失败，请重试或前往官网下载'
      };
      onLog('download-error', { error: state.error });
      emit();
      throw error;
    } finally {
      if (downloadController?.signal === signal) downloadController = null;
    }
  }

  function cancelDownload() {
    if (downloadController) {
      downloadController.abort();
      downloadController = null;
    }
    return snapshot();
  }

  async function install() {
    const pkg = state.release?.pkg;
    if (state.status !== 'ready' || !state.downloadedPath || !pkg) {
      throw new Error('安装包尚未下载完成');
    }
    const intact = await verifyExistingFile(state.downloadedPath, pkg.sha256, pkg.sizeBytes);
    if (!intact) {
      try { fs.unlinkSync(state.downloadedPath); } catch (_) {}
      state = {
        ...state,
        status: 'error',
        downloadedPath: '',
        error: '安装包完整性校验未通过，请重新下载'
      };
      emit();
      throw new Error(state.error);
    }

    onLog('install', { version: state.release.latestVersion, platform });
    if (platform === 'win32') {
      spawnInstaller(state.downloadedPath);
      setTimeout(() => quitApp(), 300).unref();
      return { action: 'installer-launched', path: state.downloadedPath };
    }
    const openError = await openPath(state.downloadedPath);
    if (openError) {
      throw new Error('打开安装包失败：' + openError);
    }
    return { action: 'dmg-opened', path: state.downloadedPath };
  }

  function skip() {
    if (!state.hasUpdate || state.forceUpdate || !state.release?.latestVersion) {
      return snapshot();
    }
    setSkippedVersion(state.release.latestVersion);
    state = { ...state, dismissed: true };
    emit();
    return snapshot();
  }

  async function openDownloadPage() {
    const target = sanitizeDownloadPageUrl(state.release?.downloadPageUrl);
    await openExternal(target);
    return target;
  }

  function startAutoCheck({ initialDelayMs = 3000, intervalMs = 30 * 60 * 1000 } = {}) {
    stop();
    startupTimer = setTimeout(() => {
      check({ manual: false }).catch(() => {});
    }, initialDelayMs);
    startupTimer.unref?.();
    intervalTimer = setInterval(() => {
      check({ manual: false }).catch(() => {});
    }, intervalMs);
    intervalTimer.unref?.();
  }

  function stop() {
    clearTimeout(startupTimer);
    clearInterval(intervalTimer);
    startupTimer = null;
    intervalTimer = null;
    cancelDownload();
  }

  return {
    snapshot,
    check,
    download,
    cancelDownload,
    install,
    skip,
    openDownloadPage,
    startAutoCheck,
    stop
  };
}

module.exports = {
  compareVersions,
  isValidVersion,
  normalizeRelease,
  formatSize,
  createUpdater
};
