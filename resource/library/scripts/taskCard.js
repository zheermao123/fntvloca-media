'use strict';

/* ---------- Live Activity 常驻任务卡（M4.3，侧边栏底部） ---------- */

function setActivity(text, percent, cancellable, kind) {
    const card = document.getElementById('sidebarActivity');
    if (!card) return;
    if (!text) {
        card.classList.remove('open');
        // 收起时同步复位取消按钮，避免隐藏态下残留可点击状态
        card.querySelector('#activityCancel').style.display = 'none';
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
    AppState.activity = { text, percent, cancellable, kind: kind || 'scrape' };
}

function updateScanActivity(active, text) {
    if (!active) AppState.scanCanceling = false;
    setActivity(active ? (text || '扫描媒体库…') : '', active ? 0 : 100, active, 'scan');
}

function updateScrapeActivity(progress) {
    if (!progress || !progress.total) return;
    const percent = Math.round((progress.done / Math.max(progress.total, 1)) * 100);
    setActivity(`正在刮削：${progress.title || '准备中'}（${progress.done}/${progress.total}）`, percent, true, 'scrape');
}

/**
 * 能力探测不再需要：后端已接入 `library-scan-progress`、`library:scan-cancel`
 * 与 `library:scrape-cancel`（Batch N）；保留 try/catch 兜底以防通道缺失。
 */
function bindTaskActivity() {
    const cancel = document.getElementById('activityCancel');
    cancel.addEventListener('click', () => {
        const kind = AppState.activity?.kind || 'scrape';
        const channel = kind === 'scan' ? 'library:scan-cancel' : 'library:scrape-cancel';
        try {
            if (kind === 'scan') AppState.scanCanceling = true;
            IPC.send(channel);
            setActivity('正在停止任务…', AppState.activity?.percent || 2, false, kind);
        } catch {
            /* 通道不可用时静默 */
        }
    });
    try {
        IPC.on('library-scan-progress', (_event, progress) => {
            // 取消后忽略迟到的进度事件，避免活动卡被重新弹开
            if (AppState.scanCanceling) return;
            if (progress?.sourceName) {
                setActivity(`正在扫描：${progress.sourceName}（已扫描 ${progress.scanned ?? 0}）`, 0, true, 'scan');
            }
        });
        IPC.on('library-scrape-progress', (_event, progress) => updateScrapeActivity(progress));
        IPC.on('library-scrape-done', () => setActivity('', 100, false));
    } catch {
        /* 渠道未开放时静默降级 */
    }
    // 恢复上次刮削状态（应用刚启动时若刮削已在进行）
    ClassicIPC.requestQueued('library:scrape-status', undefined, 'library:scrape-status-info').then((res) => {
        if (res?.running) setActivity('正在刮削媒体库…', 0, true, 'scrape');
    });
}
