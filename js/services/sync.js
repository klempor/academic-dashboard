// Account sync client (Cloudflare Worker, see docs/API.md). Dormant until API_BASE
// and GOOGLE_CLIENT_ID are set in config.js.
//   POST /v1/auth/google   { credential }          → { token, user }
//   GET  /v1/state                                 → { state, rev }
//   PUT  /v1/state         { state, baseRev }      → { rev } | 409 { state, rev }
// The client always merges (core/merge.js) before writing, so concurrent devices
// (and agent edits made on the server) never lose data.

import { API_BASE, GOOGLE_CLIENT_ID } from '../config.js';
import { mergeStates } from '../core/merge.js';
import { normalizeState } from '../core/schema.js';
import { debounce } from '../core/util.js';

const SESSION_KEY = 'academic_dashboard_session';
// Compare content, not the bookkeeping stamp every local commit bumps.
const sig = s => JSON.stringify({ ...s, meta: null });
export const apiBase = () => API_BASE.replace(/\/$/, '');

let gisPromise = null;
/** Loads Google Identity Services once. */
export function loadGoogle() {
    if (window.google?.accounts?.id) return Promise.resolve(window.google);
    gisPromise ??= new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = 'https://accounts.google.com/gsi/client';
        s.async = true;
        s.onload = () => resolve(window.google);
        s.onerror = () => { gisPromise = null; reject(new Error('לא הצלחנו לטעון את ההתחברות של Google. בדקו את החיבור לאינטרנט.')); };
        document.head.appendChild(s);
    });
    return gisPromise;
}

export function createSync(store, { onChange = () => {} } = {}) {
    let session = null;
    try { session = JSON.parse(localStorage.getItem(SESSION_KEY) || 'null'); } catch { session = null; }
    let rev = session?.rev ?? null;
    let lastSync = session?.lastSync ? new Date(session.lastSync) : null;
    let busy = false;
    let again = false;
    let error = '';

    const configured = () => !!API_BASE && !!GOOGLE_CLIENT_ID;

    async function api(path, opts = {}) {
        let res;
        try {
            res = await fetch(apiBase() + path, {
                ...opts,
                headers: { ...(opts.body ? { 'content-type': 'application/json' } : {}), ...(session?.token ? { authorization: `Bearer ${session.token}` } : {}), ...(opts.headers || {}) },
            });
        } catch {
            throw new Error(navigator.onLine === false ? 'אין חיבור לאינטרנט' : 'השרת לא זמין כרגע');
        }
        const body = res.status === 204 ? {} : await res.json().catch(() => ({}));
        if (res.status === 401 && session?.token) { forget(); throw new Error('ההתחברות פגה, התחברו מחדש'); }
        if (!res.ok && res.status !== 409) throw new Error(body.error || `שגיאה ${res.status}`);
        return { status: res.status, body };
    }

    function save() {
        try {
            localStorage.setItem(SESSION_KEY, JSON.stringify(session ? { ...session, rev, lastSync: lastSync?.toISOString() } : null));
        } catch { /* ignore */ }
    }

    async function syncNow() {
        if (!configured() || !session?.token) return;
        if (busy) { again = true; return; }
        busy = true; error = ''; onChange();
        const firstSync = rev === null;
        try {
            const { body: remote } = await api('/v1/state');
            let base = remote.rev ?? 0;
            let remoteState = remote.state ? normalizeState(remote.state) : null;
            let merged = remoteState ? mergeStates(store.state, remoteState) : store.state;
            // Nothing new on this device: no write needed.
            const same = remoteState && sig(merged) === sig(remoteState);
            if (same) {
                rev = base;
            } else {
                for (let attempt = 0; attempt < 4; attempt++) {
                    const { status, body } = await api('/v1/state', { method: 'PUT', body: JSON.stringify({ state: merged, baseRev: base }) });
                    if (status !== 409) { rev = body.rev; break; }
                    merged = mergeStates(merged, normalizeState(body.state));
                    base = body.rev;
                }
            }
            // First sync after signing in may bring a lot in: keep a restore point then, not on routine syncs.
            if (sig(merged) !== sig(store.state)) store.replace(merged, 'סנכרון', { snapshot: firstSync, undoable: false });
            lastSync = new Date();
            save();
        } catch (e) {
            error = e.message;
        } finally {
            busy = false;
            onChange();
            if (again) { again = false; scheduleSync(); }
        }
    }

    const scheduleSync = debounce(syncNow, 2000);

    function forget() {
        session = null; rev = null; lastSync = null; save(); onChange();
    }

    if (configured()) {
        store.subscribe((_, ev) => { if (ev.type === 'commit' && ev.label !== 'סנכרון' && session?.token) scheduleSync(); });
        window.addEventListener('focus', () => session?.token && syncNow());
        window.addEventListener('online', () => session?.token && syncNow());
        document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && session?.token && syncNow());
        if (session?.token) setTimeout(syncNow, 400);
    }

    return {
        status: () => ({
            configured: configured(),
            signedIn: !!session?.token,
            user: session?.user?.email || session?.user?.name || '',
            name: session?.user?.name || '',
            lastSync: lastSync ? lastSync.toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' }) : '',
            busy, error,
        }),
        async signInWithGoogleCredential(credential) {
            const { body } = await api('/v1/auth/google', { method: 'POST', body: JSON.stringify({ credential }) });
            session = { token: body.token, user: body.user };
            rev = null;
            save();
            await syncNow();
            if (error) throw new Error(error);
        },
        async signOut() {
            try { if (session?.token) await api('/v1/auth/logout', { method: 'POST' }); } catch { /* ignore */ }
            forget();
        },
        async deleteAccount() {
            await api('/v1/account', { method: 'DELETE' });
            forget();
        },
        readSyllabus: async (text, semesterStart) => (await api('/v1/import/syllabus', { method: 'POST', body: JSON.stringify({ text, semesterStart }) })).body,
        listAgentTokens: async () => (await api('/v1/agent-tokens')).body,
        createAgentToken: async (name, scope) => (await api('/v1/agent-tokens', { method: 'POST', body: JSON.stringify({ name, scope }) })).body,
        deleteAgentToken: async id => { await api(`/v1/agent-tokens/${encodeURIComponent(id)}`, { method: 'DELETE' }); },
        syncNow,
    };
}
