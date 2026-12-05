'use strict';

function closeDetail() {
    document.getElementById('detailSheet').classList.remove('open');
    AppState.currentDetailId = null;
    AppState.currentSeason = null;
}

function openSheet() {
    document.getElementById('detailSheet').classList.add('open');
}

function renderDetailHead({ title, meta, overview, poster, backdrop }) {
    const panel = document.getElementById('detailPanel');
    panel.querySelector('#detailBackdrop').src = backdrop ? ClassicUtils.fileUrl(backdrop) : '';
    panel.querySelector('#detailPoster').innerHTML = posterHtml(poster, title);
    panel.querySelector('#detailTitle').textContent = title;
    panel.querySelector('#detailMeta').innerHTML = (meta || []).filter(Boolean).map((value) => `<span class="meta-pill">${ClassicUtils.escapeHtml(value)}</span>`).join('');
    panel.querySelector('#detailOverview').textContent = overview || '暂无简介，可通过刮削获取更多信息。';
    return panel;
}

function renderActions(targetId, label, actions) {
    const box = document.getElementById('detailActions');
    box.innerHTML = '';
    const play = document.createElement('button');
    play.className = 'primary';
    play.textContent = label;
    play.disabled = !targetId;
    play.addEventListener('click', () => targetId && playItem(targetId));
    box.appendChild(play);
    for (const action of actions) {
        if (!action) continue;
        const button = document.createElement('button');
        button.textContent = action.label;
        if (action.danger) button.className = 'danger';
        button.addEventListener('click', () => action.action?.());
        box.appendChild(button);
    }
    const close = document.createElement('button');
    close.className = 'danger';
    close.textContent = '关闭';
    close.addEventListener('click', closeDetail);
    box.appendChild(close);
}

/* ---------- 单集卡（Inset Grouped 16:9 + 行内已看切换，M3） ---------- */

function renderEpisodes(episodes, states, activeId, onToggle) {
    const list = document.getElementById('episodeList');
    list.innerHTML = '';
    if (!episodes.length) {
        list.innerHTML = '<div class="detail-overview">暂无剧集。</div>';
        return;
    }
    for (const episode of episodes) {
        const state = states?.[episode.id] || {};
        const percent = !state.watched && state.durationTs > 0 ? Math.round((state.positionTs / state.durationTs) * 100) : 0;
        const card = document.createElement('div');
        card.className = 'episode-card';
        card.innerHTML = `
            <div class="episode-thumb${episode.posterPath ? '' : ' placeholder'}">
                ${episode.posterPath ? `<img class="episode-thumb" src="${ClassicUtils.fileUrl(episode.posterPath)}" alt="">` : '🎬'}
            </div>
            <div>
                <div class="episode-title">${ClassicUtils.escapeHtml(`E${episode.episode ?? 0} ${episode.episodeTitle || episode.title}`)}</div>
                <div class="episode-sub">${ClassicUtils.escapeHtml(episode.overview ? episode.overview.slice(0, 90) : `S${String(episode.season ?? 1).padStart(2, '0')}E${String(episode.episode ?? 0).padStart(2, '0')}`)}</div>
                ${progressHtml(percent)}
            </div>
            <div class="episode-state">
                ${percent > 0 && !state.watched ? `<span>${percent}%</span>` : ''}
                <button class="episode-watch${state.watched ? ' on' : ''}" title="${state.watched ? '标记未看' : '标记已看'}">✓</button>
            </div>`;
        if (episode.id === activeId) card.classList.add('current');
        card.addEventListener('click', (event) => {
            if (event.target.closest('.episode-watch')) {
                event.stopPropagation();
                onToggle?.(episode);
                return;
            }
            playItem(episode.id);
        });
        card.addEventListener('contextmenu', (event) => openItemContextMenu(event, episode));
        list.appendChild(card);
    }
}

/* ---------- 手动匹配抽屉（M3） ---------- */

function renderMatchPanel(itemId, title, year) {
    const panel = document.getElementById('matchPanel');
    panel.style.display = '';
    panel.querySelector('#matchQuery').value = title || '';
    panel.querySelector('#matchResults').innerHTML = '';
    panel.querySelector('#matchQuery').focus();
    panel.querySelector('#matchSearchBtn').onclick = async () => {
        const query = panel.querySelector('#matchQuery').value.trim();
        const results = panel.querySelector('#matchResults');
        if (!query) return;
        results.innerHTML = '<div class="detail-overview">搜索中…</div>';
        const data = await ClassicIPC.requestQueued('library:search-tmdb', { itemId, query, year }, 'library:search-results', 30000);
        if (data?.error) {
            results.innerHTML = `<div class="detail-overview">${ClassicUtils.escapeHtml(data.error)}</div>`;
            return;
        }
        if (!(data?.results || []).length) {
            results.innerHTML = '<div class="detail-overview">没有找到结果，试试更短的关键词。</div>';
            return;
        }
        results.innerHTML = '';
        for (const result of data.results) {
            const row = document.createElement('button');
            row.className = 'match-row';
            row.innerHTML = `
                <span><strong>${ClassicUtils.escapeHtml(result.title)}</strong><br><small>${ClassicUtils.escapeHtml(result.overview || '')}</small></span>
                <small>${ClassicUtils.escapeHtml(result.date ? result.date.slice(0, 4) : '')}${result.voteAverage ? ` · ★ ${result.voteAverage.toFixed(1)}` : ''}</small>`;
            row.addEventListener('click', async () => {
                row.disabled = true;
                row.querySelector('small').textContent = '应用中…';
                const applied = await ClassicIPC.requestQueued('library:apply-match', { itemId, tmdbId: result.id }, 'library:match-applied', 120000);
                if (applied?.success) {
                    toast('已应用 TMDB 匹配');
                    panel.style.display = 'none';
                    const reopened = AppState.currentSeason == null
                        ? openDetail(itemId)
                        : openSeasonDetail(AppState.currentDetailId, AppState.currentSeason);
                    return reopened;
                }
                toast(applied?.error || '匹配失败', true);
                row.disabled = false;
            });
            results.appendChild(row);
        }
    };
}

/* ---------- 电影 / 版本详情 ---------- */

function openDetail(itemId) {
    AppState.currentDetailId = itemId;
    AppState.currentSeason = null;
    openSheet();
    const panel = document.getElementById('detailPanel');
    panel.querySelector('#detailBackdrop').src = '';
    panel.querySelector('#detailTitle').textContent = '加载中…';
    panel.querySelector('#detailOverview').textContent = '';
    panel.querySelector('#episodeList').innerHTML = '';
    panel.querySelector('#seasonSeg').style.display = 'none';
    panel.querySelector('#matchPanel').style.display = 'none';
    ClassicIPC.requestQueued('library:item', { id: itemId }, 'library:item-info').then((data) => {
        if (!data || data.error || !data.item) {
            toast(data?.error || '加载详情失败', true);
            closeDetail();
            return;
        }
        const item = data.item;
        const state = data.watchState;
        const percent = state?.durationTs > 0 ? Math.round((state.positionTs / state.durationTs) * 100) : 0;
        const poster = item.posterPath || item.backdropPath;
        renderDetailHead({
            title: item.title,
            poster,
            backdrop: item.backdropPath,
            overview: item.overview,
            meta: [
                item.year,
                item.kind === 'movie' ? '电影' : '剧集',
                item.runtime ? ClassicUtils.fmtDuration(item.runtime) : '',
                item.resolution ? item.resolution.toUpperCase() : '',
                item.rating ? `★ ${item.rating}` : '',
                state?.watched ? '已看完' : percent > 0 ? `已看 ${percent}%` : '',
            ].filter(Boolean),
        });
        renderActions(
            item.id,
            percent > 0 && !state?.watched ? '继续播放' : '播放',
            [
                state ? { label: state.watched ? '标记未看' : '标记已看', action: () => setWatched(item.id, !state.watched) } : null,
                { label: data.favorite ? '取消收藏' : '收藏', action: () => toggleFavorite('movie', item.id, !data.favorite, null) },
                AppState.privacy ? null : { label: '重新刮削', action: () => requestItemScrape(item.id) },
                AppState.privacy ? null : { label: '手动匹配', action: () => renderMatchPanel(item.id, item.title, item.year) },
                { label: '打开所在目录', action: () => openItemFolder(item.id) },
            ]
        );
        if (data.versions?.length > 1) {
            renderVersions(data.versions, item.id);
        } else {
            document.getElementById('episodeList').innerHTML = '<div class="detail-overview">暂无版本。</div>';
        }
    });
}

function fileSizeText(bytes) {
    if (!bytes || bytes <= 0) return '';
    const gb = bytes / (1024 * 1024 * 1024);
    return gb >= 1 ? `${gb.toFixed(1)} GB` : `${(bytes / (1024 * 1024)).toFixed(0)} MB`;
}

function renderVersions(versions, currentId) {
    const list = document.getElementById('episodeList');
    list.innerHTML = '<div class="section-head"><div class="section-title" style="font-size:16px">版本</div></div>';
    for (const version of versions) {
        const card = document.createElement('div');
        card.className = 'episode-card';
        card.innerHTML = `
            <div class="episode-thumb placeholder">🎬</div>
            <div>
                <div class="episode-title">${ClassicUtils.escapeHtml(version.title || version.filePath || version.id)}</div>
                <div class="episode-sub">${ClassicUtils.escapeHtml([version.resolution ? version.resolution.toUpperCase() : '', fileSizeText(version.fileSize)].filter(Boolean).join(' · '))}</div>
            </div>
            <div class="episode-state">${version.id === currentId ? '当前' : ''}</div>`;
        card.addEventListener('click', () => playItem(version.id));
        card.addEventListener('contextmenu', (event) => openItemContextMenu(event, version));
        list.appendChild(card);
    }
}

/* ---------- 剧集季详情（含整季已看/未看，M3） ---------- */

function setSeasonWatched(showId, season, episodes, target) {
    toast(target ? '正在标记整季已看…' : '正在标记整季未看…');
    let done = 0;
    for (const episode of episodes) {
        ClassicIPC.requestQueued('library:set-watched', { id: episode.id, watched: target }, 'library:watched-set').then(() => {
            done += 1;
            if (done === episodes.length) {
                toast(target ? '整季已标记为已看' : '整季已标记为未看');
                openSeasonDetail(showId, season);
            }
        });
    }
}

function openSeasonDetail(showId, season) {
    AppState.currentDetailId = showId;
    AppState.currentSeason = season;
    openSheet();
    ClassicIPC.requestQueued('library:show', { id: showId, season }, 'library:show-info').then((data) => {
        if (!data || data.error || !data.show) {
            toast(data?.error || '加载剧集失败', true);
            closeDetail();
            return;
        }
        const episodes = data.episodes ?? [];
        const seasons = [...new Set(episodes.map((episode) => episode.season ?? 1))].sort((a, b) => a - b);
        const current = data.season ?? seasons[0] ?? 1;
        const selected = episodes.filter((episode) => (episode.season ?? 1) === current);
        const watchedCount = selected.filter((episode) => data.states?.[episode.id]?.watched).length;
        let resumeId = null;
        let bestPlayed = 0;
        for (const episode of selected) {
            const state = data.states?.[episode.id];
            if (state && !state.watched && state.positionTs > 0 && (state.lastPlayedAt || 0) > bestPlayed) {
                resumeId = episode.id;
                bestPlayed = state.lastPlayedAt || 0;
            }
        }
        if (!resumeId) resumeId = (selected.find((episode) => !data.states?.[episode.id]?.watched) || selected[0] || {}).id || null;
        const resumeState = data.states?.[resumeId];
        const resumePercent = resumeState && !resumeState.watched && resumeState.durationTs > 0 ? Math.round((resumeState.positionTs / resumeState.durationTs) * 100) : 0;
        const poster = data.seasonInfo?.posterPath || data.show.posterPath;
        const backdrop = data.show.backdropPath || poster;
        renderDetailHead({
            title: AppState.privacy ? data.show.title : `${data.show.title}${current ? ` 第 ${current} 季` : ''}`,
            poster,
            backdrop,
            overview: data.show.overview,
            meta: [
                data.show.year,
                `${selected.length} 集`,
                watchedCount >= selected.length && selected.length > 0 ? '已看完' : `已看 ${watchedCount}/${selected.length}`,
                resumePercent > 0 ? `观看中 ${resumePercent}%` : '',
            ].filter(Boolean),
        });
        const allWatched = selected.length > 0 && watchedCount === selected.length;
        renderActions(
            resumeId,
            resumePercent > 0 ? `继续播放 ${resumePercent}%` : '播放',
            [
                { label: data.favorite ? '取消收藏' : '收藏', action: () => toggleFavorite('season', data.show.id, !data.favorite, current) },
                { label: allWatched ? '整季标为未看' : '整季标为已看', action: () => setSeasonWatched(showId, current, selected, !allWatched) },
                AppState.privacy ? null : { label: '重新刮削', action: () => requestItemScrape(selected[0]?.id) },
                AppState.privacy ? null : { label: '手动匹配', action: () => renderMatchPanel(selected[0]?.id, data.show.title, data.show.year) },
                { label: '打开文件所在目录', action: () => openItemFolder(resumeId) },
            ].filter(Boolean)
        );
        const seg = document.getElementById('seasonSeg');
        seg.innerHTML = '';
        if (seasons.length > 1) {
            for (const seasonNumber of seasons) {
                const button = document.createElement('button');
                button.textContent = `第 ${seasonNumber} 季`;
                button.className = seasonNumber === current ? 'active' : '';
                button.addEventListener('click', () => openSeasonDetail(showId, seasonNumber));
                seg.appendChild(button);
            }
            seg.style.display = '';
        } else {
            seg.style.display = 'none';
        }
        renderEpisodes(selected, data.states, resumeId, (episode) => {
            const target = !data.states?.[episode.id]?.watched;
            ClassicIPC.requestQueued('library:set-watched', { id: episode.id, watched: target }, 'library:watched-set').then((res) => {
                if (res?.success) {
                    toast(target ? '已标记为已看' : '已标记为未看');
                    openSeasonDetail(showId, current);
                } else {
                    toast(res?.error || '操作失败', true);
                }
            });
        });
    });
}

function setWatched(itemId, watched) {
    ClassicIPC.requestQueued('library:set-watched', { id: itemId, watched }, 'library:watched-set').then((res) => {
        if (res?.success) {
            toast(watched ? '已标记为已看' : '已标记为未看');
            refreshAll();
            if (AppState.currentSeason == null) openDetail(itemId);
            else openSeasonDetail(AppState.currentDetailId, AppState.currentSeason);
            return;
        }
        toast(res?.error || '操作失败', true);
    });
}

function requestItemScrape(itemId) {
    if (!itemId) return;
    ClassicIPC.send('library:scrape-item', { id: itemId });
    toast('正在重新刮削…');
}

function openItemFolder(itemId) {
    if (!itemId) {
        toast('无法打开目录', true);
        return;
    }
    ClassicIPC.requestQueued('library:open-in-folder', { itemId }, 'library:open-folder-done').then((res) => {
        if (!res?.success) toast(res?.error || '无法打开目录', true);
    });
}

function playItem(itemId) {
    if (!itemId) return;
    if (window.log) window.log.info('[Renderer] 播放媒体库条目', itemId);
    ClassicIPC.send('play-library-item', { itemId });
}

window.ClassicDetail = { openDetail, openSeasonDetail, closeDetail, playItem, setWatched, requestItemScrape, openItemFolder };
