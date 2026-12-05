'use strict';

const NO_POSTER_ICON = '<svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><rect x="1.8" y="2.5" width="12.4" height="11" rx="2" stroke="currentColor" stroke-width="1.4"/><path d="M4.6 2.5v11M11.4 2.5v11M1.8 5.8h2.8M1.8 10.2h2.8M11.4 5.8h2.8M11.4 10.2h2.8" stroke="currentColor" stroke-width="1.4"/></svg>';

/**
 * 无海报占位：居中胶片图标；片名是否居中显示由 options.hideName 控制
 * （「继续观看」卡的片名在左下角 continue-meta，占位卡不再重复显示）。
 */
function posterHtml(path, title, options = {}) {
    if (path) {
        return `<img class="lazy" src="${ClassicUtils.fileUrl(path)}" loading="lazy" alt="">`;
    }
    const nameHtml = options.hideName ? '' : `<span class="no-poster-name">${ClassicUtils.escapeHtml(title || '')}</span>`;
    return `<div class="no-poster"><span class="no-poster-icon">${NO_POSTER_ICON}</span>${nameHtml}</div>`;
}

function progressHtml(percent, staticBar = false) {
    return percent > 0
        ? `<div class="progress-bar"${staticBar ? ' style="position:static;height:3px;margin:8px 0"' : ''}><i style="width:${percent}%"></i></div>`
        : '';
}

function pctOf(state) {
    if (!state || !state.durationTs) return 0;
    return Math.min(100, Math.max(1, Math.round((state.positionTs / state.durationTs) * 100)));
}

function remainingText(state) {
    if (!state || !state.durationTs || state.watched) return '';
    const left = Math.max(0, state.durationTs - state.positionTs);
    return ClassicUtils.fmtDuration(left) ? `剩 ${ClassicUtils.fmtDuration(left)}` : '';
}

function watchedLabel(count, total) {
    if (total > 0 && count >= total) return '已看完';
    if (count > 0) return `已看 ${count}/${total}`;
    return '未看';
}

function seasonStatusText(entry) {
    return entry.progressPct > 0
        ? `已看 ${entry.watchedCount}/${entry.episodeCount} · 观看中 ${entry.progressPct}%`
        : watchedLabel(entry.watchedCount, entry.episodeCount);
}

function itemStatusText(item, watched) {
    const percent = AppState.continueMap.get(item.id) || 0;
    return watched ? '已看完' : (percent > 0 ? `已看 ${percent}%` : '未看');
}

function seasonProgress(entry) {
    const ratio = entry.episodeCount > 0 ? Math.round((entry.watchedCount / entry.episodeCount) * 100) : 0;
    return entry.progressPct > 0 ? entry.progressPct : ratio;
}

/* ---------- 继续观看卡片（侧边栏独立视图） ---------- */

function buildContinueRow(entry) {
    const { item, state, showTitle } = entry;
    const card = document.createElement('div');
    card.className = 'continue-card';
    card.dataset.itemId = item.id;
    const isEpisode = item.kind === 'episode';
    const title = isEpisode && showTitle ? showTitle : ClassicUtils.displayTitle(item);
    const sub = isEpisode
        ? (AppState.privacy
            ? (item.episodeTitle || item.title || '')
            : `S${String(item.season ?? 0).padStart(2, '0')}E${String(item.episode ?? 0).padStart(2, '0')} ${item.episodeTitle || item.title}`)
        : (item.year ? String(item.year) : '');
    const remaining = remainingText(state);
    card.innerHTML = `
        <div class="continue-thumb">
            ${posterHtml(item.backdropPath || item.posterPath, item.title, { hideName: true })}
            <div class="continue-meta">
                <div class="continue-name">${ClassicUtils.escapeHtml(title)}</div>
                <div class="continue-sub">${remaining ? `<span class="continue-remaining">${ClassicUtils.escapeHtml(remaining)}</span>` : ''}<span class="continue-sub-text">${ClassicUtils.escapeHtml(sub)}</span></div>
            </div>
            <button class="continue-play" title="继续播放">▶</button>
            <div class="progress-bar"><i style="width:${pctOf(state)}%"></i></div>
        </div>`;
    card.querySelector('.continue-play').addEventListener('click', (event) => {
        event.stopPropagation();
        playItem(item.id);
    });
    card.addEventListener('click', () => {
        if (isEpisode && item.showId) openSeasonDetail(item.showId, item.season ?? 1);
        else openDetail(item.id);
    });
    card.addEventListener('contextmenu', (event) => openItemContextMenu(event, item));
    return card;
}

function loadContinue() {
    ClassicIPC.request('library:continue', { private: AppState.privacy }, 'library:continue-info').then((data) => {
        const entries = data?.entries ?? [];
        AppState.continueEntries = entries;
        AppState.continueMap = new Map(entries.map(({ item, state }) => [item.id, pctOf(state)]));
        const badge = document.getElementById('countContinue');
        if (badge) badge.textContent = entries.length ? String(entries.length) : '';
        if (typeof updateNavTitles === 'function') updateNavTitles();
        // 当前视图是「继续观看」时实时重渲染；其余视图仅更新数据
        if (AppState.nav === 'continue') {
            renderContinueView();
        }
    });
}

/* ---------- 继续观看独立视图（侧边栏入口） ---------- */

function renderContinueView() {
    const grid = document.getElementById('grid');
    const list = document.getElementById('listView');
    const history = document.getElementById('historyView');
    const continueGrid = document.getElementById('continueGrid');
    const empty = document.getElementById('emptyHint');
    const entries = AppState.continueEntries ?? [];
    grid.style.display = 'none';
    list.style.display = 'none';
    history.style.display = 'none';
    continueGrid.style.display = '';
    document.getElementById('pageTitle').textContent = '继续观看';
    document.getElementById('sectionTitle').textContent = '继续观看';
    document.getElementById('sectionCount').textContent = `${entries.length} 个`;
    if (!entries.length) {
        empty.style.display = '';
        empty.textContent = AppState.privacy ? '隐私库暂无继续观看的内容。' : '暂无继续观看的内容。';
        continueGrid.replaceChildren();
        return;
    }
    empty.style.display = 'none';
    continueGrid.replaceChildren(...entries.map(buildContinueRow));
}

/* ---------- 海报网格 / Inset 列表（M2） ---------- */

function buildSeasonCard(entry) {
    const card = document.createElement('div');
    card.className = 'card';
    card.dataset.showId = entry.show.id;
    card.dataset.season = entry.season;
    // 隐私库：单源即一部剧，第 1 季角标无意义，直接展示文件夹名
    const showLabel = !AppState.privacy && (entry.seasonCount > 1 || entry.season !== 1);
    // 右上角最多 1 枚角标：剧集季只显「第 X 季」，其余信息进副标题
    const badge = showLabel ? `<span class="mini-badge">第 ${entry.season} 季</span>` : '';
    const subParts = [
        showLabel ? `第 ${entry.season} 季` : '',
        `全 ${entry.episodeCount} 集`,
        seasonStatusText(entry),
    ];
    card.innerHTML = `
        <div class="poster-wrap">
            ${posterHtml(entry.posterPath, entry.show.title)}
            ${badge}
            <button class="favorite-star${entry.favorite ? ' on' : ''}" title="收藏">★</button>
            ${progressHtml(seasonProgress(entry))}
            <button class="poster-play" title="继续播放">▶</button>
        </div>
        <div class="card-name">${ClassicUtils.escapeHtml(entry.show.title)}</div>
        <div class="card-sub">${ClassicUtils.escapeHtml(subParts.filter(Boolean).join(' · '))}</div>`;
    card.addEventListener('click', (event) => {
        if (event.target.closest('.favorite-star')) {
            event.stopPropagation();
            toggleFavorite('season', entry.show.id, !entry.favorite, entry.season);
            return;
        }
        openSeasonDetail(entry.show.id, entry.season);
    });
    card.addEventListener('contextmenu', (event) => openSeasonContextMenu(event, entry));
    return card;
}

function buildMovieCard(item, watched, favorite) {
    const card = document.createElement('div');
    card.className = 'card';
    card.dataset.itemId = item.id;
    // 右上角最多 1 枚角标：电影只显分辨率（如 1080P / 4K）
    const badge = item.resolution ? `<span class="mini-badge">${ClassicUtils.escapeHtml(item.resolution.toUpperCase())}</span>` : '';
    const subParts = [
        item.year ? String(item.year) : '',
        item.resolution ? item.resolution.toUpperCase() : '',
        item.rating ? `★ ${item.rating}` : '',
        itemStatusText(item, watched),
    ];
    card.innerHTML = `
        <div class="poster-wrap">
            ${posterHtml(item.posterPath, item.title)}
            ${badge}
            <button class="favorite-star${favorite ? ' on' : ''}" title="收藏">★</button>
            ${progressHtml(AppState.continueMap.get(item.id) || 0)}
            <button class="poster-play" title="播放">▶</button>
        </div>
        <div class="card-name">${ClassicUtils.escapeHtml(ClassicUtils.displayTitle(item))}</div>
        <div class="card-sub">${ClassicUtils.escapeHtml(subParts.filter(Boolean).join(' · '))}</div>`;
    card.addEventListener('click', (event) => {
        if (event.target.closest('.favorite-star')) {
            event.stopPropagation();
            toggleFavorite('movie', item.id, !favorite, null);
            return;
        }
        openDetail(item.id);
    });
    card.addEventListener('contextmenu', (event) => openItemContextMenu(event, item));
    return card;
}

function buildSeasonListRow(entry) {
    const row = document.createElement('div');
    row.className = 'list-card';
    row.dataset.showId = entry.show.id;
    row.dataset.season = entry.season;
    const showLabel = entry.seasonCount > 1 || entry.season !== 1;
    row.innerHTML = `
        <button class="list-star${entry.favorite ? ' on' : ''}">★</button>
        <img class="list-thumb" src="${entry.posterPath ? ClassicUtils.fileUrl(entry.posterPath) : ''}" alt="">
        <div class="list-title">${ClassicUtils.escapeHtml(entry.show.title)}${showLabel ? ` 第 ${entry.season} 季` : ''}</div>
        <div class="list-meta">剧集 · ${ClassicUtils.escapeHtml(entry.show.year ?? '')}</div>
        <div class="list-meta">${ClassicUtils.escapeHtml(seasonStatusText(entry))}</div>`;
    row.querySelector('.list-star').addEventListener('click', (event) => {
        event.stopPropagation();
        toggleFavorite('season', entry.show.id, !entry.favorite, entry.season);
    });
    row.addEventListener('click', () => openSeasonDetail(entry.show.id, entry.season));
    row.addEventListener('contextmenu', (event) => openSeasonContextMenu(event, entry));
    return row;
}

function buildMovieListRow(item, watched, favorite) {
    const row = document.createElement('div');
    row.className = 'list-card';
    row.dataset.itemId = item.id;
    row.innerHTML = `
        <button class="list-star${favorite ? ' on' : ''}">★</button>
        <img class="list-thumb" src="${item.posterPath ? ClassicUtils.fileUrl(item.posterPath) : ''}" alt="">
        <div class="list-title">${ClassicUtils.escapeHtml(ClassicUtils.displayTitle(item))}</div>
        <div class="list-meta">${ClassicUtils.escapeHtml(item.kind === 'movie' ? '电影' : `S${item.season ?? 0}E${item.episode ?? 0}`)} · ${ClassicUtils.escapeHtml(item.year ?? '')}</div>
        <div class="list-meta">${ClassicUtils.escapeHtml(itemStatusText(item, watched))}</div>`;
    row.querySelector('.list-star').addEventListener('click', (event) => {
        event.stopPropagation();
        toggleFavorite('movie', item.id, !favorite, null);
    });
    row.addEventListener('click', () => openDetail(item.id));
    row.addEventListener('contextmenu', (event) => openItemContextMenu(event, item));
    return row;
}

/* ---------- 数据加载（请求序号防竞态 + 骨架屏，M2） ---------- */

const NAV_CATEGORY = { movies: 'movie', tv: 'tv', anime: 'anime', others: 'other' };

function showSkeleton() {
    const skeleton = document.getElementById('skeleton');
    skeleton.replaceChildren(
        ...Array.from({ length: 12 }, () => {
            const cell = document.createElement('div');
            const card = document.createElement('div');
            card.className = 'skeleton-card';
            const line = document.createElement('div');
            line.className = 'skeleton-line';
            cell.append(card, line);
            return cell;
        })
    );
    skeleton.style.display = '';
}

function hideSkeleton() {
    document.getElementById('skeleton').style.display = 'none';
}

function loadItems() {
    const seq = ++AppState.requestSeq;
    showSkeleton();
    const payload = {
        requestId: `c${seq}`,
        query: AppState.query,
        watched: AppState.watched === 'all' ? undefined : AppState.watched === 'watched',
        favorite: AppState.favorite === 'all' ? undefined : AppState.favorite === 'fav',
        sort: AppState.sort,
        limit: 1200,
        private: AppState.privacy,
    };
    const category = NAV_CATEGORY[AppState.category];
    if (!AppState.privacy && category) payload.category = category;
    ClassicIPC.requestQueued('library:catalog', payload, 'library:catalog-info').then((data) => {
        if (seq !== AppState.requestSeq) return;
        hideSkeleton();
        AppState.entries = data?.entries ?? [];
        renderItems();
        updateCounts();
    });
}

function renderItems() {
    // 当前视图是「继续观看」独立视图时不渲染目录网格（避免后台 loadItems 覆盖视图）
    if (AppState.nav === 'continue') {
        renderContinueView();
        return;
    }
    const grid = document.getElementById('grid');
    const list = document.getElementById('listView');
    const history = document.getElementById('historyView');
    const empty = document.getElementById('emptyHint');
    const count = document.getElementById('sectionCount');
    const active = document.querySelector('.nav-item.active .nav-label')?.textContent?.trim();
    document.getElementById('pageTitle').textContent = active || (AppState.privacy ? '隐私库' : '媒体库');
    // 区块标题：与「继续观看」同字号；全部媒体视图显示「全部内容」（含电影/剧集/动漫，与计数语义一致）
    // 键使用导航名（AppState.category 存 nav 名：movies/tv/anime/others/all）
    const NAV_SECTION = { all: '全部内容', movies: '电影', tv: '剧集', anime: '动漫', others: '其他视频' };
    const sectionTitle = AppState.favorite === 'fav' ? '已收藏影片' : (NAV_SECTION[AppState.category] || '全部内容');
    document.getElementById('sectionTitle').textContent = sectionTitle;
    count.textContent = `${AppState.entries.length} 部 / 季`;
    grid.style.display = AppState.view === 'grid' ? '' : 'none';
    list.style.display = AppState.view === 'grid' ? 'none' : '';
    history.style.display = 'none';
    document.getElementById('continueGrid').style.display = 'none';
    if (!AppState.entries.length) {
        empty.style.display = '';
        empty.textContent = AppState.privacy
            ? (AppState.favorite === 'fav'
                ? '隐私库暂无收藏内容。'
                : '隐私库为空。可在隐私模式下通过「媒体源」添加隐私源并扫描。')
            : '媒体库为空，请先在「源管理」中添加本地文件夹或 WebDAV 并扫描。';
        grid.replaceChildren();
        list.replaceChildren();
        return;
    }
    empty.style.display = 'none';
    if (AppState.view === 'grid') {
        grid.replaceChildren(...AppState.entries.map((entry) => entry.type === 'season' ? buildSeasonCard(entry) : buildMovieCard(entry.item, entry.watched, entry.favorite)));
    } else {
        list.replaceChildren(...AppState.entries.map((entry) => entry.type === 'season' ? buildSeasonListRow(entry) : buildMovieListRow(entry.item, entry.watched, entry.favorite)));
    }
}

/* ---------- 收藏：局部更新卡片，避免整页重绘（M2） ---------- */

function applyFavoriteInPlace(type, id, season, favorite) {
    const starOn = favorite;
    const update = (root) => {
        root.querySelectorAll('.favorite-star, .list-star').forEach((star) => {
            if (type === 'movie' && star.closest('[data-item-id]')?.dataset.itemId === id) {
                star.classList.toggle('on', starOn);
            }
            if (type === 'season' && star.closest('[data-show-id]')?.dataset.showId === id) {
                const cardSeason = Number(star.closest('[data-show-id]')?.dataset.season);
                if (!season || cardSeason === season) star.classList.toggle('on', starOn);
            }
        });
    };
    update(document.getElementById('grid'));
    update(document.getElementById('listView'));
}

function toggleFavorite(type, id, favorite, season, onDone) {
    const payload = { type, id, favorite };
    if (season != null) payload.season = season;
    ClassicIPC.request('library:set-favorite', payload, 'library:favorite-set').then((res) => {
        if (res?.success) {
            toast(favorite ? '已收藏' : '已取消收藏');
            onDone?.();
            const filteringFavorites = AppState.favorite === 'fav' || AppState.favorite === 'unfav';
            if (filteringFavorites) {
                loadItems();
            } else {
                applyFavoriteInPlace(type, id, season, favorite);
                updateCounts();
            }
        } else {
            toast(res?.error || '操作失败', true);
        }
    });
}

/* ---------- 侧边栏实时计数（M1） ---------- */

function countTotal(extra) {
    return ClassicIPC.requestQueued('library:catalog', {
        requestId: `count-${Math.random().toString(36).slice(2)}`,
        limit: 1,
        private: AppState.privacy,
        ...extra,
    }, 'library:catalog-info').then((data) => Number(data?.total ?? 0)).catch(() => 0);
}

function updateCounts() {
    if (AppState.countsTimer) clearTimeout(AppState.countsTimer);
    AppState.countsTimer = setTimeout(() => {
        // 隐私模式：分类查询无效（公开分类徽标已由 CSS 隐藏），只更新 全部 / 收藏
        if (AppState.privacy) {
            Promise.all([
                countTotal({}),
                countTotal({ favorite: true }),
            ]).then(([all, favorites]) => {
                // 隐私态显式刷新全部徽标：公开分类清空（CSS 已隐藏），杜绝公开态数字残留
                const map = {
                    countAll: all,
                    countFavorites: favorites,
                    countMovies: 0,
                    countTv: 0,
                    countAnime: 0,
                    countOthers: 0,
                };
                for (const [id, value] of Object.entries(map)) {
                    const badge = document.getElementById(id);
                    if (badge) badge.textContent = value > 0 ? String(value) : '';
                }
                if (typeof updateNavTitles === 'function') updateNavTitles();
            });
            return;
        }
        Promise.all([
            countTotal({}),
            countTotal({ category: 'movie' }),
            countTotal({ category: 'tv' }),
            countTotal({ category: 'anime' }),
            countTotal({ category: 'other' }),
            countTotal({ favorite: true }),
        ]).then(([all, movies, tv, anime, others, favorites]) => {
            const map = { countAll: all, countMovies: movies, countTv: tv, countAnime: anime, countOthers: others, countFavorites: favorites };
            for (const [id, value] of Object.entries(map)) {
                const badge = document.getElementById(id);
                if (badge) badge.textContent = value > 0 ? String(value) : '';
            }
            if (typeof updateNavTitles === 'function') updateNavTitles();
        });
    }, 120);
}

window.ClassicCatalog = { loadContinue, loadItems, renderItems, toggleFavorite, posterHtml, progressHtml, pctOf, updateCounts, applyFavoriteInPlace };
