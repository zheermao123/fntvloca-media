'use strict';

/* ---------- 自定义确认弹窗（验收标准：无原生 confirm） ---------- */

function confirmDialog(message, onConfirm) {
    const overlay = document.getElementById('modalOverlay');
    const panel = document.getElementById('modalPanel');
    overlay.classList.add('open');
    panel.innerHTML = `
        <div class="modal-head"><h3>确认操作</h3><button id="closeModal">取消</button></div>
        <div class="detail-overview">${ClassicUtils.escapeHtml(message)}</div>
        <div class="modal-foot">
            <button id="confirmNo">取消</button>
            <button id="confirmYes" class="danger">确认</button>
        </div>`;
    panel.querySelector('#closeModal').addEventListener('click', closeModal);
    panel.querySelector('#confirmNo').addEventListener('click', closeModal);
    panel.querySelector('#confirmYes').addEventListener('click', () => {
        closeModal();
        onConfirm?.();
    });
}

/* ---------- 4-Tab 设置中心（M4.2） ---------- */

function openSettingsModal() {
    const overlay = document.getElementById('modalOverlay');
    const panel = document.getElementById('modalPanel');
    overlay.classList.add('open');
    panel.innerHTML = `
        <div class="modal-head"><h3>设置</h3><button id="closeModal">关闭</button></div>
        <div class="ios-seg" id="settingsTabs" style="width:min(420px,100%)">
            <button data-tab="scrape" class="active">刮削</button>
            <button data-tab="playback">播放与增强</button>
            <button data-tab="storage">存储与缓存</button>
            <button data-tab="general">常规</button>
        </div>
        <div id="settingsBody" class="content-section"></div>`;
    panel.querySelector('#closeModal').addEventListener('click', closeModal);
    let current = 'scrape';
    const body = panel.querySelector('#settingsBody');
    const render = () => {
        if (current === 'scrape') renderScrapeSettings(body);
        if (current === 'playback') renderPlaybackSettings(body);
        if (current === 'storage') renderStorageSettings(body);
        if (current === 'general') renderGeneralSettings(body);
    };
    panel.querySelectorAll('#settingsTabs button').forEach((button) => {
        button.addEventListener('click', () => {
            panel.querySelectorAll('#settingsTabs button').forEach((item) => item.classList.remove('active'));
            button.classList.add('active');
            current = button.dataset.tab;
            render();
        });
    });
    render();
}

function renderScrapeSettings(body) {
    body.innerHTML = '<div class="detail-overview">加载中…</div>';
    ClassicIPC.requestQueued('library:settings-get', undefined, 'library:settings-info').then((data) => {
        const settings = data?.settings ?? {};
        body.innerHTML = `
            <div class="form-row"><label>TMDB API Key（必填才能在线刮削）</label>
                <div class="key-row">
                    <input id="tmdbKey" type="password" value="${ClassicUtils.escapeHtml(settings.apiKey || '')}" autocomplete="off">
                    <button id="keyToggle" title="显示 / 隐藏">👁</button>
                </div>
            </div>
            <div class="form-inline">
                <div class="form-row"><label>API 地址</label><input id="tmdbApi" value="${ClassicUtils.escapeHtml(settings.apiBaseUrl || '')}"></div>
                <div class="form-row"><label>图片地址</label><input id="tmdbImage" value="${ClassicUtils.escapeHtml(settings.imageBaseUrl || '')}"></div>
            </div>
            <div class="form-row"><label>元数据语言</label><input id="tmdbLang" value="${ClassicUtils.escapeHtml(settings.language || '')}" placeholder="zh-CN"></div>
            <div class="modal-foot">
                <button id="forceScrape">强制重刮全部</button>
                <button id="saveScrape" class="primary">保存</button>
            </div>`;
        const keyInput = body.querySelector('#tmdbKey');
        body.querySelector('#keyToggle').addEventListener('click', () => {
            keyInput.type = keyInput.type === 'password' ? 'text' : 'password';
        });
        body.querySelector('#saveScrape').addEventListener('click', async () => {
            const result = await ClassicIPC.requestQueued('library:settings-set', {
                apiKey: keyInput.value,
                apiBaseUrl: body.querySelector('#tmdbApi').value,
                imageBaseUrl: body.querySelector('#tmdbImage').value,
                language: body.querySelector('#tmdbLang').value,
            }, 'library:settings-set');
            toast(result?.success ? '刮削设置已保存' : result?.error || '保存失败', !result?.success);
        });
        body.querySelector('#forceScrape').addEventListener('click', () => {
            confirmDialog('强制重刮全部会忽略已刮削状态，对所有公开条目重新请求 TMDB，可能需要较长时间。继续？', async () => {
                const result = await ClassicIPC.requestQueued('library:scrape', { force: true }, 'library:scrape-started');
                toast(result?.started ? '已开始强制重刮全部' : result?.error || '无法开始刮削', !result?.started);
            });
        });
    });
}

function renderPlaybackSettings(body) {
    body.innerHTML = '<div class="detail-overview">加载中…</div>';
    ClassicIPC.requestQueued('get-play-button-config', undefined, 'play-button-config-info').then((data) => {
        const enabled = data?.hideOriginalPlayButton !== false;
        body.innerHTML = `
            <div class="setting-group">
                <div class="setting-row">
                    <div class="source-main">
                        <div class="source-name">使用 MPV 播放器</div>
                        <div class="source-meta">启用后由本地 MPV 处理媒体库播放、外挂字幕与增强滤镜。</div>
                    </div>
                    <button id="mpvToggle" class="pill-toggle${enabled ? ' on' : ''}"><i></i><span>${enabled ? '已启用' : '已关闭'}</span></button>
                </div>
            </div>
            <div class="detail-overview">音量、解码模式与片头片尾跳过设置将在播放器配置接口接入后提供。</div>`;
        body.querySelector('#mpvToggle').addEventListener('click', async () => {
            const next = !enabled;
            const result = await ClassicIPC.requestQueued('set-play-button-config', { hideOriginalPlayButton: next }, 'play-button-config-set');
            if (result?.success) toast('播放设置已保存');
            else toast(result?.error || '保存失败', true);
            renderPlaybackSettings(body);
        });
    });
}

function renderStorageSettings(body) {
    body.innerHTML = `
        <div class="setting-group">
            <div class="setting-row">
                <div class="source-main">
                    <div class="source-name">刮削图片缓存</div>
                    <div class="source-meta">随媒体库数据存放在应用数据目录，当前版本暂不提供统计与一键清理。</div>
                </div>
            </div>
        </div>
        <div class="setting-group">
            <div class="setting-row">
                <div class="source-main">
                    <div class="source-name">数据库备份</div>
                    <div class="source-meta">备份导出与恢复入口将在后端能力接入后启用（接口规划：library:export-backup）。</div>
                </div>
            </div>
        </div>`;
}

function renderGeneralSettings(body) {
    const prefs = ClassicPrefs.prefs;
    body.innerHTML = `
        <div class="setting-group">
            <div class="setting-row">
                <div class="source-main">
                    <div class="source-name">外观主题</div>
                    <div class="source-meta">深色为默认，浅色与隐私模式使用系统蓝/紫强调色。</div>
                </div>
                <div id="themeMenu"></div>
            </div>
            <div class="setting-row">
                <div class="source-main">
                    <div class="source-name">海报尺寸</div>
                    <div class="source-meta">小 / 中 / 大三档，实时应用到海报网格。</div>
                </div>
                <div id="posterMenu"></div>
            </div>
            <div class="setting-row">
                <div class="source-main">
                    <div class="source-name">侧边栏折叠</div>
                    <div class="source-meta">折叠后仅显示图标，适合窄屏使用。</div>
                </div>
                <button id="sidebarToggleBtn" class="pill-toggle${prefs.sidebarCollapsed ? ' on' : ''}"><i></i><span>${prefs.sidebarCollapsed ? '已折叠' : '已展开'}</span></button>
            </div>
        </div>`;
    const themeMenu = ClassicUiMenu.createUiMenu({
        items: [{ value: 'dark', label: '深色' }, { value: 'light', label: '浅色' }],
        value: prefs.theme,
        onChange: (value) => setPref('theme', value),
    });
    body.querySelector('#themeMenu').replaceWith(themeMenu.el);
    const posterMenu = ClassicUiMenu.createUiMenu({
        items: [{ value: 'small', label: '小' }, { value: 'medium', label: '中' }, { value: 'large', label: '大' }],
        value: prefs.posterSize,
        onChange: (value) => setPref('posterSize', value),
    });
    body.querySelector('#posterMenu').replaceWith(posterMenu.el);
    body.querySelector('#sidebarToggleBtn').addEventListener('click', () => {
        const next = !ClassicPrefs.prefs.sidebarCollapsed;
        setPref('sidebarCollapsed', next);
        document.dispatchEvent(new CustomEvent('classic:sidebar-toggle'));
        renderGeneralSettings(body);
    });
}
