const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const storeModule = require('../dest/modules/library/store');
const { createLibraryStore, createJsonLibraryStore } = storeModule;
const { makeTmpDir } = require('./helpers/tmpRoot.cjs');

function tmpDir() {
    return makeTmpDir('fntv-libstore-');
}

function runStoreSuite(label, openStore) {
    test(`[${label}] runInTransaction batches writes and commits`, () => {
        const dir = tmpDir();
        const store = openStore(dir);
        try {
            const source = store.addSource({ type: 'local', name: 'Txn Disk' });
            const count = store.runInTransaction(() => {
                for (let index = 0; index < 5; index += 1) {
                    store.upsertItem({
                        sourceId: source.id,
                        kind: 'movie',
                        showId: null,
                        title: `Txn Movie ${index}`,
                        originalTitle: null,
                        year: 2000 + index,
                        season: null,
                        episode: null,
                        episodeTitle: null,
                        filePath: `D:/txn/${index}.mkv`,
                        fileSize: 100 + index,
                        mtime: 1000 + index,
                        resolution: '1080P',
                    });
                }
                return store.countItems(source.id);
            });
            assert.equal(count, 5);
            assert.equal(store.countItems(source.id), 5);
            assert.equal(store.listItems({ sourceId: source.id }).length, 5);
        } finally {
            store.close();
        }
    });

    test(`[${label}] runInTransaction is reentrant and nested writes persist`, () => {
        const dir = tmpDir();
        const store = openStore(dir);
        try {
            const source = store.addSource({ type: 'local', name: 'Nested Disk' });
            store.runInTransaction(() => {
                store.runInTransaction(() => {
                    store.upsertItem({
                        sourceId: source.id,
                        kind: 'movie',
                        showId: null,
                        title: 'Nested Movie',
                        originalTitle: null,
                        year: null,
                        season: null,
                        episode: null,
                        episodeTitle: null,
                        filePath: 'D:/nested/a.mkv',
                        fileSize: 1,
                        mtime: 1,
                        resolution: null,
                    });
                });
            });
            assert.equal(store.countItems(source.id), 1);
        } finally {
            store.close();
        }
    });

    test(`[${label}] sources CRUD and cascade remove`, () => {
        const dir = tmpDir();
        const store = openStore(dir);
        try {
            const source = store.addSource({ type: 'local', name: 'Movies Disk' });
            assert.ok(source.id);
            assert.equal(source.type, 'local');
            assert.equal(source.name, 'Movies Disk');
            assert.equal(store.getSource(source.id).name, 'Movies Disk');

            store.updateSource({ ...source, name: 'Renamed', config: { rootPath: 'D:/Movies' } });
            const updated = store.getSource(source.id);
            assert.equal(updated.name, 'Renamed');
            assert.equal(updated.config.rootPath, 'D:/Movies');
            assert.equal(store.listSources().length, 1);

            const show = store.upsertShow({
                sourceId: source.id,
                groupKey: 'show@2010',
                title: 'Show',
            }).show;
            store.upsertItem({
                sourceId: source.id,
                kind: 'episode',
                showId: show.id,
                title: 'Show',
                season: 1,
                episode: 1,
                filePath: 'D:/Movies/Show.S01E01.mkv',
            });
            store.removeSource(source.id);
            assert.equal(store.getSource(source.id), null);
            assert.equal(store.listItems({ sourceId: source.id }).length, 0);
            assert.equal(store.listShows(source.id).length, 0);
        } finally {
            store.close();
        }
    });

    test(`[${label}] upsertItem is idempotent per (sourceId, filePath)`, () => {
        const dir = tmpDir();
        const store = openStore(dir);
        try {
            const source = store.addSource({ type: 'local', name: 'S' });
            const first = store.upsertItem({
                sourceId: source.id,
                kind: 'movie',
                title: 'Movie',
                year: 2010,
                filePath: 'D:/Movie.2010.mkv',
                fileSize: 100,
            });
            assert.equal(first.created, true);
            const second = store.upsertItem({
                sourceId: source.id,
                kind: 'movie',
                title: 'Movie Renamed',
                year: 2010,
                filePath: 'D:/Movie.2010.mkv',
                fileSize: 200,
            });
            assert.equal(second.created, false);
            assert.equal(second.item.id, first.item.id);
            assert.equal(second.item.addedAt, first.item.addedAt);
            assert.equal(second.item.title, 'Movie Renamed');
            assert.equal(second.item.fileSize, 200);
            assert.equal(store.getItemByPath(source.id, 'D:/Movie.2010.mkv').id, first.item.id);
        } finally {
            store.close();
        }
    });

    test(`[${label}] upsertItem preserves curated metadata on rescan`, () => {
        const dir = tmpDir();
        const store = openStore(dir);
        try {
            const source = store.addSource({ type: 'local', name: 'S' });
            const first = store.upsertItem({
                sourceId: source.id,
                kind: 'episode',
                title: 'Raw Show',
                season: 1,
                episode: 1,
                filePath: 'e1',
            });
            store.updateItemMetadata(first.item.id, {
                title: 'Curated Show',
                episodeTitle: 'Curated Episode',
                metadataSource: 'tmdb',
            });
            const second = store.upsertItem({
                sourceId: source.id,
                kind: 'episode',
                title: 'Raw Show',
                season: 1,
                episode: 1,
                filePath: 'e1',
            });
            assert.equal(second.item.title, 'Curated Show');
            assert.equal(second.item.episodeTitle, 'Curated Episode');
            assert.equal(second.item.metadataSource, 'tmdb');
        } finally {
            store.close();
        }
    });

    test(`[${label}] listItems filters, search, sort, pagination`, () => {
        const dir = tmpDir();
        const store = openStore(dir);
        try {
            const source = store.addSource({ type: 'local', name: 'S' });
            const show = store.upsertShow({ sourceId: source.id, groupKey: 'show@2010', title: 'Alpha Show', year: 2010 }).show;
            store.upsertItem({ sourceId: source.id, kind: 'movie', title: 'Batman', year: 2008, filePath: 'p1' });
            store.upsertItem({ sourceId: source.id, kind: 'movie', title: 'Heat', year: 1995, filePath: 'p2' });
            store.upsertItem({ sourceId: source.id, kind: 'episode', showId: show.id, title: 'Alpha Show', season: 1, episode: 1, filePath: 'p3' });

            assert.equal(store.listItems({ kind: 'movie' }).length, 2);
            assert.equal(store.listItems({ sourceId: source.id }).length, 3);
            assert.equal(store.listItems({ showId: show.id }).length, 1);
            assert.equal(store.listItems({ query: 'heat' })[0].title, 'Heat');
            assert.equal(store.listItems({ query: 'ALPHA' })[0].title, 'Alpha Show');

            const byTitle = store.listItems({ kind: 'movie', sort: 'title' });
            assert.deepEqual(byTitle.map((i) => i.title), ['Batman', 'Heat']);
            const byYear = store.listItems({ kind: 'movie', sort: 'year' });
            assert.equal(byYear[0].title, 'Batman');

            const paged = store.listItems({ sort: 'title', limit: 2, offset: 2 });
            assert.equal(paged.length, 1);
            assert.equal(paged[0].title, 'Heat');

            assert.equal(store.countItems(), 3);
            assert.equal(store.countItems(source.id), 3);
        } finally {
            store.close();
        }
    });

    test(`[${label}] watched filter joins watch state`, () => {
        const dir = tmpDir();
        const store = openStore(dir);
        try {
            const source = store.addSource({ type: 'local', name: 'S' });
            const a = store.upsertItem({ sourceId: source.id, kind: 'movie', title: 'A', filePath: 'a' }).item;
            const b = store.upsertItem({ sourceId: source.id, kind: 'movie', title: 'B', filePath: 'b' }).item;
            store.setWatched(a.id, true);
            const watched = store.listItems({ watched: true });
            assert.equal(watched.length, 1);
            assert.equal(watched[0].id, a.id);
            const unwatched = store.listItems({ watched: false });
            assert.deepEqual(unwatched.map((i) => i.id), [b.id]);
        } finally {
            store.close();
        }
    });

    test(`[${label}] favorites: set/get/list, idempotent, cascade on file removal & source removal`, () => {
        const dir = tmpDir();
        const store = openStore(dir);
        try {
            const source = store.addSource({ type: 'local', name: 'S' });
            const movie = store.upsertItem({ sourceId: source.id, kind: 'movie', title: 'M', filePath: 'm' }).item;
            const show = store.upsertShow({ sourceId: source.id, groupKey: 'g', title: 'Show' }).show;
            const ep = store.upsertItem({ sourceId: source.id, kind: 'episode', showId: show.id, title: 'Show', season: 1, episode: 1, filePath: 'e1' }).item;

            assert.equal(store.getFavorite('movie', movie.id), false);
            assert.equal(store.getFavorite('show', show.id), false);
            assert.deepEqual(store.listFavoriteKeys(), []);

            store.setFavorite('movie', movie.id, true);
            store.setFavorite('movie', movie.id, true);
            store.setFavorite('show', show.id, true);
            assert.equal(store.getFavorite('movie', movie.id), true);
            assert.equal(store.getFavorite('show', show.id), true);
            assert.deepEqual(store.listFavoriteKeys().sort(), [`movie:${movie.id}`, `show:${show.id}`].sort());

            // 文件仍在（keepIds 含两者）→ 重扫不丢收藏
            assert.deepEqual(store.removeItemsExcept(source.id, [movie.id, ep.id]), []);
            assert.equal(store.getFavorite('movie', movie.id), true);
            assert.equal(store.getFavorite('show', show.id), true);

            // 电影文件消失 → 电影收藏清除；剧集仍在 → 剧集收藏保留
            assert.deepEqual(store.removeItemsExcept(source.id, [ep.id]), [movie.id]);
            assert.equal(store.getFavorite('movie', movie.id), false);
            assert.equal(store.getFavorite('show', show.id), true);

            // 剧集所有文件消失 → 剧集组成孤儿 → 剧集收藏清除
            assert.deepEqual(store.removeItemsExcept(source.id, []), [ep.id]);
            assert.equal(store.getFavorite('show', show.id), false);
            assert.deepEqual(store.listFavoriteKeys(), []);

            // 取消收藏幂等
            store.setFavorite('movie', movie.id, false);
            assert.equal(store.getFavorite('movie', movie.id), false);
        } finally {
            store.close();
        }
    });

    test(`[${label}] favorites persist across reopen`, () => {
        const dir = tmpDir();
        const store = openStore(dir);
        const source = store.addSource({ type: 'local', name: 'S' });
        const movie = store.upsertItem({ sourceId: source.id, kind: 'movie', title: 'M', filePath: 'm' }).item;
        store.setFavorite('movie', movie.id, true);
        store.close();

        const reopened = openStore(dir);
        try {
            assert.equal(reopened.getFavorite('movie', movie.id), true);
            assert.deepEqual(reopened.listFavoriteKeys(), [`movie:${movie.id}`]);
        } finally {
            reopened.close();
        }
    });

    test(`[${label}] favorites cascade on source removal`, () => {
        const dir = tmpDir();
        const store = openStore(dir);
        try {
            const source = store.addSource({ type: 'local', name: 'S' });
            const movie = store.upsertItem({ sourceId: source.id, kind: 'movie', title: 'M', filePath: 'm' }).item;
            const show = store.upsertShow({ sourceId: source.id, groupKey: 'g', title: 'Show' }).show;
            store.setFavorite('movie', movie.id, true);
            store.setFavorite('show', show.id, true);
            assert.equal(store.listFavoriteKeys().length, 2);
            store.removeSource(source.id);
            assert.deepEqual(store.listFavoriteKeys(), [], '\u6e90\u5220\u9664\u540e\u6536\u85cf\u968f\u4e4b\u6e05\u9664');
        } finally {
            store.close();
        }
    });

    test(`[${label}] season favorites: key format, independence, cascade on file removal`, () => {
        const dir = tmpDir();
        const store = openStore(dir);
        try {
            const source = store.addSource({ type: 'local', name: 'S' });
            const show = store.upsertShow({ sourceId: source.id, groupKey: 'g', title: 'Show' }).show;
            const e1 = store.upsertItem({ sourceId: source.id, kind: 'episode', showId: show.id, title: 'Show', season: 1, episode: 1, filePath: 'e1' }).item;
            const e2 = store.upsertItem({ sourceId: source.id, kind: 'episode', showId: show.id, title: 'Show', season: 2, episode: 1, filePath: 'e2' }).item;

            store.setFavorite('season', `${show.id}:1`, true);
            store.setFavorite('season', `${show.id}:1`, true);
            assert.equal(store.getFavorite('season', `${show.id}:1`), true);
            assert.equal(store.getFavorite('season', `${show.id}:2`), false);
            assert.deepEqual(store.listFavoriteKeys(), [`season:${show.id}:1`]);

            // 两季文件都在 → 季收藏保留
            store.removeItemsExcept(source.id, [e1.id, e2.id]);
            assert.equal(store.getFavorite('season', `${show.id}:1`), true);
            assert.equal(store.getFavorite('season', `${show.id}:2`), false);

            // 第 2 季文件消失 → 第 2 季收藏清除，第 1 季保留
            store.setFavorite('season', `${show.id}:2`, true);
            assert.deepEqual(store.removeItemsExcept(source.id, [e1.id]), [e2.id]);
            assert.equal(store.getFavorite('season', `${show.id}:1`), true);
            assert.equal(store.getFavorite('season', `${show.id}:2`), false);

            // 所有文件消失 → 剧集组成孤儿 → 全部季收藏清除
            assert.deepEqual(store.removeItemsExcept(source.id, []), [e1.id]);
            assert.deepEqual(store.listFavoriteKeys(), []);
        } finally {
            store.close();
        }
    });

    test(`[${label}] season favorites cascade on source removal`, () => {
        const dir = tmpDir();
        const store = openStore(dir);
        try {
            const source = store.addSource({ type: 'local', name: 'S' });
            const show = store.upsertShow({ sourceId: source.id, groupKey: 'g', title: 'Show' }).show;
            store.upsertItem({ sourceId: source.id, kind: 'episode', showId: show.id, title: 'Show', season: 1, episode: 1, filePath: 'e1' });
            store.upsertItem({ sourceId: source.id, kind: 'episode', showId: show.id, title: 'Show', season: 2, episode: 1, filePath: 'e2' });
            store.setFavorite('season', `${show.id}:1`, true);
            store.setFavorite('season', `${show.id}:2`, true);
            assert.equal(store.listFavoriteKeys().length, 2);
            store.removeSource(source.id);
            assert.deepEqual(store.listFavoriteKeys(), [], '源删除后季收藏随之清除');
        } finally {
            store.close();
        }
    });

    test(`[${label}] updateItemMetadata persists scraped fields`, () => {
        const dir = tmpDir();
        const store = openStore(dir);
        try {
            const source = store.addSource({ type: 'local', name: 'S' });
            const { item } = store.upsertItem({ sourceId: source.id, kind: 'movie', title: 'Raw', filePath: 'x' });
            store.updateItemMetadata(item.id, {
                title: 'Pretty Title',
                overview: 'A plot',
                rating: 8.5,
                runtime: 120,
                posterPath: 'cache/poster.jpg',
                backdropPath: 'cache/backdrop.jpg',
                tmdbId: '1234',
                metadataSource: 'tmdb',
            });
            const updated = store.getItem(item.id);
            assert.equal(updated.title, 'Pretty Title');
            assert.equal(updated.overview, 'A plot');
            assert.equal(updated.rating, 8.5);
            assert.equal(updated.runtime, 120);
            assert.equal(updated.tmdbId, '1234');
            assert.equal(updated.metadataSource, 'tmdb');
        } finally {
            store.close();
        }
    });

    test(`[${label}] removeItemsExcept cleans items, watch states and orphan shows`, () => {
        const dir = tmpDir();
        const store = openStore(dir);
        try {
            const source = store.addSource({ type: 'local', name: 'S' });
            const show = store.upsertShow({ sourceId: source.id, groupKey: 'show@2010', title: 'Show' }).show;
            const ep1 = store.upsertItem({ sourceId: source.id, kind: 'episode', showId: show.id, title: 'Show', season: 1, episode: 1, filePath: 'e1' }).item;
            const ep2 = store.upsertItem({ sourceId: source.id, kind: 'episode', showId: show.id, title: 'Show', season: 1, episode: 2, filePath: 'e2' }).item;
            const movie = store.upsertItem({ sourceId: source.id, kind: 'movie', title: 'M', filePath: 'm' }).item;
            store.setWatched(ep1.id, true);
            store.recordProgress(movie.id, 60, 100);

            const removed = store.removeItemsExcept(source.id, [ep2.id]);
            assert.deepEqual(removed.sort(), [ep1.id, movie.id].sort());
            assert.equal(store.getItem(ep1.id), null);
            assert.equal(store.getItem(movie.id), null);
            assert.equal(store.getWatchState(ep1.id), null);
            assert.equal(store.getWatchState(movie.id), null);
            assert.equal(store.getItem(ep2.id).id, ep2.id);
            assert.equal(store.listShows(source.id).length, 1);

            store.removeItemsExcept(source.id, []);
            assert.equal(store.listShows(source.id).length, 0);
        } finally {
            store.close();
        }
    });

    test(`[${label}] watch state records progress and auto-watches near the end`, () => {
        const dir = tmpDir();
        const store = openStore(dir);
        try {
            const source = store.addSource({ type: 'local', name: 'S' });
            const { item } = store.upsertItem({ sourceId: source.id, kind: 'movie', title: 'M', filePath: 'm' });
            assert.equal(store.getWatchState(item.id), null);

            store.markPlaybackStart(item.id);
            store.recordProgress(item.id, 30, 100);
            let state = store.getWatchState(item.id);
            assert.equal(state.watched, false);
            assert.equal(state.positionTs, 30);
            assert.equal(state.durationTs, 100);
            assert.equal(state.playCount, 1);
            assert.ok(state.lastPlayedAt > 0);

            store.recordProgress(item.id, 96, 100);
            state = store.getWatchState(item.id);
            assert.equal(state.watched, true);

            store.setWatched(item.id, false);
            state = store.getWatchState(item.id);
            assert.equal(state.watched, false);
            assert.equal(state.positionTs, 0);
        } finally {
            store.close();
        }
    });

    test(`[${label}] continue watching and history lists`, () => {
        const dir = tmpDir();
        const store = openStore(dir);
        try {
            const source = store.addSource({ type: 'local', name: 'S' });
            const items = ['a', 'b', 'c', 'd'].map((p) =>
                store.upsertItem({ sourceId: source.id, kind: 'movie', title: p.toUpperCase(), filePath: p }).item
            );
            store.recordProgress(items[0].id, 50, 100);
            store.recordProgress(items[1].id, 99, 100);
            store.setWatched(items[2].id, true);
            store.recordProgress(items[3].id, 0, 0);

            const continuing = store.listContinueWatching();
            assert.equal(continuing.length, 1);
            assert.equal(continuing[0].item.id, items[0].id);
            assert.equal(continuing[0].state.positionTs, 50);

            store.recordProgress(items[3].id, 40, 100);
            const history = store.listHistory(2);
            assert.equal(history.length, 2);
            assert.ok(history[0].state.lastPlayedAt >= history[1].state.lastPlayedAt);
        } finally {
            store.close();
        }
    });

    test(`[${label}] skip info set/get/remove`, () => {
        const dir = tmpDir();
        const store = openStore(dir);
        try {
            assert.equal(store.getSkipInfo('show-1'), null);
            store.setSkipInfo('show-1', 30, 90);
            assert.deepEqual(store.getSkipInfo('show-1'), { key: 'show-1', skipStart: 30, skipEnd: 90 });
            store.setSkipInfo('show-1', 25, 95);
            assert.deepEqual(store.getSkipInfo('show-1'), { key: 'show-1', skipStart: 25, skipEnd: 95 });
            store.removeSkipInfo('show-1');
            assert.equal(store.getSkipInfo('show-1'), null);
        } finally {
            store.close();
        }
    });

    test(`[${label}] persists data across close and reopen`, () => {
        const dir = tmpDir();
        const first = openStore(dir);
        const source = first.addSource({ type: 'local', name: 'Persist', config: { rootPath: 'X:/' } });
        const { item } = first.upsertItem({ sourceId: source.id, kind: 'movie', title: 'Deep', filePath: 'X:/deep.mkv' });
        first.recordProgress(item.id, 42, 100);
        first.setSkipInfo('k', 10, 20);
        first.close();

        const second = openStore(dir);
        try {
            const loaded = second.getItem(item.id);
            assert.equal(loaded.title, 'Deep');
            assert.equal(second.getSource(source.id).name, 'Persist');
            assert.equal(second.getWatchState(item.id).positionTs, 42);
            assert.equal(second.getSkipInfo('k').skipStart, 10);
        } finally {
            second.close();
        }
    });
}

test('store factory picks an available implementation', () => {
    const dir = tmpDir();
    const store = createLibraryStore(dir);
    try {
        assert.equal(typeof store.upsertItem, 'function');
        assert.equal(typeof store.listItems, 'function');
    } finally {
        store.close();
    }
});

runStoreSuite('json', (dir) => createJsonLibraryStore(path.join(dir, 'library.json')));

let sqliteAvailable = false;
try {
    require('node:sqlite');
    sqliteAvailable = true;
} catch {
    sqliteAvailable = false;
}
if (sqliteAvailable) {
    runStoreSuite('auto-sqlite', (dir) => createLibraryStore(dir));
} else {
    test('node:sqlite unavailable; sqlite suite skipped', () => {
        assert.equal(sqliteAvailable, false);
    });
}


/* ---------- Batch N：事务语义 ---------- */

if (sqliteAvailable) {
    test('sqlite runInTransaction rolls back failed batch writes', () => {
        const dir = tmpDir();
        const store = createLibraryStore(dir);
        try {
            const source = store.addSource({ type: 'local', name: 'Rollback Disk' });
            assert.throws(
                () =>
                    store.runInTransaction(() => {
                        store.upsertItem({
                            sourceId: source.id,
                            kind: 'movie',
                            showId: null,
                            title: 'Rollback Movie',
                            originalTitle: null,
                            year: null,
                            season: null,
                            episode: null,
                            episodeTitle: null,
                            filePath: 'D:/rollback/a.mkv',
                            fileSize: 1,
                            mtime: 1,
                            resolution: null,
                        });
                        throw new Error('boom inside transaction');
                    }),
                /boom inside transaction/
            );
            assert.equal(store.countItems(source.id), 0, '事务内写入应被回滚');
        } finally {
            store.close();
        }
    });
}

test('json runInTransaction defers flush until after the transaction', async () => {
    const dir = tmpDir();
    const file = path.join(dir, 'library.json');
    const store = createJsonLibraryStore(file);
    try {
        store.runInTransaction(() => {
            const source = store.addSource({ type: 'local', name: 'Defer Disk' });
            store.upsertItem({
                sourceId: source.id,
                kind: 'movie',
                showId: null,
                title: 'Defer Movie',
                originalTitle: null,
                year: null,
                season: null,
                episode: null,
                episodeTitle: null,
                filePath: 'D:/defer/a.mkv',
                fileSize: 1,
                mtime: 1,
                resolution: null,
            });
        });
        // 事务刚结束：统一只排队一次防抖刷盘，文件尚未落盘
        assert.equal(fs.existsSync(file), false);
        await new Promise((resolve) => setTimeout(resolve, 420));
        assert.equal(fs.existsSync(file), true);
        const db = JSON.parse(fs.readFileSync(file, 'utf-8'));
        assert.equal(db.sources.length, 1);
    } finally {
        store.close();
    }
});
