'use strict';

/**
 * iOS UIMenu 风格毛玻璃下拉：替代原生 <select>（M1 工具栏要求）。
 * createUiMenu({ items, value, onChange }) → { el, setItems, setValue }
 */
function createUiMenu(options) {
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
    const list = document.createElement('div');
    list.className = 'ui-menu-list';
    root.appendChild(trigger);
    root.appendChild(list);

    let items = options.items ?? [];
    let value = options.value ?? null;
    let onChange = options.onChange ?? (() => {});

    const close = () => list.classList.remove('open');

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
            list.classList.add('open');
        }
    });

    document.addEventListener('click', close);
    document.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') close();
    });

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
