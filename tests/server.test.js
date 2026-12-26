// Server (Cloudflare Worker) tests, run in Node: D1 is emulated with node:sqlite,
// and Google's signing key is replaced by a locally generated one.
process.env.TZ = 'UTC';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import worker from '../server/src/index.js';
import { normalizeState } from '../js/core/schema.js';

// ---- minimal D1 shim
function d1() {
    const db = new DatabaseSync(':memory:');
    const dir = new URL('../server/migrations/', import.meta.url);
    for (const f of readdirSync(dir).sort()) db.exec(readFileSync(new URL(f, dir), 'utf8'));
    const stmt = (sql, args = []) => ({
        bind: (...a) => stmt(sql, a),
        first: async () => db.prepare(sql).get(...args) ?? null,
        all: async () => ({ results: db.prepare(sql).all(...args) }),
        run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...args).changes) } }),
    });
    return { prepare: sql => stmt(sql), batch: async list => Promise.all(list.map(s => s.run())) };
}

const CLIENT_ID = 'test-client.apps.googleusercontent.com';
const keys = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
const jwk = { ...(await crypto.subtle.exportKey('jwk', keys.publicKey)), kid: 'k1', alg: 'RS256', use: 'sig' };
const b64 = o => Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)).toString('base64url');
async function googleToken(claims) {
    const head = b64({ alg: 'RS256', kid: 'k1', typ: 'JWT' });
    const body = b64({ iss: 'https://accounts.google.com', aud: CLIENT_ID, exp: Math.floor(Date.now() / 1000) + 3600, ...claims });
    const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', keys.privateKey, new TextEncoder().encode(`${head}.${body}`));
    return `${head}.${body}.${Buffer.from(sig).toString('base64url')}`;
}

function setup() {
    const env = { DB: d1(), GOOGLE_CLIENT_ID: CLIENT_ID, APP_ORIGIN: 'https://klempor.github.io', TIME_ZONE: 'Asia/Jerusalem', TEST_GOOGLE_JWKS: JSON.stringify({ keys: [jwk] }) };
    const call = async (method, path, { token, body, origin } = {}) => {
        const res = await worker.fetch(new Request(`https://api.test${path}`, {
            method,
            headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}), ...(origin ? { origin } : {}) },
            body: body ? JSON.stringify(body) : undefined,
        }), env);
        const type = res.headers.get('content-type') || '';
        return { status: res.status, headers: res.headers, body: type.includes('json') ? await res.json() : await res.text() };
    };
    return { env, call };
}

const sample = () => normalizeState({ schemaVersion: 3, courses: [{ id: 'c1', name: 'כימיה', units: [{ id: 'u1', title: 'פרק 1', week: 1 }], assignments: [{ id: 'a1', title: 'ממ"ן 11', date: '2026-12-23', time: '23:59' }] }] });

async function signIn(call, sub = 'g-1') {
    const r = await call('POST', '/v1/auth/google', { body: { credential: await googleToken({ sub, email: `${sub}@example.com`, name: 'סטודנט' }) } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    return r.body.token;
}

test('google sign-in: valid token creates a user and session; forged ones fail', async () => {
    const { call } = setup();
    const token = await signIn(call);
    assert.match(token, /^s_/);
    assert.equal((await call('GET', '/v1/me', { token })).body.email, 'g-1@example.com');
    assert.notEqual(await signIn(call), token); // a repeat sign-in opens a new session for the same user
    assert.equal((await call('GET', '/v1/me', { token: await signIn(call) })).body.id, (await call('GET', '/v1/me', { token })).body.id);

    const wrongAud = await call('POST', '/v1/auth/google', { body: { credential: await googleToken({ sub: 'x', aud: 'other' }) } });
    assert.equal(wrongAud.status, 401);
    const expired = await call('POST', '/v1/auth/google', { body: { credential: await googleToken({ sub: 'x', exp: 1000 }) } });
    assert.equal(expired.status, 401);
    const good = await googleToken({ sub: 'x' });
    const tampered = good.split('.'); tampered[1] = b64({ iss: 'https://accounts.google.com', aud: CLIENT_ID, exp: 9e9, sub: 'admin' });
    assert.equal((await call('POST', '/v1/auth/google', { body: { credential: tampered.join('.') } })).status, 401);
    assert.equal((await call('GET', '/v1/state', { token: 's_nope' })).status, 401);
});

test('state: optimistic concurrency, 409 returns the server copy', async () => {
    const { call } = setup();
    const token = await signIn(call);
    assert.deepEqual((await call('GET', '/v1/state', { token })).body, { rev: 0, state: null });
    const s = sample();
    assert.deepEqual((await call('PUT', '/v1/state', { token, body: { state: s, baseRev: 0 } })).body, { rev: 1 });
    const stale = await call('PUT', '/v1/state', { token, body: { state: s, baseRev: 0 } });
    assert.equal(stale.status, 409);
    assert.equal(stale.body.rev, 1);
    assert.equal(stale.body.state.courses[0].name, 'כימיה');
    assert.equal((await call('PUT', '/v1/state', { token, body: { state: s, baseRev: 1 } })).body.rev, 2);
    assert.equal((await call('PUT', '/v1/state', { token, body: { state: { nope: 1 }, baseRev: 2 } })).status, 400);
    // users are isolated
    const other = await signIn(call, 'g-2');
    assert.equal((await call('GET', '/v1/state', { token: other })).body.state, null);
});

test('agent tokens: read scope sees the plan, cannot write; revoke works', async () => {
    const { call } = setup();
    const token = await signIn(call);
    await call('PUT', '/v1/state', { token, body: { state: sample(), baseRev: 0 } });
    const created = await call('POST', '/v1/agent-tokens', { token, body: { name: 'Claude' } });
    assert.equal(created.status, 201);
    const agent = created.body.token;
    assert.match(agent, /^ad_/);
    assert.equal(created.body.scope, 'read');

    const plan = await call('GET', '/v1/agent/weekly-plan', { token: agent });
    assert.equal(plan.body.kind, 'academic-dashboard/weekly-plan');
    assert.ok((await call('GET', '/v1/agent/brief', { token: agent })).body.includes('כימיה'));
    assert.equal((await call('GET', '/v1/agent/courses', { token: agent })).body[0].counts.assignments.total, 1);
    assert.ok((await call('GET', `/v1/agent/calendar.ics?key=${agent}`)).body.startsWith('BEGIN:VCALENDAR'));
    assert.equal((await call('POST', '/v1/agent/tasks', { token: agent, body: { title: 'x' } })).status, 403);
    // session tokens are not agent tokens, and vice versa
    assert.equal((await call('GET', '/v1/agent/courses', { token })).status, 401);
    assert.equal((await call('GET', '/v1/state', { token: agent })).status, 401);

    const list = (await call('GET', '/v1/agent-tokens', { token })).body;
    assert.equal(list.length, 1);
    assert.ok(list[0].lastUsedAt);
    assert.equal(list[0].token, undefined);
    assert.equal((await call('DELETE', `/v1/agent-tokens/${list[0].id}`, { token })).status, 204);
    assert.equal((await call('GET', '/v1/agent/courses', { token: agent })).status, 401);
});

test('agent writes bump rev, merge-friendly stamps, validation', async () => {
    const { call } = setup();
    const token = await signIn(call);
    await call('PUT', '/v1/state', { token, body: { state: sample(), baseRev: 0 } });
    const agent = (await call('POST', '/v1/agent-tokens', { token, body: { name: 'bot', scope: 'write' } })).body.token;
    const done = await call('POST', '/v1/agent/progress', { token: agent, body: { courseId: 'c1', itemId: 'a1', grade: 95 } });
    assert.equal(done.status, 200);
    assert.equal(done.body.done, true);
    const task = await call('POST', '/v1/agent/tasks', { token: agent, body: { title: 'לחזור על פרק 2', date: '2026-12-24', courseId: 'c1' } });
    assert.equal(task.status, 201);
    const { rev, state } = (await call('GET', '/v1/state', { token })).body;
    assert.equal(rev, 3);
    assert.equal(state.progress.c1.a1.grade, 95);
    assert.equal(state.tasks[0].source, 'agent');
    assert.equal(normalizeState(state).tasks[0].source, 'agent');
    assert.equal((await call('POST', '/v1/agent/progress', { token: agent, body: { courseId: 'c1', itemId: 'zzz', done: true } })).status, 404);
    assert.equal((await call('POST', '/v1/agent/tasks', { token: agent, body: { title: 'x', date: '2026-02-30' } })).status, 400);
});

test('MCP: initialize, list tools by scope, call tools, token in URL', async () => {
    const { call } = setup();
    const token = await signIn(call);
    await call('PUT', '/v1/state', { token, body: { state: sample(), baseRev: 0 } });
    const read = (await call('POST', '/v1/agent-tokens', { token, body: { name: 'r' } })).body.token;
    const write = (await call('POST', '/v1/agent-tokens', { token, body: { name: 'w', scope: 'write' } })).body.token;
    const rpc = (tok, method, params, viaUrl = false) => call('POST', viaUrl ? `/mcp/${tok}` : '/mcp', { token: viaUrl ? undefined : tok, body: { jsonrpc: '2.0', id: 1, method, params } });

    const init = await rpc(read, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } }, true);
    assert.equal(init.body.result.protocolVersion, '2025-06-18');
    assert.equal(init.body.result.serverInfo.name, 'semi');
    const note = await call('POST', `/mcp/${read}`, { body: { jsonrpc: '2.0', method: 'notifications/initialized' } });
    assert.equal(note.status, 202);

    const readTools = (await rpc(read, 'tools/list', {})).body.result.tools.map(t => t.name);
    assert.deepEqual(readTools, ['get_weekly_plan', 'get_brief', 'list_courses', 'get_course']);
    assert.equal((await rpc(write, 'tools/list', {})).body.result.tools.length, 7);

    const plan = await rpc(read, 'tools/call', { name: 'get_weekly_plan', arguments: { horizonDays: 14 } }, true);
    assert.equal(plan.body.result.structuredContent.kind, 'academic-dashboard/weekly-plan');
    const denied = await rpc(read, 'tools/call', { name: 'add_task', arguments: { title: 'x' } });
    assert.equal(denied.body.result.isError, true);
    const added = await rpc(write, 'tools/call', { name: 'add_task', arguments: { title: 'מהסוכן' } });
    assert.equal(added.body.result.structuredContent.source, 'agent');
    const missing = await rpc(write, 'tools/call', { name: 'get_course', arguments: { courseId: 'nope' } });
    assert.equal(missing.body.result.isError, true);
    assert.equal((await rpc(write, 'nope/method', {})).body.error.code, -32601);
    assert.equal((await call('POST', '/mcp', { body: { jsonrpc: '2.0', id: 1, method: 'ping' } })).status, 401);
    assert.equal((await call('POST', '/mcp/ad_wrong', { body: { jsonrpc: '2.0', id: 1, method: 'ping' } })).status, 401);
});

test('CORS: app origin and localhost only; account deletion', async () => {
    const { call } = setup();
    const ok = await call('GET', '/v1/health', { origin: 'https://klempor.github.io' });
    assert.equal(ok.headers.get('access-control-allow-origin'), 'https://klempor.github.io');
    assert.equal((await call('GET', '/v1/health', { origin: 'http://localhost:8000' })).headers.get('access-control-allow-origin'), 'http://localhost:8000');
    assert.equal((await call('GET', '/v1/health', { origin: 'https://evil.example' })).headers.get('access-control-allow-origin'), null);
    assert.equal((await call('OPTIONS', '/v1/state', { origin: 'https://evil.example' })).status, 403);

    const token = await signIn(call);
    await call('PUT', '/v1/state', { token, body: { state: sample(), baseRev: 0 } });
    assert.equal((await call('DELETE', '/v1/account', { token })).status, 204);
    assert.equal((await call('GET', '/v1/state', { token })).status, 401);
    const again = await signIn(call);
    assert.equal((await call('GET', '/v1/state', { token: again })).body.state, null);
});

test('zonedNow gives Israel wall time', async () => {
    const { zonedNow } = await import('../server/src/state.js');
    const d = zonedNow('Asia/Jerusalem', new Date('2026-12-20T22:30:00Z')); // 00:30 on the 21st in Israel (UTC+2)
    assert.equal(d.getDate(), 21);
    assert.equal(d.getHours(), 0);
});

test('MCP path is lenient about how the token is put in the URL', async () => {
    const { call } = setup();
    const token = await signIn(call);
    await call('PUT', '/v1/state', { token, body: { state: sample(), baseRev: 0 } });
    const agent = (await call('POST', '/v1/agent-tokens', { token, body: { name: 'muse' } })).body.token;
    const ping = p => call('POST', p, { body: { jsonrpc: '2.0', id: 7, method: 'ping' } });
    for (const p of [`/mcp/${agent}`, `/mcp/${agent}/`, `/mcp/${encodeURIComponent('"' + agent + '"')}`, `/mcp/${agent}/mcp`, `/mcp/${encodeURIComponent('Bearer ' + agent)}`, `/mcp/${agent.replace(/_/g, '%5F')}`]) {
        const r = await ping(p);
        assert.equal(r.status, 200, p);
        assert.equal(r.body.id, 7);
    }
    const bad = await ping('/mcp/not-a-token');
    assert.equal(bad.status, 401);
    assert.match(bad.body.hint, /Streamable HTTP/);
    assert.equal((await call('GET', `/mcp/${agent}`)).status, 405);
});

// ---------------------------------------------------------------- course import

const SYLLABUS = 'סילבוס כימיה 71074. תרגיל 1 להגשה עד 1.11.2026. בחינה סופית 28.1.2027 בשעה 9:00, 70% מהציון.';
const AI_REPLY = JSON.stringify({ courses: [{ name: 'כימיה', code: '71074', examWeight: 70, assignments: [{ title: 'תרגיל 1', date: '2026-11-01' }, { title: 'מומצא', date: '2026-12-12' }], exams: [{ title: 'סופית', date: '2027-01-28', time: '09:00', moed: 'א' }] }] });

test('syllabus reading: needs sign-in, checks dates against the text, counts and refunds quota', async () => {
    const { env, call } = setup();
    let mode = 'ok';
    const seen = [];
    env.AI = { run: async (model, input) => {
        seen.push(input);
        if (mode === 'quota') throw new Error('4006: you have used up your daily free allocation of 10,000 neurons');
        return { choices: [{ message: { content: mode === 'empty' ? '{"courses":[]}' : AI_REPLY } }] };
    } };
    assert.equal((await call('POST', '/v1/import/syllabus', { body: { text: SYLLABUS } })).status, 401);
    const token = await signIn(call);
    const post = body => call('POST', '/v1/import/syllabus', { token, body });
    assert.equal((await post({ text: 'קצר' })).status, 400);

    const ok = await post({ text: SYLLABUS, semesterStart: '2026-10-11' });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.left, 14);
    assert.deepEqual(ok.body.drafts[0].assignments.map(a => a.date), ['2026-11-01', '']);
    assert.equal(ok.body.drafts[0].exams[0].date, '2027-01-28');
    assert.match(seen[0].messages[1].content, /2026-10-11/);

    mode = 'empty';
    assert.equal((await post({ text: SYLLABUS })).body.code, 'nothing_found');
    mode = 'quota';
    assert.equal((await post({ text: SYLLABUS })).body.code, 'ai_quota');
    mode = 'ok';
    assert.equal((await post({ text: SYLLABUS })).body.left, 12); // the failed call was refunded
    for (let i = 0; i < 12; i++) assert.equal((await post({ text: SYLLABUS })).status, 200);
    assert.equal((await post({ text: SYLLABUS })).body.code, 'user_quota');

    await env.DB.prepare("UPDATE ai_usage SET n = 120 WHERE user_id = '*'").run();
    const other = await signIn(call, 'g-2');
    assert.equal((await call('POST', '/v1/import/syllabus', { token: other, body: { text: SYLLABUS } })).body.code, 'ai_quota');
});

test('university proxy: only known endpoints and valid parameters reach the university', async t => {
    const { call } = setup();
    const urls = [];
    t.mock.method(globalThis, 'fetch', async (url, init) => {
        urls.push([String(url), init?.body]);
        if (/courses\/code\/99999/.test(url)) return new Response('', { status: 404 });
        if (/syllabus/.test(url)) return new Response('', { status: 500 });
        if (/courses\/code/.test(url)) return Response.json([{ id: 5, code: '71074' }]);
        return Response.json([]);
    });
    const c = await call('GET', '/v1/uni/huji/course?code=71074&year=2027', { origin: 'https://klempor.github.io' });
    assert.equal(c.status, 200);
    assert.deepEqual(c.body, { course: [{ id: 5, code: '71074' }], groups: [], assignments: [], syllabus: null });
    assert.equal(c.headers.get('access-control-allow-origin'), 'https://klempor.github.io');
    assert.ok(urls.every(([u]) => u.startsWith('https://shnaton.huji.ac.il/api/')));
    assert.equal((await call('GET', '/v1/uni/huji/course?code=99999&year=2027')).status, 404);
    assert.equal((await call('GET', '/v1/uni/huji/search?q=%D7%9B%D7%99%D7%9E%D7%99%D7%94&year=2027')).status, 200);
    assert.deepEqual(JSON.parse(urls.at(-1)[1]), { year: 2027, q: 'כימיה' });
    const n = urls.length;
    for (const bad of ['/huji/course?code=../x&year=2027', '/huji/course?code=71074&year=1', '/huji/degree?id=1%2F..&year=2027', '/huji/search?q=a&year=2027', '/evil?year=2027', '/openu/course?code=http://x&year=2027']) {
        assert.ok((await call('GET', `/v1/uni${bad}`)).status >= 400, bad);
    }
    assert.equal(urls.length, n);
});

test('agents can add a course; duplicates and bad dates are refused', async () => {
    const { call } = setup();
    const token = await signIn(call);
    await call('PUT', '/v1/state', { token, body: { baseRev: 0, state: sample() } });
    const agent = (await call('POST', '/v1/agent-tokens', { token, body: { name: 'x', scope: 'write' } })).body.token;
    const rpc = args => call('POST', '/mcp', { token: agent, body: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'add_course', arguments: args } } });
    const r = (await rpc({ name: 'פיזיקה', code: '71061', examWeight: 80, exams: [{ title: 'סופית', date: '2027-02-01' }] })).body.result;
    assert.equal(r.structuredContent.exams, 1);
    const state = (await call('GET', '/v1/state', { token })).body.state;
    assert.equal(state.courses.length, 2);
    assert.equal(state.courses[1].grading.examWeight, 80);
    assert.equal((await rpc({ name: 'שוב', code: '071061' })).body.result.isError, true);
    assert.equal((await rpc({ name: 'תאריך', exams: [{ title: 'x', date: '1.2.2027' }] })).body.result.isError, true);
    assert.equal((await call('POST', '/v1/agent/courses', { token: agent, body: { name: 'ביולוגיה' } })).status, 201);
});
