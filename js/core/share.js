// Links that carry data in the URL hash (never sent to any server):
//   #sync3=…     full personal state (v3) — opened on another device, merged or replaced
//   #sync=…      legacy v2 sync link (still accepted)
//   #template=…  courses without personal progress — for sharing a semester setup

import LZString from '../vendor/lz-string.js';
import { normalizeState, createEmptyState, exportCourseFile } from './schema.js';

export function encodeSyncHash(state) {
    const payload = { v: 3, state: { ...state, meta: { ...state.meta } } };
    return 'sync3=' + LZString.compressToEncodedURIComponent(JSON.stringify(payload));
}

export function encodeTemplateHash(state, { name = '', courseIds = null } = {}) {
    const courses = state.courses
        .filter(c => !courseIds || courseIds.includes(c.id))
        .map(c => exportCourseFile(c, {}, 'community'));
    const payload = { v: 3, name, semester: { startDate: state.semester.startDate, endDate: state.semester.endDate, name: state.semester.name, institution: state.semester.institution }, courses };
    return 'template=' + LZString.compressToEncodedURIComponent(JSON.stringify(payload));
}

/** Parses a location.hash. Returns null, or { type: 'sync'|'template', state, name? }. */
export function decodeHash(hash) {
    const h = String(hash || '').replace(/^#/, '');
    const eq = h.indexOf('=');
    if (eq === -1) return null;
    const key = h.slice(0, eq);
    const data = h.slice(eq + 1);
    if (!['sync', 'sync3', 'template'].includes(key) || !data) return null;
    let parsed;
    try {
        const text = LZString.decompressFromEncodedURIComponent(data);
        if (!text) return { type: 'error', error: 'הקישור פגום או חלקי' };
        parsed = JSON.parse(text);
    } catch {
        return { type: 'error', error: 'לא ניתן לפענח את הקישור' };
    }
    if (key === 'sync') {
        if (!parsed || !Array.isArray(parsed.courses)) return { type: 'error', error: 'קישור סנכרון לא תקין' };
        return { type: 'sync', legacy: true, state: normalizeState(parsed) };
    }
    if (key === 'sync3') {
        if (!parsed?.state) return { type: 'error', error: 'קישור סנכרון לא תקין' };
        return { type: 'sync', state: normalizeState(parsed.state) };
    }
    const state = createEmptyState();
    if (parsed.semester?.startDate) Object.assign(state.semester, parsed.semester);
    const normalized = normalizeState({ ...state, courses: parsed.courses || [], progress: {} });
    return { type: 'template', name: String(parsed.name || ''), state: normalized };
}

export function sizeLabel(chars) {
    return chars > 1024 ? `${Math.round(chars / 1024)}KB` : `${chars} תווים`;
}
