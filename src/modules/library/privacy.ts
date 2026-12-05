import crypto from 'crypto';

/**
 * 隐私模式密码：仅保存 scrypt 加盐哈希（不可逆），不保存明文。
 * 说明：隐私模式是"界面隐藏级"隐私（内容未加密），用于避免媒体在正常界面暴露。
 */
const SCRYPT_N = 16384;
const SCRYPT_KEYLEN = 64;
const SALT_BYTES = 16;

export const PRIVACY_PASSWORD_MIN_LENGTH = 4;

/** 解锁状态只存内存：退出隐私模式或重启应用即失效 */
let privacyUnlocked = false;

export function isPrivacyUnlocked(): boolean {
    return privacyUnlocked;
}

export function setPrivacyUnlocked(value: boolean): void {
    privacyUnlocked = value;
}

/** "继续观看"返回条数上限 */
export const CONTINUE_LIST_LIMIT = 20;
/** 取数扫描窗口：先多取再按可见性过滤，保证两种模式互不影响（隐私内容不得挤掉公开候选） */
export const CONTINUE_SCAN_LIMIT = 500;

/**
 * 按可见性裁剪"继续观看"列表：
 * 先按可见性过滤，再截取上限 —— 保证隐私模式与正常模式的列表互不影响。
 */
export function takeContinueByVisibility<T extends { item: { sourceId: string } }>(
    entries: readonly T[],
    privateSourceIds: ReadonlySet<string>,
    wantPrivate: boolean,
    limit: number
): T[] {
    return entries.filter((entry) => privateSourceIds.has(entry.item.sourceId) === wantPrivate).slice(0, limit);
}

/**
 * "继续观看"进度前沿：该剧观看记录条目中 (season, episode) 序号最大的一条。
 * 只需传入该剧"有观看活动"的条目，无需逐集查询全部剧集状态。
 */
export function pickContinueFrontier<T extends { item: { season: number | null; episode: number | null } }>(
    entries: readonly T[]
): T | null {
    let frontier: T | null = null;
    for (const entry of entries) {
        if (!frontier) {
            frontier = entry;
            continue;
        }
        const a = frontier.item;
        const b = entry.item;
        const seasonA = a.season ?? 0;
        const seasonB = b.season ?? 0;
        if (seasonB > seasonA || (seasonB === seasonA && (b.episode ?? 0) > (a.episode ?? 0))) {
            frontier = entry;
        }
    }
    return frontier;
}

/** 前沿是否已看完（已看标记，或进度 ≥98%） */
export function isContinueFrontierDone(state: { watched: boolean; positionTs: number; durationTs: number }): boolean {
    return state.watched || (state.durationTs > 0 && state.positionTs >= 0.98 * state.durationTs);
}

export function isValidPrivacyPassword(password: unknown): password is string {
    return typeof password === 'string' && password.trim().length >= PRIVACY_PASSWORD_MIN_LENGTH;
}

export function hashPrivacyPassword(password: string): string {
    const salt = crypto.randomBytes(SALT_BYTES);
    const derived = crypto.scryptSync(password, salt, SCRYPT_KEYLEN, { N: SCRYPT_N });
    return `scrypt$${SCRYPT_N}$${salt.toString('base64')}$${derived.toString('base64')}`;
}

export function verifyPrivacyPassword(password: string, stored: string | null | undefined): boolean {
    if (typeof password !== 'string' || password.length === 0 || !stored) {
        return false;
    }
    const parts = stored.split('$');
    if (parts.length !== 4 || parts[0] !== 'scrypt') {
        return false;
    }
    const n = Number(parts[1]);
    if (!Number.isFinite(n) || n <= 0) {
        return false;
    }
    const salt = Buffer.from(parts[2], 'base64');
    const expected = Buffer.from(parts[3], 'base64');
    if (salt.length === 0 || expected.length === 0) {
        return false;
    }
    const derived = crypto.scryptSync(password, salt, expected.length, { N: n });
    return derived.length === expected.length && crypto.timingSafeEqual(derived, expected);
}

export type PrivacyPasswordChangeResult =
    | { ok: true; hash: string }
    | { ok: false; error: string; /** 原密码错误时主进程延迟回包，防爆破 */ delayMs?: number };

/**
 * 修改隐私密码的核心校验（无副作用；哈希写入由调用方完成）：
 * 必须同时满足 已解锁 + 原密码校验通过 + 新密码合法。
 */
export function changePrivacyPassword(params: {
    oldPassword?: unknown;
    newPassword?: unknown;
    currentHash: string | null | undefined;
    unlocked: boolean;
}): PrivacyPasswordChangeResult {
    if (!params.unlocked) {
        return { ok: false, error: '需要先解锁隐私模式' };
    }
    if (!params.currentHash) {
        return { ok: false, error: '尚未设置隐私密码' };
    }
    const oldPassword = typeof params.oldPassword === 'string' ? params.oldPassword : '';
    if (!verifyPrivacyPassword(oldPassword, params.currentHash)) {
        return { ok: false, error: '原密码错误', delayMs: 1000 };
    }
    if (!isValidPrivacyPassword(params.newPassword)) {
        return { ok: false, error: `新密码至少 ${PRIVACY_PASSWORD_MIN_LENGTH} 位` };
    }
    return { ok: true, hash: hashPrivacyPassword(params.newPassword) };
}
