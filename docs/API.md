# Sync and agent API (contract)

> Status: **live** at `https://semi-api.semi-api.workers.dev`. The server is a Cloudflare Worker with a D1 database (code in [`server/`](../server), deploy notes in [`server/README.md`](../server/README.md)). It bundles the same `js/core/*.js` modules as the app, so the weekly plan an agent receives is identical to what the student sees. The app's client is `js/services/sync.js` (sync) and `js/ui/account.js` (sign-in, agent tokens, calendar feed).

## Principles

- **Local-first.** The app works fully offline. The server stores one state document per user, and the client merges before every write (`js/core/merge.js`), so concurrent devices never lose data.
- **Agents get least privilege.** Agents use separate tokens that the student creates and revokes. They are read-only by default and never the student's session token.
- **No personal data the app does not need.** The server stores the Google `sub`, email and display name, plus the state document.

## Authentication

| Who | How | Header |
|---|---|---|
| App (student) | Sign in with Google (Google Identity Services ID token), exchanged for a session token | `Authorization: Bearer <session>` |
| Agent | Personal agent token created in Settings → "גישה ישירה לסוכנים" | `Authorization: Bearer ad_<token>` |

Tokens are random 32-byte values. The server stores only their SHA-256 hashes.

## Endpoints

### Session

```
POST /v1/auth/google        { credential: "<Google ID token>" }
                            → 200 { token, user: { id, email, name } }
POST /v1/auth/logout        → 204
GET  /v1/me                 → { id, email, name }
```

The server verifies the ID token signature against Google's JWKS, and checks that `aud` equals the client id and that `exp` has not passed.

### State (session token)

```
GET  /v1/state              → 200 { state, rev }            (state: schema v3, or null for a new user)
PUT  /v1/state              { state, baseRev }
                            → 200 { rev }                    (baseRev matched; stored)
                            → 409 { state, rev }             (someone else wrote first: merge locally and retry)
```

`rev` is an integer that increases by one on every write. A write is accepted only when `baseRev` equals the stored `rev` (optimistic concurrency). The body is limited to 1 MB.

### Agent tokens (session token)

```
GET    /v1/agent-tokens                 → [{ id, name, scope, createdAt, lastUsedAt }]
POST   /v1/agent-tokens  { name, scope: "read" | "write" }
                                        → 201 { id, token }   (token shown once)
DELETE /v1/agent-tokens/:id             → 204
```

### Course import

University lookups are public course data: no token, their own limit of 60 requests per minute per IP, cached for an hour. `year` is the end year of the academic year (2027 = תשפ״ז). Only these paths are proxied, and bodies are passed through as the university sends them; `js/core/lookup.js` interprets them. Tel Aviv University and the Technion have open CORS, so the app reads them directly.

```
GET /v1/uni/huji/search?q=&year=            → course list (Hebrew University catalog)
GET /v1/uni/huji/course?code=&year=         → { course, groups, assignments, syllabus }
GET /v1/uni/huji/degrees?q=&year=           → degree programs
GET /v1/uni/huji/degree?id=&year=           → the degree's courses by year
GET /v1/uni/openu/course?code=&year=        → HTML (windows-1255 or UTF-8)
GET /v1/uni/openu/groups?code=|q=&year=&term=a|b|c → HTML
```

Syllabus reading (session token):

```
POST /v1/import/syllabus { text, semesterStart? } → { drafts: [Draft], truncated, left }
```

The app extracts the text on the device, so files never reach the server, and the text is not stored. Workers AI (`gemma-4-26b-a4b-it`) turns it into course JSON; any date that does not appear in the text, or is far from the semester, is dropped and reported in the draft's `notes`. Limits: 15 documents per user per day and 120 for the whole service, which keeps it inside Cloudflare's free daily allowance. Error codes: `no_text`, `nothing_found`, `user_quota`, `ai_quota`, `ai_failed`. `Draft` is described at the top of `js/core/lookup.js`.

### Agent read API (agent token)

```
GET /v1/agent/weekly-plan?horizon=7     → weekly-plan JSON (docs/SCHEMA.md#weekly-plan)
GET /v1/agent/brief?horizon=7           → text/markdown; the same brief as "copy for AI"
GET /v1/agent/courses                   → [{ id, name, code, instructor, time, links, counts }]
GET /v1/agent/courses/:id               → course + progress
GET /v1/agent/calendar.ics?key=ad_…     → iCalendar feed (subscribe from Google/Apple Calendar; calendars cannot send headers, so the token goes in `key`)
```

### Agent write API (agent token with `write` scope)

```
POST /v1/agent/progress  { courseId, itemId, done?: boolean, grade?: number }   → 200
POST /v1/agent/tasks     { title, date?: "YYYY-MM-DD", courseId? }               → 201 { id }
POST /v1/agent/courses   { name, code?, units?, meetings?, assignments?, exams?, … } → 201 { id, … } (409 if the code exists)
```

Agent writes go through the same merge path. They appear on every device at the next sync, and the app shows them with an "added by agent" label.

## MCP server

`POST /mcp` (Streamable HTTP transport, JSON responses). Auth is an agent token in the `Authorization` header, or in the path, `POST /mcp/ad_…`, for clients that accept only a URL (Claude's custom connectors). Treat that URL like a password. Read-only tokens only see the read tools.

Exact transport: **Streamable HTTP, stateless**. Every message is a `POST` with a JSON-RPC 2.0 body (`content-type: application/json`), and the reply is a plain JSON response, never SSE. No `Mcp-Session-Id` is needed. Notifications (`notifications/initialized`) get `202`. `GET` returns `405` (no server-initiated stream), which MCP clients treat as normal. The server is lenient about the token in the path (URL-encoded, quoted, a `Bearer ` prefix, or a trailing segment all work). Supported protocol versions: 2025-11-25, 2025-06-18, 2025-03-26, 2024-11-05.

| Tool | Scope | Description |
|---|---|---|
| `get_weekly_plan` | read | `{ horizonDays?: number }` → weekly-plan JSON |
| `get_brief` | read | Markdown brief with a planning prompt |
| `list_courses` | read | courses with progress summary |
| `get_course` | read | `{ courseId }` → full course and progress |
| `mark_done` | write | `{ courseId, itemId, done }` |
| `add_task` | write | `{ title, date?, courseId? }` |
| `add_course` | write | a whole course (docs/SCHEMA.md#course) → counts; refuses an existing course number |

Connect from Claude: Settings → Connectors → Add custom connector → `https://semi-api.semi-api.workers.dev/mcp/ad_…` (the app shows this URL, ready to copy, when it creates a token).

Claude Code: `claude mcp add --transport http semi https://semi-api.semi-api.workers.dev/mcp --header "Authorization: Bearer ad_…"`.

## D1 schema

```sql
CREATE TABLE users (
  id TEXT PRIMARY KEY,              -- random
  google_sub TEXT UNIQUE NOT NULL,
  email TEXT, name TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE states (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  rev INTEGER NOT NULL,
  state TEXT NOT NULL,              -- JSON, schema v3
  updated_at TEXT NOT NULL
);
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL, expires_at TEXT NOT NULL
);
CREATE TABLE agent_tokens (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL, scope TEXT NOT NULL CHECK (scope IN ('read','write')),
  created_at TEXT NOT NULL, last_used_at TEXT
);
CREATE TABLE ai_usage (             -- daily counters; user_id '*' = whole service
  user_id TEXT NOT NULL, day TEXT NOT NULL,
  n INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, day)
);
```

## Limits and safety

- CORS: only the app origin (`https://klempor.github.io`) and `http://localhost:*` for development.
- Rate limit: 60 requests per minute per token (per IP without one), via the Workers rate-limit binding.
- User-Agent: Cloudflare's edge blocks some default library agents (notably Python's `Python-urllib/*`) with `403` and the body `error code: 1010`, before the Worker runs. Clients should send their own `User-Agent` (any value, e.g. `semi-client/1.0`). A custom domain with Browser Integrity Check turned off would remove this; workers.dev does not allow changing it.
- Time zone: dates in agent responses are computed in `Asia/Jerusalem` (`TIME_ZONE` var).
- Sessions last 180 days. Up to 20 agent tokens per user.
- Errors: `{ error: "<Hebrew message>", code: "<machine code>" }`.
- Account deletion: `DELETE /v1/account` removes the user and all their rows.
