// Account sync client. Dormant until API_BASE and GOOGLE_CLIENT_ID are set in config.js.
// Protocol (see docs/API.md):
//   POST /v1/auth/google   { credential }          → { token, user }
//   GET  /v1/state                                 → { state, rev }
//   PUT  /v1/state         { state, baseRev }      → { rev } | 409 { state, rev }
// The client always merges (core/merge.js) before writing, so concurrent devices never lose data.

import { API_BASE, GOOGLE_CLIENT_ID } from '../config.js';
import { mergeStates } from '../core/merge.js';
import { normalizeState } from '../core/schema.js';
import { debounce } from '../core/util.js';

const SESSION_KEY = 'academic_dashboard_session';

export function createSync(store, { onChange = () => {} } = {}) {
    let session = null;
    try { session = JSON.parse(localStorage.getItem(SESSION_KEY) || 'null'); } catch { session = null; }
    let rev = session?.rev ?? null;
    let lastSync = null;
    let busy = false;
    let error = '';

    const configured = () => !!API_BASE && !!GOOGLE_CLIENT_ID;

    async function api(path, opts = {}) {
        const res = await fetch(API_BASE.replace(/\/$/, '') + path, {
            ...opts,
            headers: { 'content-type': 'application/json', ...(session?.token ? { authorization: `Bearer ${session.token}` } : {}), ...(opts.headers || {}) },
        });
        const body = await res.json().catch(() => ({}));
        if (res.status === 401) { signOut(); throw new Error('ההתחברות פגה, התחברו מחדש'); }
        if (!res.ok && res.status !== 409) throw new Error(body.error || `HTTP ${res.status}`);
        return { status: res.status, body };
    }

    function save() {
        try { localStorage.setItem(SESSION_KEY, JSON.stringify(session ? { ...session, rev } : null)); } catch { /* ignore */ }
    }

    async function syncNow() {
        if (!configured() || !session?.token || busy) return;
        busy = true; error = ''; onChange();
        try {
            const { body: remote } = await api('/v1/state');
            let merged = remote?.state ? mergeStates(store.state, normalizeState(remote.state)) : store.state;
            for (let attempt = 0; attempt < 3; attempt++) {
                const { status, body } = await api('/v1/state', { method: 'PUT', body: JSON.stringify({ state: merged, baseRev: remote?.rev ?? rev }) });
                if (status !== 409) { rev = body.rev; break; }
                merged = mergeStates(merged, normalizeState(body.state));
                remote.rev = body.rev;
            }
            if (JSON.stringify(merged) !== JSON.stringify(store.state)) store.replace(merged, 'סנכרון');
            lastSync = new Date();
            save();
        } catch (e) {
            error = e.message;
        } finally {
            busy = false;
            onChange();
        }
    }

    const scheduleSync = debounce(syncNow, 2500);

    function signOut() {
        session = null; rev = null; save(); onChange();
    }

    if (configured()) {
        store.subscribe((_, ev) => { if (ev.type === 'commit' && ev.label !== 'סנכרון' && session?.token) scheduleSync(); });
        window.addEventListener('focus', () => session?.token && syncNow());
        window.addEventListener('online', () => session?.token && syncNow());
    }

    return {
        status: () => ({
            configured: configured(),
            signedIn: !!session?.token,
            user: session?.user?.email || session?.user?.name || '',
            lastSync: lastSync ? lastSync.toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' }) : '',
            busy, error,
        }),
        async signInWithGoogleCredential(credential) {
            const { body } = await api('/v1/auth/google', { method: 'POST', body: JSON.stringify({ credential }) });
            session = { token: body.token, user: body.user };
            save();
            await syncNow();
        },
        signOut,
        syncNow,
    };
}
