import type { SourceConfig } from './types';
import { isPrivateSource } from './sourceCategory';

export type ScanScope = 'public' | 'private';

export type ScanScopeInput = {
    sources: SourceConfig[];
    sourceId?: string;
    privacyUnlocked: boolean;
};

export type ScanScopeResult =
    | { sourceIds: string[]; scope: ScanScope }
    | { error: string };

/**
 * 扫描范围只由主进程隐私状态决定，不信任渲染端传入的 scope。
 * 默认全扫沿用既有约束：仅处理本地源，WebDAV 需在源管理页显式扫描。
 */
export function selectScanTargets(input: ScanScopeInput): ScanScopeResult {
    if (typeof input?.sourceId === 'string' && input.sourceId.trim().length > 0) {
        const target = input.sources.find((source) => source.id === input.sourceId);
        if (!target) {
            return { error: '媒体源不存在' };
        }
        if (isPrivateSource(target) && !input.privacyUnlocked) {
            return { error: '需要解锁隐私模式' };
        }
        return {
            sourceIds: [target.id],
            scope: isPrivateSource(target) ? 'private' : 'public',
        };
    }

    const scope: ScanScope = input?.privacyUnlocked ? 'private' : 'public';
    const sourceIds = (input?.sources ?? [])
        .filter(
            (source) =>
                (source.type === 'local' || source.type === 'webdav') &&
                source.config?.autoScan !== '0' &&
                isPrivateSource(source) === (scope === 'private')
        )
        .map((source) => source.id);
    return { sourceIds, scope };
}
