// Small HTTP helpers: JSON responses, errors, CORS, body limits.

export class HttpError extends Error {
    constructor(status, code, message, extra = {}) {
        super(message);
        this.status = status;
        this.code = code;
        this.extra = extra;
    }
}

export const fail = (status, code, message, extra) => { throw new HttpError(status, code, message, extra); };

export function json(body, status = 200, headers = {}) {
    return new Response(body === null ? null : JSON.stringify(body), {
        status,
        headers: { 'content-type': 'application/json; charset=utf-8', ...headers },
    });
}

export function text(body, type = 'text/plain', status = 200, headers = {}) {
    return new Response(body, { status, headers: { 'content-type': `${type}; charset=utf-8`, ...headers } });
}

export const empty = (status = 204) => new Response(null, { status });

export const MAX_BODY = 1024 * 1024; // 1 MB

export async function readJSON(request, max = MAX_BODY) {
    const declared = Number(request.headers.get('content-length') || 0);
    if (declared > max) fail(413, 'too_large', 'הנתונים גדולים מדי (מעל 1MB)');
    const raw = await request.text();
    if (raw.length > max) fail(413, 'too_large', 'הנתונים גדולים מדי (מעל 1MB)');
    try {
        return raw ? JSON.parse(raw) : {};
    } catch {
        fail(400, 'bad_json', 'גוף הבקשה אינו JSON תקין');
    }
}

/** The app origin, plus localhost for development. */
export function allowedOrigin(origin, env) {
    if (!origin) return '';
    if (origin === (env.APP_ORIGIN || 'https://klempor.github.io')) return origin;
    if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return origin;
    return '';
}

export function withCors(response, request, env) {
    const origin = allowedOrigin(request.headers.get('origin'), env);
    if (!origin) return response;
    const r = new Response(response.body, response);
    r.headers.set('access-control-allow-origin', origin);
    r.headers.set('vary', 'origin');
    r.headers.set('access-control-expose-headers', 'mcp-session-id');
    return r;
}

export function preflight(request, env) {
    const origin = allowedOrigin(request.headers.get('origin'), env);
    if (!origin) return empty(403);
    return new Response(null, {
        status: 204,
        headers: {
            'access-control-allow-origin': origin,
            'access-control-allow-methods': 'GET, POST, PUT, DELETE, OPTIONS',
            'access-control-allow-headers': 'authorization, content-type, mcp-session-id, mcp-protocol-version',
            'access-control-max-age': '86400',
            vary: 'origin',
        },
    });
}
