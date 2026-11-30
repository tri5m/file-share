(function () {
  const { $, escapeHtml, t } = window.FileShareUtils;

  const state = {
    role: 'client',
    isTauri: false,
    serverRunning: false,
    activeView: 'items',
    directories: [],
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
      if (state.initialized) return;
      state.initialized = true;
      bind();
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
