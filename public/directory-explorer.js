(function () {
  const { $, escapeHtml, formatSize, formatTime, t } = window.FileShareUtils;

  const ACCESS_STORAGE_KEY = 'fileshare.directoryAccess';

  const state = {
    role: 'client',
    isTauri: false,
    serverRunning: false,
    apiBase: '',
    activeView: 'items',
    directories: [],
    adminAccess: { required: false, salt: null },
    clientAccess: { required: false, salt: null, loaded: false },
    unlockError: '',
    unlocking: false,
    roots: [],
    rootId: '',
    listing: null,
    clientError: '',
    clientLoading: false,
    directoryEvents: null,
    directoryReconnectTimer: null,
    uploadTasks: [],
    uploadTaskId: 0,
    uploadRunning: false,
    clientRootsRefreshPending: false,
    shareEnded: false,
    initialized: false,
    loading: false
  };

  // Pure-JS SHA-256 & HMAC-SHA256 so LAN HTTP (non-secure context) works everywhere
  // without depending on window.crypto.subtle.
  const SHA256_K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
  ]);

  function utf8Bytes(str) {
    return new TextEncoder().encode(str);
  }

  function bytesToBase64(bytes) {
    let binary = '';
    for (let i = 0; i < bytes.length; i += 1) {
      binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary);
  }

  function base64ToBytes(value) {
    const binary = atob(value);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  }

  function sha256(bytes) {
    const bitLen = bytes.length * 8;
    const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
    const padded = new Uint8Array(paddedLen);
    padded.set(bytes);
    padded[bytes.length] = 0x80;
    const view = new DataView(padded.buffer);
    view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
    view.setUint32(paddedLen - 4, bitLen >>> 0, false);

    let h0 = 0x6a09e667;
    let h1 = 0xbb67ae85;
    let h2 = 0x3c6ef372;
    let h3 = 0xa54ff53a;
    let h4 = 0x510e527f;
    let h5 = 0x9b05688c;
    let h6 = 0x1f83d9ab;
    let h7 = 0x5be0cd19;

    const w = new Uint32Array(64);
    for (let offset = 0; offset < paddedLen; offset += 64) {
      for (let i = 0; i < 16; i += 1) {
        w[i] = view.getUint32(offset + i * 4, false);
      }
      for (let i = 16; i < 64; i += 1) {
        const s0 = ((w[i - 15] >>> 7) | (w[i - 15] << 25)) ^ ((w[i - 15] >>> 18) | (w[i - 15] << 14)) ^ (w[i - 15] >>> 3);
        const s1 = ((w[i - 2] >>> 17) | (w[i - 2] << 15)) ^ ((w[i - 2] >>> 19) | (w[i - 2] << 13)) ^ (w[i - 2] >>> 10);
        w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
      }
      let a = h0;
      let b = h1;
      let c = h2;
      let d = h3;
      let e = h4;
      let f = h5;
      let g = h6;
      let h = h7;
      for (let i = 0; i < 64; i += 1) {
        const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
        const ch = (e & f) ^ (~e & g);
        const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
        const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
        const maj = (a & b) ^ (a & c) ^ (b & c);
        const temp2 = (S0 + maj) >>> 0;
        h = g;
        g = f;
        f = e;
        e = (d + temp1) >>> 0;
        d = c;
        c = b;
        b = a;
        a = (temp1 + temp2) >>> 0;
      }
      h0 = (h0 + a) >>> 0;
      h1 = (h1 + b) >>> 0;
      h2 = (h2 + c) >>> 0;
      h3 = (h3 + d) >>> 0;
      h4 = (h4 + e) >>> 0;
      h5 = (h5 + f) >>> 0;
      h6 = (h6 + g) >>> 0;
      h7 = (h7 + h) >>> 0;
    }

    const digest = new Uint8Array(32);
    const out = new DataView(digest.buffer);
    out.setUint32(0, h0, false);
    out.setUint32(4, h1, false);
    out.setUint32(8, h2, false);
    out.setUint32(12, h3, false);
    out.setUint32(16, h4, false);
    out.setUint32(20, h5, false);
    out.setUint32(24, h6, false);
    out.setUint32(28, h7, false);
    return digest;
  }

  function hmacSha256(keyBytes, messageBytes) {
    const blockSize = 64;
    const normalized = new Uint8Array(blockSize);
    if (keyBytes.length > blockSize) {
      normalized.set(sha256(keyBytes));
    } else {
      normalized.set(keyBytes);
    }
    const innerPad = new Uint8Array(blockSize + messageBytes.length);
    const outerPad = new Uint8Array(blockSize + 32);
    for (let i = 0; i < blockSize; i += 1) {
      innerPad[i] = normalized[i] ^ 0x36;
      outerPad[i] = normalized[i] ^ 0x5c;
    }
    innerPad.set(messageBytes, blockSize);
    outerPad.set(sha256(innerPad), blockSize);
    return sha256(outerPad);
  }

  function deriveSecret(salt, password) {
    const saltBytes = utf8Bytes(salt);
    const passwordBytes = utf8Bytes(password);
    const combined = new Uint8Array(saltBytes.length + 1 + passwordBytes.length);
    combined.set(saltBytes, 0);
    combined[saltBytes.length] = 0;
    combined.set(passwordBytes, saltBytes.length + 1);
    return bytesToBase64(sha256(combined));
  }

  function randomNonce() {
    const bytes = new Uint8Array(16);
    if (window.crypto?.getRandomValues) {
      window.crypto.getRandomValues(bytes);
    } else {
      for (let i = 0; i < bytes.length; i += 1) {
        bytes[i] = Math.floor(Math.random() * 256);
      }
    }
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  }

  function getStoredSecret(salt) {
    if (!salt) return '';
    try {
      const raw = window.sessionStorage.getItem(ACCESS_STORAGE_KEY);
      if (!raw) return '';
      const parsed = JSON.parse(raw);
      if (parsed?.salt === salt && typeof parsed.secret === 'string' && parsed.secret) {
        return parsed.secret;
      }
    } catch (_) {}
    return '';
  }

  function saveStoredSecret(salt, secret) {
    try {
      window.sessionStorage.setItem(ACCESS_STORAGE_KEY, JSON.stringify({ salt, secret }));
    } catch (_) {}
  }

  function clearStoredSecret() {
    try {
      window.sessionStorage.removeItem(ACCESS_STORAGE_KEY);
    } catch (_) {}
  }

  function signRequest(method, targetPath, secretOverride = '') {
    if (!state.clientAccess.required) return null;
    const secret = secretOverride || getStoredSecret(state.clientAccess.salt);
    if (!secret) return null;
    const nonce = randomNonce();
    const key = base64ToBytes(secret);
    const message = utf8Bytes(`${method.toUpperCase()}\n${targetPath}\n${nonce}`);
    const signature = bytesToBase64(hmacSha256(key, message));
    return { nonce, signature };
  }

  function appendAuthQuery(targetPath, auth) {
    if (!auth) return targetPath;
    const joiner = targetPath.includes('?') ? '&' : '?';
    return `${targetPath}${joiner}nonce=${encodeURIComponent(auth.nonce)}&signature=${encodeURIComponent(auth.signature)}`;
  }

  function notify(message, type = 'error') {
    window.FileShareApp?.showToast?.(message, type);
  }

  function setActiveView(view) {
    state.activeView = view;
    document.querySelectorAll('[data-content-view]').forEach((button) => {
      const active = button.dataset.contentView === view;
      button.classList.toggle('active', active);
      button.setAttribute('aria-selected', String(active));
    });
    const itemsPanel = $('itemsPanel');
    const directoriesPanel = $('directoriesPanel');
    if (itemsPanel) itemsPanel.hidden = view !== 'items';
    if (directoriesPanel) directoriesPanel.hidden = view !== 'directories';
    if (view === 'directories' && state.role === 'admin') refreshAdminDirectories();
    if (view === 'directories' && state.role === 'client') refreshClientDirectories();
    if (view !== 'directories') closeDirectoryEvents();
  }

  function renderAdminPasswordStatus() {
    const statusEl = $('directoryPasswordStatus');
    const clearBtn = $('directoryPasswordClear');
    if (!statusEl || !clearBtn) return;
    const enabled = Boolean(state.adminAccess?.required);
    statusEl.textContent = enabled ? t('directoryPasswordSet') : t('directoryPasswordUnset');
    statusEl.classList.toggle('is-enabled', enabled);
    clearBtn.hidden = !enabled;
  }

  function renderAdminDirectories() {
    const root = $('adminDirectories');
    const empty = $('directoryEmpty');
    if (!root || !empty) return;
    renderAdminPasswordStatus();
    empty.hidden = state.directories.length > 0;
    root.innerHTML = state.directories.map((directory) => `
      <article class="directory-row${directory.available ? '' : ' directory-invalid'}">
        <div class="directory-icon" aria-hidden="true">📁</div>
        <div class="directory-main">
          <strong>${escapeHtml(directory.name)}</strong>
          <small title="${escapeHtml(directory.path)}">${escapeHtml(directory.path)} · ${escapeHtml(directory.available ? t('directoryAvailable') : t('directoryUnavailable'))}</small>
        </div>
        <div class="directory-actions">
          <button class="secondary" type="button" data-directory-action="reveal" data-directory-id="${escapeHtml(directory.id)}">${t('directoryOpenLocation')}</button>
          <button class="secondary directory-remove" type="button" data-directory-action="remove" data-directory-id="${escapeHtml(directory.id)}">${t('remove')}</button>
        </div>
      </article>
    `).join('');
  }

  async function refreshAdminDirectories() {
    if (state.role !== 'admin' || !state.isTauri || !state.serverRunning || state.loading) return;
    state.loading = true;
    try {
      const [directories, access] = await Promise.all([
        window.__TAURI__.core.invoke('list_admin_directories'),
        window.__TAURI__.core.invoke('get_admin_directory_access')
      ]);
      state.directories = directories;
      state.adminAccess = access || { required: false, salt: null };
      renderAdminDirectories();
    } catch (error) {
      notify(error?.message || String(error));
    } finally {
      state.loading = false;
    }
  }

  async function fetchAccessInfo() {
    const response = await fetch(`${state.apiBase}/api/directories/access-info`);
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      throw new Error(data.error || t('requestFailed', { status: response.status }));
    }
    const info = await response.json();
    state.clientAccess = {
      required: Boolean(info?.required),
      salt: info?.salt || null,
      loaded: true
    };
    if (!state.clientAccess.required) {
      clearStoredSecret();
      state.unlockError = '';
    }
    return state.clientAccess;
  }

  async function request(path, options = {}, secretOverride = '') {
    const method = (options.method || 'GET').toUpperCase();
    const headers = new Headers(options.headers || {});
    const auth = signRequest(method, path, secretOverride);
    if (auth) {
      headers.set('X-Directory-Nonce', auth.nonce);
      headers.set('X-Directory-Signature', auth.signature);
    }
    const response = await fetch(`${state.apiBase}${path}`, { ...options, method, headers });
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      const error = new Error(data.error || t('requestFailed', { status: response.status }));
      error.status = response.status;
      throw error;
    }
    return response.json();
  }

  function isLocked() {
    return state.clientAccess.required && !getStoredSecret(state.clientAccess.salt);
  }

  async function handleUnauthorized(message) {
    clearStoredSecret();
    closeDirectoryEvents();
    state.roots = [];
    state.listing = null;
    state.clientError = '';
    try {
      await fetchAccessInfo();
    } catch (_) {}
    if (state.clientAccess.required) {
      state.unlockError = message || t('directoryUnlockExpired');
    }
    renderClientDirectories();
  }

  function directoryPathQuery(path) {
    return path ? `?path=${encodeURIComponent(path)}` : '';
  }

  function clientDownloadUrl(path) {
    const target = `/api/directories/${encodeURIComponent(state.rootId)}/download?path=${encodeURIComponent(path)}`;
    const auth = signRequest('GET', target);
    return `${state.apiBase}${appendAuthQuery(target, auth)}`;
  }

  function closeDirectoryEvents() {
    if (state.directoryReconnectTimer) {
      clearTimeout(state.directoryReconnectTimer);
      state.directoryReconnectTimer = null;
    }
    if (!state.directoryEvents) return;
    state.directoryEvents.close();
    state.directoryEvents = null;
  }

  function connectDirectoryEvents() {
    if (!state.rootId || !state.listing || state.activeView !== 'directories' || isLocked() || state.shareEnded) return;
    closeDirectoryEvents();
    const path = state.listing.path || '';
    const target = `/api/directories/${encodeURIComponent(state.rootId)}/events${directoryPathQuery(path)}`;
    const auth = signRequest('GET', target);
    const url = `${state.apiBase}${appendAuthQuery(target, auth)}`;
    const events = new EventSource(url);
    state.directoryEvents = events;
    events.addEventListener('share-stopped', () => {
      if (state.directoryEvents !== events) return;
      state.shareEnded = true;
      closeDirectoryEvents();
      notify(t('shareEnded'), 'warning');
    });
    events.addEventListener('directory-error', (event) => {
      try {
        const data = JSON.parse(event.data);
        notify(data.error || t('directoryReadFailed'));
      } catch (_) {
        notify(t('directoryReadFailed'));
      }
    });
    events.onmessage = () => {
      if (state.directoryEvents !== events || state.clientLoading) return;
      loadClientEntries(path, { reconnect: false });
    };
    events.onerror = () => {
      if (state.directoryEvents !== events || state.shareEnded) return;
      if (state.clientAccess.required) {
        // Nonce is single-use, so close and reconnect with a fresh signed URL.
        closeDirectoryEvents();
        state.directoryReconnectTimer = setTimeout(() => {
          state.directoryReconnectTimer = null;
          connectDirectoryEvents();
        }, 2500);
      }
    };
  }

  function renderUnlockCard() {
    return `
      <div class="directory-browser-head">
        <div>
          <h2>${t('directoryBrowse')}</h2>
          <p>${t('directoryBrowserDescription')}</p>
        </div>
      </div>
      <div class="directory-security-note" role="note"><strong>⚠</strong><span>${t('directorySecurityWarning')}</span></div>
      <form id="directoryUnlockForm" class="directory-unlock-card">
        <div class="directory-unlock-icon" aria-hidden="true">🔒</div>
        <h3>${t('directoryUnlockTitle')}</h3>
        <p>${t('directoryUnlockHint')}</p>
        <div class="directory-unlock-row">
          <input id="directoryUnlockInput" type="password" autocomplete="current-password" placeholder="${escapeHtml(t('directoryUnlockPlaceholder'))}" required ${state.unlocking ? 'disabled' : ''}>
          <button type="submit" class="directory-toolbar-button primary" ${state.unlocking ? 'disabled' : ''}>${t('directoryUnlockSubmit')}</button>
        </div>
        ${state.unlockError ? `<p class="directory-unlock-error" role="alert">${escapeHtml(state.unlockError)}</p>` : ''}
      </form>
    `;
  }

  function renderClientDirectories() {
    const root = $('directoryExplorer');
    if (!root) return;
    if (state.clientAccess.loaded && isLocked()) {
      root.innerHTML = renderUnlockCard();
      return;
    }
    if (state.clientError) {
      root.innerHTML = `<div class="directory-empty"><strong>${escapeHtml(state.clientError)}</strong><p>${t('directoryRetryHint')}</p><button type="button" class="secondary directory-retry-button" data-directory-action="refresh">${t('directoryRefresh')}</button></div>`;
      return;
    }
    if (!state.roots.length) {
      root.innerHTML = `<div class="directory-empty"><strong>${t('directoryEmpty')}</strong><p>${t('directoryEmptyHint')}</p></div>`;
      return;
    }
    if (!state.roots.some((item) => item.available)) {
      root.innerHTML = `<div class="directory-empty"><strong>${t('directoryUnavailableAll')}</strong><p>${t('directoryUnavailableAllHint')}</p><button type="button" class="secondary directory-retry-button" data-directory-action="refresh">${t('directoryRefresh')}</button></div>`;
      return;
    }
    if (!state.listing) {
      root.innerHTML = `<div class="directory-empty">${t('loading')}</div>`;
      return;
    }
    const listing = state.listing;
    const availableRoots = state.roots.filter((item) => item.available);
    const rootOptions = state.roots.map((item) => `<option value="${escapeHtml(item.id)}"${item.id === state.rootId ? ' selected' : ''}${item.available ? '' : ' disabled'}>📁 ${escapeHtml(item.name)}${item.available ? '' : ` · ${escapeHtml(t('directoryUnavailableShort'))}`}</option>`).join('');
    const parent = listing.parentPath == null ? '' : `<div class="directory-browser-row directory-parent-row" data-directory-action="back" data-directory-path="${escapeHtml(listing.parentPath || '')}"><div class="directory-entry-name"><span class="directory-entry-icon">↩</span><span>${t('directoryParent')}</span></div><span>—</span><span>—</span><button type="button" class="directory-entry-action" data-directory-action="back" data-directory-path="${escapeHtml(listing.parentPath || '')}">${t('directoryBack')}</button></div>`;
    const entries = listing.entries.map((entry) => {
      const unavailable = !entry.available;
      const isFolder = entry.kind === 'directory';
      return `<div class="directory-browser-row${unavailable ? ' directory-entry-unavailable' : ''}" data-directory-kind="${entry.kind}" data-directory-path="${escapeHtml(entry.path)}">
        <div class="directory-entry-name"><span class="directory-entry-icon ${isFolder ? '' : 'file'}">${isFolder ? '📁' : '▤'}</span>${renderEntryName(entry.name, isFolder)}</div>
        <span>${isFolder ? '—' : formatSize(entry.size)}</span>
        <span>${entry.modifiedAt ? formatTime(entry.modifiedAt) : '—'}</span>
        ${isFolder ? '<span></span>' : `<button type="button" class="directory-entry-action" data-directory-action="download"${unavailable ? ' disabled' : ''}>${t('download')}</button>`}
      </div>`;
    }).join('');
    root.innerHTML = `
      <div class="directory-browser-head">
        <div>
          <h2>${t('directoryBrowse')}</h2>
          <p>${t('directoryBrowserDescription')}</p>
        </div>
      </div>
      <div class="directory-security-note" role="note"><strong>⚠</strong><span>${t('directorySecurityWarning')}</span></div>
      <div class="directory-browser-toolbar">
        <select id="directoryRootSelect" class="directory-root-select" aria-label="${t('chooseDirectory')}">${rootOptions}</select>
        <div class="directory-toolbar-actions">
          <button type="button" class="directory-toolbar-button" data-directory-action="refresh">↻ ${t('directoryRefresh')}</button>
          <button type="button" class="directory-toolbar-button primary" data-directory-action="upload"${state.shareEnded ? ' disabled' : ''}>↑ ${t('directoryUpload')}</button>
          <input id="directoryFileInput" type="file" multiple hidden>
        </div>
      </div>
      <div class="directory-breadcrumbs" aria-label="${t('directoryBrowse')}">${renderBreadcrumbs(listing)}</div>
      <div class="directory-browser-table" role="table" aria-label="${t('directoryBrowse')}">
        <div class="directory-browser-row directory-browser-header"><span>${t('directoryName')}</span><span>${t('directorySize')}</span><span>${t('directoryModified')}</span><span></span></div>
        ${parent}${entries}
      </div>
      <div class="directory-browser-footer"><span>● ${listing.entries.length} ${t(listing.entries.length === 1 ? 'directoryItemSingular' : 'directoryItems')} · ${t('directoryLive')}${listing.truncated ? ` · ${t('directoryLimitHint', { limit: 500 })}` : ''}</span><span>${availableRoots.length} ${t(availableRoots.length === 1 ? 'directoryRootSingular' : 'directoryRoots')}</span></div>
      ${renderUploadTray()}
    `;
  }

  function renderEntryName(name, isFolder) {
    const extensionIndex = isFolder ? -1 : name.lastIndexOf('.');
    const hasExtension = extensionIndex > 0 && extensionIndex < name.length - 1;
    const prefix = hasExtension ? name.slice(0, extensionIndex) : name;
    const suffix = hasExtension ? name.slice(extensionIndex) : '';
    return `<span class="directory-entry-name-text" title="${escapeHtml(name)}"><span class="directory-entry-name-prefix">${escapeHtml(prefix)}</span>${suffix ? `<span class="directory-entry-name-suffix">${escapeHtml(suffix)}</span>` : ''}</span>`;
  }

  function renderUploadTray() {
    const visible = state.uploadTasks.filter((task) => task.status !== 'completed' || !task.dismissed);
    if (!visible.length) return '';
    return `<section class="directory-upload-tray" aria-live="polite"><div class="directory-upload-head"><strong>${t('directoryUploadQueue')}</strong><button type="button" data-directory-action="upload-clear" aria-label="${t('close')}">×</button></div>${visible.map((task) => `<div class="directory-upload-task"><div class="directory-upload-task-top"><span>${escapeHtml(task.name)}</span><span>${task.status === 'uploading' ? `${task.percent}%` : escapeHtml(task.statusText)}</span></div><progress max="100" value="${task.percent}"></progress>${task.status === 'failed' ? `<button type="button" class="directory-upload-retry" data-directory-action="upload-retry" data-upload-id="${task.id}">${t('directoryRetry')}</button>` : ''}</div>`).join('')}</section>`;
  }

  function renderBreadcrumbs(listing) {
    const parts = listing.path ? listing.path.split('/').filter(Boolean) : [];
    let current = '';
    const rootButton = `<button type="button" class="directory-crumb" title="${escapeHtml(listing.directory.name)}" data-directory-action="navigate" data-directory-path="">${escapeHtml(listing.directory.name)}</button>`;
    const buttons = parts.map((part) => {
      current = current ? `${current}/${part}` : part;
      return `<span class="directory-crumb-sep" aria-hidden="true">/</span><button type="button" class="directory-crumb" title="${escapeHtml(part)}" data-directory-action="navigate" data-directory-path="${escapeHtml(current)}">${escapeHtml(part)}</button>`;
    });
    return `${rootButton}${buttons.join('')}`;
  }

  async function loadClientRoots() {
    state.clientError = '';
    await fetchAccessInfo();
    if (isLocked()) {
      closeDirectoryEvents();
      state.roots = [];
      state.listing = null;
      renderClientDirectories();
      return;
    }
    try {
      state.roots = await request('/api/directories');
    } catch (error) {
      if (error?.status === 401) {
        await handleUnauthorized();
        return;
      }
      throw error;
    }
    const first = state.roots.find((item) => item.available) || state.roots[0];
    if (!first) {
      state.rootId = '';
      state.listing = null;
      renderClientDirectories();
      return;
    }
    if (!state.roots.some((item) => item.id === state.rootId && item.available)) {
      state.rootId = first.id;
      state.listing = null;
    }
    await loadClientEntries(state.listing?.path || '');
  }

  async function refreshClientRoots() {
    if (state.role !== 'client') return;
    if (state.clientLoading) {
      state.clientRootsRefreshPending = true;
      return;
    }
    try {
      await loadClientRoots();
    } catch (error) {
      state.clientError = error?.message || String(error) || t('directoryReadFailed');
      renderClientDirectories();
    }
  }

  async function loadClientEntries(path, options = {}) {
    if (!state.rootId || state.clientLoading) return;
    if (isLocked()) {
      renderClientDirectories();
      return;
    }
    const previousPath = state.listing?.path;
    state.clientLoading = true;
    state.clientError = '';
    try {
      state.listing = await request(`/api/directories/${encodeURIComponent(state.rootId)}/entries${directoryPathQuery(path)}`);
      renderClientDirectories();
      if (options.resetScroll || previousPath !== state.listing.path) {
        window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
      }
      if (options.reconnect !== false) connectDirectoryEvents();
    } catch (error) {
      if (error?.status === 401) {
        await handleUnauthorized();
        return;
      }
      state.listing = null;
      state.clientError = error?.message || String(error) || t('directoryReadFailed');
      renderClientDirectories();
    } finally {
      state.clientLoading = false;
      if (state.clientRootsRefreshPending) {
        state.clientRootsRefreshPending = false;
        refreshClientRoots();
      }
    }
  }

  async function refreshClientDirectories() {
    if (state.role !== 'client' || state.activeView !== 'directories' || state.clientLoading) return;
    try {
      if (!state.clientAccess.loaded || isLocked() || !state.roots.length) await loadClientRoots();
      else await loadClientEntries(state.listing?.path || '');
    } catch (error) {
      state.clientError = error?.message || String(error) || t('directoryReadFailed');
      renderClientDirectories();
    }
  }

  async function submitUnlockPassword(password) {
    if (!password || state.unlocking) return;
    state.unlocking = true;
    state.unlockError = '';
    renderClientDirectories();
    try {
      const access = await fetchAccessInfo();
      if (!access.required) {
        state.unlocking = false;
        await loadClientRoots();
        return;
      }
      const secret = deriveSecret(access.salt, password);
      const roots = await request('/api/directories', {}, secret);
      saveStoredSecret(access.salt, secret);
      state.unlockError = '';
      state.roots = roots;
      const first = state.roots.find((item) => item.available) || state.roots[0];
      state.rootId = first ? first.id : '';
      state.listing = null;
      state.unlocking = false;
      if (state.rootId) {
        await loadClientEntries('');
      } else {
        renderClientDirectories();
      }
    } catch (error) {
      state.unlocking = false;
      state.unlockError = error?.status === 401
        ? t('directoryUnlockInvalid')
        : (error?.message || String(error));
      renderClientDirectories();
      $('directoryUnlockInput')?.focus();
    }
  }

  function pumpDirectoryUploads() {
    if (state.uploadRunning) return;
    const task = state.uploadTasks.find((item) => item.status === 'queued');
    if (!task) {
      renderClientDirectories();
      return;
    }
    state.uploadRunning = true;
    task.status = 'uploading';
    task.statusText = t('directoryUploading');
    const xhr = new XMLHttpRequest();
    task.xhr = xhr;
    xhr.upload.onprogress = (event) => {
      if (!event.lengthComputable) return;
      task.percent = Math.min(99, Math.floor(event.loaded / event.total * 100));
      renderClientDirectories();
    };
    xhr.onload = () => {
      let data = null;
      try { data = JSON.parse(xhr.responseText); } catch (_) {}
      if (xhr.status >= 200 && xhr.status < 300 && data?.entries) {
        task.status = 'completed';
        task.percent = 100;
        task.statusText = t('directoryUploadDone');
        if (state.listing?.path === task.path && state.rootId === task.rootId) {
          state.listing = data;
        }
      } else if (xhr.status === 401) {
        task.status = 'failed';
        task.statusText = t('directoryUnlockExpired');
        task.xhr = null;
        state.uploadRunning = false;
        handleUnauthorized();
        return;
      } else {
        task.status = 'failed';
        task.statusText = data?.error || t('directoryUploadFailed');
      }
      task.xhr = null;
      state.uploadRunning = false;
      renderClientDirectories();
      pumpDirectoryUploads();
    };
    xhr.onerror = () => {
      task.status = 'failed';
      task.statusText = t('directoryUploadFailed');
      task.xhr = null;
      state.uploadRunning = false;
      renderClientDirectories();
      pumpDirectoryUploads();
    };
    const target = `/api/directories/${encodeURIComponent(task.rootId)}/upload${directoryPathQuery(task.path)}`;
    xhr.open('POST', `${state.apiBase}${target}`);
    const auth = signRequest('POST', target);
    if (auth) {
      xhr.setRequestHeader('X-Directory-Nonce', auth.nonce);
      xhr.setRequestHeader('X-Directory-Signature', auth.signature);
    }
    const formData = new FormData();
    formData.append('file', task.file, task.name);
    xhr.send(formData);
  }

  function uploadDirectoryFiles(files) {
    const targetPath = state.listing?.path || '';
    const rootId = state.rootId;
    Array.from(files || []).filter((file) => file?.size > 0).forEach((file) => {
      state.uploadTasks.push({
        id: String(++state.uploadTaskId),
        rootId,
        path: targetPath,
        file,
        name: file.name || 'file',
        percent: 0,
        status: 'queued',
        statusText: t('uploadQueued'),
        dismissed: false,
        xhr: null
      });
    });
    renderClientDirectories();
    pumpDirectoryUploads();
  }

  function bindClientExplorer() {
    $('directoryExplorer')?.addEventListener('submit', (event) => {
      if (event.target.id !== 'directoryUnlockForm') return;
      event.preventDefault();
      const input = $('directoryUnlockInput');
      submitUnlockPassword(input?.value || '');
    });
    $('directoryExplorer')?.addEventListener('change', (event) => {
      if (event.target.id === 'directoryRootSelect') {
        state.rootId = event.target.value;
        state.listing = null;
        loadClientEntries('').catch((error) => notify(error?.message || String(error)));
        return;
      }
      if (event.target.id === 'directoryFileInput') {
        uploadDirectoryFiles(event.target.files);
        event.target.value = '';
      }
    });
    $('directoryExplorer')?.addEventListener('dblclick', (event) => {
      const row = event.target.closest('[data-directory-kind="directory"]');
      if (row && !row.classList.contains('directory-entry-unavailable')) {
        loadClientEntries(row.dataset.directoryPath, { resetScroll: true });
      }
    });
    $('directoryExplorer')?.addEventListener('click', (event) => {
      const action = event.target.closest('[data-directory-action]');
      if (!action || action.disabled) return;
      const type = action.dataset.directoryAction;
      if (type === 'refresh') refreshClientDirectories();
      if (type === 'navigate' || type === 'back') {
        const targetPath = action.dataset.directoryPath ?? action.closest('[data-directory-path]')?.dataset.directoryPath ?? '';
        loadClientEntries(targetPath, { resetScroll: true });
      }
      if (type === 'download') {
        const targetPath = action.closest('[data-directory-path]')?.dataset.directoryPath || '';
        window.location.href = clientDownloadUrl(targetPath);
      }
      if (type === 'upload') $('directoryFileInput')?.click();
      if (type === 'upload-retry') {
        const task = state.uploadTasks.find((item) => item.id === action.dataset.uploadId);
        if (task) {
          task.status = 'queued';
          task.percent = 0;
          task.statusText = t('uploadQueued');
          task.dismissed = false;
          pumpDirectoryUploads();
        }
      }
      if (type === 'upload-clear') {
        state.uploadTasks = state.uploadTasks.filter((item) => item.status === 'queued' || item.status === 'uploading');
        renderClientDirectories();
      }
    });
  }

  async function addAdminDirectory() {
    if (!state.isTauri || !state.serverRunning) return;
    const selected = await window.__TAURI__.core.invoke('pick_admin_directory');
    if (!selected) return;
    try {
      await window.__TAURI__.core.invoke('add_admin_directory', { path: selected });
      await refreshAdminDirectories();
      notify(t('directoryAdded'), 'success');
    } catch (error) {
      notify(error?.message || String(error));
    }
  }

  async function removeAdminDirectory(id) {
    try {
      await window.__TAURI__.core.invoke('remove_admin_directory', { id });
      await refreshAdminDirectories();
      notify(t('directoryRemoved'), 'success');
    } catch (error) {
      notify(error?.message || String(error));
    }
  }

  async function revealAdminDirectory(id) {
    try {
      await window.__TAURI__.core.invoke('reveal_admin_directory', { id });
    } catch (error) {
      notify(error?.message || String(error));
    }
  }

  async function saveAdminDirectoryPassword(password) {
    if (!state.isTauri || !state.serverRunning) return;
    try {
      const access = await window.__TAURI__.core.invoke('set_admin_directory_password', {
        password: password || null
      });
      state.adminAccess = access || { required: false, salt: null };
      const input = $('directoryPasswordInput');
      if (input) input.value = '';
      renderAdminPasswordStatus();
      notify(password ? t('directoryPasswordSaved') : t('directoryPasswordCleared'), 'success');
    } catch (error) {
      notify(error?.message || String(error));
    }
  }

  function bind() {
    document.querySelectorAll('[data-content-view]').forEach((button) => {
      button.addEventListener('click', () => setActiveView(button.dataset.contentView));
    });
    $('addDirectoryButton')?.addEventListener('click', () => {
      addAdminDirectory().catch((error) => notify(error?.message || String(error)));
    });
    $('directoryPasswordForm')?.addEventListener('submit', (event) => {
      event.preventDefault();
      const input = $('directoryPasswordInput');
      const value = input?.value || '';
      if (!value) {
        notify(t('directoryPasswordRequiredHint'), 'warning');
        input?.focus();
        return;
      }
      saveAdminDirectoryPassword(value);
    });
    $('directoryPasswordClear')?.addEventListener('click', () => {
      saveAdminDirectoryPassword(null);
    });
    $('adminDirectories')?.addEventListener('click', (event) => {
      const reveal = event.target.closest('[data-directory-action="reveal"]');
      if (reveal) {
        revealAdminDirectory(reveal.dataset.directoryId);
        return;
      }
      const button = event.target.closest('[data-directory-action="remove"]');
      if (button) removeAdminDirectory(button.dataset.directoryId);
    });
  }

  window.FileShareDirectories = {
    init(options = {}) {
      state.role = options.role || 'client';
      state.isTauri = Boolean(options.isTauri);
      state.apiBase = options.apiBase || '';
      if (state.initialized) return;
      state.initialized = true;
      bind();
      bindClientExplorer();
      renderAdminDirectories();
    },
    setServerRunning(running) {
      const next = Boolean(running);
      const changed = state.serverRunning !== next;
      state.serverRunning = next;
      if (changed && state.serverRunning && state.activeView === 'directories') refreshAdminDirectories();
    },
    refresh() {
      return refreshAdminDirectories();
    },
    refreshClientRoots
  };
})();
