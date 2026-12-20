// Sheets (modal panels), alerts, popover menus and toasts.
import { html, setHTML, cls } from './html.js';
import { icon } from './icons.js';

const stack = [];
let lastFocus = null;

function layerRoot() {
    let root = document.getElementById('overlays');
    if (!root) {
        root = document.createElement('div');
        root.id = 'overlays';
        document.body.appendChild(root);
    }
    return root;
}

document.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || !stack.length) return;
    const top = stack[stack.length - 1];
    if (top.dismissible !== false) top.close();
});

/**
 * Open a sheet.
 * opts: { title, body, size: 'narrow'|'wide', cancel: label|false, done: label|false,
 *         onDone(sheet) → false keeps it open, onClose(), footer, dismissible }
 * Returns a handle { el, body, close(), setBody(html), setTitle(text) }.
 */
export function openSheet(opts) {
    lastFocus = document.activeElement;
    const layer = document.createElement('div');
    layer.className = 'sheet-layer';
    layer.setAttribute('role', 'dialog');
    layer.setAttribute('aria-modal', 'true');
    const cancelLabel = opts.cancel === undefined ? 'ביטול' : opts.cancel;
    const doneLabel = opts.done === undefined ? 'סיום' : opts.done;
    setHTML(layer, html`
        <div class="sheet-backdrop" data-sheet-dismiss></div>
        <section class="${cls('sheet', opts.size, opts.className)}">
            <div class="sheet-grabber"></div>
            ${opts.title !== false ? html`
            <header class="sheet-head">
                <div class="start">${cancelLabel ? html`<button type="button" class="btn btn-plain" data-sheet-cancel>${cancelLabel}</button>` : ''}</div>
                <h2 class="title">${opts.title || ''}</h2>
                <div class="end">${doneLabel ? html`<button type="button" class="btn btn-plain" style="font-weight:700" data-sheet-done>${doneLabel}</button>` : ''}</div>
            </header>` : ''}
            <div class="sheet-body"></div>
            ${opts.footer ? html`<footer class="sheet-foot">${opts.footer}</footer>` : ''}
        </section>`);
    const body = layer.querySelector('.sheet-body');
    setHTML(body, opts.body || '');
    layerRoot().appendChild(layer);
    document.body.style.overflow = 'hidden';

    let closed = false;
    const handle = {
        el: layer,
        body,
        dismissible: opts.dismissible,
        close() {
            if (closed) return;
            closed = true;
            stack.splice(stack.indexOf(handle), 1);
            layer.classList.add('closing');
            setTimeout(() => layer.remove(), 230);
            if (!stack.length) document.body.style.overflow = '';
            opts.onClose?.();
            if (lastFocus?.isConnected) lastFocus.focus?.({ preventScroll: true });
        },
        setBody(content) { setHTML(body, content); },
        setTitle(text) { const t = layer.querySelector('.sheet-head .title'); if (t) t.textContent = text; },
        async done() {
            if (opts.onDone) {
                const result = await opts.onDone(handle);
                if (result === false) return;
            }
            handle.close();
        },
    };
    stack.push(handle);

    layer.addEventListener('click', e => {
        if (e.target.closest('[data-sheet-cancel]')) handle.close();
        else if (e.target.closest('[data-sheet-done]')) handle.done();
        else if (e.target.matches('[data-sheet-dismiss]') && opts.dismissible !== false) handle.close();
    });
    // Enter inside a single-line field submits the sheet.
    layer.addEventListener('submit', e => {
        if (e.target.matches('form[data-sheet-form]')) {
            e.preventDefault();
            handle.done();
        }
    });

    requestAnimationFrame(() => {
        const first = body.querySelector('[autofocus]');
        if (first && window.matchMedia('(min-width: 861px)').matches) first.focus();
    });
    return handle;
}

export function closeAllSheets() {
    [...stack].forEach(s => s.close());
}

/** Apple-style alert. buttons: [{ label, value, style: 'cancel'|'destructive'|'primary' }] → Promise<value|null> */
export function alertDialog({ title, message = '', buttons }) {
    return new Promise(resolve => {
        const stacked = buttons.length > 2;
        const sheet = openSheet({
            title: false,
            className: 'alert',
            body: html`
                <div class="alert-body">
                    <div class="alert-title">${title}</div>
                    ${message ? html`<div class="alert-msg">${message}</div>` : ''}
                </div>
                <div class="${cls('alert-actions', stacked && 'stacked')}">
                    ${buttons.map((b, i) => html`<button type="button" data-alert="${i}" class="${cls(b.style === 'destructive' && 'destructive', b.style === 'primary' && 'primary')}">${b.label}</button>`)}
                </div>`,
            onClose: () => resolve(result),
        });
        let result = null;
        sheet.el.querySelector('.sheet').style.setProperty('--sheet-w', '300px');
        sheet.body.style.padding = '0';
        sheet.el.addEventListener('click', e => {
            const btn = e.target.closest('[data-alert]');
            if (!btn) return;
            result = buttons[+btn.dataset.alert].value ?? null;
            sheet.close();
        });
        requestAnimationFrame(() => sheet.el.querySelector('.primary, [data-alert]')?.focus());
    });
}

export async function confirmDialog({ title, message, confirm = 'אישור', destructive = false, cancel = 'ביטול' }) {
    const v = await alertDialog({
        title, message,
        buttons: [{ label: cancel, value: false, style: 'cancel' }, { label: confirm, value: true, style: destructive ? 'destructive' : 'primary' }],
    });
    return v === true;
}

/** Popover menu anchored to an element. items: [{ label, icon, onSelect, destructive } | '-'] */
export function openMenu(anchor, items) {
    const layer = document.createElement('div');
    layer.className = 'menu-layer';
    setHTML(layer, html`<div class="menu" role="menu">
        ${items.map((it, i) => (it === '-' ? html`<hr>` : html`
            <button type="button" role="menuitem" data-menu="${i}" class="${it.destructive ? 'destructive' : ''}">
                ${it.icon ? icon(it.icon) : ''}<span>${it.label}</span>
            </button>`))}
    </div>`);
    layerRoot().appendChild(layer);
    const menu = layer.querySelector('.menu');
    const r = anchor.getBoundingClientRect();
    const mw = menu.offsetWidth, mh = menu.offsetHeight;
    let left = r.right - mw;
    if (left < 12) left = Math.min(r.left, window.innerWidth - mw - 12);
    let top = r.bottom + 6;
    if (top + mh > window.innerHeight - 12) top = Math.max(12, r.top - mh - 6);
    menu.style.left = `${Math.max(12, left)}px`;
    menu.style.top = `${top}px`;
    const close = () => { layer.remove(); document.removeEventListener('keydown', onKey); };
    const onKey = e => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey);
    layer.addEventListener('click', e => {
        const btn = e.target.closest('[data-menu]');
        close();
        if (btn) items[+btn.dataset.menu].onSelect?.();
    });
    menu.querySelector('button')?.focus({ preventScroll: true });
}

// ------------------------------------------------------------------ toast

let toastRoot = null;

/** toast('נשמר', { icon: 'check', color: 'var(--green)', action: { label: 'בטל', onClick }, duration }) */
export function toast(message, { icon: iconName = 'check', color = '', action = null, duration = 3200 } = {}) {
    if (!toastRoot) {
        toastRoot = document.createElement('div');
        toastRoot.className = 'toasts';
        toastRoot.setAttribute('role', 'status');
        toastRoot.setAttribute('aria-live', 'polite');
        document.body.appendChild(toastRoot);
    }
    while (toastRoot.children.length >= 2) toastRoot.firstElementChild.remove();
    const el = document.createElement('div');
    el.className = 'toast';
    if (color) el.style.setProperty('--c', color);
    setHTML(el, html`${icon(iconName, 'icon-sm')}<span>${message}</span>${action ? html`<button type="button" class="btn btn-tinted">${action.label}</button>` : ''}`);
    toastRoot.appendChild(el);
    const remove = () => {
        el.classList.add('leaving');
        setTimeout(() => el.remove(), 250);
    };
    const t = setTimeout(remove, action ? Math.max(duration, 5000) : duration);
    if (action) {
        el.querySelector('button').addEventListener('click', () => {
            clearTimeout(t);
            remove();
            action.onClick();
        });
    }
}
