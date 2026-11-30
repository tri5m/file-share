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
    clientLoading: false,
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
          <small>${escapeHtml(directory.available ? t('directoryAvailable') : t('directoryUnavailable'))}</small>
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

  function renderClientDirectories() {
    const root = $('directoryExplorer');
    if (!root) return;
    if (!state.roots.length) {
      root.innerHTML = `<div class="directory-empty"><strong>${t('directoryEmpty')}</strong><p>${t('directoryEmptyHint')}</p></div>`;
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
      return `<div class="directory-browser-row${unavailable ? ' directory-entry-unavailable' : ''}" data-directory-kind="${entry.kind}" data-directory-path="${escapeHtml(entry.path)}" data-directory-action="${isFolder ? 'enter' : 'download'}">
        <div class="directory-entry-name"><span class="directory-entry-icon ${isFolder ? '' : 'file'}">${isFolder ? '📁' : '▤'}</span><span>${escapeHtml(entry.name)}</span></div>
        <span>${isFolder ? '—' : formatSize(entry.size)}</span>
        <span>${entry.modifiedAt ? formatTime(entry.modifiedAt) : '—'}</span>
        ${isFolder ? `<button type="button" class="directory-entry-action"${unavailable ? ' disabled' : ''}>${t('directoryEnter')}</button>` : `<button type="button" class="directory-entry-action"${unavailable ? ' disabled' : ''}>${t('download')}</button>`}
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
        <button type="button" class="directory-toolbar-button" data-directory-action="refresh">↻ ${t('refreshPage')}</button>
        <button type="button" class="directory-toolbar-button primary" data-directory-action="upload">↑ ${t('directoryUpload')}</button>
      </div>
      <div class="directory-breadcrumbs">${renderBreadcrumbs(listing)}</div>
      <div class="directory-browser-table" role="table" aria-label="${t('directoryBrowse')}">
        <div class="directory-browser-row directory-browser-header"><span>${t('directoryName')}</span><span>${t('directorySize')}</span><span>${t('directoryModified')}</span><span></span></div>
        ${parent}${entries}
      </div>
      <div class="directory-browser-footer"><span>● ${listing.entries.length} ${t('directoryItems')} · ${t('directoryLive')}</span><span>${availableRoots.length} ${t('directoryRoots')}</span></div>
    `;
  }

  function renderBreadcrumbs(listing) {
    const parts = listing.path ? listing.path.split('/').filter(Boolean) : [];
    let current = '';
    const rootButton = `<button type="button" data-directory-action="navigate" data-directory-path="">${escapeHtml(listing.directory.name)}</button>`;
    const buttons = parts.map((part) => {
      current = current ? `${current}/${part}` : part;
      return `<span>/</span><button type="button" data-directory-action="navigate" data-directory-path="${escapeHtml(current)}">${escapeHtml(part)}</button>`;
    });
    return `${rootButton}${buttons.join('')}`;
  }

  async function loadClientRoots() {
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

  async function loadClientEntries(path) {
    if (!state.rootId || state.clientLoading) return;
    state.clientLoading = true;
    try {
      state.listing = await request(`/api/directories/${encodeURIComponent(state.rootId)}/entries${directoryPathQuery(path)}`);
      renderClientDirectories();
    } catch (error) {
      state.listing = null;
      renderClientDirectories();
      notify(error?.message || String(error));
    } finally {
      state.clientLoading = false;
    }
  }

  async function refreshClientDirectories() {
    if (state.role !== 'client' || state.activeView !== 'directories' || state.clientLoading) return;
    try {
      if (!state.roots.length) await loadClientRoots();
      else await loadClientEntries(state.listing?.path || '');
    } catch (error) {
      notify(error?.message || String(error));
    }
  }

  function bindClientExplorer() {
    $('directoryExplorer')?.addEventListener('change', (event) => {
      if (event.target.id !== 'directoryRootSelect') return;
      state.rootId = event.target.value;
      state.listing = null;
      loadClientEntries('').catch((error) => notify(error?.message || String(error)));
    });
    $('directoryExplorer')?.addEventListener('dblclick', (event) => {
      const row = event.target.closest('[data-directory-kind="directory"]');
      if (row && !row.classList.contains('directory-entry-unavailable')) {
        loadClientEntries(row.dataset.directoryPath);
      }
    });
    $('directoryExplorer')?.addEventListener('click', (event) => {
      const action = event.target.closest('[data-directory-action]');
      if (!action || action.disabled) return;
      const type = action.dataset.directoryAction;
      if (type === 'refresh') refreshClientDirectories();
      if (type === 'navigate' || type === 'back') loadClientEntries(action.dataset.directoryPath || action.closest('[data-directory-path]')?.dataset.directoryPath || '');
      if (type === 'enter') loadClientEntries(action.closest('[data-directory-path]')?.dataset.directoryPath || '');
      if (type === 'download') window.location.href = clientDownloadUrl(action.closest('[data-directory-path]')?.dataset.directoryPath || '');
      if (type === 'upload') notify(t('directoryUploadComingSoon'), 'info');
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
      state.serverRunning = Boolean(running);
      if (state.serverRunning && state.activeView === 'directories') refreshAdminDirectories();
    },
    refresh() {
      return refreshAdminDirectories();
    }
  };
})();
