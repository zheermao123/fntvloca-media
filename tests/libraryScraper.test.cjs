const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { createJsonLibraryStore } = require('../dest/modules/library/store');
const { pickBestResult } = require('../dest/modules/library/tmdb');
const { cleanSearchQuery } = require('../dest/modules/library/chineseTitle');
const { LibraryScraper } = require('../dest/modules/library/scraper');
const { makeTmpDir } = require('./helpers/tmpRoot.cjs');

function tmpDir() {
    return makeTmpDir('fntv-scrape-');
}

const SEARCH_MOVIE = JSON.stringify({
    results: [
        { id: 27205, title: 'Inception', release_date: '2010-07-16', poster_path: '/poster.jpg', overview: 'dream', vote_average: 8.4 },
        { id: 999, title: 'Inception Fake', release_date: '2014-01-01', poster_path: null, overview: '', vote_average: 5 },
    ],
});

const MOVIE_DETAIL = JSON.stringify({
    id: 27205,
    title: '盗梦空间',
    overview: 'A thief who steals dreams.',
    runtime: 148,
    vote_average: 8.8,
    poster_path: '/poster.jpg',
    backdrop_path: '/backdrop.jpg',
});

const SEARCH_TV = JSON.stringify({
    results: [
        { id: 1399, name: 'Game of Thrones', first_air_date: '2011-04-17', poster_path: '/tvposter.jpg', overview: 'winter', vote_average: 9.2 },
    ],
});

const TV_DETAIL = JSON.stringify({
    id: 1399,
    name: '权力的游戏',
    overview: 'Nine families.',
    poster_path: '/tvposter.jpg',
    backdrop_path: '/tvbackdrop.jpg',
    number_of_seasons: 1,
    seasons: [{ season_number: 1 }],
});

const SEASON_DETAIL = JSON.stringify({
    name: 'Season 1',
    poster_path: '/season1.jpg',
    episodes: [
        { episode_number: 1, name: 'Winter Is Coming', still_path: '/s1e1.jpg' },
        { episode_number: 2, name: 'The Kingsroad', still_path: null },
    ],
});

function makeTransport(overrides) {
    const calls = [];
    const routes = {
        '/search/movie': SEARCH_MOVIE,
        '/search/tv': SEARCH_TV,
        '/movie/27205': MOVIE_DETAIL,
        '/tv/1399/season/1': SEASON_DETAIL,
    };
    const transport = {
        calls,
        getJson: async (url) => {
            calls.push({ url, binary: false });
            for (const [needle, json] of Object.entries(routes)) {
                if (url.includes(needle)) {
                    if (overrides && overrides.throwFor && url.includes(overrides.throwFor)) {
                        throw new Error('transport failure');
                    }
                    return JSON.parse(json);
                }
            }
            if (url.includes('/tv/1399') && !url.includes('/season/')) {
                if (overrides && overrides.throwFor === '/tv/1399') {
                    throw new Error('transport failure');
                }
                return JSON.parse(TV_DETAIL);
            }
            if (overrides && overrides.throwFor && url.includes(overrides.throwFor)) {
                throw new Error('transport failure');
            }
            return { results: [] };
        },
        getBinary: async (url) => {
            calls.push({ url, binary: true });
            if (overrides && overrides.binaryFail) {
                throw new Error('image download failed');
            }
            return Buffer.from('fake-image-bytes');
        },
    };
    return transport;
}

function makeScraper(store, cacheDir, transport, extras) {
    return new LibraryScraper({
        store,
        cacheDir,
        transport,
        config: { apiKey: 'test-key' },
        delayMs: 0,
        ...extras,
    });
}

test('pickBestResult prefers exact title then year proximity', () => {
    const results = [
        { id: 999, title: 'Inception Fake', date: '2014-01-01', voteAverage: 5 },
        { id: 27205, title: 'Inception', date: '2010-07-16', voteAverage: 8.8 },
        { id: 123, title: 'The Inception', date: '2011-01-01', voteAverage: 6 },
    ];
    const best = pickBestResult(results, 'Inception', 2010);
    assert.equal(best.id, 27205);

    const noYear = pickBestResult(results, 'Inception', null);
    assert.equal(noYear.id, 27205);
});

test('pickBestResult breaks same-year ties by vote average', () => {
    const results = [
        { id: 1425459, title: 'Iron Man 3 Unmasked', date: '2013-09-24', voteAverage: 5.5 },
        { id: 68721, title: '钢铁侠3', date: '2013-04-18', voteAverage: 6.9 },
    ];
    const best = pickBestResult(results, 'Iron Man3', 2013);
    assert.equal(best.id, 68721);
});

test('scrapeLibrary fills movie metadata and caches poster locally', async () => {
    const store = createJsonLibraryStore(path.join(tmpDir(), 'db.json'));
    try {
        const source = store.addSource({ type: 'local', name: 'S' });
        const { item } = store.upsertItem({ sourceId: source.id, kind: 'movie', title: 'Inception', year: 2010, filePath: 'p1' });
        const cacheDir = tmpDir();
        const transport = makeTransport();
        const scraper = makeScraper(store, cacheDir, transport);

        const summary = await scraper.scrapeLibrary();
        assert.equal(summary.scraped, 1);
        assert.equal(summary.failed, 0);

        const updated = store.getItem(item.id);
        assert.equal(updated.tmdbId, '27205');
        assert.equal(updated.metadataSource, 'tmdb');
        assert.equal(updated.overview, 'A thief who steals dreams.');
        assert.equal(updated.title, '盗梦空间');
        assert.equal(updated.runtime, 148);
        assert.equal(updated.rating, 8.8);
        assert.ok(updated.posterPath !== null);
        assert.ok(fs.existsSync(updated.posterPath));
        assert.ok(updated.backdropPath !== null);

        const imageCalls = transport.calls.filter((c) => c.binary).length;
        assert.equal(imageCalls, 2);
    } finally {
        store.close();
    }
});

test('scrapeLibrary skips already-scraped items on second run', async () => {
    const store = createJsonLibraryStore(path.join(tmpDir(), 'db.json'));
    try {
        const source = store.addSource({ type: 'local', name: 'S' });
        store.upsertItem({ sourceId: source.id, kind: 'movie', title: 'Inception', year: 2010, filePath: 'p1' });
        const transport = makeTransport();
        const scraper = makeScraper(store, tmpDir(), transport);

        await scraper.scrapeLibrary();
        const totalAfterFirst = transport.calls.length;
        const second = await scraper.scrapeLibrary();
        assert.equal(second.scraped, 0);
        assert.equal(transport.calls.length, totalAfterFirst);
    } finally {
        store.close();
    }
});

test('scrapeLibrary reuses cached posters across scrapes', async () => {
    const store = createJsonLibraryStore(path.join(tmpDir(), 'db.json'));
    try {
        const source = store.addSource({ type: 'local', name: 'S' });
        const a = store.upsertItem({ sourceId: source.id, kind: 'movie', title: 'Inception', year: 2010, filePath: 'p1' }).item;
        const cacheDir = tmpDir();
        const transport = makeTransport();
        const scraper = makeScraper(store, cacheDir, transport);

        await scraper.scrapeLibrary();
        await scraper.scrapeItem(a.id);
        const binaryCalls = transport.calls.filter((c) => c.binary).length;
        assert.equal(binaryCalls, 2);
    } finally {
        store.close();
    }
});

test('scrapeLibrary scrapes shows and maps episode names and stills', async () => {
    const store = createJsonLibraryStore(path.join(tmpDir(), 'db.json'));
    try {
        const source = store.addSource({ type: 'local', name: 'S' });
        const { show } = store.upsertShow({ sourceId: source.id, groupKey: 'got@2011', title: 'Game of Thrones', year: 2011 });
        store.upsertItem({ sourceId: source.id, kind: 'episode', showId: show.id, title: 'Game of Thrones', season: 1, episode: 1, filePath: 'e1' });
        store.upsertItem({ sourceId: source.id, kind: 'episode', showId: show.id, title: 'Game of Thrones', season: 1, episode: 2, filePath: 'e2' });

        const cacheDir = tmpDir();
        const scraper = makeScraper(store, cacheDir, makeTransport());
        const summary = await scraper.scrapeLibrary();

        assert.equal(summary.scraped, 1);

        const updatedShow = store.getShow(show.id);
        assert.equal(updatedShow.tmdbId, '1399');
        assert.equal(updatedShow.title, '权力的游戏');
        assert.equal(updatedShow.overview, 'Nine families.');
        assert.ok(updatedShow.posterPath !== null);

        const episodes = store.listItems({ showId: show.id, sort: 'title' });
        const ep1 = episodes.find((e) => e.episode === 1);
        const ep2 = episodes.find((e) => e.episode === 2);
        assert.equal(ep1.episodeTitle, 'Winter Is Coming');
        assert.ok(ep1.posterPath !== null && fs.existsSync(ep1.posterPath));
        assert.equal(ep1.metadataSource, 'tmdb');
        assert.equal(ep2.episodeTitle, 'The Kingsroad');
        assert.equal(ep2.posterPath, null);
        const seasons = store.listSeasons(show.id);
        assert.ok(seasons.length >= 1);
        assert.ok(fs.existsSync(seasons[0].posterPath));
    } finally {
        store.close();
    }
});

test('scrapeLibrary isolates per-item failures and continues', async () => {
    const store = createJsonLibraryStore(path.join(tmpDir(), 'db.json'));
    try {
        const source = store.addSource({ type: 'local', name: 'S' });
        store.upsertItem({ sourceId: source.id, kind: 'movie', title: 'AAA', year: 2001, filePath: 'p1' });
        store.upsertItem({ sourceId: source.id, kind: 'movie', title: 'Inception', year: 2010, filePath: 'p2' });

        const transport = makeTransport({ throwFor: 'query=AAA' });
        const scraper = makeScraper(store, tmpDir(), transport);

        const progress = [];
        const summary = await scraper.scrapeLibrary({
            onProgress: (p) => progress.push(p),
        });

        assert.equal(summary.scraped, 1);
        assert.equal(summary.failed, 1);
        assert.equal(progress.length, 2);
        assert.equal(progress[1].done, 2);
    } finally {
        store.close();
    }
});

test('scrapeLibrary counts items without search results as skipped', async () => {
    const store = createJsonLibraryStore(path.join(tmpDir(), 'db.json'));
    try {
        const source = store.addSource({ type: 'local', name: 'S' });
        store.upsertItem({ sourceId: source.id, kind: 'movie', title: 'Unknown Movie XYZ', year: 2020, filePath: 'p1' });

        const scraper = makeScraper(store, tmpDir(), makeTransport());
        const summary = await scraper.scrapeLibrary();
        assert.equal(summary.skipped, 1);
        assert.equal(summary.scraped, 0);
        const item = store.listItems({})[0];
        assert.equal(item.metadataSource, 'filename');
    } finally {
        store.close();
    }
});

test('scrapeLibrary rejects without api key before any network call', async () => {
    const store = createJsonLibraryStore(path.join(tmpDir(), 'db.json'));
    try {
        const source = store.addSource({ type: 'local', name: 'S' });
        store.upsertItem({ sourceId: source.id, kind: 'movie', title: 'X', filePath: 'p' });
        const transport = makeTransport();
        const scraper = new LibraryScraper({
            store,
            cacheDir: tmpDir(),
            transport,
            config: { apiKey: '  ' },
            delayMs: 0,
        });
        await assert.rejects(() => scraper.scrapeLibrary(), /API key/);
        assert.equal(transport.calls.length, 0);
    } finally {
        store.close();
    }
});

test('applyMovieMatch forces a specific tmdb id', async () => {
    const store = createJsonLibraryStore(path.join(tmpDir(), 'db.json'));
    try {
        const source = store.addSource({ type: 'local', name: 'S' });
        const { item } = store.upsertItem({ sourceId: source.id, kind: 'movie', title: 'Wrong Title', filePath: 'p' });
        const scraper = makeScraper(store, tmpDir(), makeTransport());

        await scraper.applyMovieMatch(item.id, 27205);
        const updated = store.getItem(item.id);
        assert.equal(updated.tmdbId, '27205');
        assert.equal(updated.metadataSource, 'tmdb');
        assert.equal(updated.title, '盗梦空间');
    } finally {
        store.close();
    }
});

test('applyShowMatch binds a show and refreshes episodes', async () => {
    const store = createJsonLibraryStore(path.join(tmpDir(), 'db.json'));
    try {
        const source = store.addSource({ type: 'local', name: 'S' });
        const { show } = store.upsertShow({ sourceId: source.id, groupKey: 'g', title: 'GoT', year: 2011 });
        store.upsertItem({ sourceId: source.id, kind: 'episode', showId: show.id, title: 'GoT', season: 1, episode: 1, filePath: 'e1' });

        const scraper = makeScraper(store, tmpDir(), makeTransport());
        await scraper.applyShowMatch(show.id, 1399);

        const updatedShow = store.getShow(show.id);
        assert.equal(updatedShow.tmdbId, '1399');
        const ep = store.listItems({ showId: show.id })[0];
        assert.equal(ep.episodeTitle, 'Winter Is Coming');
    } finally {
        store.close();
    }
});

test('searchMovie and searchTv are exposed for manual matching', async () => {
    const store = createJsonLibraryStore(path.join(tmpDir(), 'db.json'));
    try {
        const scraper = makeScraper(store, tmpDir(), makeTransport());
        const movies = await scraper.searchMovie('Inception', 2010);
        assert.equal(movies.length, 2);
        assert.equal(movies[0].id, 27205);
        assert.equal(movies[0].title, 'Inception');

        const shows = await scraper.searchTv('Game of Thrones');
        assert.equal(shows[0].id, 1399);
    } finally {
        store.close();
    }
});

test('scrapeLibrary reports first failure reason in summary', async () => {
    const store = createJsonLibraryStore(path.join(tmpDir(), 'library.json'));
    try {
        const source = store.addSource({ type: 'local', name: 'S' });
        store.upsertItem({ sourceId: source.id, kind: 'movie', title: 'Inception', year: 2010, filePath: 'p1' });
        store.upsertItem({ sourceId: source.id, kind: 'movie', title: 'Interstellar', year: 2014, filePath: 'p2' });
        const scraper = makeScraper(store, tmpDir(), makeTransport({ throwFor: '/search/movie' }));

        const summary = await scraper.scrapeLibrary();
        assert.equal(summary.failed, 2);
        assert.equal(summary.firstError, 'transport failure');
    } finally {
        store.close();
    }
});

test('scraper resolves Chinese title via zh-TW/zh-HK fallback', async () => {
    const store = createJsonLibraryStore(path.join(tmpDir(), 'library.json'));
    try {
        const source = store.addSource({ type: 'local', name: 'S' });
        const { item } = store.upsertItem({
            sourceId: source.id,
            kind: 'movie',
            title: 'Inception',
            year: 2010,
            filePath: 'p1',
            originalTitle: '[盗梦空间][DIY 简繁中字].mkv',
        });
        const calls = [];
        const transport = {
            getJson: async (url) => {
                calls.push(url);
                if (url.includes('/search/movie')) {
                    return {
                        results: [
                            { id: 27205, title: 'Inception', release_date: '2010-07-16', vote_average: 8.8, overview: '' },
                        ],
                    };
                }
                if (url.includes('/movie/27205')) {
                    if (url.includes('language=zh-TW')) {
                        return { id: 27205, title: '全面啟動', overview: '夢境', runtime: 148, vote_average: 8.8, poster_path: null, backdrop_path: null };
                    }
                    return { id: 27205, title: 'Inception', overview: 'dream', runtime: 148, vote_average: 8.8, poster_path: null, backdrop_path: null };
                }
                return { results: [] };
            },
            getBinary: async () => Buffer.from('x'),
        };
        const scraper = makeScraper(store, tmpDir(), transport);

        const summary = await scraper.scrapeLibrary();
        assert.equal(summary.scraped, 1);
        const updated = store.getItem(item.id);
        assert.equal(updated.title, '全面啟動');
        assert.equal(updated.overview, '夢境');
    } finally {
        store.close();
    }
});

test('refresh falls back to absolute episode numbers in another season', async () => {
    const store = createJsonLibraryStore(path.join(tmpDir(), 'db.json'));
    try {
        const source = store.addSource({ type: 'local', name: 'Test' });
        const { show } = store.upsertShow({
            sourceId: source.id,
            groupKey: 'absolute@2025',
            title: 'Kaiju No. 8',
            year: 2024,
        });
        store.updateShowMetadata(show.id, { tmdbId: '207468' });
        const item = store.upsertItem({
            sourceId: source.id,
            kind: 'episode',
            showId: show.id,
            title: 'Kaiju No. 8',
            season: 2,
            episode: 13,
            filePath: 'e13',
        }).item;
        const tvDetail = JSON.stringify({
            id: 207468,
            name: '怪兽8号',
            overview: '',
            poster_path: null,
            backdrop_path: null,
            number_of_seasons: 2,
            seasons: [{ season_number: 1 }, { season_number: 2 }],
        });
        const seasonOne = JSON.stringify({
            name: 'Season 1',
            poster_path: null,
            episodes: [{ episode_number: 13, name: 'Kaiju Weapon', still_path: null }],
        });
        const calls = [];
        const scraper = makeScraper(store, tmpDir(), {
            calls,
            getJson: async (url) => {
                calls.push({ url, binary: false });
                if (url.includes('/tv/207468/season/2')) {
                    return { name: 'Season 2', poster_path: null, episodes: [] };
                }
                if (url.includes('/tv/207468/season/1')) {
                    return JSON.parse(seasonOne);
                }
                if (url.includes('/tv/207468')) {
                    return JSON.parse(tvDetail);
                }
                return { results: [] };
            },
            getBinary: async () => Buffer.from('fake-image-bytes'),
        });
        const summary = await scraper.scrapeLibrary();
        assert.equal(summary.scraped, 1);
        const refreshed = store.getItem(item.id);
        assert.equal(refreshed.metadataSource, 'tmdb');
        assert.equal(refreshed.episodeTitle, 'Kaiju Weapon');
    } finally {
        store.close();
    }
});

test('cleanSearchQuery removes release noise and completion tags', () => {
    assert.equal(cleanSearchQuery('半泽直树 1080P'), '半泽直树');
    assert.equal(cleanSearchQuery('半泽直树2 1080P'), '半泽直树2');
    assert.equal(cleanSearchQuery('F 非自然死亡 4K 【已完结】'), '非自然死亡');
    assert.equal(cleanSearchQuery('Game of Thrones'), 'Game of Thrones');
});

test('show scrape falls back to no year and seasonless title', async () => {
    const store = createJsonLibraryStore(path.join(tmpDir(), 'db.json'));
    try {
        const source = store.addSource({ type: 'local', name: 'Test' });
        const { show } = store.upsertShow({
            sourceId: source.id,
            groupKey: 'got-season2@2020',
            title: 'Game of Thrones 2 1080P',
            year: 2020,
        });
        store.upsertItem({
            sourceId: source.id,
            kind: 'episode',
            showId: show.id,
            title: 'Game of Thrones 2 1080P',
            season: 2,
            episode: 1,
            filePath: 'e1',
        });
        const calls = [];
        const scraper = makeScraper(store, tmpDir(), {
            calls,
            getJson: async (url) => {
                calls.push({ url, binary: false });
                if (url.includes('/search/tv')) {
                    const query = new URL(url).searchParams.get('query');
                    if (query === 'Game of Thrones') {
                        return JSON.parse(SEARCH_TV);
                    }
                    return { results: [] };
                }
                if (url.includes('/tv/1399/season/1')) {
                    return JSON.parse(SEASON_DETAIL);
                }
                if (url.includes('/tv/1399')) {
                    return JSON.parse(TV_DETAIL);
                }
                return { results: [] };
            },
            getBinary: async () => Buffer.from('fake-image-bytes'),
        });
        const summary = await scraper.scrapeLibrary();
        assert.equal(summary.scraped, 1);
        const searchCalls = calls.filter((call) => call.url.includes('/search/tv'));
        assert.ok(searchCalls.some((call) => new URL(call.url).searchParams.get('query') === 'Game of Thrones'));
    } finally {
        store.close();
    }
});

test('show scrape cleans release noise from the search query', async () => {
    const store = createJsonLibraryStore(path.join(tmpDir(), 'db.json'));
    try {
        const source = store.addSource({ type: 'local', name: 'Test' });
        const { show } = store.upsertShow({
            sourceId: source.id,
            groupKey: 'got-noise@2011',
            title: 'Game of Thrones 1080P',
            year: 2011,
        });
        store.upsertItem({
            sourceId: source.id,
            kind: 'episode',
            showId: show.id,
            title: 'Game of Thrones 1080P',
            season: 1,
            episode: 1,
            filePath: 'e1',
        });
        const transport = makeTransport();
        const scraper = makeScraper(store, tmpDir(), transport);
        const summary = await scraper.scrapeLibrary();
        assert.equal(summary.scraped, 1);
        const searchCall = transport.calls.find((call) => call.url.includes('/search/tv'));
        assert.ok(searchCall);
        assert.equal(new URL(searchCall.url).searchParams.get('query'), 'Game of Thrones');
    } finally {
        store.close();
    }
});

test('known show with new filename episodes is refreshed by tmdb id', async () => {
    const store = createJsonLibraryStore(path.join(tmpDir(), 'db.json'));
    try {
        const source = store.addSource({ type: 'local', name: 'Test' });
        const { show } = store.upsertShow({
            sourceId: source.id,
            groupKey: 'got-refresh@2011',
            title: 'Game of Thrones',
            year: 2011,
        });
        store.updateShowMetadata(show.id, { tmdbId: '1399' });
        const oldEpisode = store.upsertItem({
            sourceId: source.id,
            kind: 'episode',
            showId: show.id,
            title: 'Game of Thrones',
            season: 1,
            episode: 1,
            filePath: 'e1',
        }).item;
        store.updateItemMetadata(oldEpisode.id, { metadataSource: 'tmdb', episodeTitle: 'Winter Is Coming' });
        const newEpisode = store.upsertItem({
            sourceId: source.id,
            kind: 'episode',
            showId: show.id,
            title: 'Game of Thrones',
            season: 1,
            episode: 2,
            filePath: 'e2',
        }).item;

        const transport = makeTransport();
        const scraper = makeScraper(store, tmpDir(), transport);
        const first = await scraper.scrapeLibrary();
        assert.equal(first.scraped, 1);
        assert.ok(transport.calls.some((call) => call.url.includes('/tv/1399')));
        assert.ok(!transport.calls.some((call) => call.url.includes('/search/tv')));
        const refreshed = store.getItem(newEpisode.id);
        assert.equal(refreshed.metadataSource, 'tmdb');
        assert.equal(refreshed.episodeTitle, 'The Kingsroad');

        const second = await scraper.scrapeLibrary();
        assert.equal(second.scraped, 0);
    } finally {
        store.close();
    }
});

test('scraper uses Chinese name from release filename when TMDB has none', async () => {
    const store = createJsonLibraryStore(path.join(tmpDir(), 'library.json'));
    try {
        const source = store.addSource({ type: 'local', name: 'S' });
        const { item } = store.upsertItem({
            sourceId: source.id,
            kind: 'movie',
            title: "A Fan's Guide to Spider-Man Homecoming",
            year: 2017,
            filePath: 'p1',
            originalTitle: '[蜘蛛侠：英雄归来][DIY 双版本国语THD].mkv',
        });
        const transport = {
            getJson: async (url) => {
                if (url.includes('/search/movie')) {
                    return {
                        results: [
                            { id: 626329, title: "A Fan's Guide to Spider-Man Homecoming", release_date: '2017-06-27', vote_average: 5, overview: '' },
                        ],
                    };
                }
                if (url.includes('/movie/626329')) {
                    return { id: 626329, title: "A Fan's Guide to Spider-Man Homecoming", overview: 'bonus', runtime: 20, vote_average: 5, poster_path: null, backdrop_path: null };
                }
                return { results: [] };
            },
            getBinary: async () => Buffer.from('x'),
        };
        const scraper = makeScraper(store, tmpDir(), transport);

        const summary = await scraper.scrapeLibrary();
        assert.equal(summary.scraped, 1);
        const updated = store.getItem(item.id);
        assert.equal(updated.title, '蜘蛛侠：英雄归来');
    } finally {
        store.close();
    }
});

test('scrapeLibrary force re-scrapes already-scraped entries', async () => {
    const store = createJsonLibraryStore(path.join(tmpDir(), 'library.json'));
    try {
        const source = store.addSource({ type: 'local', name: 'S' });
        store.upsertItem({ sourceId: source.id, kind: 'movie', title: 'Inception', year: 2010, filePath: 'p1' });
        let detailCalls = 0;
        const transport = {
            getJson: async (url) => {
                if (url.includes('/search/movie')) {
                    return {
                        results: [
                            { id: 27205, title: 'Inception', release_date: '2010-07-16', vote_average: 8.8, overview: '' },
                        ],
                    };
                }
                if (url.includes('/movie/27205')) {
                    detailCalls += 1;
                    return { id: 27205, title: '盗梦空间', overview: 'x', runtime: 148, vote_average: 8.8, poster_path: null, backdrop_path: null };
                }
                return { results: [] };
            },
            getBinary: async () => Buffer.from('x'),
        };
        const scraper = makeScraper(store, tmpDir(), transport);

        const first = await scraper.scrapeLibrary();
        assert.equal(first.scraped, 1);
        const callsAfterFirst = detailCalls;

        const again = await scraper.scrapeLibrary();
        assert.equal(again.scraped, 0, '默认跳过已刮条目');
        assert.equal(detailCalls, callsAfterFirst);

        const forced = await scraper.scrapeLibrary({ force: true });
        assert.equal(forced.scraped, 1, '强制模式重新刮削');
        assert.ok(detailCalls > callsAfterFirst);
    } finally {
        store.close();
    }
});

test('scraper prefers zh-SG (simplified) over zh-TW when primary lacks Chinese', async () => {
    const store = createJsonLibraryStore(path.join(tmpDir(), 'library.json'));
    try {
        const source = store.addSource({ type: 'local', name: 'S' });
        const { item } = store.upsertItem({
            sourceId: source.id,
            kind: 'movie',
            title: 'Spider-Man: No Way Home',
            year: 2021,
            filePath: 'p1',
        });
        const transport = {
            getJson: async (url) => {
                if (url.includes('/search/movie')) {
                    return {
                        results: [
                            { id: 634649, title: 'Spider-Man: No Way Home', release_date: '2021-12-15', vote_average: 8, overview: '' },
                        ],
                    };
                }
                if (url.includes('/movie/634649')) {
                    if (url.includes('language=zh-SG')) {
                        return { id: 634649, title: '蜘蛛侠：英雄无归', overview: '简体简介', runtime: 148, vote_average: 8, poster_path: null, backdrop_path: null };
                    }
                    if (url.includes('language=zh-TW')) {
                        return { id: 634649, title: '蜘蛛人：無家日', overview: '繁體簡介', runtime: 148, vote_average: 8, poster_path: null, backdrop_path: null };
                    }
                    return { id: 634649, title: 'Spider-Man: No Way Home', overview: 'en', runtime: 148, vote_average: 8, poster_path: null, backdrop_path: null };
                }
                return { results: [] };
            },
            getBinary: async () => Buffer.from('x'),
        };
        const scraper = makeScraper(store, tmpDir(), transport);

        const summary = await scraper.scrapeLibrary();
        assert.equal(summary.scraped, 1);
        const updated = store.getItem(item.id);
        assert.equal(updated.title, '蜘蛛侠：英雄无归');
        assert.equal(updated.overview, '简体简介');
    } finally {
        store.close();
    }
});


/* ---------- Batch N：去重延迟 / 图片并发池 / 取消支持 ---------- */

test('scrapeLibrary throttles once per item instead of twice', async () => {
    const store = createJsonLibraryStore(path.join(tmpDir(), 'db.json'));
    try {
        const source = store.addSource({ type: 'local', name: 'S' });
        store.upsertItem({ sourceId: source.id, kind: 'movie', title: 'Inception', year: 2010, filePath: 'p1' });
        const { show } = store.upsertShow({ sourceId: source.id, groupKey: 'got@2011', title: 'Game of Thrones', year: 2011 });
        store.upsertItem({ sourceId: source.id, kind: 'episode', showId: show.id, title: 'Game of Thrones', season: 1, episode: 1, filePath: 'e1' });

        let delayCalls = 0;
        const transport = makeTransport();
        // 季/集名已有中文（与真实刮削结果一致），排除中文回退路径的额外节流
        const seasonRoute = JSON.stringify({
            name: '第 1 季',
            poster_path: '/season1.jpg',
            episodes: [
                { episode_number: 1, name: '临冬城', still_path: null },
                { episode_number: 2, name: '国王大道', still_path: null },
            ],
        });
        const originalGetJson = transport.getJson;
        transport.getJson = async (url) => {
            if (url.includes('/tv/1399/season/1')) {
                transport.calls.push({ url, binary: false });
                return JSON.parse(seasonRoute);
            }
            return originalGetJson(url);
        };
        const scraper = makeScraper(store, tmpDir(), transport, {
            delayMs: 2,
            delayFn: async () => { delayCalls += 1; },
        });
        const summary = await scraper.scrapeLibrary();
        assert.equal(summary.scraped, 2);
        // 电影 1 次（scrapeMovie 入口）+ 剧集 1 次（scrapeShow 入口），循环内不再重复休眠
        assert.equal(delayCalls, 2);
    } finally {
        store.close();
    }
});

test('episode stills download through a bounded concurrency pool', async () => {
    const store = createJsonLibraryStore(path.join(tmpDir(), 'db.json'));
    try {
        const source = store.addSource({ type: 'local', name: 'S' });
        const { show } = store.upsertShow({ sourceId: source.id, groupKey: 'got@2011', title: 'Game of Thrones', year: 2011 });
        for (let index = 1; index <= 6; index += 1) {
            store.upsertItem({
                sourceId: source.id, kind: 'episode', showId: show.id,
                title: 'Game of Thrones', season: 1, episode: index, filePath: `e${index}`,
            });
        }
        const seasonWithManyStills = JSON.stringify({
            name: 'Season 1',
            poster_path: '/season1.jpg',
            episodes: Array.from({ length: 6 }, (_, i) => ({
                episode_number: i + 1,
                name: `Episode ${i + 1}`,
                still_path: `/still${i + 1}.jpg`,
            })),
        });
        const calls = [];
        let inFlight = 0;
        let maxInFlight = 0;
        const transport = {
            calls,
            getJson: async (url) => {
                calls.push({ url, binary: false });
                if (url.includes('/search/tv')) { return JSON.parse(SEARCH_TV); }
                if (url.includes('/tv/1399/season/1')) { return JSON.parse(seasonWithManyStills); }
                if (url.includes('/tv/1399')) { return JSON.parse(TV_DETAIL); }
                return { results: [] };
            },
            getBinary: async (url) => {
                calls.push({ url, binary: true });
                inFlight += 1;
                maxInFlight = Math.max(maxInFlight, inFlight);
                await new Promise((resolve) => setTimeout(resolve, 12));
                inFlight -= 1;
                return Buffer.from('img');
            },
        };
        const scraper = makeScraper(store, tmpDir(), transport, { imageConcurrency: 2 });
        const summary = await scraper.scrapeLibrary();
        assert.equal(summary.scraped, 1);
        assert.ok(maxInFlight > 1, `expected concurrent downloads, max=${maxInFlight}`);
        assert.ok(maxInFlight <= 2, `expected pool limit respected, max=${maxInFlight}`);
        const episodes = store.listItems({ showId: show.id, sort: 'title' });
        for (const episode of episodes) {
            assert.ok(episode.posterPath !== null, `episode ${episode.episode} still missing`);
            assert.equal(episode.episodeTitle, `Episode ${episode.episode}`);
        }
    } finally {
        store.close();
    }
});

test('scrapeLibrary stops promptly when aborted mid-run', async () => {
    const store = createJsonLibraryStore(path.join(tmpDir(), 'db.json'));
    try {
        const source = store.addSource({ type: 'local', name: 'S' });
        store.upsertItem({ sourceId: source.id, kind: 'movie', title: 'Inception', year: 2010, filePath: 'p1' });
        store.upsertItem({ sourceId: source.id, kind: 'movie', title: 'Inception Two', year: 2011, filePath: 'p2' });
        const transport = makeTransport();
        const scraper = makeScraper(store, tmpDir(), transport);
        const controller = new AbortController();
        const summary = await scraper.scrapeLibrary({
            signal: controller.signal,
            onProgress: () => controller.abort(),
        });
        assert.equal(summary.canceled, true);
        assert.equal(summary.scraped, 1, 'first item completes, second is skipped');
    } finally {
        store.close();
    }
});

test('scrapeItem with pre-aborted signal short-circuits without network calls', async () => {
    const store = createJsonLibraryStore(path.join(tmpDir(), 'db.json'));
    try {
        const source = store.addSource({ type: 'local', name: 'S' });
        const { item } = store.upsertItem({ sourceId: source.id, kind: 'movie', title: 'Inception', year: 2010, filePath: 'p1' });
        const transport = makeTransport();
        const scraper = makeScraper(store, tmpDir(), transport);
        const controller = new AbortController();
        controller.abort();
        const summary = await scraper.scrapeItem(item.id, { signal: controller.signal });
        assert.equal(summary.canceled, true);
        assert.equal(transport.calls.length, 0);
    } finally {
        store.close();
    }
});
