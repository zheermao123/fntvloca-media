'use strict';

/* ---------- 侧边栏导航图标（SF 细线条风格，16px / stroke 1.8） ---------- */

const NAV_ICONS = {
    home: '<path d="M2.8 7.3 8 2.8l5.2 4.5"/><path d="M4.3 6.7v6.3h7.4V6.7"/><path d="M6.6 13v-3.2h2.8V13"/>',
    all: '<rect x="2.4" y="2.4" width="4.7" height="4.7" rx="1.2"/><rect x="8.9" y="2.4" width="4.7" height="4.7" rx="1.2"/><rect x="2.4" y="8.9" width="4.7" height="4.7" rx="1.2"/><rect x="8.9" y="8.9" width="4.7" height="4.7" rx="1.2"/>',
    movies: '<rect x="1.9" y="2.9" width="12.2" height="10.2" rx="2"/><path d="M4.9 2.9v10.2M11.1 2.9v10.2M1.9 6h3M1.9 10h3M11.1 6h3M11.1 10h3"/>',
    tv: '<rect x="1.8" y="3.4" width="12.4" height="8.4" rx="1.8"/><path d="M8 11.8v1.6M5.4 13.4h5.2"/>',
    anime: '<path d="M8 2.6l1.15 3.1 3.1 1.15-3.1 1.15L8 11.1 6.85 8 3.75 6.85 6.85 5.7z"/><path d="M12.6 10.6l.55 1.45 1.45.55-1.45.55-.55 1.45-.55-1.45-1.45-.55 1.45-.55z"/>',
    others: '<rect x="1.8" y="3" width="12.4" height="10" rx="2"/><path d="M6.9 5.9l3.6 2.1-3.6 2.1z"/>',
    continue: '<circle cx="8" cy="8" r="6.2"/><path d="M6.5 5.5l4.1 2.5-4.1 2.5z"/>',
    favorites: '<path d="M8 2.4l1.72 3.5 3.85.56-2.78 2.71.66 3.84L8 11.2l-3.45 1.81.66-3.84L2.43 6.46l3.85-.56z"/>',
    history: '<circle cx="8" cy="8" r="6.2"/><path d="M8 4.7V8l2.4 1.5"/>',
    sources: '<path d="M2.4 5.9V12a1.6 1.6 0 0 0 1.6 1.6h8A1.6 1.6 0 0 0 13.6 12V5.9"/><path d="M1.6 5.9h12.8"/><path d="M5.4 2.4h5.2a1.2 1.2 0 0 1 1.2 1.2v2.3H4.2V3.6a1.2 1.2 0 0 1 1.2-1.2z"/>',
    settings: '<circle cx="8" cy="8" r="2.3"/><path d="M8 1.7v1.8M8 12.5v1.8M1.7 8h1.8M12.5 8h1.8M3.5 3.5l1.3 1.3M11.2 11.2l1.3 1.3M12.5 3.5l-1.3 1.3M4.8 11.2l-1.3 1.3"/>',
};

function injectNavIcons() {
    document.querySelectorAll('.nav-item').forEach((item) => {
        const paths = NAV_ICONS[item.dataset.nav];
        if (!paths || item.querySelector('.nav-icon')) return;
        item.insertAdjacentHTML('afterbegin', `<span class="nav-icon"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg></span>`);
    });
}

/* 侧边栏导航按钮悬停提示：折叠态下仍可见「分类名 (数量)」 */
const NAV_COUNT_BADGES = {
    all: 'countAll',
    movies: 'countMovies',
    tv: 'countTv',
    anime: 'countAnime',
    others: 'countOthers',
    favorites: 'countFavorites',
};

function updateNavTitles() {
    document.querySelectorAll('.nav-item').forEach((item) => {
        const label = item.querySelector('.nav-label')?.textContent?.trim();
        if (!label) return;
        const badge = NAV_COUNT_BADGES[item.dataset.nav]
            ? document.getElementById(NAV_COUNT_BADGES[item.dataset.nav])
            : null;
        const countText = badge?.textContent?.trim();
        item.title = countText ? `${label} (${countText})` : label;
    });
}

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
    AppState.nav = name;
    setActiveNav(name);
    document.getElementById('historyView').style.display = 'none';
    document.getElementById('emptyHint').textContent = '媒体库为空，请先在「源管理」中添加本地文件夹或 WebDAV 并扫描。';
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

/* ---------- 修改隐私密码（仅已解锁态可用） ---------- */

function showChangePasswordModal() {
    const overlay = document.getElementById('modalOverlay');
    const panel = document.getElementById('modalPanel');
    overlay.classList.add('open');
    panel.innerHTML = `
        <div class="modal-head"><h3>修改隐私密码</h3><button id="closeModal">取消</button></div>
        <div class="form-row"><label>原密码</label><input id="privacyOldPassword" type="password" autocomplete="current-password"></div>
        <div class="form-row"><label>新密码（至少 4 位）</label><input id="privacyNewPassword" type="password" autocomplete="new-password"></div>
        <div class="form-row"><label>确认新密码</label><input id="privacyNewPassword2" type="password" autocomplete="new-password"></div>
        <div class="modal-foot"><button id="privacyChangeSubmit" class="primary">保存新密码</button></div>`;
    panel.querySelector('#closeModal').addEventListener('click', closeModal);
    const submit = async () => {
        const oldPassword = panel.querySelector('#privacyOldPassword').value;
        const newPassword = panel.querySelector('#privacyNewPassword').value;
        const confirmPassword = panel.querySelector('#privacyNewPassword2').value;
        if (newPassword.length < 4) return toast('新密码至少 4 位', true);
        if (newPassword !== confirmPassword) return toast('两次输入的新密码不一致', true);
        if (newPassword === oldPassword) return toast('新密码不能与原密码相同', true);
        const result = await ClassicIPC.requestQueued('library:privacy-change-password', { oldPassword, newPassword }, 'library:privacy-result');
        if (result?.success) {
            closeModal();
            toast('隐私密码已修改');
        } else {
            toast(result?.error || '修改失败', true);
        }
    };
    panel.querySelector('#privacyChangeSubmit').addEventListener('click', submit);
    panel.querySelector('#privacyNewPassword2').addEventListener('keydown', (event) => {
        if (event.key === 'Enter') submit();
    });
    panel.querySelector('#privacyOldPassword').focus();
}

function setPrivacyMode(enabled) {
    AppState.privacy = enabled;
    document.body.classList.toggle('privacy-mode', enabled);
    if (!enabled) AppState.nav = 'all';
    // 隐私态下「媒体源」入口显性化为「隐私源管理」
    const sourcesLabel = document.querySelector('.nav-item[data-nav="sources"] .nav-label');
    if (sourcesLabel) sourcesLabel.textContent = enabled ? '隐私源管理' : '媒体源';
    closeDetail();
    closeModal();
    // 隐私库内的目录视图仍挂在高亮「全部媒体」下（分段控件由下方两条规则单独点亮）
    setActiveNav('all');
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
        ${isSetup ? '' : '<div class="detail-overview">忘记密码？可删除用户目录 <b>.fntv/config.json</b> 中的 privacyPasswordHash 字段后重启应用重设。</div>'}
        <div class="modal-foot">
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
}

/** 上锁并退出隐私库：返回 Promise，完成后才切回公开视图（调用方据此避免竞态） */
function exitPrivacyMode() {
    return ClassicIPC.requestQueued('library:privacy-lock', undefined, 'library:privacy-result').then((res) => {
        setPrivacyMode(false);
        toast(res?.success ? '已退出隐私模式' : (res?.error || '已退出隐私模式'), !res?.success);
        return res;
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
            if (nav === 'change-password') { showChangePasswordModal(); return; }
            // 隐私库内切换目录/视图保持隐私态（catalogView/historyView 均透传 private 标记）
            loadNavItem(nav);
        });
    });
    document.querySelectorAll('.ios-seg button').forEach((item) => {
        item.addEventListener('click', () => {
            if (item.dataset.privacy === 'true') {
                // 分段开关语义：公开态点击进入隐私库；隐私态再次点击 = 锁定并退出
                if (!AppState.privacy) requestPrivacyEntry();
                else exitPrivacyMode();
                return;
            }
            if (AppState.privacy) {
                // 切回「媒体库」：先完成上锁，再回到公开视图，避免公开条目在未上锁时抢先渲染
                exitPrivacyMode().then(() => loadNavItem(item.dataset.nav));
                return;
            }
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
    // 系统锁屏 / 休眠 / 最小化到托盘触发的自动上锁：立即切回公开库并清空隐私 DOM
    IPC.on('library:privacy-auto-locked', () => {
        if (AppState.privacy) {
            setPrivacyMode(false);
            toast('系统已锁定或休眠，隐私库已自动上锁');
        }
    });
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
    injectNavIcons();
    updateNavTitles();
    initEvents();
    initVersion();
    ClassicPrefs.loadBackendPrefs();
    setActiveNav('all');
    refreshAll();
});
