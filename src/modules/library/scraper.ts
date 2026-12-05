import fs from 'fs';
import path from 'path';
import * as log from '../logger';
import type { LibraryStore } from './store';
import type { ItemMetadataPatch, LibraryItem, Show } from './types';
import { TmdbClient, createDefaultTransport, pickBestResult } from './tmdb';
import type { MovieDetail, ScraperConfig, SearchResult, SeasonDetail, TmdbTransport, TvDetail } from './tmdb';
import { extractTmdbIdHint } from './episodeContext';
import { isPrivateSource } from './sourceCategory';
import { cleanSearchQuery, extractChineseTitle, hasCJK, preferChinese } from './chineseTitle';

export type ScrapeProgress = {
    done: number;
    total: number;
    title: string;
};

export type ScrapeSummary = {
    scraped: number;
    failed: number;
    skipped: number;
    /** 第一个失败原因（网络/TMDB 错误），用于界面提示 */
    firstError?: string;
    /** 收到取消信号中止时为 true，此时统计为已完成部分 */
    canceled?: boolean;
};

export type ScraperOptions = {
    store: LibraryStore;
    cacheDir: string;
    config: ScraperConfig;
    transport?: TmdbTransport;
    delayMs?: number;
    delayFn?: (ms: number) => Promise<void>;
    /** 图片下载并发池大小（默认 4，上限 8） */
    imageConcurrency?: number;
};

const ZH_FALLBACK_LANGUAGES = ['zh-SG', 'zh-TW', 'zh-HK'];

export class LibraryScraper {
    private readonly store: LibraryStore;
    private readonly cacheDir: string;
    private readonly client: TmdbClient;
    private readonly apiKey: string;
    private readonly delayMs: number;
    private readonly delayFn: (ms: number) => Promise<void>;
    private readonly imageConcurrency: number;

    constructor(options: ScraperOptions) {
        this.store = options.store;
        this.cacheDir = options.cacheDir;
        this.client = new TmdbClient(options.config, options.transport ?? createDefaultTransport());
        this.apiKey = options.config.apiKey ?? '';
        this.delayMs = options.delayMs ?? 250;
        this.delayFn = options.delayFn ?? ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)));
        this.imageConcurrency = Math.max(1, Math.min(8, options.imageConcurrency ?? 4));
    }

    private assertApiKey(): void {
        if (this.apiKey.trim().length === 0) {
            throw new Error('TMDB API key is not configured');
        }
    }

    private isAborted(signal?: AbortSignal): boolean {
        return signal?.aborted === true;
    }

    /**
     * 图片下载有限并发池：并发度 imageConcurrency（默认 4），
     * 取消信号触发后不再取新任务，已完成的结果照常返回。
     */
    private async runImagePool(
        tasks: Array<(signal?: AbortSignal) => Promise<void>>,
        signal?: AbortSignal
    ): Promise<void> {
        const queue = [...tasks];
        if (queue.length === 0) {
            return;
        }
        const workers = Array.from(
            { length: Math.min(this.imageConcurrency, queue.length) },
            async () => {
                while (queue.length > 0) {
                    if (this.isAborted(signal)) {
                        return;
                    }
                    const task = queue.shift();
                    if (!task) {
                        break;
                    }
                    await task(signal);
                }
            }
        );
        await Promise.all(workers);
    }

    searchMovie(query: string, year?: number): Promise<SearchResult[]> {
        return this.client.searchMovie(query, year);
    }

    searchTv(query: string, year?: number): Promise<SearchResult[]> {
        return this.client.searchTv(query, year);
    }

    async scrapeLibrary(options?: {
        onProgress?: (progress: ScrapeProgress) => void;
        force?: boolean;
        signal?: AbortSignal;
    }): Promise<ScrapeSummary> {
        this.assertApiKey();
        const summary: ScrapeSummary = { scraped: 0, failed: 0, skipped: 0 };
        const force = options?.force === true;
        const signal = options?.signal;
        // 隐私源内容不参与在线刮削
        const privateSourceIds = new Set(this.store.listSources().filter((s) => isPrivateSource(s)).map((s) => s.id));
        const movies = this.store
            .listItems({ kind: 'movie' })
            .filter((i) => (force || i.metadataSource !== 'tmdb') && !privateSourceIds.has(i.sourceId));
        const shows = this.store
            .listShows()
            .filter((s) => {
                if (privateSourceIds.has(s.sourceId)) {
                    return false;
                }
                if (force || s.tmdbId === null) {
                    return true;
                }
                // 已刮削的剧如果有新增/未匹配的 filename 剧集，也要按已知 TMDB ID 补刮。
                return this.store
                    .listItems({ showId: s.id })
                    .some((item) => item.metadataSource === 'filename');
            });
        const total = movies.length + shows.length;
        let done = 0;

        for (const movie of movies) {
            // 条目处理前检查取消信号：中止后立即返回已完成统计
            if (this.isAborted(signal)) {
                summary.canceled = true;
                break;
            }
            try {
                const ok = await this.scrapeMovie(movie, signal);
                if (ok) {
                    summary.scraped += 1;
                } else {
                    summary.skipped += 1;
                }
            } catch (error) {
                summary.failed += 1;
                summary.firstError ??= error instanceof Error ? error.message : String(error);
                log.w('[scraper] movie scrape failed:', movie.title, error);
            }
            done += 1;
            options?.onProgress?.({ done, total, title: movie.title });
        }

        for (const show of shows) {
            if (this.isAborted(signal)) {
                summary.canceled = true;
                break;
            }
            try {
                const ok = await this.scrapeShow(show, signal);
                if (ok) {
                    summary.scraped += 1;
                } else {
                    summary.skipped += 1;
                }
            } catch (error) {
                summary.failed += 1;
                summary.firstError ??= error instanceof Error ? error.message : String(error);
                log.w('[scraper] show scrape failed:', show.title, error);
            }
            done += 1;
            options?.onProgress?.({ done, total, title: show.title });
        }

        if (!summary.canceled && this.isAborted(signal)) {
            summary.canceled = true;
        }
        log.i(
            `[scraper] library scrape done scraped=${summary.scraped} skipped=${summary.skipped} failed=${summary.failed}` +
                `${summary.canceled ? ' canceled=true' : ''}`
        );
        return summary;
    }

    async scrapeItem(itemId: string, options?: { signal?: AbortSignal }): Promise<ScrapeSummary> {
        this.assertApiKey();
        const signal = options?.signal;
        if (this.isAborted(signal)) {
            return { scraped: 0, failed: 0, skipped: 0, canceled: true };
        }
        const item = this.store.getItem(itemId);
        if (!item) {
            return { scraped: 0, failed: 0, skipped: 0 };
        }
        if (this.isPrivateItem(item.sourceId)) {
            return { scraped: 0, failed: 1, skipped: 0, firstError: '隐私内容不参与刮削' };
        }
        if (item.kind === 'movie') {
            try {
                const ok = await this.scrapeMovie(item, signal);
                return ok ? { scraped: 1, failed: 0, skipped: 0 } : { scraped: 0, failed: 0, skipped: 1 };
            } catch (error) {
                log.w('[scraper] manual movie scrape failed:', item.title, error);
                return {
                    scraped: 0,
                    failed: 1,
                    skipped: 0,
                    firstError: error instanceof Error ? error.message : String(error),
                };
            }
        }
        const show = item.showId ? this.store.getShow(item.showId) : null;
        if (!show) {
            return { scraped: 0, failed: 0, skipped: 0 };
        }
        try {
            const ok = await this.scrapeShow(show, signal);
            return ok ? { scraped: 1, failed: 0, skipped: 0 } : { scraped: 0, failed: 0, skipped: 1 };
        } catch (error) {
            log.w('[scraper] manual show scrape failed:', show.title, error);
            return {
                scraped: 0,
                failed: 1,
                skipped: 0,
                firstError: error instanceof Error ? error.message : String(error),
            };
        }
    }

    async applyMovieMatch(itemId: string, tmdbId: number): Promise<void> {
        this.assertApiKey();
        const item = this.store.getItem(itemId);
        if (!item) {
            throw new Error(`Item not found: ${itemId}`);
        }
        if (this.isPrivateItem(item.sourceId)) {
            throw new Error('隐私内容不参与刮削');
        }
        const detail = await this.client.getMovie(tmdbId);
        if (!detail) {
            throw new Error(`TMDB movie not found: ${tmdbId}`);
        }
        await this.writeMovieMetadata(item, detail);
    }

    async applyShowMatch(showId: string, tmdbId: number): Promise<void> {
        this.assertApiKey();
        const show = this.store.getShow(showId);
        if (!show) {
            throw new Error(`Show not found: ${showId}`);
        }
        if (this.isPrivateItem(show.sourceId)) {
            throw new Error('隐私内容不参与刮削');
        }
        const tv = await this.client.getTv(tmdbId);
        if (!tv) {
            throw new Error(`TMDB show not found: ${tmdbId}`);
        }
        await this.writeShowMetadata(show, tv);
        await this.refreshEpisodes(show.id, tv);
    }

    private isPrivateItem(sourceId: string | null | undefined): boolean {
        if (!sourceId) {
            return false;
        }
        const source = this.store.getSource(sourceId);
        return source !== null && isPrivateSource(source);
    }

    private async scrapeMovie(item: LibraryItem, signal?: AbortSignal): Promise<boolean> {
        // 统一节流点：条目级延迟只在此处等待一次（scrapeLibrary 循环不再重复休眠）
        await this.delayFn(this.delayMs);
        if (this.isAborted(signal)) {
            return false;
        }
        // 目录/文件名内嵌 TMDB ID（如 ｛tmdb-813032｝）时直接按 ID 取详情，跳过搜索
        const hint = extractTmdbIdHint(item.filePath);
        if (hint !== null) {
            const hinted = await this.client.getMovie(hint);
            if (hinted) {
                await this.writeMovieMetadata(item, hinted, signal);
                return true;
            }
        }
        // 防御：纯数字/超短标题（历史脏数据或异常命名）不做在线搜索，避免乱匹配
        const normalizedTitle = item.title.trim();
        if (normalizedTitle.length < 2 || /^\d{1,4}$/.test(normalizedTitle)) {
            log.w(`[scraper] skip low-quality title: ${item.title}`);
            return false;
        }
        const results = await this.client.searchMovie(item.title, item.year ?? undefined);
        const best = pickBestResult(results, item.title, item.year);
        if (!best) {
            return false;
        }
        const detail = await this.client.getMovie(best.id);
        if (!detail) {
            return false;
        }
        await this.writeMovieMetadata(item, detail, signal);
        return true;
    }

    private async writeMovieMetadata(
        item: LibraryItem,
        detail: MovieDetail,
        signal?: AbortSignal
    ): Promise<void> {
        const zhDetail = await this.resolveMovieZh(detail);
        let posterPath: string | null = null;
        let backdropPath: string | null = null;
        // 海报与背景图进入有限并发池
        await this.runImagePool([
            async (taskSignal) => {
                posterPath = await this.cacheImage('movie', zhDetail.id, 'poster', zhDetail.posterPath, 'w342', taskSignal);
            },
            async (taskSignal) => {
                backdropPath = await this.cacheImage('movie', zhDetail.id, 'backdrop', zhDetail.backdropPath, 'w780', taskSignal);
            },
        ], signal);
        this.store.updateItemMetadata(item.id, {
            title: preferChinese(zhDetail.title, extractChineseTitle(item.originalTitle), item.title),
            overview: zhDetail.overview ?? detail.overview,
            rating: zhDetail.voteAverage,
            runtime: zhDetail.runtime,
            tmdbId: `${zhDetail.id}`,
            posterPath,
            backdropPath,
            metadataSource: 'tmdb',
        });
    }

    /** 标题无中文时按 zh-TW / zh-HK 回退（取到中文即返回） */
    private async resolveMovieZh(detail: MovieDetail): Promise<MovieDetail> {
        if (hasCJK(detail.title)) {
            return detail;
        }
        for (const language of ZH_FALLBACK_LANGUAGES) {
            await this.delayFn(this.delayMs);
            const alt = await this.client.getMovie(detail.id, language);
            if (alt && hasCJK(alt.title)) {
                return alt;
            }
        }
        return detail;
    }

    private async resolveTvZh(tv: TvDetail): Promise<TvDetail> {
        if (hasCJK(tv.name)) {
            return tv;
        }
        for (const language of ZH_FALLBACK_LANGUAGES) {
            await this.delayFn(this.delayMs);
            const alt = await this.client.getTv(tv.id, language);
            if (alt && hasCJK(alt.name)) {
                return alt;
            }
        }
        return tv;
    }

    private async scrapeShow(show: Show, signal?: AbortSignal): Promise<boolean> {
        // 统一节流点：条目级延迟只在此处等待一次
        await this.delayFn(this.delayMs);
        if (this.isAborted(signal)) {
            return false;
        }
        // 已知 TMDB ID 的剧直接按 ID 取详情，避免已刮削的剧新增集后永远不会补刮。
        const knownId = Number(show.tmdbId);
        if (show.tmdbId && Number.isFinite(knownId) && knownId > 0) {
            const knownTv = await this.client.getTv(knownId);
            if (knownTv) {
                await this.writeShowMetadata(show, knownTv, signal);
                await this.refreshEpisodes(show.id, knownTv, signal);
                return true;
            }
            log.w(`[scraper] known tmdb id unavailable, fallback to search: ${show.title} (${knownId})`);
        }
        // 任一剧集路径内嵌 TMDB ID 时直接按 ID 取详情，跳过搜索
        const hintedId = this.store
            .listItems({ showId: show.id })
            .map((i) => extractTmdbIdHint(i.filePath))
            .find((value): value is number => value !== null);
        if (hintedId !== undefined) {
            const tv = await this.client.getTv(hintedId);
            if (tv) {
                await this.writeShowMetadata(show, tv, signal);
                await this.refreshEpisodes(show.id, tv, signal);
                return true;
            }
        }
        const query = cleanSearchQuery(show.title);
        const primaryResults = await this.client.searchTv(query, show.year ?? undefined);
        let results = primaryResults;
        if (results.length === 0 && show.year != null) {
            // 剧集目录年份常是“本季年份”，而 TMDB search/tv 的 year 过滤的是首播年份。
            results = await this.client.searchTv(query);
        }
        if (results.length === 0) {
            // “半泽直树2 1080P”可能在 TMDB 中没有独立条目，回退到去掉尾部季号的主标题。
            const baseQuery = query.replace(/\s*\d{1,2}$/, '').trim();
            if (baseQuery.length >= 2 && baseQuery !== query) {
                results = await this.client.searchTv(baseQuery);
            }
        }
        const best = pickBestResult(results, query, show.year);
        if (!best) {
            return false;
        }
        const tv = await this.client.getTv(best.id);
        if (!tv) {
            return false;
        }
        await this.writeShowMetadata(show, tv, signal);
        await this.refreshEpisodes(show.id, tv, signal);
        return true;
    }

    private async writeShowMetadata(show: Show, tv: TvDetail, signal?: AbortSignal): Promise<void> {
        const zhTv = await this.resolveTvZh(tv);
        let posterPath: string | null = null;
        let backdropPath: string | null = null;
        await this.runImagePool([
            async (taskSignal) => {
                posterPath = await this.cacheImage('tv', zhTv.id, 'poster', zhTv.posterPath, 'w342', taskSignal);
            },
            async (taskSignal) => {
                backdropPath = await this.cacheImage('tv', zhTv.id, 'backdrop', zhTv.backdropPath, 'w780', taskSignal);
            },
        ], signal);
        const year = zhTv.firstAirDate && zhTv.firstAirDate.length >= 4 ? Number(zhTv.firstAirDate.slice(0, 4)) : null;
        const folderZh = extractChineseTitle(show.title);
        const itemZh = extractChineseTitle(this.store.listItems({ showId: show.id })[0]?.originalTitle ?? null);
        this.store.updateShowMetadata(show.id, {
            title: preferChinese(zhTv.name, folderZh, itemZh, show.title),
            year: year !== null && Number.isFinite(year) ? year : show.year,
            overview: zhTv.overview ?? tv.overview,
            posterPath,
            backdropPath,
            tmdbId: `${zhTv.id}`,
        });
    }

    /** 集名缺少中文时，用 zh-TW / zh-HK 的季数据补齐中文集名（每季最多 2 次额外请求） */
    private async mergeChineseEpisodeNames(tvId: number, season: number, detail: SeasonDetail): Promise<void> {
        const missing = (): boolean => detail.episodes.some((e) => !e.name || !hasCJK(e.name));
        if (!missing()) {
            return;
        }
        for (const language of ZH_FALLBACK_LANGUAGES) {
            await this.delayFn(this.delayMs);
            const alt = await this.client.getSeason(tvId, season, language);
            if (!alt) {
                continue;
            }
            const altNames = new Map(alt.episodes.map((e) => [e.episodeNumber, e.name]));
            for (const episode of detail.episodes) {
                if (episode.name && hasCJK(episode.name)) {
                    continue;
                }
                const altName = altNames.get(episode.episodeNumber);
                if (altName && hasCJK(altName)) {
                    episode.name = altName;
                }
            }
            if (!missing()) {
                return;
            }
        }
    }

    private async refreshEpisodes(showId: string, tv: TvDetail, signal?: AbortSignal): Promise<void> {
        const episodes = this.store.listItems({ showId });
        if (episodes.length === 0) {
            return;
        }
        const seasons = new Set<number>();
        for (const episode of episodes) {
            seasons.add(episode.season ?? 1);
        }
        const matchedIds = new Set<string>();
        // 单集剧照与季海报全部进入有限并发池，禁止逐张串行下载
        const tasks: Array<(signal?: AbortSignal) => Promise<void>> = [];
        const currentDetails = new Map<number, SeasonDetail>();
        for (const season of seasons) {
            if (season < 0) {
                continue;
            }
            const detail = await this.client.getSeason(tv.id, season);
            if (!detail) {
                continue;
            }
            await this.mergeChineseEpisodeNames(tv.id, season, detail);
            currentDetails.set(season, detail);
            tasks.push(async (taskSignal) => {
                const seasonPoster = await this.cacheImage(
                    'tv',
                    tv.id,
                    `season_${season}_poster`,
                    detail.posterPath,
                    'w342',
                    taskSignal
                );
                this.store.upsertSeason({
                    showId,
                    season,
                    posterPath: seasonPoster,
                    name: detail.name,
                    overview: detail.overview,
                });
            });
            const byEpisode = new Map(detail.episodes.map((e) => [e.episodeNumber, e]));
            for (const episode of episodes) {
                if ((episode.season ?? 1) !== season) {
                    continue;
                }
                const match = byEpisode.get(episode.episode ?? -1);
                if (!match) {
                    continue;
                }
                tasks.push(async (taskSignal) => {
                    const patch: ItemMetadataPatch = { metadataSource: 'tmdb' };
                    if (match.name) {
                        patch.episodeTitle = match.name;
                    }
                    const stillPath = await this.cacheImage(
                        'tv',
                        tv.id,
                        `still_${season}_${episode.episode ?? 0}`,
                        match.stillPath,
                        'w185',
                        taskSignal
                    );
                    if (stillPath) {
                        patch.posterPath = stillPath;
                    }
                    this.store.updateItemMetadata(episode.id, patch);
                    matchedIds.add(episode.id);
                });
            }
        }
        await this.runImagePool(tasks, signal);
        const unmatched = episodes.filter((episode) => !matchedIds.has(episode.id));
        if (unmatched.length === 0) {
            return;
        }
        // 部分发布组按“全剧绝对集号”命名（如怪兽8号 S02E13-23，而 TMDB 第2季
        // 只有 E01-11），或把终章/特别篇放在错误季（如灵笼 S01E14-15）。
        // 当前季找不到时，按集号在其他季中就近匹配，避免新增集永远没有集名。
        const fallbackDetails = new Map(currentDetails);
        const missingSeasons = (tv.seasonNumbers ?? [])
            .filter((season) => season >= 0 && !fallbackDetails.has(season))
            .sort((a, b) => a - b);
        for (const season of missingSeasons) {
            const detail = await this.client.getSeason(tv.id, season);
            if (!detail) {
                continue;
            }
            await this.mergeChineseEpisodeNames(tv.id, season, detail);
            fallbackDetails.set(season, detail);
        }
        const fallbackTasks: Array<(signal?: AbortSignal) => Promise<void>> = [];
        for (const episode of unmatched) {
            const episodeNumber = episode.episode ?? -1;
            const candidates: Array<{ season: number; match: SeasonDetail['episodes'][number] }> = [];
            for (const [season, detail] of fallbackDetails) {
                const match = detail.episodes.find((candidate) => candidate.episodeNumber === episodeNumber);
                if (match) {
                    candidates.push({ season, match });
                }
            }
            if (candidates.length === 0) {
                continue;
            }
            candidates.sort(
                (a, b) =>
                    Math.abs(a.season - (episode.season ?? 1)) - Math.abs(b.season - (episode.season ?? 1)) ||
                    a.season - b.season
            );
            const chosen = candidates[0];
            fallbackTasks.push(async (taskSignal) => {
                const patch: ItemMetadataPatch = { metadataSource: 'tmdb' };
                if (chosen.match.name) {
                    patch.episodeTitle = chosen.match.name;
                }
                const stillPath = await this.cacheImage(
                    'tv',
                    tv.id,
                    `still_${chosen.season}_${episodeNumber}`,
                    chosen.match.stillPath,
                    'w185',
                    taskSignal
                );
                if (stillPath) {
                    patch.posterPath = stillPath;
                }
                this.store.updateItemMetadata(episode.id, patch);
            });
        }
        await this.runImagePool(fallbackTasks, signal);
    }

    private async cacheImage(
        keyType: string,
        keyId: number,
        role: string,
        remotePath: string | null,
        size: string,
        signal?: AbortSignal
    ): Promise<string | null> {
        if (!remotePath) {
            return null;
        }
        // 下载前检查取消信号：中止则放弃该图片
        if (this.isAborted(signal)) {
            return null;
        }
        const fileName = `${keyType}_${keyId}_${role}.jpg`;
        const filePath = path.join(this.cacheDir, fileName);
        if (fs.existsSync(filePath)) {
            return filePath;
        }
        const url = this.client.imageUrl(remotePath, size);
        try {
            const buffer = await this.client.getBinary(url);
            await fs.promises.mkdir(this.cacheDir, { recursive: true });
            await fs.promises.writeFile(filePath, buffer);
            return filePath;
        } catch (error) {
            log.w('[scraper] image download failed:', url, error);
            return null;
        }
    }
}
