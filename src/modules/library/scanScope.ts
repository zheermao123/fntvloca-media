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
 * 默认全扫覆盖 local + webdav 两类源；慢速 WebDAV 源可在源配置中
 * 以 autoScan: '0' 显式排除出默认全量扫描。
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
