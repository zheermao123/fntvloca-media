'use strict';

/* ---------- Live Activity 常驻任务卡（M4.3，侧边栏底部） ---------- */

function setActivity(text, percent, cancellable) {
    const card = document.getElementById('sidebarActivity');
    if (!card) return;
    if (!text) {
        card.classList.remove('open');
        AppState.activity = null;
        return;
    }
    card.classList.add('open');
    card.querySelector('#activityText').textContent = text;
    card.querySelector('#activityCancel').style.display = cancellable ? '' : 'none';
    const fill = card.querySelector('#activityFill');
    if (percent > 0) {
        fill.style.width = `${Math.max(2, Math.min(100, percent))}%`;
    } else {
        fill.style.width = '6%';
        card.classList.add('indeterminate');
    }
    if (percent > 0) card.classList.remove('indeterminate');
    AppState.activity = { text, percent, cancellable };
}

function updateScanActivity(active, text) {
    setActivity(active ? (text || '扫描媒体库…') : '', active ? 0 : 100, active);
}

function updateScrapeActivity(progress) {
    if (!progress || !progress.total) return;
    const percent = Math.round((progress.done / Math.max(progress.total, 1)) * 100);
    setActivity(`正在刮削：${progress.title || '准备中'}（${progress.done}/${progress.total}）`, percent, true);
}

/**
 * 能力探测：`library-scrape-progress` 已在 preload 白名单（后端就绪）；
 * `library:scrape-cancel` 未接入后端前探测失败 → 隐藏取消按钮（计划五：能力探测策略）。
 */
function bindTaskActivity() {
    const cancel = document.getElementById('activityCancel');
    let cancelSupported = false;
    try {
        IPC.send('library:scrape-cancel', { probe: true });
        cancelSupported = true;
    } catch {
        cancelSupported = false;
    }
    cancel.addEventListener('click', () => {
        if (!cancelSupported) return;
        ClassicIPC.send('library:scrape-cancel');
        setActivity('正在停止刮削…', AppState.activity?.percent || 2, false);
    });
    try {
        IPC.on('library-scrape-progress', (_event, progress) => updateScrapeActivity(progress));
        IPC.on('library-scrape-done', () => setActivity('', 100, false));
    } catch {
        /* 渠道未开放时静默降级 */
    }
    // 恢复上次刮削状态（应用刚启动时若刮削已在进行）
    ClassicIPC.requestQueued('library:scrape-status', undefined, 'library:scrape-status-info').then((res) => {
        if (res?.running) setActivity('正在刮削媒体库…', 0, cancelSupported);
    });
}
