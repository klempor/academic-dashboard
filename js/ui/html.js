// Safe-by-default HTML templating.
// Every interpolated value is escaped unless it is itself a template result (or raw()).
// This removes the whole class of innerHTML XSS bugs the v2 app had to patch by hand.

class SafeHTML {
    constructor(s) { this.s = s; }
    toString() { return this.s; }
}

export function esc(value) {
    return String(value ?? '').replace(/[&<>"'`]/g, ch => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '`': '&#96;',
    }[ch]));
}

function renderValue(v) {
    if (v === null || v === undefined || v === false) return '';
    if (v instanceof SafeHTML) return v.s;
    if (Array.isArray(v)) return v.map(renderValue).join('');
    return esc(v);
}

export function html(strings, ...values) {
    let out = strings[0];
    for (let i = 0; i < values.length; i++) out += renderValue(values[i]) + strings[i + 1];
    return new SafeHTML(out);
}

/** Trusted markup (icons, pre-built strings). Never pass user data here. */
export function raw(s) {
    return new SafeHTML(String(s));
}

export function cls(...parts) {
    return parts.flat().filter(Boolean).join(' ');
}

/** style="--c: …" for a validated colour. */
export function colorVar(color, name = '--c') {
    return /^#[0-9a-fA-F]{3,8}$/.test(String(color ?? '')) ? `${name}: ${color}` : '';
}

export function setHTML(el, content) {
    el.innerHTML = renderValue(content);
}
