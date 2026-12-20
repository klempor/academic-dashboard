// Authentication: Google ID tokens (app sign-in), session tokens, agent tokens.
// Tokens are random 32-byte values; the database stores only their SHA-256 hashes.

import { fail } from './http.js';

const enc = new TextEncoder();
const SESSION_DAYS = 180;

export function b64url(bytes) {
    let s = '';
    for (const b of bytes) s += String.fromCharCode(b);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromB64url(str) {
    const s = str.replace(/-/g, '+').replace(/_/g, '/');
    const bin = atob(s + '='.repeat((4 - (s.length % 4)) % 4));
    return Uint8Array.from(bin, c => c.charCodeAt(0));
}

export function randomToken(prefix) {
    return prefix + b64url(crypto.getRandomValues(new Uint8Array(32)));
}

export const randomId = prefix => prefix + b64url(crypto.getRandomValues(new Uint8Array(9)));

export async function sha256(value) {
    const digest = await crypto.subtle.digest('SHA-256', enc.encode(value));
    return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('');
}

// ------------------------------------------------------------------ Google

let jwksCache = { keys: null, until: 0 };

async function googleKeys(env) {
    if (env.TEST_GOOGLE_JWKS) return JSON.parse(env.TEST_GOOGLE_JWKS).keys; // tests only, never set in production
    if (jwksCache.keys && Date.now() < jwksCache.until) return jwksCache.keys;
    const res = await fetch('https://www.googleapis.com/oauth2/v3/certs');
    if (!res.ok) fail(502, 'google_unavailable', 'לא הצלחנו לאמת מול Google, נסו שוב');
    const maxAge = Number(/max-age=(\d+)/.exec(res.headers.get('cache-control') || '')?.[1] || 3600);
    jwksCache = { keys: (await res.json()).keys, until: Date.now() + maxAge * 1000 };
    return jwksCache.keys;
}

/** Verifies a Google Identity Services ID token. Returns its claims. */
export async function verifyGoogleIdToken(credential, env, now = Date.now()) {
    const parts = String(credential || '').split('.');
    if (parts.length !== 3) fail(401, 'bad_credential', 'ההתחברות עם Google נכשלה');
    let header, claims;
    try {
        header = JSON.parse(new TextDecoder().decode(fromB64url(parts[0])));
        claims = JSON.parse(new TextDecoder().decode(fromB64url(parts[1])));
    } catch {
        fail(401, 'bad_credential', 'ההתחברות עם Google נכשלה');
    }
    if (header.alg !== 'RS256') fail(401, 'bad_credential', 'ההתחברות עם Google נכשלה');
    const jwk = (await googleKeys(env)).find(k => k.kid === header.kid);
    if (!jwk) fail(401, 'bad_credential', 'ההתחברות עם Google נכשלה');
    const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
    const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, fromB64url(parts[2]), enc.encode(`${parts[0]}.${parts[1]}`));
    if (!ok) fail(401, 'bad_credential', 'ההתחברות עם Google נכשלה');
    if (!['accounts.google.com', 'https://accounts.google.com'].includes(claims.iss)) fail(401, 'bad_credential', 'ההתחברות עם Google נכשלה');
    if (claims.aud !== env.GOOGLE_CLIENT_ID) fail(401, 'bad_audience', 'ההתחברות עם Google נכשלה');
    if (!claims.exp || claims.exp * 1000 < now - 60_000) fail(401, 'expired', 'ההתחברות פגה, נסו שוב');
    if (!claims.sub) fail(401, 'bad_credential', 'ההתחברות עם Google נכשלה');
    return claims;
}

// ------------------------------------------------------------------ sessions

export async function createSession(db, userId, now = new Date()) {
    const token = randomToken('s_');
    const expires = new Date(now.getTime() + SESSION_DAYS * 86400_000);
    await db.prepare('INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)')
        .bind(await sha256(token), userId, now.toISOString(), expires.toISOString()).run();
    return token;
}

export function bearer(request) {
    const h = request.headers.get('authorization') || '';
    return /^Bearer\s+(\S+)$/i.exec(h)?.[1] || '';
}

/** Session token → user row. */
export async function requireSession(request, env, now = new Date()) {
    const token = bearer(request);
    if (!token.startsWith('s_')) fail(401, 'unauthorized', 'צריך להתחבר מחדש');
    const row = await env.DB.prepare(
        'SELECT u.id, u.email, u.name, s.token_hash, s.expires_at FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?',
    ).bind(await sha256(token)).first();
    if (!row || row.expires_at < now.toISOString()) fail(401, 'unauthorized', 'צריך להתחבר מחדש');
    return row;
}

/** Agent token (header, or `key` for calendar feeds / path for MCP) → { userId, scope, tokenId }. */
export async function requireAgent(env, token, now = new Date()) {
    if (!token || !token.startsWith('ad_')) fail(401, 'unauthorized', 'חסר טוקן סוכן תקין (ad_…)');
    const row = await env.DB.prepare('SELECT id, user_id, scope, last_used_at FROM agent_tokens WHERE token_hash = ?')
        .bind(await sha256(token)).first();
    if (!row) fail(401, 'unauthorized', 'הטוקן בוטל או אינו תקין');
    // Touch last_used_at at most once a minute.
    const stamp = now.toISOString();
    if (!row.last_used_at || row.last_used_at.slice(0, 16) !== stamp.slice(0, 16)) {
        await env.DB.prepare('UPDATE agent_tokens SET last_used_at = ? WHERE id = ?').bind(stamp, row.id).run();
    }
    return { userId: row.user_id, scope: row.scope, tokenId: row.id };
}
