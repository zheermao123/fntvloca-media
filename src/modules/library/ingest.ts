import path from 'path';
import * as log from '../logger';
import type { LibraryStore } from './store';
import type { ScanResult } from './scanner';
import { buildShowKey, parseVideoName } from './parser';
import { resolveFolderEpisodeContext, isExtraMaterial, isNoisyNonEpisodeName } from './episodeContext';
import { folderNameFromPath } from './sourceCategory';
import { findPosterForVideo, loadNfoMetadata } from './nfo';
import type { LibraryItem } from './types';

export type IngestOptions = {
    readNfo?: boolean;
};

export type IngestSummary = {
    added: number;
    updated: number;
    removed: number;
    skipped: number;
};

type NameParseResult = ReturnType<typeof parseVideoName>;

function originalTitleOf(filePath: string): string {
    const base = path.basename(filePath, path.extname(filePath));
    return base.replace(/[._]+/g, ' ').replace(/\s+/g, ' ').trim();
}

/** 相对源根目录的目录链（不含文件名），支持本地路径与 URL */
function relativeDirsOf(filePath: string, rootPath: string): string[] {
    let relative = filePath;
    if (rootPath.length > 0 && filePath.startsWith(rootPath)) {
        relative = filePath.slice(rootPath.length);
    }
    const segments = relative
        .replace(/\\/g, '/')
        .split('/')
        .filter((segment) => segment.length > 0);
    segments.pop();
    return segments;
}

const naturalCollator = new Intl.Collator(['zh-Hans-CN', 'en'], { numeric: true, sensitivity: 'base' });

/** 隐私源"根剧集"分组键占位（源根散文件合并为以源名命名的剧集） */
const PRIVATE_ROOT_GROUP = '__root__';

function relativePathOf(filePath: string, rootPath: string): string {
    let relative = filePath;
    if (rootPath.length > 0 && filePath.startsWith(rootPath)) {
        relative = filePath.slice(rootPath.length);
    }
    return relative.replace(/\\/g, '/').replace(/^\/+/, '');
}

/** 隐私源分组键：加命名空间隔离，避免与公开库同名剧混合 */
export function privateFolderGroupKey(sourceId: string, folder: string): string {
    return `private|${sourceId}|${folder}`;
}

async function enrichWithNfo(videoPath: string, parsed: NameParseResult): Promise<Partial<LibraryItem>> {
    const enrich: Partial<LibraryItem> = {};
    try {
        const meta = await loadNfoMetadata(videoPath);
        if (meta) {
            if (meta.title) {
                enrich.title = meta.title;
            }
            if (meta.plot) {
                enrich.overview = meta.plot;
            }
            if (meta.rating !== null) {
                enrich.rating = meta.rating;
            }
            if (meta.runtime !== null) {
                enrich.runtime = meta.runtime;
            }
            if (meta.tmdbId) {
                enrich.tmdbId = meta.tmdbId;
            }
            if (meta.year !== null) {
                enrich.year = meta.year;
            }
            if (meta.season !== null && parsed.season === null) {
                enrich.season = meta.season;
            }
            if (meta.episode !== null && parsed.episode === null) {
                enrich.episode = meta.episode;
            }
            if (meta.title || meta.plot || meta.tmdbId) {
                enrich.metadataSource = 'nfo';
            }
        }
        const poster = await findPosterForVideo(videoPath);
        if (poster) {
            enrich.posterPath = poster;
        }
    } catch (error) {
        log.w('[library] nfo enrich failed for', videoPath, error);
    }
    return enrich;
}

/** 新增/变更文件在事务外的并发读取度（NFO + 本地海报） */
export const INGEST_READ_CONCURRENCY = 6;

export async function ingestScanResult(
    store: LibraryStore,
    sourceId: string,
    scan: ScanResult,
    options?: IngestOptions
): Promise<IngestSummary> {
    const readNfo = options?.readNfo !== false;
    const summary: IngestSummary = { added: 0, updated: 0, removed: 0, skipped: 0 };
    const showIdsByGroupKey = new Map<string, string>();
    const keptIds = new Set<string>();
    const sourceInfo = store.getSource(sourceId);
    const sourceRoot = sourceInfo?.config.rootPath ?? sourceInfo?.config.url ?? '';
    const isPrivateSource = sourceInfo?.config.private === '1';
    const privateSourceName = sourceInfo?.name?.trim() || folderNameFromPath(sourceRoot) || '隐私源';

    // 隐私源：预先按"第一层文件夹"分组并按相对路径自然排序，确定稳定的集号
    const privateEpisodeIndex = new Map<string, number>();
    if (isPrivateSource) {
        const groups = new Map<string, string[]>();
        for (const scanned of scan.files) {
            if (parseVideoName(path.basename(scanned.path)).isSample) {
                continue;
            }
            // 源根散文件归入"根剧集"（以源名命名），子文件夹各自成剧
            const folder = relativeDirsOf(scanned.path, sourceRoot)[0] ?? PRIVATE_ROOT_GROUP;
            const list = groups.get(folder);
            if (list) {
                list.push(scanned.path);
            } else {
                groups.set(folder, [scanned.path]);
            }
        }
        for (const list of groups.values()) {
            list.sort((a, b) => naturalCollator.compare(relativePathOf(a, sourceRoot), relativePathOf(b, sourceRoot)));
            list.forEach((filePath, index) => privateEpisodeIndex.set(filePath, index + 1));
        }
    }

    // 每目录视频数量：用于区分"剧集文件夹"与"单片电影文件夹"
    const videosPerDir = new Map<string, number>();
    for (const scanned of scan.files) {
        const dir = path.dirname(scanned.path);
        videosPerDir.set(dir, (videosPerDir.get(dir) ?? 0) + 1);
    }

    // ---- 阶段一（事务外）：解析文件名并按有限并发读取 NFO / 本地海报 ----
    type PendingEntry = {
        file: (typeof scan.files)[number];
        parsed: NameParseResult;
        enrich: Partial<LibraryItem>;
    };
    const pending: PendingEntry[] = [];
    for (const file of scan.files) {
        const fileName = path.basename(file.path);
        const parsed = parseVideoName(fileName);
        if (parsed.isSample || (!isPrivateSource && isExtraMaterial(fileName))) {
            summary.skipped += 1;
            continue;
        }

        const previous = store.getItemByPath(sourceId, file.path);
        if (previous && previous.fileSize === file.size && previous.mtime === file.mtime) {
            // 文件事实未变化：跳过 NFO/海报读取与 upsert，避免无意义 I/O。
            keptIds.add(previous.id);
            continue;
        }
        pending.push({ file, parsed, enrich: {} });
    }

    let cursor = 0;
    const readers = Array.from(
        { length: Math.min(INGEST_READ_CONCURRENCY, Math.max(1, pending.length)) },
        async () => {
            while (cursor < pending.length) {
                const entry = pending[cursor];
                cursor += 1;
                try {
                    if (isPrivateSource) {
                        const poster = await findPosterForVideo(entry.file.path).catch(() => null);
                        if (poster) {
                            entry.enrich.posterPath = poster;
                        }
                    } else if (readNfo) {
                        entry.enrich = await enrichWithNfo(entry.file.path, entry.parsed);
                    }
                } catch (error) {
                    log.w('[library] ingest read failed for', entry.file.path, error);
                }
            }
        }
    );
    await Promise.all(readers);

    // ---- 阶段二（单事务）：批量 upsert + 末尾清理，消除逐条 fsync 开销 ----
    store.runInTransaction(() => {
        for (const entry of pending) {
            const file = entry.file;
            const parsed = entry.parsed;
            const enrich = entry.enrich;

            // 隐私源：严格按文件夹聚合（第一层文件夹 = 一部"剧集"，标题=文件夹名，集号按文件名自然序）；
            // 源根散文件归入"以源名命名"的剧集（一个隐私源 = 一部剧）。
            // 不做命名解析、不做花絮过滤、不读 NFO/不联网刮削；仅使用本地同名封面图。
            if (isPrivateSource) {
                const poster = enrich.posterPath ?? null;
                const folder = relativeDirsOf(file.path, sourceRoot)[0] ?? null;
                const groupName = folder ?? privateSourceName;
                const groupKey = privateFolderGroupKey(sourceId, folder ?? PRIVATE_ROOT_GROUP);
                let privateShowId = showIdsByGroupKey.get(groupKey) ?? null;
                if (!privateShowId) {
                    privateShowId = store.upsertShow({ sourceId, groupKey, title: groupName, year: null }).show.id;
                    showIdsByGroupKey.set(groupKey, privateShowId);
                }
                const { item, created } = store.upsertItem({
                    sourceId,
                    kind: 'episode',
                    showId: privateShowId,
                    title: groupName,
                    originalTitle: originalTitleOf(file.path),
                    year: null,
                    season: 1,
                    episode: privateEpisodeIndex.get(file.path) ?? 1,
                    episodeTitle: originalTitleOf(file.path),
                    filePath: file.path,
                    fileSize: file.size,
                    mtime: file.mtime,
                    resolution: parsed.resolution,
                });
                if (poster) {
                    store.updateItemMetadata(item.id, { posterPath: poster });
                }
                // 只有文件事实（大小/修改时间）变化才计“更新”；纯元数据刷新不算。
                if (created) {
                    summary.added += 1;
                } else {
                    summary.updated += 1;
                }
                keptIds.add(item.id);
                continue;
            }

            // 文件夹感知：剧名取目录、季号取季目录、集数取文件名数字（Kodi/Jellyfin 惯例），
            // 解析不出剧集特征时回退为文件名解析（电影、根目录文件等）。
            const folderCtx = resolveFolderEpisodeContext(relativeDirsOf(file.path, sourceRoot), path.basename(file.path), {
                folderVideoCount: videosPerDir.get(path.dirname(file.path)) ?? 0,
            });
            // 方括号发布命名（如 [DBD-Raws][Kaijuu 8 Gou][01][1080P]）清洗后文件名为空，
            // 但只要目录能推导出剧名（folderCtx）就仍然有效；两者都没有才跳过。
            if (parsed.title.length === 0 && (folderCtx === null || folderCtx.showTitle.length === 0)) {
                summary.skipped += 1;
                continue;
            }

            let showId: string | null = null;
            let title = folderCtx ? folderCtx.showTitle : parsed.title;
            let year = folderCtx ? (folderCtx.year ?? parsed.year) : parsed.year;
            let season = folderCtx ? folderCtx.season : parsed.season;
            let episode = folderCtx ? folderCtx.episode : parsed.episode;
            if (!folderCtx && episode !== null && isNoisyNonEpisodeName(path.basename(file.path))) {
                episode = null;
            }

            if (episode !== null) {
                // 分组键只使用目录派生年份：文件名里的年份（如 "一人之下 2026.S06E01"）不参与分组，避免同剧按季拆散
                const keyYear = folderCtx ? folderCtx.year : null;
                const groupKey = buildShowKey(title, keyYear);
                let cachedShowId = showIdsByGroupKey.get(groupKey);
                if (!cachedShowId) {
                    const result = store.upsertShow({
                        sourceId,
                        groupKey,
                        title,
                        year,
                    });
                    cachedShowId = result.show.id;
                    showIdsByGroupKey.set(groupKey, cachedShowId);
                }
                showId = cachedShowId;
            }

            if (enrich.title) {
                title = enrich.title;
            }
            if (enrich.year !== undefined && enrich.year !== null) {
                year = enrich.year;
            }

            const { item, created } = store.upsertItem({
                sourceId,
                kind: episode !== null ? 'episode' : 'movie',
                showId,
                title,
                originalTitle: originalTitleOf(file.path),
                year,
                season: enrich.season ?? season,
                episode: enrich.episode ?? episode,
                episodeTitle: parsed.episodeTitle,
                filePath: file.path,
                fileSize: file.size,
                mtime: file.mtime,
                resolution: parsed.resolution,
            });

            const hasEnrichment =
                enrich.title !== undefined ||
                enrich.overview !== undefined ||
                enrich.rating !== undefined ||
                enrich.runtime !== undefined ||
                enrich.tmdbId !== undefined ||
                enrich.posterPath !== undefined;
            if (hasEnrichment) {
                store.updateItemMetadata(item.id, enrich);
            }

            // 只有文件事实（大小/修改时间）变化才计“更新”；纯元数据刷新不算。
            // 走到这里说明文件事实必然变化（未变更文件在阶段一已跳过）。
            if (created) {
                summary.added += 1;
            } else {
                summary.updated += 1;
            }
            keptIds.add(item.id);
        }

        const removed = store.removeItemsExcept(sourceId, [...keptIds]);
        summary.removed = removed.length;

        const source = store.getSource(sourceId);
        if (source) {
            store.updateSource({ ...source, lastScanAt: Date.now() });
        }
    });

    log.i(
        `[library] ingest source=${sourceId} added=${summary.added} updated=${summary.updated} removed=${summary.removed} skipped=${summary.skipped}`
    );
    return summary;
}
