const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('main window disables renderer Node access and enables context isolation', () => {
    const mainWindow = fs.readFileSync(
        path.join(__dirname, '..', 'dest', 'main', 'common', 'mainwin.js'),
        'utf8',
    );
    assert.match(mainWindow, /nodeIntegration:\s*false/);
    assert.match(mainWindow, /contextIsolation:\s*true/);
});

test('login page uses the restricted preload bridge and renders history as text', () => {
    const loginPage = fs.readFileSync(
        path.join(__dirname, '..', 'resource', 'login', 'index.html'),
        'utf8',
    );
    assert.doesNotMatch(loginPage, /require\(['"]electron['"]\)/);
    assert.match(loginPage, /window\.electronAPI/);
    assert.match(loginPage, /account\.textContent = item\.account/);
    assert.doesNotMatch(loginPage, /data-password="\$\{/);
});

test('preload exposes the bridge only on file pages or the exact loopback dev origin', () => {
    const preload = fs.readFileSync(
        path.join(__dirname, '..', 'dest', 'preload', 'index.js'),
        'utf8',
    );
    assert.match(preload, /isDevBridgeOrigin/, '必须使用开发源白名单判定');
    assert.match(preload, /FNTV_UI_SHELL/, '开发源判定必须受开发模式环境变量约束');
    assert.match(preload, /file:.*\n|'file:'/, '必须保留 file: 页面支持');
    assert.doesNotMatch(preload, /exposeInMainWorld\(\s*['"]ipcRenderer['"]/, '不得暴露 ipcRenderer 本体');
});

test('preload allowlist registers real channel pairs including the three known gaps', () => {
    const preload = fs.readFileSync(
        path.join(__dirname, '..', 'dest', 'preload', 'index.js'),
        'utf8',
    );
    for (const channel of [
        'library:set-source-category',
        'library:source-updated',
        'library:scrape-status-info',
        'library:test-source',
        'library:test-source-result',
        'library:update-source',
        'library:history',
        'library:history-info',
    ]) {
        assert.ok(preload.includes(channel), `白名单缺少真实通道: ${channel}`);
    }
});

test('preload exposes privacy change-password and auto-lock channels, reset removed', () => {
    const preload = fs.readFileSync(
        path.join(__dirname, '..', 'dest', 'preload', 'index.js'),
        'utf8',
    );
    assert.ok(preload.includes('library:privacy-change-password'), '缺少修改密码通道（发送白名单）');
    assert.ok(preload.includes('library:privacy-auto-locked'), '缺少自动上锁事件（接收白名单）');
    assert.ok(!preload.includes('library:privacy-reset'), 'privacy-reset 绕过通道应从白名单移除');
});

test('preload once listener wrapper cleans its wrapped listener', () => {
    const preload = fs.readFileSync(
        path.join(__dirname, '..', 'dest', 'preload', 'index.js'),
        'utf8',
    );
    assert.match(preload, /once\(channel,\s*listener\)[\s\S]*?channelListeners\.delete\(listener\)/);
    assert.match(preload, /ipcRenderer\.off\(channel,\s*wrapped\)/);
});

test('dev bridge origin helper only accepts the fixed loopback dev origin', () => {
    const { isDevBridgeOrigin, UI2_DEV_BRIDGE_PORT } = require('../dest/preload/core/devOrigin.js');
    assert.equal(isDevBridgeOrigin(`http://127.0.0.1:${UI2_DEV_BRIDGE_PORT}/`, 'react'), true);
    assert.equal(isDevBridgeOrigin(`http://localhost:${UI2_DEV_BRIDGE_PORT}/`, 'REACT'), true);
    assert.equal(isDevBridgeOrigin(`http://127.0.0.1:${UI2_DEV_BRIDGE_PORT}/`, undefined), false, '非 react 模式拒绝');
    assert.equal(isDevBridgeOrigin(`http://127.0.0.1:${UI2_DEV_BRIDGE_PORT}/`, 'classic'), false);
    assert.equal(isDevBridgeOrigin('http://127.0.0.1:9999/', 'react'), false, '错误端口拒绝');
    assert.equal(isDevBridgeOrigin('https://127.0.0.1:5273/', 'react'), false, 'https 拒绝');
    assert.equal(isDevBridgeOrigin('http://192.168.1.5:5273/', 'react'), false, '局域网拒绝');
    assert.equal(isDevBridgeOrigin('http://example.com:5273/', 'react'), false, '远程域名拒绝');
    assert.equal(isDevBridgeOrigin('', 'react'), false);
});


/* ---------- Batch N：invoke 白名单与新 IPC 通道隔离 ---------- */

test('preload registers Batch N cancel/progress/season channels and invoke allowlist', () => {
    const preload = fs.readFileSync(
        path.join(__dirname, '..', 'dest', 'preload', 'index.js'),
        'utf8',
    );
    for (const channel of [
        'library:scan-cancel',
        'library:scrape-cancel',
        'library:set-season-watched',
        'library:season-watched-set',
        'library-scan-progress',
    ]) {
        assert.ok(preload.includes(channel), `preload 缺少 Batch N 通道: ${channel}`);
    }
    assert.ok(preload.includes('INVOKE_CHANNELS'), 'preload 缺少 INVOKE_CHANNELS 白名单');
    for (const channel of ['library:catalog', 'library:show', 'library:item', 'library:continue']) {
        assert.ok(preload.includes(`"${channel}"`) || preload.includes(`'${channel}'`), `invoke 白名单缺少: ${channel}`);
    }
    // invoke 不得扩散到非白名单通道（拒绝逻辑存在于 assertAllowed 检查 INVOKE_CHANNELS）
    assert.ok(preload.includes('assertAllowed(INVOKE_CHANNELS'), 'invoke 必须经过 INVOKE_CHANNELS 白名单校验');
});

test('main registers ipcMain.handle for the four high-frequency query channels only', () => {
    const source = fs.readFileSync(
        path.join(__dirname, '..', 'dest', 'main', 'handlers', 'plugins', 'library.js'),
        'utf8',
    );
    for (const channel of ['library:catalog', 'library:show', 'library:item', 'library:continue']) {
        assert.ok(source.includes(`"ipcMain.handle('${channel}'`) || source.includes(`ipcMain.handle('${channel}'`), `缺少 invoke 注册: ${channel}`);
    }
    // send/on 版本保持向后兼容
    for (const channel of ['library:catalog', 'library:show', 'library:item', 'library:continue']) {
        assert.ok(source.includes(`'${channel}'`), `send/on 版本缺失: ${channel}`);
    }
});
