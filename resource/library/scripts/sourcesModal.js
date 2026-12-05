'use strict';

function sourceCategoryLabel(category) {
    return { movie: '电影', tv: '剧集', anime: '动漫', other: '其他视频' }[category] || '自动识别';
}

function formatLastScan(timestamp) {
    if (!timestamp) return '从未扫描';
    return `上次扫描 ${new Date(timestamp).toLocaleString('zh-CN', { hour12: false })}`;
}

/* ---------- 单个源卡（M4：在线/离线状态点、分类切换、单源扫描、二次确认移除） ---------- */

function sourceRow(source) {
    const row = document.createElement('div');
    row.className = 'source-card';
    const location = source.config?.rootPath || source.config?.url || '';
    const typeLabel = source.type === 'local' ? '本地/SMB' : source.type === 'webdav' ? 'WebDAV' : source.type;
    row.innerHTML = `
        <span class="source-dot" title="检测中…"></span>
        <div class="source-main">
            <div class="source-name">${ClassicUtils.escapeHtml(source.name)}</div>
            <div class="source-meta">${ClassicUtils.escapeHtml(location)} · ${source.itemCount} 个条目 · ${typeLabel} · ${sourceCategoryLabel(source.category)}</div>
            <div class="source-meta">${ClassicUtils.escapeHtml(formatLastScan(source.lastScanAt))}</div>
        </div>
        <div class="source-actions"></div>`;
    const actions = row.querySelector('.source-actions');

    // 连通性探测（后端 library:test-source；离线源显示「离线已保护」徽标）
    ClassicIPC.requestQueued('library:test-source', { sourceId: source.id }, 'library:test-source-result', 20000).then((res) => {
        const dot = row.querySelector('.source-dot');
        if (!res || res.error) return;
        if (res.reachable) {
            dot.classList.remove('offline');
            dot.title = `在线${res.latencyMs ? ` · ${res.latencyMs}ms` : ''}`;
        } else {
            dot.classList.add('offline');
            dot.title = `离线（${res.message || '不可达'}）· 离线源已受保护，不会被自动移除`;
        }
    });

    if (!AppState.privacy) {
        const categoryMenu = ClassicUiMenu.createUiMenu({
            items: [
                { value: 'movie', label: '电影' },
                { value: 'tv', label: '剧集' },
                { value: 'anime', label: '动漫' },
                { value: 'other', label: '其他视频' },
            ],
            value: source.category,
            onChange: async (value) => {
                const res = await ClassicIPC.requestQueued('library:set-source-category', { id: source.id, category: value }, 'library:source-updated');
                if (res?.success) {
                    toast('已更新内容类型');
                    loadItems();
                } else {
                    toast(res?.error || '更新失败', true);
                }
            },
        });
        actions.appendChild(categoryMenu.el);
    }

    const scan = document.createElement('button');
    scan.textContent = '重新扫描';
    scan.addEventListener('click', async () => {
        scan.textContent = '扫描中…';
        scan.disabled = true;
        updateScanActivity(true, `扫描「${source.name}」…`);
        const res = await ClassicIPC.requestQueued('library:scan', { sourceId: source.id }, 'library:scan-done', 30 * 60 * 1000);
        scan.textContent = '重新扫描';
        scan.disabled = false;
        updateScanActivity(false);
        if (res?.error) toast(`扫描失败：${res.error}`, true);
        else if (res?.offlineSources?.length) toast(`离线源：${res.offlineSources.join('、')}`, true);
        else toast(`扫描完成：新增 ${res.added ?? 0}，更新 ${res.updated ?? 0}，移除 ${res.removed ?? 0}`);
        loadItems();
        openSourcesModal();
    });
    actions.appendChild(scan);

    const remove = document.createElement('button');
    remove.className = 'danger';
    remove.textContent = '移除';
    let confirming = false;
    remove.addEventListener('click', () => {
        if (!confirming) {
            confirming = true;
            remove.textContent = '确认移除？';
            setTimeout(() => { confirming = false; remove.textContent = '移除'; }, 3500);
            return;
        }
        ClassicIPC.requestQueued('library:remove-source', { id: source.id }, 'library:source-removed').then((res) => {
            if (res?.success) { toast('已移除'); loadItems(); openSourcesModal(); }
            else toast(res?.error || '移除失败', true);
        });
    });
    actions.appendChild(remove);
    return row;
}

/* ---------- 新增源表单（本地多选 + WebDAV 连通性测试） ---------- */

function addSourceForm(panel) {
    let type = 'local';
    let pickedPaths = [];
    const shell = document.createElement('div');
    shell.innerHTML = `
        <div class="section-head"><div class="section-title" style="font-size:16px">${AppState.privacy ? '新增隐私源' : '新增媒体源'}</div></div>
        <div class="ios-seg" id="sourceTypeSeg" style="width:230px">
            <button data-type="local" class="active">本地文件夹</button>
            <button data-type="webdav">WebDAV</button>
        </div>
        <div class="form-row"><label>名称（可选）</label><input id="sourceName" placeholder="例如：电影硬盘 / 远端片库"></div>
        <div id="sourcePrivateNote" class="form-row">${AppState.privacy ? '<span class="source-meta">此处新增的源将作为隐私源，仅在隐私模式可见。</span>' : ''}</div>
        <div id="localFields">
            <div class="form-row"><button id="pickFolder" class="ios-button">选择文件夹（可多选）…</button></div>
            <div id="pickedList"></div>
        </div>
        <div id="webdavFields" style="display:none">
            <div class="form-row"><label>WebDAV 地址</label><input id="davUrl" placeholder="https://nas.example:5006/dav"></div>
            <div class="form-inline">
                <div class="form-row"><label>用户名（可选）</label><input id="davUser" autocomplete="off"></div>
                <div class="form-row"><label>密码（可选）</label><input id="davPass" type="password" autocomplete="new-password"></div>
            </div>
            <div class="form-row"><button id="testDav" class="ios-button">测试连接</button></div>
        </div>
        ${AppState.privacy ? '' : '<div class="form-row"><label>内容类型</label><div id="sourceCategoryMenu"></div></div>'}
        <div class="modal-foot"><button id="addSource" class="primary" disabled>添加并扫描</button></div>`;
    panel.appendChild(shell);
    const pick = shell.querySelector('#pickFolder');
    const add = shell.querySelector('#addSource');
    const categoryMenu = ClassicUiMenu.createUiMenu({
        items: [
            { value: '', label: '自动识别' },
            { value: 'movie', label: '电影' },
            { value: 'tv', label: '剧集' },
            { value: 'anime', label: '动漫' },
            { value: 'other', label: '其他视频' },
        ],
        value: '',
        onChange: () => {},
    });
    shell.querySelector('#sourceCategoryMenu')?.replaceWith(categoryMenu.el);
    const refresh = () => {
        add.disabled = type === 'local' ? !pickedPaths.length : !shell.querySelector('#davUrl').value.trim();
        add.textContent = type === 'local' && pickedPaths.length > 1 ? `添加并扫描（${pickedPaths.length} 个）` : '添加并扫描';
    };
    shell.querySelectorAll('#sourceTypeSeg button').forEach((button) => {
        button.addEventListener('click', () => {
            shell.querySelectorAll('#sourceTypeSeg button').forEach((item) => item.classList.remove('active'));
            button.classList.add('active');
            type = button.dataset.type;
            shell.querySelector('#localFields').style.display = type === 'local' ? '' : 'none';
            shell.querySelector('#webdavFields').style.display = type === 'webdav' ? '' : 'none';
            refresh();
        });
    });
    pick.addEventListener('click', () => {
        ClassicIPC.requestQueued('library:pick-folder', { multiple: true }, 'library:pick-folder-result', 60000).then((res) => {
            pickedPaths = res?.paths?.length ? res.paths : (res?.path ? [res.path] : []);
            if (!pickedPaths.length) return;
            pick.textContent = pickedPaths.length === 1 ? pickedPaths[0] : `已选择 ${pickedPaths.length} 个文件夹`;
            const list = shell.querySelector('#pickedList');
            list.innerHTML = pickedPaths.map((path) => `<div class="source-meta">${ClassicUtils.escapeHtml(path)}</div>`).join('');
            refresh();
        });
    });
    shell.querySelector('#davUrl').addEventListener('input', refresh);
    shell.querySelector('#testDav').addEventListener('click', async () => {
        const button = shell.querySelector('#testDav');
        const url = shell.querySelector('#davUrl').value.trim();
        if (!/^https?:\/\//i.test(url)) {
            button.textContent = '地址格式错误';
            return;
        }
        button.textContent = '测试中…';
        button.disabled = true;
        const res = await ClassicIPC.requestQueued('library:test-source', {
            type: 'webdav',
            url,
            username: shell.querySelector('#davUser').value.trim(),
            password: shell.querySelector('#davPass').value,
        }, 'library:test-source-result', 30000);
        button.disabled = false;
        if (res?.error) { button.textContent = '测试失败'; return; }
        button.textContent = res?.reachable ? `连接成功${res.latencyMs ? ` · ${res.latencyMs}ms` : ''}` : `不可达：${res?.message || '未知原因'}`;
    });
    add.addEventListener('click', async () => {
        const category = categoryMenu.value || '';
        const privateMode = AppState.privacy;
        if (type === 'local' && pickedPaths.length > 1) {
            add.disabled = true;
            const failures = [];
            let addedCount = 0;
            for (let index = 0; index < pickedPaths.length; index += 1) {
                add.textContent = `添加 ${index + 1}/${pickedPaths.length}…`;
                const created = await ClassicIPC.requestQueued('library:add-source', { type: 'local', name: '', rootPath: pickedPaths[index], category, private: privateMode }, 'library:source-added');
                if (!created?.source) { failures.push(created?.error || pickedPaths[index]); continue; }
                updateScanActivity(true, `扫描「${created.source.name}」…`);
                const scanned = await ClassicIPC.requestQueued('library:scan', { sourceId: created.source.id }, 'library:scan-done', 30 * 60 * 1000);
                updateScanActivity(false);
                if (scanned?.error) failures.push(scanned.error);
                addedCount += 1;
            }
            add.disabled = false;
            add.textContent = '添加并扫描';
            toast(failures.length ? `已添加 ${addedCount} 个源，${failures.length} 个失败：${failures[0]}` : `已添加并扫描 ${addedCount} 个源`, failures.length > 0);
            loadItems();
            openSourcesModal();
            return;
        }
        const payload = type === 'webdav'
            ? { type: 'webdav', name: shell.querySelector('#sourceName').value.trim(), url: shell.querySelector('#davUrl').value.trim(), username: shell.querySelector('#davUser').value.trim(), password: shell.querySelector('#davPass').value, category, private: privateMode }
            : { type: 'local', name: shell.querySelector('#sourceName').value.trim(), rootPath: pickedPaths[0], category, private: privateMode };
        const created = await ClassicIPC.requestQueued('library:add-source', payload, 'library:source-added');
        if (!created?.source) {
            toast(created?.error || '添加失败', true);
            return;
        }
        updateScanActivity(true, `扫描「${created.source.name}」…`);
        const scanned = await ClassicIPC.requestQueued('library:scan', { sourceId: created.source.id }, 'library:scan-done', 30 * 60 * 1000);
        updateScanActivity(false);
        if (scanned?.error) toast(scanned.error, true);
        else toast('已添加源，扫描完成');
        loadItems();
        openSourcesModal();
    });
    refresh();
}

function openSourcesModal() {
    const overlay = document.getElementById('modalOverlay');
    const panel = document.getElementById('modalPanel');
    overlay.classList.add('open');
    panel.innerHTML = '<div class="modal-head"><h3>媒体源管理</h3><button id="closeModal">关闭</button></div><div class="detail-overview">加载中…</div>';
    panel.querySelector('#closeModal').addEventListener('click', closeModal);
    ClassicIPC.requestQueued('library:list-sources', { private: AppState.privacy }, 'library:sources-info').then((data) => {
        if (!data) {
            panel.querySelector('.detail-overview').textContent = '加载失败';
            return;
        }
        panel.innerHTML = '';
        const head = document.createElement('div');
        head.className = 'modal-head';
        head.innerHTML = `<h3>${AppState.privacy ? '隐私源管理' : '媒体源管理'}</h3><button id="closeModal">关闭</button>`;
        panel.appendChild(head);
        head.querySelector('#closeModal').addEventListener('click', closeModal);
        const list = document.createElement('div');
        list.className = 'episode-list';
        const sources = data.sources ?? [];
        if (!sources.length) list.innerHTML = '<div class="detail-overview">尚未添加媒体源。</div>';
        else sources.forEach((source) => list.appendChild(sourceRow(source)));
        panel.appendChild(list);
        addSourceForm(panel);
    });
}
