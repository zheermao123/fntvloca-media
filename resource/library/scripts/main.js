'use strict';

function applyPrefs() {
    document.body.classList.toggle('theme-light', ClassicPrefs.prefs.theme === 'light');
    const size = ClassicPrefs.POSTER_MIN[ClassicPrefs.prefs.posterSize] || ClassicPrefs.POSTER_MIN.medium;
    document.documentElement.style.setProperty('--poster-min', size);
    document.getElementById('app').classList.toggle('sidebar-collapsed', !!ClassicPrefs.prefs.sidebarCollapsed);
    document.body.classList.toggle('platform-mac', IPC.platform === 'darwin');
}

function setActiveNav(name) {
    document.querySelectorAll('.nav-item').forEach((item) => item.classList.toggle('active', item.dataset.nav === name));
    document.querySelectorAll('.ios-seg [data-nav="all"]').forEach((item) => item.classList.toggle('active', !AppState.privacy));
    document.querySelectorAll('.ios-seg [data-privacy]').forEach((item) => item.classList.toggle('active', AppState.privacy));
}

/* ---------- 工具栏右侧紧凑控件组（M1 单行不折行） ---------- */

const TOOLBAR_MENUS = [
    { key: 'watched', width: 84, items: [
        { value: 'all', label: '全部' },
        { value: 'watched', label: '已看' },
        { value: 'unwatched', label: '未看' },
    ] },
    { key: 'sort', width: 102, items: [
        { value: 'added', label: '最近添加' },
        { value: 'title', label: '标题' },
        { value: 'year', label: '年份' },
        { value: 'recentPlayed', label: '最近播放' },
    ] },
];

const filterMenus = {};

function buildToolbarControls() {
    const group = document.getElementById('toolbarGroup');
    group.innerHTML = '';
    for (const filter of TOOLBAR_MENUS) {
        const menu = ClassicUiMenu.createUiMenu({
            items: filter.items,
            value: AppState[filter.key],
            onChange: (value) => {
                AppState[filter.key] = value;
                loadItems();
            },
        });
        menu.el.style.width = `${filter.width}px`;
        menu.el.querySelector('button').style.width = '100%';
        filterMenus[filter.key] = menu;
        group.appendChild(menu.el);
    }

    const seg = document.createElement('div');
    seg.className = 'toolbar-seg';
    seg.title = '海报尺寸';
    for (const [value, label] of [['small', '小'], ['medium', '中'], ['large', '大']]) {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = label;
        button.dataset.size = value;
        button.className = ClassicPrefs.prefs.posterSize === value ? 'active' : '';
        button.addEventListener('click', () => {
            seg.querySelectorAll('button').forEach((item) => item.classList.remove('active'));
            button.classList.add('active');
            setPref('posterSize', value);
        });
        seg.appendChild(button);
    }
    filterMenus.posterSeg = seg;
    group.appendChild(seg);

    const viewToggle = document.createElement('button');
    viewToggle.id = 'viewToggle';
    viewToggle.title = '网格 / 列表切换';
    viewToggle.textContent = AppState.view === 'grid' ? '▦' : '☰';
    viewToggle.addEventListener('click', () => {
        AppState.view = AppState.view === 'grid' ? 'list' : 'grid';
        viewToggle.textContent = AppState.view === 'grid' ? '▦' : '☰';
        renderItems();
    });
    group.appendChild(viewToggle);

    const themeToggle = document.createElement('button');
    themeToggle.id = 'themeToggle';
    themeToggle.title = '深色 / 浅色切换';
    themeToggle.textContent = '◐';
    themeToggle.addEventListener('click', () => setPref('theme', ClassicPrefs.prefs.theme === 'light' ? 'dark' : 'light'));
    group.appendChild(themeToggle);

    const scanBtn = document.createElement('button');
    scanBtn.id = 'scanBtn';
    scanBtn.textContent = '扫描';
    scanBtn.addEventListener('click', startScan);
    group.appendChild(scanBtn);

    const scrapeBtn = document.createElement('button');
    scrapeBtn.id = 'scrapeBtn';
    scrapeBtn.className = 'primary';
    scrapeBtn.textContent = '刮削';
    scrapeBtn.addEventListener('click', startScrape);
    group.appendChild(scrapeBtn);
}

function syncFilters() {
    filterMenus.watched?.setValue(AppState.watched);
    filterMenus.sort?.setValue(AppState.sort);
    if (filterMenus.posterSeg) {
        filterMenus.posterSeg.querySelectorAll('button').forEach((button) => {
            button.classList.toggle('active', button.dataset.size === ClassicPrefs.prefs.posterSize);
        });
    }
}

/* ---------- 导航 ---------- */

function loadNavItem(name) {
    setActiveNav(name);
    document.getElementById('historyView').style.display = 'none';
    document.getElementById('emptyHint').textContent = '媒体库为空，请先在「源管理」中添加本地文件夹或 WebDAV 并扫描。';
    if (name === 'continue') {
        setActiveNav('all');
        loadItems();
        setTimeout(() => document.getElementById('continueSection').scrollIntoView({ behavior: 'smooth', block: 'start' }), 80);
        return;
    }
    if (name === 'history') {
        AppState.category = 'all';
        AppState.favorite = 'all';
        AppState.watched = 'all';
        syncFilters();
        loadHistory();
        return;
    }
    if (name === 'favorites') {
        AppState.favorite = 'fav';
        AppState.watched = 'all';
        AppState.category = 'all';
    } else {
        AppState.favorite = 'all';
        AppState.category = name === 'all' || name === 'home' ? 'all' : name;
    }
    syncFilters();
    loadItems();
}

/* ---------- 隐私模式（M4 验收：锁定后立即清理隐私 DOM 与状态） ---------- */

function setPrivacyMode(enabled) {
    AppState.privacy = enabled;
    document.body.classList.toggle('privacy-mode', enabled);
    closeDetail();
    closeModal();
    setActiveNav(enabled ? 'privacy' : 'all');
    if (filterMenus.watched) syncFilters();
    refreshAll();
}

function requestPrivacyEntry() {
    ClassicIPC.requestQueued('library:privacy-begin', undefined, 'library:privacy-state').then((res) => {
        if (res?.unlocked) setPrivacyMode(true);
        else showPrivacyModal(!res?.hasPassword);
    });
}

function showPrivacyModal(isSetup) {
    const overlay = document.getElementById('modalOverlay');
    const panel = document.getElementById('modalPanel');
    overlay.classList.add('open');
    panel.innerHTML = `
        <div class="modal-head"><h3>${isSetup ? '设置隐私模式密码' : '进入隐私模式'}</h3><button id="closeModal">取消</button></div>
        <div class="form-row"><label>${isSetup ? '密码（至少 4 位）' : '密码'}</label><input id="privacyPassword" type="password" autocomplete="${isSetup ? 'new-password' : 'current-password'}"></div>
        ${isSetup ? '<div class="form-row"><label>确认密码</label><input id="privacyPassword2" type="password" autocomplete="new-password"></div>' : ''}
        <div class="modal-foot">
            ${isSetup ? '' : '<button id="privacyReset" class="danger">重置密码</button>'}
            <button id="privacyUnlock" class="primary">${isSetup ? '保存并进入' : '解锁'}</button>
        </div>`;
    panel.querySelector('#closeModal').addEventListener('click', closeModal);
    const unlock = async () => {
        const password = panel.querySelector('#privacyPassword').value;
        if (isSetup) {
            const confirmPassword = panel.querySelector('#privacyPassword2').value;
            if (password.length < 4) return toast('密码至少 4 位', true);
            if (password !== confirmPassword) return toast('两次输入不一致', true);
        }
        const result = await ClassicIPC.requestQueued(isSetup ? 'library:privacy-set-password' : 'library:privacy-unlock', { password }, 'library:privacy-result');
        if (result?.success) {
            closeModal();
            toast('已进入隐私模式');
            setPrivacyMode(true);
        } else {
            toast(result?.error || '操作失败', true);
        }
    };
    panel.querySelector('#privacyUnlock').addEventListener('click', unlock);
    panel.querySelector('#privacyPassword').addEventListener('keydown', (event) => {
        if (event.key === 'Enter') unlock();
    });
    panel.querySelector('#privacyReset')?.addEventListener('click', async () => {
        const result = await ClassicIPC.requestQueued('library:privacy-reset', undefined, 'library:privacy-result');
        toast(result?.success ? '密码已清除，重启后重新设置' : result?.error || '重置失败', !result?.success);
        if (result?.success) closeModal();
    });
}

function exitPrivacyMode() {
    ClassicIPC.requestQueued('library:privacy-lock', undefined, 'library:privacy-result').then(() => {
        setPrivacyMode(false);
        toast('已退出隐私模式');
    });
}

function closeModal() {
    document.getElementById('modalOverlay').classList.remove('open');
}

function refreshAll() {
    loadItems();
    loadContinue();
}

/* ---------- 扫描 / 刮削 ---------- */

function startScan() {
    const button = document.getElementById('scanBtn');
    button.disabled = true;
    updateScanActivity(true, '扫描当前媒体库…');
    ClassicIPC.requestQueued('library:scan', undefined, 'library:scan-done', 30 * 60 * 1000).then((res) => {
        button.disabled = false;
        updateScanActivity(false);
        if (res?.error) {
            toast(`扫描失败：${res.error}`, true);
            return;
        }
        if (res?.canceled) {
            toast('扫描已取消，已完成部分已入库');
            refreshAll();
            return;
        }
        const offline = res?.offlineSources?.length ? `，离线源 ${res.offlineSources.length} 个（${res.offlineSources.join('、')}）` : '';
        toast(`扫描完成：新增 ${res.added ?? 0}，更新 ${res.updated ?? 0}，移除 ${res.removed ?? 0}${offline}`);
        refreshAll();
    });
}

function startScrape() {
    const button = document.getElementById('scrapeBtn');
    ClassicIPC.requestQueued('library:scrape', undefined, 'library:scrape-started').then((res) => {
        if (res?.started) {
            button.disabled = true;
            toast('开始在线刮削…');
        } else {
            toast(res?.error || '无法开始刮削', true);
        }
    });
}

/* ---------- 事件绑定 ---------- */

function initEvents() {
    document.getElementById('sidebarToggle').addEventListener('click', () => {
        const next = !document.getElementById('app').classList.contains('sidebar-collapsed');
        document.getElementById('app').classList.toggle('sidebar-collapsed', next);
        setPref('sidebarCollapsed', next);
    });
    document.addEventListener('classic:sidebar-toggle', () => {
        document.getElementById('sidebarToggle').click();
    });

    document.querySelectorAll('.nav-item').forEach((item) => {
        item.addEventListener('click', () => {
            const nav = item.dataset.nav;
            // 系统入口走弹窗，不切换目录视图
            if (nav === 'sources') { openSourcesModal(); return; }
            if (nav === 'settings') { openSettingsModal(); return; }
            if (AppState.privacy) exitPrivacyMode();
            loadNavItem(nav);
        });
    });
    document.querySelectorAll('.ios-seg button').forEach((item) => {
        item.addEventListener('click', () => {
            if (item.dataset.privacy === 'true') {
                if (!AppState.privacy) requestPrivacyEntry();
                return;
            }
            if (AppState.privacy) exitPrivacyMode();
            loadNavItem(item.dataset.nav);
        });
    });

    const search = document.getElementById('search');
    const searchClear = document.getElementById('searchClear');
    let timer = null;
    search.addEventListener('input', () => {
        searchClear.style.display = search.value ? '' : 'none';
        clearTimeout(timer);
        timer = setTimeout(() => {
            AppState.query = search.value;
            if (search.value) {
                setActiveNav('all');
                AppState.favorite = 'all';
                AppState.watched = 'all';
                AppState.category = 'all';
                syncFilters();
            }
            loadItems();
        }, 300);
    });
    searchClear.addEventListener('click', () => {
        search.value = '';
        searchClear.style.display = 'none';
        AppState.query = '';
        loadItems();
        search.focus();
    });

    buildToolbarControls();

    document.getElementById('continuePrev').addEventListener('click', () => {
        document.getElementById('continueRow').scrollBy({ left: -560, behavior: 'smooth' });
    });
    document.getElementById('continueNext').addEventListener('click', () => {
        document.getElementById('continueRow').scrollBy({ left: 560, behavior: 'smooth' });
    });

    // 窗口控制（Windows/Linux 无边框；macOS 使用系统交通灯，platform-mac 隐藏）
    document.getElementById('winMin').addEventListener('click', () => IPC.send('window-minimize'));
    document.getElementById('winMax').addEventListener('click', () => IPC.send('window-maximize'));
    document.getElementById('winClose').addEventListener('click', () => IPC.send('window-close'));

    document.getElementById('modalOverlay').addEventListener('click', (event) => {
        if (event.target.id === 'modalOverlay') closeModal();
    });
    document.getElementById('detailSheet').addEventListener('click', (event) => {
        if (!event.target.closest('#detailPanel')) closeDetail();
    });
    document.getElementById('detailClose').addEventListener('click', closeDetail);

    document.addEventListener('keydown', (event) => {
        if ((event.ctrlKey || event.metaKey) && (event.key.toLowerCase() === 'k' || event.key.toLowerCase() === 'f')) {
            event.preventDefault();
            document.getElementById('search').focus();
            document.getElementById('search').select();
            return;
        }
        if (event.key === 'F5') {
            event.preventDefault();
            refreshAll();
            return;
        }
        if (event.key === 'Escape') {
            // 分层关闭：右键菜单 → 详情 Sheet → 弹窗 → 清空搜索
            if (document.getElementById('contextMenu').classList.contains('open')) return; // contextMenu.js 处理
            if (document.getElementById('detailSheet').classList.contains('open')) {
                closeDetail();
                return;
            }
            if (document.getElementById('modalOverlay').classList.contains('open')) {
                closeModal();
                return;
            }
            if (search.value) {
                search.value = '';
                searchClear.style.display = 'none';
                AppState.query = '';
                loadItems();
            }
        }
    });

    document.addEventListener('classic:pref-changed', applyPrefs);
    bindTaskActivity();

    IPC.on('library-playback-ended', () => refreshAll());
    IPC.on('library-scrape-progress', (_event, progress) => updateScrapeActivity(progress));
    IPC.on('library-scrape-done', (_event, res) => {
        const button = document.getElementById('scrapeBtn');
        button.disabled = false;
        button.textContent = '刮削';
        setActivity('', 100, false);
        if (res?.error) toast(`刮削失败：${res.error}`, true);
        else if (res?.summary?.failed > 0) toast(`刮削失败 ${res.summary.failed} 项，成功 ${res.summary.scraped} 项`, true);
        else toast(`刮削完成：成功 ${res.summary?.scraped ?? 0}，跳过 ${res.summary?.skipped ?? 0}，失败 ${res.summary?.failed ?? 0}`);
        refreshAll();
    });
    IPC.on('library:scrape-started', () => {
        const button = document.getElementById('scrapeBtn');
        if (button) button.disabled = true;
    });
}

function initVersion() {
    ClassicIPC.requestQueued('get-version', undefined, 'version-info').then((data) => {
        const version = data?.version || '';
        document.getElementById('sidebarVersion').textContent = version ? `版本 ${version}` : '';
        document.title = `媒体库${version ? ` v${version}` : ''}`;
    });
}

document.addEventListener('DOMContentLoaded', () => {
    applyPrefs();
    initEvents();
    initVersion();
    ClassicPrefs.loadBackendPrefs();
    setActiveNav('all');
    refreshAll();
});
