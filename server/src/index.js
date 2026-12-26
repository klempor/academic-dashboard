// Semi API (Cloudflare Worker + D1): account sync and AI-agent access.
// Contract: docs/API.md.

import { json, text, empty, fail, readJSON, withCors, preflight, HttpError } from './http.js';
import { verifyGoogleIdToken, createSession, requireSession, requireAgent, bearer, randomToken, randomId, sha256 } from './auth.js';
import { loadState, writeState, acceptState, mutateState, weeklyPlan, brief, listCourses, getCourse, calendar, applyProgress, applyTask, applyCourse, zonedNow } from './state.js';
import { handleMcp } from './mcp.js';
import { handleUniversity } from './university.js';
import { readSyllabus } from './syllabus.js';

const MAX_AGENT_TOKENS = 20;

export default {
    async fetch(request, env) {
        if (request.method === 'OPTIONS') return preflight(request, env);
        let response;
        try {
            response = await route(request, env);
        } catch (e) {
            if (e instanceof HttpError) {
                response = json({ error: e.message, code: e.code, ...e.extra }, e.status, e.status === 401 ? { 'www-authenticate': 'Bearer' } : {});
            } else {
                console.error(e);
                response = json({ error: 'שגיאה בשרת, נסו שוב', code: 'internal' }, 500);
            }
        }
        return withCors(response, request, env);
    },
};

async function rateLimit(request, env, key) {
    if (!env.LIMITER) return;
    const k = key || `ip:${request.headers.get('cf-connecting-ip') || 'unknown'}`;
    const { success } = await env.LIMITER.limit({ key: k.slice(0, 24) });
    if (!success) fail(429, 'rate_limited', 'יותר מדי בקשות, נסו שוב בעוד דקה');
}

async function route(request, env) {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '') || '/';
    const method = request.method;
    const now = new Date();
    const local = () => zonedNow(env.TIME_ZONE || 'Asia/Jerusalem', now);

    // MCP: POST /mcp with `Authorization: Bearer ad_…`, or POST /mcp/ad_… (token in the URL).
    // Lenient about how clients build the URL: encoded or quoted tokens, a trailing segment
    // (/mcp/ad_…/mcp), or a "Bearer " prefix all work. Anything else gets an explanatory 401.
    if (path === '/mcp' || path.startsWith('/mcp/')) {
        let rest = path.slice(4);
        try { rest = decodeURIComponent(rest); } catch { /* keep raw */ }
        const fromPath = /ad_[A-Za-z0-9_-]{16,}/.exec(rest)?.[0] || '';
        const token = fromPath || bearer(request);
        await rateLimit(request, env, token);
        if (!token) {
            return json({
                error: rest.replace(/\//g, '')
                    ? 'הטוקן בכתובת לא זוהה. הכתובת צריכה להיות /mcp/ad_… (הטוקן המלא, שמתחיל ב-ad_)'
                    : 'חסר טוקן סוכן',
                code: 'unauthorized',
                hint: 'Use POST /mcp with header "Authorization: Bearer ad_…", or POST /mcp/ad_… with the full token. Transport: Streamable HTTP, JSON-RPC 2.0, JSON responses (no SSE).',
            }, 401, { 'www-authenticate': 'Bearer' });
        }
        const agent = await requireAgent(env, token, now);
        return handleMcp(request, { env, agent });
    }

    await rateLimit(request, env, bearer(request) || url.searchParams.get('key'));

    if (path === '/' || path === '/v1/health') {
        return json({ name: 'semi-api', ok: true, docs: 'https://github.com/klempor/academic-dashboard/blob/main/docs/API.md' });
    }

    // ---------------------------------------------------------- session
    if (path === '/v1/auth/google' && method === 'POST') {
        const { credential } = await readJSON(request, 128 * 1024);
        const claims = await verifyGoogleIdToken(credential, env, now.getTime());
        const email = String(claims.email || '').slice(0, 200);
        const name = String(claims.name || '').slice(0, 200);
        let user = await env.DB.prepare('SELECT id FROM users WHERE google_sub = ?').bind(claims.sub).first();
        if (user) {
            await env.DB.prepare('UPDATE users SET email = ?, name = ? WHERE id = ?').bind(email, name, user.id).run();
        } else {
            user = { id: randomId('u_') };
            await env.DB.prepare('INSERT INTO users (id, google_sub, email, name, created_at) VALUES (?, ?, ?, ?, ?)')
                .bind(user.id, claims.sub, email, name, now.toISOString()).run();
        }
        await env.DB.prepare('DELETE FROM sessions WHERE user_id = ? AND expires_at < ?').bind(user.id, now.toISOString()).run();
        const token = await createSession(env.DB, user.id, now);
        return json({ token, user: { id: user.id, email, name } });
    }

    if (path === '/v1/auth/logout' && method === 'POST') {
        const token = bearer(request);
        if (token) await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256(token)).run();
        return empty();
    }

    // Public course data, no account needed. Its own limiter, so looking up courses never blocks sync.
    if (path.startsWith('/v1/uni/') && method === 'GET') {
        const { success = true } = await env.LOOKUP_LIMITER?.limit({ key: request.headers.get('cf-connecting-ip') || 'unknown' }) ?? {};
        if (!success) fail(429, 'rate_limited', 'יותר מדי חיפושים, נסו שוב בעוד דקה');
        return handleUniversity(path.slice('/v1/uni'.length), url.searchParams);
    }

    if (path.startsWith('/v1/') && !path.startsWith('/v1/agent/')) {
        const user = await requireSession(request, env, now);

        if (path === '/v1/import/syllabus' && method === 'POST') return json(await readSyllabus(env, user.id, await readJSON(request, 200 * 1024), now));

        if (path === '/v1/me' && method === 'GET') return json({ id: user.id, email: user.email, name: user.name });

        if (path === '/v1/state' && method === 'GET') return json(await loadState(env.DB, user.id));

        if (path === '/v1/state' && method === 'PUT') {
            const body = await readJSON(request);
            const baseRev = Number.isInteger(body.baseRev) ? body.baseRev : 0;
            const state = acceptState(body.state);
            const rev = await writeState(env.DB, user.id, state, baseRev, now);
            if (rev !== null) return json({ rev });
            return json(await loadState(env.DB, user.id), 409);
        }

        if (path === '/v1/agent-tokens' && method === 'GET') {
            const { results } = await env.DB.prepare('SELECT id, name, scope, created_at, last_used_at FROM agent_tokens WHERE user_id = ? ORDER BY created_at DESC')
                .bind(user.id).all();
            return json(results.map(r => ({ id: r.id, name: r.name, scope: r.scope, createdAt: r.created_at, lastUsedAt: r.last_used_at })));
        }

        if (path === '/v1/agent-tokens' && method === 'POST') {
            const body = await readJSON(request, 4096);
            const name = String(body.name || '').trim().slice(0, 60) || 'סוכן';
            const scope = body.scope === 'write' ? 'write' : 'read';
            const { n } = await env.DB.prepare('SELECT COUNT(*) AS n FROM agent_tokens WHERE user_id = ?').bind(user.id).first();
            if (n >= MAX_AGENT_TOKENS) fail(400, 'too_many_tokens', `אפשר עד ${MAX_AGENT_TOKENS} טוקנים. מחקו טוקן ישן קודם.`);
            const id = randomId('tok_');
            const token = randomToken('ad_');
            await env.DB.prepare('INSERT INTO agent_tokens (id, user_id, token_hash, name, scope, created_at) VALUES (?, ?, ?, ?, ?, ?)')
                .bind(id, user.id, await sha256(token), name, scope, now.toISOString()).run();
            return json({ id, token, name, scope }, 201);
        }

        const del = /^\/v1\/agent-tokens\/([A-Za-z0-9_-]+)$/.exec(path);
        if (del && method === 'DELETE') {
            await env.DB.prepare('DELETE FROM agent_tokens WHERE id = ? AND user_id = ?').bind(del[1], user.id).run();
            return empty();
        }

        if (path === '/v1/account' && method === 'DELETE') {
            await env.DB.batch([
                env.DB.prepare('DELETE FROM agent_tokens WHERE user_id = ?').bind(user.id),
                env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(user.id),
                env.DB.prepare('DELETE FROM states WHERE user_id = ?').bind(user.id),
                env.DB.prepare('DELETE FROM ai_usage WHERE user_id = ?').bind(user.id),
                env.DB.prepare('DELETE FROM users WHERE id = ?').bind(user.id),
            ]);
            return empty();
        }
        fail(404, 'not_found', 'כתובת לא קיימת');
    }

    // ---------------------------------------------------------- agent API
    if (path.startsWith('/v1/agent/')) {
        const agent = await requireAgent(env, bearer(request) || url.searchParams.get('key') || '', now);
        const read = async () => {
            const { state } = await loadState(env.DB, agent.userId);
            if (!state) fail(404, 'no_state', 'עדיין אין נתונים מסונכרנים. התחברו פעם אחת באפליקציה.');
            return state;
        };
        const horizon = url.searchParams.get('horizon') || 7;
        const sub = path.slice('/v1/agent'.length);

        if (method === 'GET') {
            if (sub === '/weekly-plan') return json(weeklyPlan(await read(), local(), horizon));
            if (sub === '/brief') return text(brief(await read(), local(), horizon), 'text/markdown');
            if (sub === '/courses') return json(listCourses(await read()));
            const c = /^\/courses\/([A-Za-z0-9_-]+)$/.exec(sub);
            if (c) return json(getCourse(await read(), c[1]));
            if (sub === '/calendar.ics') {
                return text(calendar(await read(), local()), 'text/calendar', 200, { 'cache-control': 'private, max-age=900' });
            }
        }
        if (method === 'POST') {
            if (agent.scope !== 'write') fail(403, 'read_only', 'לטוקן הזה יש הרשאת קריאה בלבד');
            const body = await readJSON(request, 128 * 1024);
            if (sub === '/progress') return json(await mutateState(env.DB, agent.userId, (d, stamp) => applyProgress(d, body, stamp), now));
            if (sub === '/tasks') return json(await mutateState(env.DB, agent.userId, (d, stamp) => applyTask(d, body, stamp), now), 201);
            if (sub === '/courses') return json(await mutateState(env.DB, agent.userId, (d, stamp) => applyCourse(d, body, stamp), now), 201);
        }
    }

    fail(404, 'not_found', 'כתובת לא קיימת');
}
