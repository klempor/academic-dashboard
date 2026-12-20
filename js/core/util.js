// Small pure helpers shared by core and UI.

export const SAFE_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

let idCounter = 0;
export function genId(prefix = 'x') {
    const rand = Math.random().toString(36).slice(2, 7);
    return `${prefix}_${Date.now().toString(36)}${(idCounter++).toString(36)}${rand}`;
}

export function nowStamp(now = new Date()) {
    return now.toISOString();
}

export function clone(value) {
    return typeof structuredClone === 'function' ? structuredClone(value) : JSON.parse(JSON.stringify(value));
}

export function isObj(x) {
    return !!x && typeof x === 'object' && !Array.isArray(x);
}

export function toNumber(value, fallback = null) {
    if (value === '' || value === null || value === undefined) return fallback;
    const n = typeof value === 'number' ? value : parseFloat(value);
    return Number.isFinite(n) ? n : fallback;
}

export function clamp(n, min, max) {
    return Math.min(max, Math.max(min, n));
}

export function str(value, max = 500) {
    return value === null || value === undefined ? '' : String(value).slice(0, max);
}

/** Only http(s)/mailto links survive; bare domains get https://. */
export function safeUrl(url) {
    const s = String(url ?? '').trim();
    if (!s) return '';
    if (/^(https?:|mailto:)/i.test(s)) return s;
    if (!/^[a-z][a-z0-9+.\-]*:/i.test(s)) return 'https://' + s.replace(/^\/+/, '');
    return '';
}

export function safeColor(color, fallback = '#8e8e93') {
    return /^#[0-9a-fA-F]{3,8}$/.test(String(color ?? '')) ? color : fallback;
}

/** Hex colour → rgba() string with alpha. */
export function tint(color, alpha) {
    let hex = safeColor(color).slice(1);
    if (hex.length === 3 || hex.length === 4) hex = hex.split('').map(c => c + c).join('');
    const r = parseInt(hex.slice(0, 2), 16), g = parseInt(hex.slice(2, 4), 16), b = parseInt(hex.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/** Short stable hash (FNV-1a, base36) — used for content versions. */
export function hashString(s) {
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) {
        h ^= s.charCodeAt(i);
        h = Math.imul(h, 0x01000193);
    }
    return (h >>> 0).toString(36);
}

/** JSON with sorted keys, for hashing. */
export function stableStringify(value) {
    if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
    if (isObj(value)) {
        return `{${Object.keys(value).sort().filter(k => value[k] !== undefined)
            .map(k => `${JSON.stringify(k)}:${stableStringify(value[k])}`).join(',')}}`;
    }
    return JSON.stringify(value);
}

export function sortBy(list, keyFn) {
    return [...list].sort((a, b) => {
        const ka = keyFn(a), kb = keyFn(b);
        return ka < kb ? -1 : ka > kb ? 1 : 0;
    });
}

export function debounce(fn, ms) {
    let t = null;
    return (...args) => {
        clearTimeout(t);
        t = setTimeout(() => fn(...args), ms);
    };
}
