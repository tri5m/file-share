(function () {
  const { $, escapeHtml, formatSize, formatTime, t } = window.FileShareUtils;

  const state = {
    role: 'client',
    isTauri: false,
    serverRunning: false,
    apiBase: '',
    activeView: 'items',
    directories: [],
    roots: [],
    rootId: '',
    listing: null,
    clientError: '',
    clientLoading: false,
    directoryEvents: null,
    uploadTasks: [],
    uploadTaskId: 0,
    uploadRunning: false,
    clientRootsRefreshPending: false,
    shareEnded: false,
    initialized: false,
    loading: false
  };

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

  function renderAdminDirectories() {
    const root = $('adminDirectories');
    const empty = $('directoryEmpty');
    if (!root || !empty) return;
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
      state.directories = await window.__TAURI__.core.invoke('list_admin_directories');
      renderAdminDirectories();
    } catch (error) {
      notify(error?.message || String(error));
    } finally {
      state.loading = false;
    }
  }

  async function request(path, options = {}) {
    const response = await fetch(`${state.apiBase}${path}`, options);
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      throw new Error(data.error || t('requestFailed', { status: response.status }));
    }
    return response.json();
  }

  function directoryPathQuery(path) {
    return path ? `?path=${encodeURIComponent(path)}` : '';
  }

  function clientDownloadUrl(path) {
    return `${state.apiBase}/api/directories/${encodeURIComponent(state.rootId)}/download?path=${encodeURIComponent(path)}`;
  }

  function closeDirectoryEvents() {
    if (!state.directoryEvents) return;
    state.directoryEvents.close();
    state.directoryEvents = null;
  }

  function connectDirectoryEvents() {
    if (!state.rootId || !state.listing || state.activeView !== 'directories') return;
    closeDirectoryEvents();
    const path = state.listing.path || '';
    const url = `${state.apiBase}/api/directories/${encodeURIComponent(state.rootId)}/events${directoryPathQuery(path)}`;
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
  }

  function renderClientDirectories() {
    const root = $('directoryExplorer');
    if (!root) return;
    if (state.clientError) {
      root.innerHTML = `<div class="directory-empty"><strong>${escapeHtml(state.clientError)}</strong><p>${t('directoryRetryHint')}</p><button type="button" class="secondary directory-retry-button" data-directory-action="refresh">${t('refreshPage')}</button></div>`;
      return;
    }
    if (!state.roots.length) {
      root.innerHTML = `<div class="directory-empty"><strong>${t('directoryEmpty')}</strong><p>${t('directoryEmptyHint')}</p></div>`;
      return;
    }
    if (!state.roots.some((item) => item.available)) {
      root.innerHTML = `<div class="directory-empty"><strong>${t('directoryUnavailableAll')}</strong><p>${t('directoryUnavailableAllHint')}</p><button type="button" class="secondary directory-retry-button" data-directory-action="refresh">${t('refreshPage')}</button></div>`;
      return;
    }
    if (!state.listing) {
      root.innerHTML = `<div class="directory-empty">${t('loading')}</div>`;
      return;
    }
    const listing = state.listing;
    const availableRoots = state.roots.filter((item) => item.available);
    const rootOptions = state.roots.map((item) => `<option value="${escapeHtml(item.id)}"${item.id === state.rootId ? ' selected' : ''}${item.available ? '' : ' disabled'}>📁 ${escapeHtml(item.name)}${item.available ? '' : ` · ${escapeHtml(t('directoryUnavailableShort'))}`}</option>`).join('');
    const parent = listing.parentPath === null ? '' : `<div class="directory-browser-row directory-parent-row" data-directory-action="back" data-directory-path="${escapeHtml(listing.parentPath || '')}"><div class="directory-entry-name"><span class="directory-entry-icon">↩</span><span>${t('directoryParent')}</span></div><span>—</span><span>—</span><button type="button" class="directory-entry-action">${t('directoryBack')}</button></div>`;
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
      <div class="directory-browser-toolbar"><div class="directory-toolbar-actions">
        <select id="directoryRootSelect" class="directory-root-select" aria-label="${t('chooseDirectory')}">${rootOptions}</select>
        <button type="button" class="directory-toolbar-button" data-directory-action="refresh">↻ ${t('refreshPage')}</button>
        <button type="button" class="directory-toolbar-button primary" data-directory-action="upload"${state.shareEnded ? ' disabled' : ''}>↑ ${t('directoryUpload')}</button>
        <input id="directoryFileInput" type="file" multiple hidden>
      </div></div>
      <div class="directory-breadcrumbs">${renderBreadcrumbs(listing)}</div>
      <div class="directory-browser-table" role="table" aria-label="${t('directoryBrowse')}">
        <div class="directory-browser-row directory-browser-header"><span>${t('directoryName')}</span><span>${t('directorySize')}</span><span>${t('directoryModified')}</span><span></span></div>
        ${parent}${entries}
      </div>
      <div class="directory-browser-footer"><span>● ${listing.entries.length} ${t('directoryItems')} · ${t('directoryLive')}${listing.truncated ? ` · ${t('directoryLimitHint', { limit: 500 })}` : ''}</span><span>${availableRoots.length} ${t('directoryRoots')}</span></div>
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
    const rootButton = `<button type="button" title="${escapeHtml(listing.directory.name)}" data-directory-action="navigate" data-directory-path="">${escapeHtml(listing.directory.name)}</button>`;
    const buttons = parts.map((part) => {
      current = current ? `${current}/${part}` : part;
      return `<span>/</span><button type="button" title="${escapeHtml(part)}" data-directory-action="navigate" data-directory-path="${escapeHtml(current)}">${escapeHtml(part)}</button>`;
    });
    return `${rootButton}${buttons.join('')}`;
  }

  async function loadClientRoots() {
    state.clientError = '';
    state.roots = await request('/api/directories');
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
      if (!state.roots.length) await loadClientRoots();
      else await loadClientEntries(state.listing?.path || '');
    } catch (error) {
      state.clientError = error?.message || String(error) || t('directoryReadFailed');
      renderClientDirectories();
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
    xhr.open('POST', `${state.apiBase}/api/directories/${encodeURIComponent(task.rootId)}/upload${directoryPathQuery(task.path)}`);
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
    $('directoryExplorer')?.addEventListener('change', (event) => {
      if (event.target.id !== 'directoryRootSelect') return;
      state.rootId = event.target.value;
      state.listing = null;
      loadClientEntries('').catch((error) => notify(error?.message || String(error)));
    });
    $('directoryExplorer')?.addEventListener('change', (event) => {
      if (event.target.id === 'directoryFileInput') uploadDirectoryFiles(event.target.files);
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
      if (type === 'navigate' || type === 'back') loadClientEntries(action.dataset.directoryPath || action.closest('[data-directory-path]')?.dataset.directoryPath || '', { resetScroll: true });
      if (type === 'download') window.location.href = clientDownloadUrl(action.closest('[data-directory-path]')?.dataset.directoryPath || '');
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

  function bind() {
    document.querySelectorAll('[data-content-view]').forEach((button) => {
      button.addEventListener('click', () => setActiveView(button.dataset.contentView));
    });
    $('addDirectoryButton')?.addEventListener('click', () => {
      addAdminDirectory().catch((error) => notify(error?.message || String(error)));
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
