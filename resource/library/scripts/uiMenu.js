'use strict';

/**
 * iOS UIMenu 风格毛玻璃下拉：替代原生 <select>（M1 工具栏要求）。
 * 下拉列表传送到 document.body 并以 position: fixed 定位：
 * 工具栏 / 弹窗容器的 overflow 与 backdrop-filter（会形成 fixed 包含块）都不会再裁剪菜单。
 * createUiMenu({ items, value, onChange }) → { el, setItems, setValue }
 */

const liveLists = new Set();

/** 清理触发器已被移除的菜单列表（弹窗每次重渲染都会重建菜单） */
function sweepDetachedLists() {
    for (const entry of liveLists) {
        if (!entry.trigger.isConnected) {
            entry.list.remove();
            liveLists.delete(entry);
        }
    }
}

/**
 * 延迟清理：同步渲染期间新菜单的触发器可能还在游离容器里，
 * 立即 sweep 会误判为“已移除”而删掉刚创建的列表。
 */
let sweepScheduled = false;
function scheduleSweep() {
    if (sweepScheduled) return;
    sweepScheduled = true;
    setTimeout(() => {
        sweepScheduled = false;
        sweepDetachedLists();
    }, 0);
}

function createUiMenu(options) {
    scheduleSweep();
    const root = document.createElement('div');
    root.className = 'ui-menu';
    const trigger = document.createElement('button');
    trigger.type = 'button';
    const label = document.createElement('span');
    label.className = 'ui-menu-label';
    trigger.appendChild(label);
    // 12px 垂直居中向下箭头（stroke-width 1.8，颜色 var(--text-dim)）
    const chevron = document.createElement('span');
    chevron.className = 'ui-menu-chevron';
    chevron.innerHTML = '<svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M4 6.3 8 10.3l4-4" stroke="var(--text-dim)" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    trigger.appendChild(chevron);
    root.appendChild(trigger);

    const list = document.createElement('div');
    list.className = 'ui-menu-list';
    document.body.appendChild(list);
    liveLists.add({ trigger, list });

    let items = options.items ?? [];
    let value = options.value ?? null;
    let onChange = options.onChange ?? (() => {});

    const close = () => list.classList.remove('open');

    /** 以触发按钮矩形定位；贴边时自动向左/向上翻转 */
    const position = () => {
        const rect = trigger.getBoundingClientRect();
        list.style.minWidth = `${Math.round(rect.width)}px`;
        const width = list.offsetWidth || rect.width;
        const height = list.offsetHeight;
        let left = rect.left;
        if (left + width > window.innerWidth - 8) {
            left = Math.max(8, window.innerWidth - 8 - width);
        }
        let top = rect.bottom + 6;
        if (top + height > window.innerHeight - 8) {
            top = Math.max(8, rect.top - height - 6);
        }
        list.style.left = `${Math.round(left)}px`;
        list.style.top = `${Math.round(top)}px`;
    };

    const open = () => {
        // 自愈：列表若被清理移出文档，重新挂回 body
        if (!list.isConnected) {
            document.body.appendChild(list);
        }
        position();
        list.classList.add('open');
        position();
    };

    const render = () => {
        const current = items.find((item) => item.value === value);
        label.textContent = current ? current.label : (items[0]?.label ?? '—');
        list.innerHTML = '';
        for (const item of items) {
            const button = document.createElement('button');
            button.type = 'button';
            button.textContent = item.label;
            if (item.value === value) button.classList.add('selected');
            button.addEventListener('click', () => {
                value = item.value;
                render();
                close();
                onChange(item.value, item);
            });
            list.appendChild(button);
        }
    };

    trigger.addEventListener('click', (event) => {
        event.stopPropagation();
        const isOpen = list.classList.contains('open');
        document.querySelectorAll('.ui-menu-list.open').forEach((menu) => menu.classList.remove('open'));
        if (!isOpen) {
            open();
        }
    });

    document.addEventListener('click', close);
    document.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') close();
    });
    window.addEventListener('resize', close);
    document.addEventListener('scroll', close, true);

    render();
    return {
        el: root,
        get value() { return value; },
        setValue(next) { value = next; render(); },
        setItems(next, nextValue) { items = next ?? []; if (nextValue !== undefined) value = nextValue; render(); },
        set onChange(handler) { onChange = handler ?? onChange; },
    };
}

window.ClassicUiMenu = { createUiMenu };
