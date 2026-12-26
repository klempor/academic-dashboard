# Semi API server

Cloudflare Worker + D1. Account sync (Sign in with Google), agent tokens, REST agent API and an MCP server. Contract: [docs/API.md](../docs/API.md).

Live at `https://semi-api.semi-api.workers.dev`.

## Layout

```
src/index.js     router, sessions, state, agent tokens, agent REST API
src/auth.js      Google ID token verification (JWKS), token hashing
src/state.js     optimistic-concurrency storage + agent read/write operations
src/mcp.js       MCP over Streamable HTTP (JSON-RPC)
src/university.js  proxy to public university course pages (allowlisted endpoints)
src/syllabus.js  syllabus text → course drafts with Workers AI, daily quotas
src/http.js      JSON / CORS / body-limit helpers
migrations/      D1 schema
```

The Worker imports `../../js/core/*.js`: the planner, schema and merge code are shared with the app, so agents see exactly what the student sees.

## Commands (from this folder)

```bash
npx wrangler@4 d1 migrations apply academic-dashboard --remote   # after adding a migration
npx wrangler@4 deploy                                            # deploy
npx wrangler@4 tail                                              # live logs
```

Local development: `npx wrangler@4 d1 migrations apply academic-dashboard --local`, then `npx wrangler@4 dev`. The app accepts `http://localhost:*` origins, so point `API_BASE` in `js/config.js`, and the same address in the Content-Security-Policy of `index.html`, at the dev server while testing (and add `http://localhost:8000` to the Google client's authorized origins to test sign-in).

Workers AI has no local emulation: reading a syllabus in `wrangler dev` uses the account's real daily quota.

Tests run in Node with no Cloudflare tooling (D1 is emulated with `node:sqlite`): `node --test tests/*.test.js` from the repo root.

## Configuration

Everything is in `wrangler.jsonc` and none of it is secret: the D1 database id, the Google OAuth client id, and the app origin allowed by CORS. There are no secrets to set. Session and agent tokens are random values stored only as SHA-256 hashes.

`TEST_GOOGLE_JWKS` is for tests only; never set it in production.
