import { dialog, shell, ipcMain, IpcMainEvent } from 'electron';
import * as fs from 'fs';
import { registerHandler } from '../core/ipcHandler';
import { createSingleFlight } from './scanGuard';
import { getMainWindow } from '../../common/mainwin';
import * as log from '../../../modules/logger';
import * as fnConfig from '../../../modules/fn_config/config';
import { getLibraryStore, getLibraryCacheDir } from '../../../modules/library/libraryService';
import { scanLocalFolder } from '../../../modules/library/scanner';
import { scanWebdavFolder } from '../../../modules/library/webdav';
import { encryptSecret, decryptSecret } from '../../../modules/library/credentials';
import { ingestScanResult } from '../../../modules/library/ingest';
import type { IngestSummary } from '../../../modules/library/ingest';
import type { SourceConfig } from '../../../modules/library/types';
import { selectScanTargets } from '../../../modules/library/scanScope';
import { LibraryScraper } from '../../../modules/library/scraper';
import { buildCatalogPage } from '../../../modules/library/catalog';
import { pickMovieVersions } from '../../../modules/library/movieVersions';
import { categoryOfSource, folderNameFromPath, guessSourceCategory, normalizeCategory } from '../../../modules/library/sourceCategory';
import { isPrivateSource, toRendererSource } from '../../../modules/library/sourceCategory';
import { testLocalRoot, testWebdavSource } from '../../../modules/library/sourceTest';
import { planSourceUpdate } from '../../../modules/library/sourceEdit';
import type { SourceUpdatePatch } from '../../../modules/library/sourceEdit';
import { clampHistoryLimit, toHistoryItemView } from '../../../modules/library/historyView';
import {
    CONTINUE_LIST_LIMIT,
    CONTINUE_SCAN_LIMIT,
    pickContinueFrontier,
    isContinueFrontierDone,
    hashPrivacyPassword,
    isPrivacyUnlocked,
    isValidPrivacyPassword,
    PRIVACY_PASSWORD_MIN_LENGTH,
    setPrivacyUnlocked,
    takeContinueByVisibility,
    verifyPrivacyPassword,
    changePrivacyPassword,
} from '../../../modules/library/privacy';

/**
 * 媒体库数据与刮削插件
 * 负责源管理、扫描、条目查询与 TMDB 刮削的 IPC 接口；播放走 play-library-item（media.ts）。
 */

const scanSingleFlight = createSingleFlight();
let scraping = false;
let lastScrapeSummary: { scraped: number; failed: number; skipped: number } | null = null;

function reply(event: IpcMainEvent, channel: string, payload: unknown): void {
    event.sender.send(channel, payload);
}

function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

function privateSourceIds(): Set<string> {
    const store = getLibraryStore();
    return new Set(store.listSources().filter((s) => isPrivateSource(s)).map((s) => s.id));
}

function itemIsPrivate(sourceId: string | null | undefined): boolean {
    return typeof sourceId === 'string' && privateSourceIds().has(sourceId);
}

/** 本地路径规范化（分隔符统一、去尾斜杠、大小写不敏感），用于同文件夹检测 */
function normalizeLocalRoot(p: string): string {
    return p.replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase();
}

/** 同一本地文件夹是否已被某个源使用 */
function localRootExists(store: ReturnType<typeof getLibraryStore>, rootPath: string): boolean {
    const needle = normalizeLocalRoot(rootPath);
    if (needle.length === 0) {
        return false;
    }
    return store
        .listSources()
        .some((s) => s.type === 'local' && normalizeLocalRoot(s.config.rootPath ?? '') === needle);
}

/** 本地根目录是否存在且为文件夹 */
function isExistingDirectory(rootPath: string): boolean {
    try {
        return fs.statSync(rootPath).isDirectory();
    } catch {
        return false;
    }
}

type ScanOutcome = IngestSummary & {
    removedSource?: { name: string; rootPath: string };
    offlineSource?: { name: string; rootPath: string };
};

type ScanSourceHooks = {
    /** 目录/条目扫描进度（已扫描数量），由 runScan 节流后推送渲染层 */
    onScanProgress?: (source: SourceConfig, scanned: number) => void;
    signal?: AbortSignal;
};

async function scanSource(sourceId: string, hooks?: ScanSourceHooks): Promise<ScanOutcome> {
    const store = getLibraryStore();
    const source = store.getSource(sourceId);
    if (!source) {
        throw new Error(`媒体源不存在: ${sourceId}`);
    }
    if (source.type === 'local') {
        const rootPath = source.config.rootPath ?? '';
        if (rootPath.length === 0 || !isExistingDirectory(rootPath)) {
            log.warn(`[library] 源目录不可用，跳过扫描并保留已有数据: ${source.name} (${rootPath})`);
            return {
                added: 0,
                updated: 0,
                removed: 0,
                skipped: 0,
                offlineSource: { name: source.name, rootPath },
            };
        }
    }
    if (source.type === 'webdav') {
        const url = source.config.url ?? '';
        if (!url) {
            throw new Error('该 WebDAV 源未配置地址');
        }
        const scan = await scanWebdavFolder(
            {
                baseUrl: url,
                username: source.config.username || undefined,
                password: decryptSecret(source.config.passwordEnc || '') || undefined,
            },
            {
                onProgress: hooks?.onScanProgress ? (scanned: number) => hooks.onScanProgress?.(source, scanned) : undefined,
            }
        );
        if (scan.errors.length > 0) {
            log.warn(`[library] webdav scan ${url} errors:`, scan.errors.slice(0, 5));
        }
        return ingestScanResult(store, sourceId, scan);
    }
    if (source.type !== 'local') {
        throw new Error(`暂不支持扫描该源类型: ${source.type}`);
    }
    const rootPath = source.config.rootPath;
    if (!rootPath) {
        throw new Error('该源未配置扫描目录');
    }
    const scan = await scanLocalFolder({
        rootPath,
        signal: hooks?.signal,
        onProgress: hooks?.onScanProgress ? (scanned) => hooks.onScanProgress?.(source, scanned) : undefined,
    });
    if (scan.errors.length > 0) {
        log.warn(`[library] scan ${rootPath} errors:`, scan.errors.slice(0, 5));
    }
    return ingestScanResult(store, sourceId, scan);
}

/* ---------- 高频查询共享加载器：send/on 与 invoke/handle 两条通道复用同一实现 ---------- */

function loadCatalogPage(payload: Record<string, unknown> = {}): Record<string, unknown> {
    const store = getLibraryStore();
    const requestId = typeof payload.requestId === 'string' ? payload.requestId : '';
    const kind = payload.kind === 'movie' || payload.kind === 'episode' ? payload.kind : 'all';
    const sort = payload.sort;
    const wantsPrivate = payload.private === true;
    if (wantsPrivate && !isPrivacyUnlocked()) {
        return { requestId, entries: [], locked: true };
    }
    const page = buildCatalogPage(store, {
        kind,
        category: wantsPrivate ? undefined : (normalizeCategory(payload.category) ?? undefined),
        visibility: wantsPrivate ? 'private' : 'public',
        watched: payload.watched === true || payload.watched === false ? payload.watched : undefined,
        favorite: payload.favorite === true || payload.favorite === false ? payload.favorite : undefined,
        query: typeof payload.query === 'string' ? payload.query : undefined,
        sort: sort === 'title' || sort === 'year' || sort === 'recentPlayed' || sort === 'added' ? sort : 'added',
        limit: typeof payload.limit === 'number' ? payload.limit : undefined,
        offset: typeof payload.offset === 'number' ? payload.offset : undefined,
    });
    return {
        requestId,
        entries: page.entries,
        total: page.total,
        limit: page.limit,
        offset: page.offset,
        hasMore: page.hasMore,
    };
}

function loadItemDetail(payload: { id?: string }): Record<string, unknown> {
    const store = getLibraryStore();
    const id = payload?.id ?? '';
    const item = store.getItem(id);
    if (!item) {
        throw new Error('条目不存在');
    }
    if (itemIsPrivate(item.sourceId) && !isPrivacyUnlocked()) {
        throw new Error('需要解锁隐私模式');
    }
    const show = item.showId ? store.getShow(item.showId) : null;
    const siblings = item.showId
        ? store.listItems({ showId: item.showId, sort: 'title' })
        : [];
    const movieVersions =
        item.kind === 'movie' && item.tmdbId
            ? pickMovieVersions(item, store.listItems({ kind: 'movie', sourceId: item.sourceId }))
            : [item];
    return {
        item,
        show,
        watchState: store.getWatchState(item.id),
        favorite:
            item.kind === 'movie'
                ? store.getFavorite('movie', item.id)
                : item.showId
                  ? store.getFavorite('season', `${item.showId}:${item.season ?? 1}`)
                  : false,
        episodes: item.kind === 'episode' ? siblings : [],
        versions: item.kind === 'movie' ? movieVersions : [],
    };
}

function loadShowDetail(payload: { id?: string; season?: number }): Record<string, unknown> {
    const store = getLibraryStore();
    const show = payload?.id ? store.getShow(payload.id) : null;
    if (!show) {
        throw new Error('剧集不存在');
    }
    if (itemIsPrivate(show.sourceId) && !isPrivacyUnlocked()) {
        throw new Error('需要解锁隐私模式');
    }
    let episodes = store.listItems({ showId: show.id }).sort(
        (a, b) => (a.season ?? 0) - (b.season ?? 0) || (a.episode ?? 0) - (b.episode ?? 0)
    );
    const seasonFilter = typeof payload?.season === 'number' ? payload.season : null;
    if (seasonFilter !== null) {
        episodes = episodes.filter((episode) => (episode.season ?? 1) === seasonFilter);
    }
    const states: Record<string, { watched: boolean; positionTs: number; durationTs: number; lastPlayedAt: number | null }> = {};
    for (const episode of episodes) {
        const state = store.getWatchState(episode.id);
        states[episode.id] = {
            watched: state?.watched ?? false,
            positionTs: state?.positionTs ?? 0,
            durationTs: state?.durationTs ?? 0,
            lastPlayedAt: state?.lastPlayedAt ?? null,
        };
    }
    return {
        show,
        season: seasonFilter,
        seasonInfo: seasonFilter !== null ? store.getSeason(show.id, seasonFilter) : null,
        favorite: seasonFilter !== null ? store.getFavorite('season', `${show.id}:${seasonFilter}`) : false,
        episodes,
        states,
    };
}

function loadContinueEntries(payload?: { private?: boolean; limit?: number }): { entries: unknown[] } {
    const store = getLibraryStore();
    const wantPrivate = payload?.private === true;
    const limit =
        typeof payload?.limit === 'number' && Number.isFinite(payload.limit)
            ? Math.max(1, Math.min(50, Math.floor(payload.limit)))
            : CONTINUE_LIST_LIMIT;
    if (wantPrivate && !isPrivacyUnlocked()) {
        return { entries: [] };
    }
    const privateIds = privateSourceIds();
    // 候选 = 任何有观看活动的条目（不限"看到一半"）：有进度的剧看完某集后，
    // 仍应提示"接着看下一集"（Next Up）
    const history = takeContinueByVisibility(
        store.listHistory(CONTINUE_SCAN_LIMIT),
        privateIds,
        wantPrivate,
        CONTINUE_SCAN_LIMIT
    );
    // 按剧分组（电影各自独立）；每剧解析"真续看点"：
    // 前沿未看完 → 前沿集；前沿已看完 → 下一集（可未开播）；整部看完 → 不出现
    const groups = new Map<string, typeof history>();
    const movieEntries: typeof history = [];
    for (const entry of history) {
        if (entry.item.showId === null) {
            movieEntries.push(entry);
            continue;
        }
        const list = groups.get(entry.item.showId);
        if (list) {
            list.push(entry);
        } else {
            groups.set(entry.item.showId, [entry]);
        }
    }

    const finalEntries: Array<{
        item: ReturnType<typeof store.getItem> & object;
        state: { itemId: string; watched: boolean; positionTs: number; durationTs: number; lastPlayedAt: number | null; playCount: number };
        showTitle: string | null;
        activityAt: number;
    }> = [];
    // 电影：仅"有进度未看完"的出现；看完的不再出现
    for (const entry of movieEntries) {
        if (entry.state.watched || entry.state.positionTs <= 0) {
            continue;
        }
        finalEntries.push({
            item: entry.item,
            state: entry.state,
            showTitle: null,
            activityAt: entry.state.lastPlayedAt ?? 0,
        });
    }
    for (const [showId, entries] of groups) {
        // 前置：只根据该剧"有观看活动"的条目找进度前沿（无需逐集查询状态）
        const frontier = pickContinueFrontier(entries);
        if (!frontier) {
            continue;
        }
        let item = frontier.item;
        let state = frontier.state;
        if (isContinueFrontierDone(frontier.state)) {
            // 前沿已看完 → 找下一集（仅此分支需要查一次剧集列表）
            const episodes = store
                .listItems({ showId })
                .sort(
                    (a, b) => (a.season ?? 0) - (b.season ?? 0) || (a.episode ?? 0) - (b.episode ?? 0)
                );
            const index = episodes.findIndex((ep) => ep.id === frontier.item.id);
            if (index < 0 || index + 1 >= episodes.length) {
                continue; // 整部看完
            }
            const next = episodes[index + 1];
            item = next;
            state =
                store.getWatchState(next.id) ?? {
                    itemId: next.id,
                    watched: false,
                    positionTs: 0,
                    durationTs: 0,
                    lastPlayedAt: null,
                    playCount: 0,
                };
        }
        const activityAt = entries.reduce((max, entry) => Math.max(max, entry.state.lastPlayedAt ?? 0), 0);
        finalEntries.push({
            item,
            state,
            showTitle: store.getShow(showId)?.title ?? null,
            activityAt,
        });
    }

    finalEntries.sort((a, b) => b.activityAt - a.activityAt);
    return { entries: finalEntries.slice(0, limit) };
}

function listSourcesPayload(privateOnly: boolean): { sources: unknown[] } {
    const store = getLibraryStore();
    const sources = store
        .listSources()
        .filter((source) => isPrivateSource(source) === privateOnly)
        .map((source) => {
            const itemCount = store.countItems(source.id);
            return { ...toRendererSource(source), itemCount, category: categoryOfSource(source) };
        });
    return { sources };
}

/** 扫描进行中的取消控制器（runScan 期间有效）；刮削取消见 scraping 锁附近 */
let scanAbortController: AbortController | null = null;
let scrapeAbortController: AbortController | null = null;

async function runScan(event: IpcMainEvent, sourceId?: string): Promise<void> {
    const outcome = await scanSingleFlight.run(async () => {
        try {
            const store = getLibraryStore();
            const scope = selectScanTargets({
                sources: store.listSources(),
                sourceId,
                privacyUnlocked: isPrivacyUnlocked(),
            });
            if ('error' in scope) {
                reply(event, 'library:scan-done', { error: scope.error });
                return;
            }
            log.i(`[library] scan scope=${scope.scope} targets=${scope.sourceIds.length}`);
            const targets = scope.sourceIds;
            const totals = { added: 0, updated: 0, removed: 0, skipped: 0 };
            const removedSourceNames: string[] = [];
            const offlineSourceNames: string[] = [];
            const abort = new AbortController();
            scanAbortController = abort;
            // 200ms 节流：扫描进度按 { sourceId, sourceName, scanned } 推送渲染层
            let lastProgressAt = 0;
            const onScanProgress = (source: SourceConfig, scanned: number) => {
                const now = Date.now();
                if (now - lastProgressAt < 200) {
                    return;
                }
                lastProgressAt = now;
                reply(event, 'library-scan-progress', {
                    sourceId: source.id,
                    sourceName: source.name,
                    scanned,
                });
            };
            try {
                for (const id of targets) {
                    if (abort.signal.aborted) {
                        break;
                    }
                    try {
                        const source = store.getSource(id);
                        if (source) {
                            onScanProgress(source, 0);
                        }
                        const summary = await scanSource(id, {
                            onScanProgress,
                            signal: abort.signal,
                        });
                        totals.added += summary.added;
                        totals.updated += summary.updated;
                        totals.removed += summary.removed;
                        totals.skipped += summary.skipped;
                        if (summary.removedSource && removedSourceNames.length < 5) {
                            removedSourceNames.push(summary.removedSource.name);
                        }
                        if (summary.offlineSource && offlineSourceNames.length < 5) {
                            offlineSourceNames.push(summary.offlineSource.name);
                        }
                    } catch (error) {
                        log.error('[library] 扫描源失败:', id, error);
                    }
                }
            } finally {
                scanAbortController = null;
            }
            reply(event, 'library:scan-done', {
                ...totals,
                canceled: abort.signal.aborted || undefined,
                removedSources: removedSourceNames.length ? removedSourceNames : undefined,
                offlineSources: offlineSourceNames.length ? offlineSourceNames : undefined,
            });
        } catch (error) {
            log.error('[library] 扫描失败:', error);
            reply(event, 'library:scan-done', { error: error instanceof Error ? error.message : String(error) });
        }
    });
    if (!outcome.started) {
        reply(event, 'library:scan-done', { error: '已有扫描任务在进行中' });
    }
}

function init(): void {
    const store = getLibraryStore();

    registerHandler('library:pick-folder', (event: IpcMainEvent, payload?: { multiple?: boolean }) => {
        const properties: Array<'openDirectory' | 'multiSelections'> = payload?.multiple
            ? ['openDirectory', 'multiSelections']
            : ['openDirectory'];
        dialog.showOpenDialog(getMainWindow(), { properties })
            .then((result) => {
                const paths = result.canceled ? [] : result.filePaths;
                reply(event, 'library:pick-folder-result', { path: paths[0] ?? null, paths });
            })
            .catch((error) => {
                log.error('[library] 选择目录失败:', error);
                reply(event, 'library:pick-folder-result', { path: null, paths: [], error: String(error) });
            });
    });

    registerHandler('library:add-source', (
        event: IpcMainEvent,
        payload: { type?: string; name?: string; rootPath?: string; url?: string; username?: string; password?: string; category?: string; private?: boolean }
    ) => {
        try {
            const isPrivate = payload?.private === true;
            // 隐私源必须先解锁隐私模式才能添加，防止未解锁时直接创建隐藏源
            if (isPrivate && !isPrivacyUnlocked()) {
                throw new Error('需要解锁隐私模式后才能添加隐私源');
            }
            if (payload?.type === 'webdav') {
                const url = (payload.url ?? '').trim();
                if (!url) {
                    throw new Error('缺少 WebDAV 地址');
                }
                const username = (payload.username ?? '').trim();
                const created = store.addSource({
                    type: 'webdav',
                    name: payload?.name?.trim() || url,
                    config: {
                        url: url.replace(/\/+$/, ''),
                        username,
                        passwordEnc: payload.password ? encryptSecret(payload.password) : '',
                        category: normalizeCategory(payload.category) ?? guessSourceCategory(payload.name?.trim() || url, url),
                        ...(isPrivate ? { private: '1' } : {}),
                    },
                });
                reply(event, 'library:source-added', { source: created });
                return;
            }
            const rootPath = payload?.rootPath ?? '';
            if (!rootPath) {
                throw new Error('缺少扫描目录');
            }
            if (localRootExists(store, rootPath)) {
                throw new Error('该文件夹已添加过');
            }
            const created = store.addSource({
                type: 'local',
                name: payload?.name?.trim() || folderNameFromPath(rootPath) || rootPath,
                config: {
                    rootPath,
                    category: normalizeCategory(payload.category) ?? guessSourceCategory(payload.name?.trim() || rootPath, rootPath),
                    ...(isPrivate ? { private: '1' } : {}),
                },
            });
            reply(event, 'library:source-added', { source: created });
        } catch (error) {
            log.error('[library] 添加源失败:', error);
            reply(event, 'library:source-added', { error: error instanceof Error ? error.message : String(error) });
        }
    });

    registerHandler('library:list-sources', (event: IpcMainEvent, payload?: { private?: boolean }) => {
        const wantPrivate = payload?.private === true;
        if (wantPrivate && !isPrivacyUnlocked()) {
            reply(event, 'library:sources-info', { sources: [], locked: true });
            return;
        }
        reply(event, 'library:sources-info', listSourcesPayload(wantPrivate));
    });

    registerHandler('library:privacy-begin', (event: IpcMainEvent) => {
        const hash = fnConfig.getPrivacyPasswordHash();
        reply(event, 'library:privacy-state', {
            hasPassword: typeof hash === 'string' && hash.length > 0,
            unlocked: isPrivacyUnlocked(),
        });
    });

    registerHandler('library:privacy-set-password', (event: IpcMainEvent, payload: { password?: string }) => {
        try {
            if (!isValidPrivacyPassword(payload?.password)) {
                throw new Error(`密码至少 ${PRIVACY_PASSWORD_MIN_LENGTH} 位`);
            }
            fnConfig.setPrivacyPasswordHash(hashPrivacyPassword(payload.password));
            setPrivacyUnlocked(true);
            reply(event, 'library:privacy-result', { success: true, unlocked: true });
        } catch (error) {
            reply(event, 'library:privacy-result', { success: false, error: error instanceof Error ? error.message : String(error) });
        }
    });

    registerHandler('library:privacy-unlock', (event: IpcMainEvent, payload: { password?: string }) => {
        void (async () => {
            try {
                const hash = fnConfig.getPrivacyPasswordHash();
                if (!hash) {
                    throw new Error('尚未设置隐私密码');
                }
                if (!verifyPrivacyPassword(String(payload?.password ?? ''), hash)) {
                    await sleep(1000);
                    throw new Error('密码错误');
                }
                setPrivacyUnlocked(true);
                reply(event, 'library:privacy-result', { success: true, unlocked: true });
            } catch (error) {
                reply(event, 'library:privacy-result', { success: false, error: error instanceof Error ? error.message : String(error) });
            }
        })();
    });

    registerHandler('library:privacy-change-password', (event: IpcMainEvent, payload?: { oldPassword?: string; newPassword?: string }) => {
        void (async () => {
            try {
                const result = changePrivacyPassword({
                    oldPassword: payload?.oldPassword,
                    newPassword: payload?.newPassword,
                    currentHash: fnConfig.getPrivacyPasswordHash(),
                    unlocked: isPrivacyUnlocked(),
                });
                if (!result.ok) {
                    if (result.delayMs) {
                        await sleep(result.delayMs);
                    }
                    throw new Error(result.error);
                }
                fnConfig.setPrivacyPasswordHash(result.hash);
                reply(event, 'library:privacy-result', { success: true, changed: true });
            } catch (error) {
                reply(event, 'library:privacy-result', { success: false, error: error instanceof Error ? error.message : String(error) });
            }
        })();
    });

    registerHandler('library:privacy-lock', (event: IpcMainEvent) => {
        setPrivacyUnlocked(false);
        reply(event, 'library:privacy-result', { success: true, unlocked: false });
    });

    registerHandler('library:set-source-category', (event: IpcMainEvent, payload: { id?: string; category?: string }) => {
        try {
            const id = payload?.id ?? '';
            const source = id ? store.getSource(id) : null;
            if (!source) {
                throw new Error('媒体源不存在');
            }
            // 隐私源的属性修改必须先解锁隐私模式
            if (isPrivateSource(source) && !isPrivacyUnlocked()) {
                throw new Error('需要解锁隐私模式');
            }
            const category = normalizeCategory(payload?.category);
            if (!category) {
                throw new Error('无效的内容类型');
            }
            store.updateSource({ ...source, config: { ...source.config, category } });
            reply(event, 'library:source-updated', { success: true });
        } catch (error) {
            log.error('[library] 更新源类型失败:', error);
            reply(event, 'library:source-updated', { success: false, error: error instanceof Error ? error.message : String(error) });
        }
    });

    registerHandler('library:ui-prefs-get', (event: IpcMainEvent) => {
        try {
            reply(event, 'library:ui-prefs-info', { preferences: fnConfig.getUiPreferences() });
        } catch (error) {
            reply(event, 'library:ui-prefs-info', { error: error instanceof Error ? error.message : String(error) });
        }
    });

    registerHandler('library:ui-prefs-set', (event: IpcMainEvent, payload?: Record<string, unknown>) => {
        try {
            const preferences = fnConfig.setUiPreferences({
                theme: typeof payload?.theme === 'string' ? payload.theme : undefined,
                posterSize: typeof payload?.posterSize === 'string' ? payload.posterSize : undefined,
                sidebarCollapsed: typeof payload?.sidebarCollapsed === 'boolean' ? payload.sidebarCollapsed : undefined,
            });
            reply(event, 'library:ui-prefs-info', { preferences });
        } catch (error) {
            reply(event, 'library:ui-prefs-info', { error: error instanceof Error ? error.message : String(error) });
        }
    });

    registerHandler('library:open-in-folder', (event: IpcMainEvent, payload?: { itemId?: string }) => {
        try {
            const item = payload?.itemId ? store.getItem(payload.itemId) : null;
            if (!item) {
                throw new Error('媒体条目不存在');
            }
            const source = store.getSource(item.sourceId);
            if (source && isPrivateSource(source) && !isPrivacyUnlocked()) {
                throw new Error('需要解锁隐私模式');
            }
            shell.showItemInFolder(item.filePath);
            reply(event, 'library:open-folder-done', { success: true });
        } catch (error) {
            reply(event, 'library:open-folder-done', { success: false, error: error instanceof Error ? error.message : String(error) });
        }
    });

    registerHandler('library:remove-source', (event: IpcMainEvent, payload: { id?: string }) => {
        try {
            const id = payload?.id ?? '';
            if (!id) {
                throw new Error('缺少源 ID');
            }
            // 隐私源的删除必须先解锁隐私模式，防止未解锁时探测并移除隐藏源
            const target = store.getSource(id);
            if (target && isPrivateSource(target) && !isPrivacyUnlocked()) {
                throw new Error('需要解锁隐私模式');
            }
            store.removeSource(id);
            reply(event, 'library:source-removed', { success: true });
        } catch (error) {
            reply(event, 'library:source-removed', { success: false, error: error instanceof Error ? error.message : String(error) });
        }
    });

    registerHandler('library:scan', (event: IpcMainEvent, payload: { sourceId?: string }) => {
        void runScan(event, payload?.sourceId);
    });

    registerHandler('library:scan-cancel', (event: IpcMainEvent) => {
        if (scanAbortController) {
            scanAbortController.abort();
            log.i('[library] scan cancel requested');
            void event;
        } else {
            void event;
        }
        // 不在此处回复 scan-done：完成信号统一由 runScan 收尾回传（带 canceled 标志），
        // 避免渲染端提前把取消当作完成而清除抑制标志。
    });

    // 高频查询的受控 invoke/handle 通道（与下方 send/on 版本并存，行为一致）
    ipcMain.handle('library:catalog', (_event, payload: Record<string, unknown> = {}) => loadCatalogPage(payload));
    ipcMain.handle('library:show', (_event, payload: { id?: string; season?: number }) => loadShowDetail(payload));
    ipcMain.handle('library:item', (_event, payload: { id?: string }) => loadItemDetail(payload));
    ipcMain.handle('library:continue', (_event, payload?: { private?: boolean; limit?: number }) =>
        loadContinueEntries(payload)
    );

    registerHandler('library:items', (event: IpcMainEvent, payload: Record<string, unknown> = {}) => {
        try {
            const query: Parameters<typeof store.listItems>[0] = {};
            if (payload.kind === 'movie' || payload.kind === 'episode') query.kind = payload.kind;
            if (typeof payload.sourceId === 'string' && payload.sourceId) query.sourceId = payload.sourceId;
            if (typeof payload.query === 'string' && payload.query.trim().length > 0) query.query = payload.query.trim();
            if (payload.watched === true || payload.watched === false) query.watched = payload.watched;
            const sort = payload.sort;
            if (sort === 'title' || sort === 'year' || sort === 'recentPlayed' || sort === 'added') query.sort = sort;
            if (typeof payload.limit === 'number') query.limit = payload.limit;
            if (typeof payload.offset === 'number') query.offset = payload.offset;
            // 隐私门禁：隐私条目仅在「显式请求隐私 且 已解锁」时返回；
            // 未解锁请求隐私直接返回空数组，公开查询则剔除隐私条目
            const wantPrivate = payload.private === true;
            const unlocked = isPrivacyUnlocked();
            const items = store
                .listItems(query)
                .filter((item) => (itemIsPrivate(item.sourceId) ? wantPrivate && unlocked : !wantPrivate));
            reply(event, 'library:items-info', { items });
        } catch (error) {
            log.error('[library] 查询条目失败:', error);
            reply(event, 'library:items-info', { items: [] });
        }
    });

    registerHandler('library:item', (event: IpcMainEvent, payload: { id?: string }) => {
        try {
            reply(event, 'library:item-info', loadItemDetail(payload));
        } catch (error) {
            reply(event, 'library:item-info', { error: error instanceof Error ? error.message : String(error) });
        }
    });

    registerHandler('library:catalog', (event: IpcMainEvent, payload: Record<string, unknown> = {}) => {
        const requestId = typeof payload.requestId === 'string' ? payload.requestId : '';
        try {
            reply(event, 'library:catalog-info', loadCatalogPage(payload));
        } catch (error) {
            log.error('[library] 目录查询失败:', error);
            reply(event, 'library:catalog-info', { requestId, entries: [] });
        }
    });

    registerHandler('library:show', (event: IpcMainEvent, payload: { id?: string; season?: number }) => {
        try {
            reply(event, 'library:show-info', loadShowDetail(payload));
        } catch (error) {
            log.error('[library] 剧集组查询失败:', error);
            reply(event, 'library:show-info', { error: error instanceof Error ? error.message : String(error) });
        }
    });

    // B1：媒体源连接测试（saved / draft 两种形态；requestId 回传至发起方）
    registerHandler('library:test-source', (
        event: IpcMainEvent,
        payload?: { requestId?: string; sourceId?: string; type?: string; rootPath?: string; url?: string; username?: string; password?: string }
    ) => {
        const requestId = typeof payload?.requestId === 'string' ? payload.requestId : '';
        void (async () => {
            try {
                const sourceId = typeof payload?.sourceId === 'string' ? payload.sourceId : '';
                if (sourceId) {
                    const source = store.getSource(sourceId);
                    if (!source) {
                        reply(event, 'library:test-source-result', { requestId, reachable: false, latencyMs: 0, reason: 'not_found', message: '媒体源不存在' });
                        return;
                    }
                    if (isPrivateSource(source) && !isPrivacyUnlocked()) {
                        reply(event, 'library:test-source-result', { requestId, reachable: false, latencyMs: 0, reason: 'auth', message: '需要解锁隐私模式' });
                        return;
                    }
                    if (source.type === 'local') {
                        reply(event, 'library:test-source-result', { requestId, ...(await testLocalRoot(source.config.rootPath ?? '')) });
                        return;
                    }
                    if (source.type === 'webdav') {
                        const password = decryptSecret(source.config.passwordEnc || '') || undefined;
                        reply(event, 'library:test-source-result', {
                            requestId,
                            ...(await testWebdavSource({
                                type: 'webdav',
                                url: source.config.url ?? '',
                                username: source.config.username || undefined,
                                password,
                            })),
                        });
                        return;
                    }
                    reply(event, 'library:test-source-result', { requestId, reachable: false, latencyMs: 0, reason: 'network', message: '暂不支持该源类型' });
                    return;
                }
                if (payload?.type === 'local') {
                    reply(event, 'library:test-source-result', { requestId, ...(await testLocalRoot(payload?.rootPath ?? '')) });
                    return;
                }
                if (payload?.type === 'webdav') {
                    reply(event, 'library:test-source-result', {
                        requestId,
                        ...(await testWebdavSource({
                            type: 'webdav',
                            url: payload?.url ?? '',
                            username: payload.username?.trim() || undefined,
                            password: payload.password || undefined,
                        })),
                    });
                    return;
                }
                reply(event, 'library:test-source-result', { requestId, reachable: false, latencyMs: 0, reason: 'network', message: '无效的测试目标' });
            } catch (error) {
                log.warn('[library] 源连接测试失败');
                reply(event, 'library:test-source-result', { requestId, reachable: false, latencyMs: 0, reason: 'network', message: '连接测试失败' });
            }
        })();
    });

    // B2：编辑媒体源（结果复用 library:source-updated，兼容旧 UI 监听）
    registerHandler('library:update-source', (event: IpcMainEvent, payload?: Record<string, unknown>) => {
        try {
            const id = typeof payload?.id === 'string' ? payload.id : '';
            const current = id ? store.getSource(id) : null;
            if (!current) {
                reply(event, 'library:source-updated', { success: false, error: '媒体源不存在' });
                return;
            }
            if (isPrivateSource(current) && !isPrivacyUnlocked()) {
                reply(event, 'library:source-updated', { success: false, error: '需要解锁隐私模式' });
                return;
            }
            const result = planSourceUpdate(current, payload as SourceUpdatePatch);
            if (!result.ok) {
                reply(event, 'library:source-updated', { success: false, error: result.message });
                return;
            }
            const plan = result.plan;
            if (plan.passwordAction === 'replace' && typeof plan.replacePassword === 'string') {
                plan.next.config.passwordEnc = encryptSecret(plan.replacePassword);
            }
            // 本地源改路径：同文件夹查重（排除自身）
            const nextRoot = plan.next.config.rootPath ?? '';
            if (
                current.type === 'local' &&
                nextRoot &&
                normalizeLocalRoot(nextRoot) !== normalizeLocalRoot(current.config.rootPath ?? '')
            ) {
                const needle = normalizeLocalRoot(nextRoot);
                const duplicate = store
                    .listSources()
                    .some(
                        (s) =>
                            s.id !== current.id &&
                            s.type === 'local' &&
                            normalizeLocalRoot(s.config.rootPath ?? '') === needle
                    );
                if (duplicate) {
                    reply(event, 'library:source-updated', { success: false, error: '该文件夹已添加过' });
                    return;
                }
            }
            store.updateSource(plan.next);
            reply(event, 'library:source-updated', { success: true });
        } catch (error) {
            log.error('[library] 编辑源失败:', error);
            reply(event, 'library:source-updated', { success: false, error: '编辑失败' });
        }
    });

    // B3：最近播放历史（limit 钳制 1..50，默认 20；隐私过滤与 continue 同款可见性规则）
    registerHandler('library:history', (event: IpcMainEvent, payload?: { limit?: number; requestId?: string; private?: boolean }) => {
        const requestId = typeof payload?.requestId === 'string' ? payload.requestId : '';
        try {
            const wantPrivate = payload?.private === true;
            if (wantPrivate && !isPrivacyUnlocked()) {
                reply(event, 'library:history-info', { requestId, entries: [] });
                return;
            }
            const limit = clampHistoryLimit(payload?.limit);
            const entries = takeContinueByVisibility(
                store.listHistory(CONTINUE_SCAN_LIMIT),
                privateSourceIds(),
                wantPrivate,
                limit
            );
            reply(event, 'library:history-info', { requestId, entries: entries.map(toHistoryItemView) });
        } catch (error) {
            log.error('[library] 读取播放历史失败:', error);
            reply(event, 'library:history-info', { requestId, error: 'INTERNAL_ERROR' });
        }
    });

    registerHandler('library:continue', (event: IpcMainEvent, payload?: { private?: boolean; limit?: number }) => {
        try {
            reply(event, 'library:continue-info', loadContinueEntries(payload));
        } catch (error) {
            log.error('[library] 继续观看查询失败:', error);
            reply(event, 'library:continue-info', { entries: [] });
        }
    });

    registerHandler('library:set-watched', (event: IpcMainEvent, payload: { id?: string; watched?: boolean }) => {
        try {
            const id = payload?.id ?? '';
            const item = store.getItem(id);
            if (!item) {
                throw new Error('条目不存在');
            }
            // 隐私条目的观看状态变更必须先解锁隐私模式
            if (itemIsPrivate(item.sourceId) && !isPrivacyUnlocked()) {
                throw new Error('需要解锁隐私模式');
            }
            store.setWatched(id, payload?.watched !== false);
            reply(event, 'library:watched-set', { success: true });
        } catch (error) {
            reply(event, 'library:watched-set', { success: false, error: error instanceof Error ? error.message : String(error) });
        }
    });

    // 整季标记已看/未看：隐私门禁校验后在单事务内批量更新该季全部剧集
    registerHandler(
        'library:set-season-watched',
        (event: IpcMainEvent, payload: { showId?: string; season?: number; watched?: boolean }) => {
            try {
                const showId = payload?.showId ?? '';
                const season = payload?.season;
                const watched = payload?.watched !== false;
                const show = showId ? store.getShow(showId) : null;
                if (!show) {
                    throw new Error('剧集不存在');
                }
                if (itemIsPrivate(show.sourceId) && !isPrivacyUnlocked()) {
                    throw new Error('需要解锁隐私模式');
                }
                if (typeof season !== 'number' || !Number.isInteger(season) || season < 0) {
                    throw new Error('无效季号');
                }
                const episodes = store
                    .listItems({ showId: show.id })
                    .filter((episode) => (episode.season ?? 1) === season);
                store.runInTransaction(() => {
                    for (const episode of episodes) {
                        store.setWatched(episode.id, watched);
                    }
                });
                reply(event, 'library:season-watched-set', { success: true, updated: episodes.length, watched });
            } catch (error) {
                reply(event, 'library:season-watched-set', {
                    success: false,
                    error: error instanceof Error ? error.message : String(error),
                });
            }
        }
    );

    registerHandler(
        'library:set-favorite',
        (event: IpcMainEvent, payload: { type?: string; id?: string; favorite?: boolean; season?: number }) => {
            try {
                const type = payload?.type === 'movie' || payload?.type === 'show' || payload?.type === 'season' ? payload.type : null;
                const id = payload?.id ?? '';
                if (!type || !id) {
                    throw new Error('参数无效');
                }
                // 隐私门禁：保持与详情/播放一致的可见性校验，防 id 探测
                if (type === 'movie') {
                    const item = store.getItem(id);
                    if (!item) {
                        throw new Error('条目不存在');
                    }
                    if (itemIsPrivate(item.sourceId) && !isPrivacyUnlocked()) {
                        throw new Error('需要解锁隐私模式');
                    }
                } else {
                    const show = store.getShow(id);
                    if (!show) {
                        throw new Error('剧集不存在');
                    }
                    if (itemIsPrivate(show.sourceId) && !isPrivacyUnlocked()) {
                        throw new Error('需要解锁隐私模式');
                    }
                    if (type === 'season') {
                        const season = payload?.season;
                        if (typeof season !== 'number' || !Number.isInteger(season) || season < 0) {
                            throw new Error('无效季号');
                        }
                        store.setFavorite('season', `${id}:${season}`, payload?.favorite !== false);
                        reply(event, 'library:favorite-set', { success: true, favorite: payload?.favorite !== false });
                        return;
                    }
                }
                const favorite = payload?.favorite !== false;
                store.setFavorite(type, id, favorite);
                reply(event, 'library:favorite-set', { success: true, favorite });
            } catch (error) {
                reply(event, 'library:favorite-set', {
                    success: false,
                    error: error instanceof Error ? error.message : String(error),
                });
            }
        }
    );

    registerHandler('library:scrape', (event: IpcMainEvent, payload?: { force?: boolean }) => {
        if (scraping) {
            reply(event, 'library:scrape-started', { started: false, error: '刮削任务正在进行中' });
            return;
        }
        const settings = fnConfig.getScraperSettings();
        if (!settings.apiKey) {
            reply(event, 'library:scrape-started', { started: false, error: '请先在设置中填写 TMDB API Key' });
            return;
        }
        scraping = true;
        reply(event, 'library:scrape-started', { started: true });
        const abort = new AbortController();
        scrapeAbortController = abort;
        const scraper = new LibraryScraper({
            store,
            cacheDir: getLibraryCacheDir(),
            config: settings,
        });
        scraper.scrapeLibrary({
            force: payload?.force === true,
            signal: abort.signal,
            onProgress: (progress) => {
                reply(event, 'library-scrape-progress', progress);
            },
        })
            .then((summary) => {
                lastScrapeSummary = summary;
                reply(event, 'library-scrape-done', { summary });
            })
            .catch((error) => {
                log.error('[library] 刮削失败:', error);
                reply(event, 'library-scrape-done', { error: error instanceof Error ? error.message : String(error) });
            })
            .finally(() => {
                scraping = false;
                scrapeAbortController = null;
            });
    });

    registerHandler('library:scrape-cancel', (event: IpcMainEvent) => {
        if (scrapeAbortController) {
            scrapeAbortController.abort();
            reply(event, 'library-scrape-progress', { done: 0, total: 0, title: '正在停止刮削…' });
            log.i('[library] scrape cancel requested');
        } else {
            reply(event, 'library-scrape-progress', { done: 0, total: 0, title: '' });
        }
    });

    registerHandler('library:scrape-status', (event: IpcMainEvent) => {
        reply(event, 'library:scrape-status-info', { running: scraping, lastSummary: lastScrapeSummary });
    });

    registerHandler('library:scrape-item', (event: IpcMainEvent, payload: { id?: string }) => {
        const settings = fnConfig.getScraperSettings();
        if (!settings.apiKey) {
            reply(event, 'library-scrape-done', { error: '请先在设置中填写 TMDB API Key' });
            return;
        }
        const scraper = new LibraryScraper({
            store,
            cacheDir: getLibraryCacheDir(),
            config: settings,
        });
        scraper.scrapeItem(payload?.id ?? '')
            .then((summary) => {
                lastScrapeSummary = summary;
                reply(event, 'library-scrape-done', { summary });
            })
            .catch((error) => {
                log.error('[library] 单条刮削失败:', error);
                reply(event, 'library-scrape-done', { error: error instanceof Error ? error.message : String(error) });
            });
    });

    registerHandler('library:search-tmdb', (event: IpcMainEvent, payload: { itemId?: string; query?: string; year?: number | null }) => {
        void (async () => {
            try {
                const settings = fnConfig.getScraperSettings();
                if (!settings.apiKey) {
                    reply(event, 'library:search-results', { error: '请先在设置中填写 TMDB API Key' });
                    return;
                }
                const item = store.getItem(payload?.itemId ?? '');
                const query = (payload?.query ?? '').trim();
                if (!item || query.length === 0) {
                    reply(event, 'library:search-results', { error: '缺少查询条件' });
                    return;
                }
                if (itemIsPrivate(item.sourceId)) {
                    reply(event, 'library:search-results', { error: '隐私内容不参与刮削' });
                    return;
                }
                const scraper = new LibraryScraper({
                    store,
                    cacheDir: getLibraryCacheDir(),
                    config: settings,
                });
                const year = payload?.year ?? item.year ?? undefined;
                const results = item.kind === 'episode'
                    ? await scraper.searchTv(query, year ?? undefined)
                    : await scraper.searchMovie(query, year ?? undefined);
                reply(event, 'library:search-results', {
                    results: results.slice(0, 10).map((r) => ({
                        id: r.id,
                        title: r.title,
                        date: r.date,
                        voteAverage: r.voteAverage,
                        overview: (r.overview ?? '').slice(0, 140),
                    })),
                });
            } catch (error) {
                log.error('[library] TMDB 搜索失败:', error);
                reply(event, 'library:search-results', { error: error instanceof Error ? error.message : String(error) });
            }
        })();
    });

    registerHandler('library:apply-match', (event: IpcMainEvent, payload: { itemId?: string; tmdbId?: number }) => {
        void (async () => {
            try {
                const settings = fnConfig.getScraperSettings();
                if (!settings.apiKey) {
                    reply(event, 'library:match-applied', { success: false, error: '请先在设置中填写 TMDB API Key' });
                    return;
                }
                const item = store.getItem(payload?.itemId ?? '');
                const tmdbId = Number(payload?.tmdbId);
                if (!item || !Number.isFinite(tmdbId)) {
                    reply(event, 'library:match-applied', { success: false, error: '参数无效' });
                    return;
                }
                const scraper = new LibraryScraper({
                    store,
                    cacheDir: getLibraryCacheDir(),
                    config: settings,
                });
                if (item.kind === 'episode') {
                    if (!item.showId) {
                        throw new Error('该剧集未关联剧集组，无法匹配');
                    }
                    await scraper.applyShowMatch(item.showId, tmdbId);
                } else {
                    await scraper.applyMovieMatch(item.id, tmdbId);
                }
                reply(event, 'library:match-applied', { success: true });
            } catch (error) {
                log.error('[library] 手动匹配失败:', error);
                reply(event, 'library:match-applied', { success: false, error: error instanceof Error ? error.message : String(error) });
            }
        })();
    });

    registerHandler('library:settings-get', (event: IpcMainEvent) => {
        reply(event, 'library:settings-info', { settings: fnConfig.getScraperSettings() });
    });

    registerHandler('library:settings-set', (event: IpcMainEvent, payload: fnConfig.SetScraperSettingsParams = {}) => {
        try {
            fnConfig.setScraperSettings(payload ?? {});
            reply(event, 'library:settings-set', { success: true });
        } catch (error) {
            log.error('[library] 保存刮削设置失败:', error);
            reply(event, 'library:settings-set', { success: false, error: error instanceof Error ? error.message : String(error) });
        }
    });

    log.info('[library] 媒体库插件已初始化');
}

export {
    init
};
