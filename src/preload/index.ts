import * as fs from 'fs';
import * as path from 'path';
import { contextBridge, ipcRenderer, shell } from 'electron';

import { HookType, runHooks } from './core/hooks';
import { isDevBridgeOrigin } from './core/devOrigin';

// 导入渲染进程日志模块
import preloadLogger from './core/logger';

const SEND_CHANNELS = new Set([
    'login', 'delete-history-item', 'clear-history', 'get-config',
    'get-version', 'check-update', 'get-download-proxy', 'get-play-button-config',
    'set-download-proxy', 'set-play-button-config',
    'play-library-item',
    'window-minimize', 'window-maximize', 'window-close',
    'library:pick-folder', 'library:add-source', 'library:list-sources',
    'library:remove-source', 'library:scan', 'library:items', 'library:item',
    'library:continue', 'library:set-watched', 'library:scrape',
    'library:set-favorite',
    'library:scrape-status', 'library:settings-get', 'library:settings-set',
    'library:scrape-item', 'library:search-tmdb', 'library:apply-match',
    'library:catalog', 'library:show',
    'library:set-source-category',
    'library:ui-prefs-get', 'library:ui-prefs-set', 'library:open-in-folder',
    'library:test-source', 'library:update-source', 'library:history',
    'library:scan-cancel', 'library:scrape-cancel', 'library:set-season-watched',
    'library:privacy-begin', 'library:privacy-set-password', 'library:privacy-unlock',
    'library:privacy-lock', 'library:privacy-change-password',
]);
/** 受控 invoke/handle 通道：高频查询走请求-响应语义，避免 send/once 竞态覆盖 */
const INVOKE_CHANNELS = new Set([
    'library:catalog', 'library:show', 'library:item', 'library:continue',
]);
const RECEIVE_CHANNELS = new Set([
    'config-data', 'history-item-deleted', 'login-error', 'login-success',
    'version-info', 'update-status', 'download-proxy-info', 'play-button-config-info',
    'download-proxy-set', 'play-button-config-set',
    'library:pick-folder-result', 'library:source-added', 'library:sources-info',
    'library:source-removed', 'library:scan-done', 'library:items-info',
    'library:item-info', 'library:continue-info', 'library:watched-set',
    'library:favorite-set',
    'library:scrape-started', 'library-scrape-progress', 'library-scrape-done',
    'library-playback-ended', 'play-library-item-result',
    'library:settings-info', 'library:settings-set',
    'library:search-results', 'library:match-applied',
    'library:catalog-info', 'library:show-info',
    'library:source-updated', 'library:scrape-status-info',
    'library:test-source-result', 'library:history-info',
    'library:privacy-state', 'library:privacy-result',
    'library:ui-prefs-info', 'library:open-folder-done',
    'library-scan-progress', 'library:season-watched-set',
    'library:privacy-auto-locked',
]);
type PageListener = (...args: unknown[]) => void;
const listenerWrappers = new Map<string, Map<PageListener, (...args: unknown[]) => void>>();

function assertAllowed(channels: Set<string>, channel: string): void {
    if (!channels.has(channel)) throw new Error(`IPC channel not allowed: ${channel}`);
}

function wrapListener(channel: string, listener: PageListener): (...args: unknown[]) => void {
    const wrapped = (_event: unknown, ...args: unknown[]) => listener(undefined, ...args);
    let channelListeners = listenerWrappers.get(channel);
    if (!channelListeners) {
        channelListeners = new Map();
        listenerWrappers.set(channel, channelListeners);
    }
    channelListeners.set(listener, wrapped);
    return wrapped;
}

/**
 * 是否向当前页面暴露桥接 API：
 * - file: 页面（登录页 / classic 媒体库）始终允许；
 * - 仅开发启动器显式指定的 loopback Vite origin（FNTV_UI_SHELL=react 且 127.0.0.1|localhost:5273）允许；
 * - 其他任何页面（https、局域网、远程、错误端口）一律不暴露。
 */
function shouldExposeBridge(): boolean {
    if (window.location.protocol === 'file:') {
        return true;
    }
    return isDevBridgeOrigin(window.location.href, process.env.FNTV_UI_SHELL);
}

function exposePageApi(): void {
    if (!shouldExposeBridge()) return;

    const api = {
        send(channel: string, ...args: unknown[]) {
            assertAllowed(SEND_CHANNELS, channel);
            ipcRenderer.send(channel, ...args);
        },
        on(channel: string, listener: PageListener) {
            assertAllowed(RECEIVE_CHANNELS, channel);
            ipcRenderer.on(channel, wrapListener(channel, listener));
        },
        once(channel: string, listener: PageListener) {
            assertAllowed(RECEIVE_CHANNELS, channel);
            let channelListeners = listenerWrappers.get(channel);
            if (!channelListeners) {
                channelListeners = new Map();
                listenerWrappers.set(channel, channelListeners);
            }
            const wrapped = (_event: unknown, ...args: unknown[]) => {
                ipcRenderer.off(channel, wrapped);
                channelListeners.delete(listener);
                listener(undefined, ...args);
            };
            channelListeners.set(listener, wrapped);
            ipcRenderer.once(channel, wrapped);
        },
        off(channel: string, listener: PageListener) {
            assertAllowed(RECEIVE_CHANNELS, channel);
            const wrapped = listenerWrappers.get(channel)?.get(listener);
            if (!wrapped) return;
            ipcRenderer.off(channel, wrapped);
            listenerWrappers.get(channel)?.delete(listener);
        },
        async invoke(channel: string, payload?: unknown) {
            assertAllowed(INVOKE_CHANNELS, channel);
            return ipcRenderer.invoke(channel, payload);
        },
        async openExternal(url: string) {
            const target = new URL(url);
            if (target.protocol !== 'https:' || target.hostname !== 'github.com') {
                throw new Error('仅允许打开 GitHub HTTPS 链接');
            }
            await shell.openExternal(target.toString());
        },
        platform: process.platform,
    };

    contextBridge.exposeInMainWorld('electronAPI', api);
    contextBridge.exposeInMainWorld('log', preloadLogger);
    contextBridge.exposeInMainWorld('logger', preloadLogger);
}

exposePageApi();

// 自动加载插件
const pluginsDir = path.join(__dirname, 'plugins');
fs.readdirSync(pluginsDir).forEach((file: string) => {
    if (file.endsWith('.js')) {
        require(path.join(pluginsDir, file));
    }
});

function initInjector(): void {
    if (document.readyState !== 'loading') {
        runHooks(HookType.OnReady);
    } else {
        document.addEventListener('DOMContentLoaded', () => {
            runHooks(HookType.OnReady);
            const observer = new MutationObserver(() => runHooks(HookType.OnDomChange));
            observer.observe(document.body, { childList: true, subtree: true });
        });
    }
}

initInjector();
