'use strict';
const IPC = window.electronAPI;

let requestSeq = 0;

function send(channel, payload) {
    try {
        IPC.send(channel, payload);
        return true;
    } catch (error) {
        if (window.log) window.log.error('[classic] IPC send failed:', channel, error);
        return false;
    }
}

function onceReply(channel, handler) {
    IPC.once(channel, (_event, data) => handler(data));
}

/** 简单请求/响应封装；同一回复通道并发时按最近请求序号由调用方过滤。 */
function request(channel, payload, replyChannel, timeoutMs = 30000) {
    const requestId = ++requestSeq;
    return new Promise((resolve) => {
        const timer = setTimeout(() => resolve({ error: 'IPC_TIMEOUT', requestId }), timeoutMs);
        onceReply(replyChannel, (data) => {
            clearTimeout(timer);
            resolve(data ?? { error: 'EMPTY_REPLY', requestId });
        });
        send(channel, payload);
    });
}

/**
 * 同一 reply 通道的并发请求会互相消费 once 监听（preload once 语义按通道排队），
 * 因此按回复通道串行化所有请求，保证请求/响应一一对应。
 */
const channelQueues = new Map();

function enqueueByReplyChannel(replyChannel, task) {
    const previous = channelQueues.get(replyChannel) || Promise.resolve();
    const next = previous.then(task, task);
    channelQueues.set(replyChannel, next.then(() => {}, () => {}));
    return next;
}

function requestQueued(channel, payload, replyChannel, timeoutMs = 30000) {
    return enqueueByReplyChannel(replyChannel, () => request(channel, payload, replyChannel, timeoutMs));
}

window.ClassicIPC = { send, onceReply, request, requestQueued, get requestSeq() { return requestSeq; } };
