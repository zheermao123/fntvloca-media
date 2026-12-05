'use strict';
const AppState = {
    query: '',
    category: 'all',
    nav: 'all',
    privacy: false,
    favorite: 'all',
    watched: 'all',
    sort: 'added',
    view: 'grid',
    entries: [],
    currentDetailId: null,
    currentSeason: null,
    continueMap: new Map(),
    activity: null,
    requestSeq: 0,
    sources: [],
};

const PREFS_KEY = 'fntv.classic.uiPrefs.v1';

const UI_PREFS_DEFAULT = {
    theme: 'dark',
    posterSize: 'medium',
    sidebarCollapsed: false,
};

function readPrefs() {
    try {
        return { ...UI_PREFS_DEFAULT, ...(JSON.parse(localStorage.getItem(PREFS_KEY) || '{}')) };
    } catch {
        return { ...UI_PREFS_DEFAULT };
    }
}

let UI_PREFS = readPrefs();

function savePrefs() {
    try {
        localStorage.setItem(PREFS_KEY, JSON.stringify(UI_PREFS));
    } catch {
        /* ignore */
    }
}

function setPref(key, value) {
    UI_PREFS[key] = value;
    savePrefs();
    document.dispatchEvent(new CustomEvent('classic:pref-changed', { detail: { key, value } }));
    // 外观偏好同时持久化到主进程配置（计划三：config.uiPreferences）
    if (window.ClassicIPC) {
        clearTimeout(setPref._timer);
        setPref._timer = setTimeout(() => {
            ClassicIPC.requestQueued('library:ui-prefs-set', { [key]: value }, 'library:ui-prefs-info');
        }, 300);
    }
}

/** 启动时从主进程合并外观偏好（后端值优先于本地缓存）。 */
function loadBackendPrefs() {
    ClassicIPC.requestQueued('library:ui-prefs-get', undefined, 'library:ui-prefs-info').then((data) => {
        const preferences = data?.preferences;
        if (!preferences) return;
        let changed = false;
        for (const key of Object.keys(UI_PREFS_DEFAULT)) {
            if (preferences[key] !== undefined && preferences[key] !== UI_PREFS[key]) {
                UI_PREFS[key] = preferences[key];
                changed = true;
            }
        }
        if (changed) {
            savePrefs();
            document.dispatchEvent(new CustomEvent('classic:pref-changed', { detail: { key: 'backend', value: null } }));
        }
    });
}

const POSTER_MIN = { small: '116px', medium: '150px', large: '184px' };

function fileUrl(path) {
    if (!path) return '';
    if (path.startsWith('\\\\')) return 'file:' + path.replace(/\\/g, '/');
    return 'file:///' + path.replace(/\\/g, '/').replace(/^\/+/, '');
}

function escapeHtml(value) {
    const div = document.createElement('div');
    div.textContent = value == null ? '' : String(value);
    return div.innerHTML;
}

function fmtDuration(seconds) {
    if (!seconds || seconds <= 0) return '';
    const minutes = Math.round(seconds / 60);
    return minutes >= 60 ? `${Math.floor(minutes / 60)} 小时 ${minutes % 60} 分` : `${minutes} 分钟`;
}

function displayTitle(item) {
    if (item.kind === 'episode' && item.season != null && item.episode != null) {
        return `S${String(item.season).padStart(2, '0')}E${String(item.episode).padStart(2, '0')} ${item.episodeTitle || item.title}`;
    }
    return item.episodeTitle || item.title;
}

function toast(message, isError = false) {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = message;
    el.className = isError ? 'error show' : 'show';
    clearTimeout(toast._timer);
    toast._timer = setTimeout(() => { el.className = ''; }, isError ? 4200 : 2600);
}

window.ClassicState = AppState;
window.ClassicPrefs = { get prefs() { return UI_PREFS; }, setPref, loadBackendPrefs, POSTER_MIN };
window.ClassicUtils = { fileUrl, escapeHtml, fmtDuration, displayTitle, toast };
