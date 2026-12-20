// State container: one source of truth, persisted to localStorage, with undo history,
// automatic snapshots (local "Time Machine") and live updates across browser tabs.
// Every change goes through commit(); subscribers re-render.

import { normalizeState, migrateV2, createEmptyState } from './core/schema.js';
import { clone, nowStamp } from './core/util.js';

export const STORAGE_KEY = 'academic_dashboard_v3';
export const LEGACY_KEY = 'academic_dashboard_state_v2';
export const SNAPSHOT_KEY = 'academic_dashboard_snapshots';

const MAX_HISTORY = 40;
const MAX_SNAPSHOTS = 8;
const AUTO_SNAPSHOT_MS = 24 * 60 * 60 * 1000;

export function createStore({ storage = globalThis.localStorage, now = () => new Date(), win = globalThis.window } = {}) {
    let state = createEmptyState(now());
    let history = [];
    const listeners = new Set();
    let migratedFromV2 = false;

    function read(key) {
        try { return storage?.getItem(key) ?? null; } catch { return null; }
    }

    function write(key, value) {
        try {
            storage?.setItem(key, value);
            return true;
        } catch (e) {
            emit({ type: 'error', error: e });
            return false;
        }
    }

    function emit(event) {
        for (const fn of listeners) {
            try { fn(state, event); } catch (e) { console.error(e); }
        }
    }

    function persist() {
        write(STORAGE_KEY, JSON.stringify(state));
    }

    function load() {
        const raw = read(STORAGE_KEY);
        if (raw) {
            try {
                state = normalizeState(JSON.parse(raw), now());
            } catch (e) {
                console.error('Corrupt state, starting fresh (snapshots kept):', e);
                state = createEmptyState(now());
            }
        } else {
            const legacy = read(LEGACY_KEY);
            if (legacy) {
                try {
                    state = migrateV2(JSON.parse(legacy), now());
                    migratedFromV2 = state.courses.length > 0;
                    persist();
                    snapshot('לפני המעבר לגרסה 3');
                } catch (e) {
                    console.error('Legacy state could not be migrated:', e);
                }
            }
        }
        autoSnapshot();
        return state;
    }

    /**
     * Apply a change. `mutator(draft, stamp)` edits a deep copy.
     * opts.undoable (default true) — can be undone from the toast.
     * opts.snapshot — take a snapshot of the previous state first (bulk/destructive operations).
     */
    function commit(label, mutator, { undoable = true, snapshot: snap = false } = {}) {
        const prev = state;
        const draft = clone(state);
        const stamp = nowStamp(now());
        const result = mutator(draft, stamp);
        draft.meta.updatedAt = stamp;
        if (snap) snapshot(label, prev);
        state = draft;
        if (undoable) {
            history.push({ label, state: prev });
            if (history.length > MAX_HISTORY) history.shift();
        }
        persist();
        emit({ type: 'commit', label, undoable });
        return result;
    }

    function undo() {
        const entry = history.pop();
        if (!entry) return null;
        state = entry.state;
        state.meta = { ...state.meta, updatedAt: nowStamp(now()) };
        persist();
        emit({ type: 'undo', label: entry.label });
        return entry.label;
    }

    /** Replace the whole state (import, sync link, restore). Always snapshotted, undoable. */
    function replace(next, label, { snapshot: snap = true, undoable = true } = {}) {
        return commit(label, draft => {
            const normalized = normalizeState(next, now());
            Object.keys(draft).forEach(k => delete draft[k]);
            Object.assign(draft, normalized);
        }, { snapshot: snap, undoable });
    }

    // --- snapshots -------------------------------------------------------
    function listSnapshots() {
        try {
            const list = JSON.parse(read(SNAPSHOT_KEY) || '[]');
            return Array.isArray(list) ? list : [];
        } catch {
            return [];
        }
    }

    function snapshot(label, source = state) {
        if (!source.courses.length && !source.tasks.length) return;
        const list = listSnapshots();
        list.unshift({ at: nowStamp(now()), label, courses: source.courses.length, state: source });
        while (list.length > MAX_SNAPSHOTS) list.pop();
        // If storage is full, drop the oldest snapshots until it fits.
        while (list.length && !trySet(SNAPSHOT_KEY, JSON.stringify(list))) list.pop();
    }

    function trySet(key, value) {
        try { storage?.setItem(key, value); return true; } catch { return false; }
    }

    function autoSnapshot() {
        const last = listSnapshots()[0];
        if (!last || now() - new Date(last.at) > AUTO_SNAPSHOT_MS) snapshot('גיבוי יומי אוטומטי');
    }

    function restoreSnapshot(index) {
        const snap = listSnapshots()[index];
        if (!snap) return false;
        replace(snap.state, 'שחזור גיבוי');
        return true;
    }

    // --- cross-tab -------------------------------------------------------
    if (win?.addEventListener) {
        win.addEventListener('storage', e => {
            if (e.key !== STORAGE_KEY || !e.newValue) return;
            try {
                state = normalizeState(JSON.parse(e.newValue), now());
                emit({ type: 'external' });
            } catch { /* ignore */ }
        });
    }

    return {
        get state() { return state; },
        get canUndo() { return history.length > 0; },
        get migratedFromV2() { return migratedFromV2; },
        load,
        commit,
        undo,
        replace,
        subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
        listSnapshots,
        snapshot,
        restoreSnapshot,
        clearAll() {
            commit('מחיקת כל הנתונים', draft => {
                const fresh = createEmptyState(now());
                fresh.meta.deviceId = draft.meta.deviceId;
                fresh.settings = draft.settings;
                Object.keys(draft).forEach(k => delete draft[k]);
                Object.assign(draft, fresh);
            }, { snapshot: true });
        },
    };
}
