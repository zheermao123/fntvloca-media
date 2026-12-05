const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
    hashPrivacyPassword,
    verifyPrivacyPassword,
    isValidPrivacyPassword,
    changePrivacyPassword,
    setPrivacyUnlocked,
    isPrivacyUnlocked,
    takeContinueByVisibility,
    PRIVACY_PASSWORD_MIN_LENGTH,
} = require('../dest/modules/library/privacy');
const { createJsonLibraryStore } = require('../dest/modules/library/store');
const { buildCatalogPage } = require('../dest/modules/library/catalog');
const { makeTmpDir } = require('./helpers/tmpRoot.cjs');

function tmpDir() {
    return makeTmpDir('fntv-privacy-');
}

test('privacy password hash/verify roundtrip and validity rules', () => {
    const hash = hashPrivacyPassword('secret123');
    assert.ok(hash.startsWith('scrypt$'));
    assert.equal(verifyPrivacyPassword('secret123', hash), true);
    assert.equal(verifyPrivacyPassword('wrong', hash), false);
    assert.equal(verifyPrivacyPassword('secret123', null), false);
    assert.equal(isValidPrivacyPassword('abc'), false, `少于 ${PRIVACY_PASSWORD_MIN_LENGTH} 位拒绝`);
    assert.equal(isValidPrivacyPassword('abcd'), true);
    assert.equal(isValidPrivacyPassword(12345), false);
});

test('changePrivacyPassword requires unlocked + correct old password + valid new', () => {
    const currentHash = hashPrivacyPassword('old-pass');
    // 未解锁：拒绝
    assert.deepEqual(
        { ok: changePrivacyPassword({ oldPassword: 'old-pass', newPassword: 'new-pass', currentHash, unlocked: false }).ok },
        { ok: false }
    );
    // 原密码错误：拒绝并要求延迟回包
    const wrongOld = changePrivacyPassword({ oldPassword: 'nope', newPassword: 'new-pass', currentHash, unlocked: true });
    assert.equal(wrongOld.ok, false);
    assert.equal(wrongOld.error, '原密码错误');
    assert.equal(wrongOld.delayMs, 1000);
    // 新密码过短：拒绝
    const weak = changePrivacyPassword({ oldPassword: 'old-pass', newPassword: 'ab', currentHash, unlocked: true });
    assert.equal(weak.ok, false);
    assert.equal(weak.error, `新密码至少 ${PRIVACY_PASSWORD_MIN_LENGTH} 位`);
    // 无已存哈希：拒绝
    assert.equal(changePrivacyPassword({ oldPassword: 'x', newPassword: 'abcd', currentHash: null, unlocked: true }).ok, false);
    // 合法：生成可验证的新哈希
    const ok = changePrivacyPassword({ oldPassword: 'old-pass', newPassword: 'new-pass', currentHash, unlocked: true });
    assert.equal(ok.ok, true);
    assert.notEqual(ok.hash, currentHash);
    assert.equal(verifyPrivacyPassword('new-pass', ok.hash), true);
    assert.equal(verifyPrivacyPassword('old-pass', ok.hash), false);
});

test('unlocked state is in-memory only and resettable', () => {
    setPrivacyUnlocked(false);
    assert.equal(isPrivacyUnlocked(), false);
    setPrivacyUnlocked(true);
    assert.equal(isPrivacyUnlocked(), true);
    setPrivacyUnlocked(false);
    assert.equal(isPrivacyUnlocked(), false);
});

test('catalog visibility: private entries never leak into public queries', () => {
    const dir = tmpDir();
    const store = createJsonLibraryStore(path.join(dir, 'db.json'));
    try {
        const pub = store.addSource({ type: 'local', name: 'Public', config: { rootPath: 'D:/pub' } });
        const priv = store.addSource({ type: 'local', name: 'Hidden', config: { rootPath: 'D:/hidden', private: '1' } });
        store.upsertItem({ sourceId: pub.id, kind: 'movie', showId: null, title: 'Public Movie', filePath: 'D:/pub/a.mkv', fileSize: 1, mtime: 1 });
        store.upsertItem({ sourceId: priv.id, kind: 'movie', showId: null, title: 'Hidden Movie', filePath: 'D:/hidden/a.mkv', fileSize: 1, mtime: 1 });
        const publicPage = buildCatalogPage(store, { visibility: 'public' });
        assert.equal(publicPage.total, 1);
        assert.equal(publicPage.entries[0].item.title, 'Public Movie');
        const privatePage = buildCatalogPage(store, { visibility: 'private' });
        assert.equal(privatePage.total, 1);
        assert.equal(privatePage.entries[0].item.title, 'Hidden Movie');
    } finally {
        store.close();
    }
});

test('continue visibility splits public and private candidates', () => {
    const pubSource = { id: 'pub' };
    const privSource = { id: 'priv' };
    const entries = [
        { item: { sourceId: pubSource.id } },
        { item: { sourceId: privSource.id } },
        { item: { sourceId: privSource.id } },
    ];
    const privateIds = new Set([privSource.id]);
    assert.equal(takeContinueByVisibility(entries, privateIds, true, 10).length, 2);
    assert.equal(takeContinueByVisibility(entries, privateIds, false, 10).length, 1);
});

test('privacy gates are present in the compiled library handler', () => {
    const source = fs.readFileSync(
        path.join(__dirname, '..', 'dest', 'main', 'handlers', 'plugins', 'library.js'),
        'utf8',
    );
    // add-source：未解锁不能创建隐私源
    assert.ok(source.includes('需要解锁隐私模式后才能添加隐私源'));
    // remove-source / set-source-category / set-watched：隐私门禁
    assert.ok(source.includes('需要解锁隐私模式'));
    // items：隐私条目仅在显式请求且解锁时返回
    assert.ok(source.includes('wantPrivate && unlocked'), 'library:items 缺少隐私门禁过滤');
    // change-password 使用共享校验；privacy-reset 已移除（防绕过）
    assert.ok(source.includes('changePrivacyPassword'));
    assert.ok(!source.includes('library:privacy-reset'), 'privacy-reset 通道应已移除');
    // 自动上锁事件由 main 发出
    const mainTs = fs.readFileSync(
        path.join(__dirname, '..', 'dest', 'main', 'main.js'),
        'utf8',
    );
    assert.ok(mainTs.includes('library:privacy-auto-locked'), 'main 缺少自动上锁事件');
    assert.ok(mainTs.includes('lock-screen'), 'main 未监听锁屏');
});
