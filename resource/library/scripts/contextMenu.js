'use strict';

function hideContextMenu() {
    document.getElementById('contextMenu').classList.remove('open');
}

function showContextMenu(event, items) {
    const menu = document.getElementById('contextMenu');
    menu.innerHTML = '';
    for (const item of items) {
        if (!item || item.hidden) continue;
        if (item.type === 'divider') {
            const divider = document.createElement('div');
            divider.className = 'context-menu-divider';
            menu.appendChild(divider);
            continue;
        }
        const button = document.createElement('button');
        button.textContent = item.label;
        if (item.danger) button.className = 'danger';
        button.addEventListener('click', () => {
            hideContextMenu();
            item.action?.();
        });
        menu.appendChild(button);
    }
    const x = Math.min(event.clientX, window.innerWidth - 190);
    const y = Math.min(event.clientY, window.innerHeight - Math.min(240, menu.childElementCount * 36 + 14));
    menu.style.left = `${x}px`;
    menu.style.top = `${y}px`;
    menu.classList.add('open');
}

function findCatalogEntry(itemId) {
    return AppState.entries.find((entry) => entry.type === 'movie' && entry.item.id === itemId) || null;
}

function baseItemMenu(item, favorite, watched) {
    const actions = [
        { label: '播放', action: () => playItem(item.id) },
        { label: '查看详情', action: () => openDetail(item.id) },
        { type: 'divider' },
        { label: watched ? '标记未看' : '标记已看', action: () => setWatched(item.id, !watched) },
        { label: favorite ? '取消收藏' : '收藏', action: () => toggleFavorite('movie', item.id, !favorite, null) },
        { type: 'divider' },
        { label: '打开所在目录', action: () => openItemFolder(item.id) },
        { label: '重新刮削', action: () => requestItemScrape(item.id), hidden: AppState.privacy },
    ];
    return actions;
}

function openItemContextMenu(event, item) {
    event.preventDefault();
    event.stopPropagation();
    const entry = findCatalogEntry(item.id);
    const favorite = event.target.closest('.favorite-star, .list-star')
        ? event.target.classList.contains('on')
        : (entry?.favorite ?? false);
    const watched = entry?.watched ?? false;
    showContextMenu(event, baseItemMenu(item, favorite, watched));
}

function openSeasonContextMenu(event, entry) {
    event.preventDefault();
    event.stopPropagation();
    const allWatched = entry.episodeCount > 0 && entry.watchedCount >= entry.episodeCount;
    showContextMenu(event, [
        { label: '打开剧集', action: () => openSeasonDetail(entry.show.id, entry.season) },
        { label: '继续播放', action: () => playItem(entry.resumeItemId) },
        { type: 'divider' },
        { label: allWatched ? '整季标为未看' : '整季标为已看', action: () => markSeasonWatched(entry, !allWatched) },
        { label: entry.favorite ? '取消收藏' : '收藏', action: () => toggleFavorite('season', entry.show.id, !entry.favorite, entry.season) },
        { label: '打开文件所在目录', action: () => openItemFolder(entry.resumeItemId) },
        { label: '重新刮削', action: () => requestItemScrape(entry.resumeItemId), hidden: AppState.privacy },
    ]);
}

function markSeasonWatched(entry, target) {
    toast(target ? '正在标记整季已看…' : '正在标记整季未看…');
    ClassicIPC.requestQueued('library:show', { id: entry.show.id, season: entry.season }, 'library:show-info').then((data) => {
        const episodes = (data?.episodes ?? []).filter((episode) => (episode.season ?? 1) === entry.season);
        let done = 0;
        for (const episode of episodes) {
            ClassicIPC.requestQueued('library:set-watched', { id: episode.id, watched: target }, 'library:watched-set').then(() => {
                done += 1;
                if (done === episodes.length) {
                    toast(target ? '整季已标记为已看' : '整季已标记为未看');
                    refreshAll();
                }
            });
        }
    });
}

document.addEventListener('click', hideContextMenu);
document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') hideContextMenu();
});
