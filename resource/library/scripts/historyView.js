'use strict';

/* ---------- 观看历史（M1 个人视图） ---------- */

function formatPlayedAt(timestamp) {
    if (!timestamp) return '';
    const date = new Date(timestamp);
    const now = new Date();
    const sameDay = date.toDateString() === now.toDateString();
    const time = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
    if (sameDay) return `今天 ${time}`;
    const diffDays = Math.floor((now - date) / 86400000);
    if (diffDays < 7) return `${diffDays} 天前 ${time}`;
    return `${date.getMonth() + 1}/${date.getDate()} ${time}`;
}

function buildHistoryRow(entry) {
    const row = document.createElement('div');
    row.className = 'list-card';
    row.dataset.itemId = entry.itemId;
    // 隐私库：直接展示视频文件名，不加 SxxExx 前缀
    const label = entry.kind === 'episode'
        ? (AppState.privacy ? (entry.episodeTitle || '视频') : `S${String(entry.season ?? 0).padStart(2, '0')}E${String(entry.episode ?? 0).padStart(2, '0')} ${entry.episodeTitle || ''}`)
        : '电影';
    row.innerHTML = `
        <span></span>
        <img class="list-thumb" src="${entry.posterPath ? ClassicUtils.fileUrl(entry.posterPath) : ''}" alt="">
        <div class="list-title">${ClassicUtils.escapeHtml(entry.title)}</div>
        <div class="list-meta">${ClassicUtils.escapeHtml(label)} · ${ClassicUtils.escapeHtml(entry.year ?? '')}</div>
        <div class="list-meta">${ClassicUtils.escapeHtml(formatPlayedAt(entry.lastPlayedAt))}${entry.progressPct > 0 && !entry.watched ? ` · ${entry.progressPct}%` : ''}${entry.watched ? ' · 已看完' : ''}</div>`;
    row.addEventListener('click', () => {
        if (entry.kind === 'episode' && entry.showId) openSeasonDetail(entry.showId, entry.season ?? 1);
        else openDetail(entry.itemId);
    });
    row.addEventListener('contextmenu', (event) => {
        event.preventDefault();
        showContextMenu(event, [
            { label: entry.watched ? '标记未看' : '标记已看', action: () => setWatched(entry.itemId, !entry.watched) },
            { label: '查看详情', action: () => (entry.kind === 'episode' && entry.showId ? openSeasonDetail(entry.showId, entry.season ?? 1) : openDetail(entry.itemId)) },
        ]);
    });
    return row;
}

function loadHistory() {
    const grid = document.getElementById('grid');
    const list = document.getElementById('listView');
    const historyBox = document.getElementById('historyView');
    const empty = document.getElementById('emptyHint');
    const pageTitle = document.getElementById('pageTitle');
    const sectionCount = document.getElementById('sectionCount');
    document.getElementById('continueSection').style.display = 'none';
    grid.style.display = 'none';
    list.style.display = 'none';
    historyBox.style.display = '';
    pageTitle.textContent = '观看历史';
    document.getElementById('sectionTitle').textContent = '观看历史';
    sectionCount.textContent = '';
    showSkeleton();
    ClassicIPC.requestQueued('library:history', { limit: 50, private: AppState.privacy }, 'library:history-info').then((data) => {
        if (data?.error) {
            hideSkeleton();
            historyBox.innerHTML = `<div class="detail-overview">${ClassicUtils.escapeHtml(data.error)}</div>`;
            return;
        }
        const entries = data?.entries ?? [];
        hideSkeleton();
        if (!entries.length) {
            historyBox.replaceChildren();
            empty.style.display = '';
            empty.textContent = '暂无观看记录。';
            return;
        }
        empty.style.display = 'none';
        historyBox.replaceChildren(...entries.map(buildHistoryRow));
    });
}

window.ClassicHistory = { loadHistory };
