const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const { createJsonLibraryStore } = require('../dest/modules/library/store');
const { buildLibraryPlaylist, hasWatchedEntry } = require('../dest/modules/library/playback');
const { makeTmpDir } = require('./helpers/tmpRoot.cjs');

function tmpDir() {
    return makeTmpDir('fntv-replay-');
}

test('resume of watched entries starts from zero and flags the playlist for restart', () => {
    const dir = tmpDir();
    const store = createJsonLibraryStore(path.join(dir, 'db.json'));
    try {
        const source = store.addSource({ type: 'local', name: 'S' });
        const { item: watched } = store.upsertItem({
            sourceId: source.id, kind: 'movie', showId: null, title: 'Watched Movie',
            filePath: 'D:/v/watched.mkv', fileSize: 10, mtime: 1,
        });
        // 看完（进度≈片尾且已标记）
        store.recordProgress(watched.id, 745, 745);
        store.setWatched(watched.id, true);

        const playlist = buildLibraryPlaylist(store, watched.id);
        assert.ok(playlist);
        // 已看完：库侧不携带续播位置（位置为 0），交由 --start=0 从片头重看
        assert.equal(playlist.entries[0].ts, 0);
        assert.equal(hasWatchedEntry(store, playlist.entries), true);
    } finally {
        store.close();
    }
});

test('unwatched in-progress entries do not trigger restart and keep resume position', () => {
    const dir = tmpDir();
    const store = createJsonLibraryStore(path.join(dir, 'db.json'));
    try {
        const source = store.addSource({ type: 'local', name: 'S' });
        const { item: progress } = store.upsertItem({
            sourceId: source.id, kind: 'movie', showId: null, title: 'In Progress Movie',
            filePath: 'D:/v/progress.mkv', fileSize: 10, mtime: 2,
        });
        store.recordProgress(progress.id, 300, 900);

        const playlist = buildLibraryPlaylist(store, progress.id);
        assert.equal(playlist.entries[0].ts, 300);
        assert.equal(hasWatchedEntry(store, playlist.entries), false);
    } finally {
        store.close();
    }
});

test('mixed playlist: one watched entry forces restart for the whole playlist', () => {
    const dir = tmpDir();
    const store = createJsonLibraryStore(path.join(dir, 'db.json'));
    try {
        const source = store.addSource({ type: 'local', name: 'S' });
        const show = store.upsertShow({ sourceId: source.id, groupKey: 'show', title: 'Show' }).show;
        const { item: ep1 } = store.upsertItem({
            sourceId: source.id, kind: 'episode', showId: show.id, title: 'Show',
            season: 1, episode: 1, filePath: 'D:/v/e1.mkv', fileSize: 1, mtime: 1,
        });
        store.upsertItem({
            sourceId: source.id, kind: 'episode', showId: show.id, title: 'Show',
            season: 1, episode: 2, filePath: 'D:/v/e2.mkv', fileSize: 1, mtime: 2,
        });
        store.recordProgress(ep1.id, 100, 900);
        store.setWatched(ep1.id, true);

        const playlist = buildLibraryPlaylist(store, ep1.id);
        assert.equal(playlist.entries.length, 2);
        assert.equal(hasWatchedEntry(store, playlist.entries), true);
        assert.equal(playlist.entries[0].ts, 0, 'watched entry restarts');
        assert.equal(playlist.entries[1].ts, 0, 'unwatched entry starts at zero');
    } finally {
        store.close();
    }
});
