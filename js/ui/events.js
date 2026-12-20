// Event delegation. Markup declares intent with data attributes:
//   data-action="name"   → click
//   data-change="name"   → change
//   data-input="name"    → input
//   data-submit="name"   → form submit (default prevented)
// Handlers receive (element, event). No inline onclick, no globals.

const handlers = new Map();

export function registerActions(map) {
    for (const [name, fn] of Object.entries(map)) handlers.set(name, fn);
}

function dispatch(attr, e) {
    const el = e.target.closest?.(`[${attr}]`);
    if (!el || el.closest('[disabled]')) return;
    const fn = handlers.get(el.getAttribute(attr));
    if (!fn) {
        console.warn('No handler for', attr, el.getAttribute(attr));
        return;
    }
    if (attr === 'data-submit') e.preventDefault();
    if (attr === 'data-action' && el.tagName === 'A' && !el.hasAttribute('href')) e.preventDefault();
    fn(el, e);
}

export function installEvents(root = document) {
    root.addEventListener('click', e => {
        // Nested actions: the innermost element wins, and it stops the outer ones.
        dispatch('data-action', e);
    });
    root.addEventListener('change', e => dispatch('data-change', e));
    root.addEventListener('input', e => dispatch('data-input', e));
    root.addEventListener('submit', e => dispatch('data-submit', e));
    root.addEventListener('keydown', e => {
        if ((e.key === 'Enter' || e.key === ' ') && e.target.matches?.('[data-action][role="button"], [data-action][role="checkbox"]')) {
            e.preventDefault();
            e.target.click();
        }
    });
}

/** Read a form into a plain object (checkboxes → booleans, multiple values → arrays). */
export function formData(form) {
    const out = {};
    for (const el of form.elements) {
        if (!el.name || el.disabled) continue;
        if (el.type === 'checkbox') {
            // Checkboxes with an explicit value are a multi-select (always an array); others are booleans.
            if (el.hasAttribute('value')) {
                out[el.name] = out[el.name] || [];
                if (el.checked) out[el.name].push(el.value);
            } else {
                out[el.name] = el.checked;
            }
        } else if (el.type === 'radio') {
            if (el.checked) out[el.name] = el.value;
        } else {
            out[el.name] = el.value;
        }
    }
    return out;
}
