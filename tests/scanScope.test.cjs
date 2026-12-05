const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const { selectScanTargets } = require(
    path.join(__dirname, '..', 'dest', 'modules', 'library', 'scanScope.js')
);

function source(id, { private: isPrivate = false, type = 'local' } = {}) {
    return {
        id,
        type,
        name: id,
        config: isPrivate ? { rootPath: `E:/media/${id}`, private: '1' } : { rootPath: `E:/media/${id}` },
        createdAt: 1,
        lastScanAt: null,
    };
}

test('scan scope keeps public-only targets while privacy is locked', () => {
    const result = selectScanTargets({
        sources: [source('public-1'), source('private-1', { private: true })],
        privacyUnlocked: false,
    });
    assert.deepEqual(result, { sourceIds: ['public-1'], scope: 'public' });
});

test('scan scope uses private-only targets while privacy is unlocked', () => {
    const result = selectScanTargets({
        sources: [source('public-1'), source('private-1', { private: true })],
        privacyUnlocked: true,
    });
    assert.deepEqual(result, { sourceIds: ['private-1'], scope: 'private' });
});

test('locked scan rejects a private source by id', () => {
    const result = selectScanTargets({
        sources: [source('private-1', { private: true })],
        sourceId: 'private-1',
        privacyUnlocked: false,
    });
    assert.deepEqual(result, { error: '需要解锁隐私模式' });
});

test('unlocked scan allows a private source by id', () => {
    const result = selectScanTargets({
        sources: [source('private-1', { private: true })],
        sourceId: 'private-1',
        privacyUnlocked: true,
    });
    assert.deepEqual(result, { sourceIds: ['private-1'], scope: 'private' });
});

test('default scan scope includes WebDAV sources', () => {
    const result = selectScanTargets({
        sources: [source('local-1'), source('dav-1', { type: 'webdav' })],
        privacyUnlocked: false,
    });
    assert.deepEqual(result, { sourceIds: ['local-1', 'dav-1'], scope: 'public' });
});

test('default scan scope respects autoScan=0', () => {
    const result = selectScanTargets({
        sources: [
            source('local-1'),
            { ...source('dav-1', { type: 'webdav' }), config: { rootPath: 'E:/media/dav-1', autoScan: '0' } },
        ],
        privacyUnlocked: false,
    });
    assert.deepEqual(result, { sourceIds: ['local-1'], scope: 'public' });
});

test('scan scope rejects unknown source ids', () => {
    const result = selectScanTargets({
        sources: [source('public-1')],
        sourceId: 'missing',
        privacyUnlocked: false,
    });
    assert.deepEqual(result, { error: '媒体源不存在' });
});
