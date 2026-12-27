# stored: Blueprint

> [!IMPORTANT]
> **Governed document. Read this before editing.**
> - **Purpose:** how the project is built: stack, components, structure, MVP, milestones. It must never contradict `PHILOSOPHY.md`.
> - **Keep it current, with consent.** When work changes or reveals something this file describes (a new component, a moved directory, a finished milestone, a deferred decision now made), *propose* an update so it matches reality. Never change it silently.
> - **AI agents and implementers:** never edit this file on your own initiative. Show the user the exact change (diff) and the reason, and edit only after they explicitly approve *that change*. Approval of a task is not approval to edit this file.
> - **Protect the intent.** Changes to stack, components, dependency direction, top-level structure or MVP scope **also need an ADR**. Small factual updates (glossary, checking off milestones) need user approval but no ADR.
> - **Record it.** Each approved change gets a row in *Amendments* below. Do not edit or remove this header.
>
> Status: Accepted · Last changed: 2026-12-27

## Overview
`stored` is one Node process in one container. Fastify serves the JSON API (`/api/*`), an SSE stream (`/api/events`), the public share route (`/s/<token>/<slug>-<6hex>.<ext>`), raw authenticated file responses and the built React SPA. Files live as plain files under `/workspace`; everything the app must remember (password hash, sessions, shares, jobs) lives in SQLite at `/data/stored.db`. Every change to the workspace tree commits through one in-process **mutation queue**. Copy, move and delete run as server-side **jobs** whose state is in SQLite and pushed to every open tab over SSE. Uploads are the one operation owned by the browser tab: each file streams in its own request to a staging area and then commits through the queue. When `STORED_PUBLIC_URL` carries a path prefix, the whole app is mounted under that prefix: Fastify strips it before routing, a gate returns plain 404 outside it, and `/healthz` remains at the root.

```
Browser (React SPA) ── /api/* (JSON, multipart) ──┐
   ▲   │ EventSource /api/events (SSE)             │
   │   ▼                                           ▼
┌──────────────────── Fastify (one process) ─────────────────────┐
│ http routes → services: auth, workspace, mutations, jobs,     │
│               uploads, shares, raw                              │
│               infra: config, db (SQLite WAL), events (SSE hub) │
└───────────────┬─────────────────────────────┬──────────────────┘
                ▼                             ▼
     /data/stored.db (WAL)        /workspace (plain files + .stored/tmp)

Public consumer ── GET /s/<token>/<slug>-<6hex>.<ext> ──▶ raw bytes (no app)
```

## Stack
Majors current at founding (December 2026); exact versions are pinned in `package-lock.json`.

| Concern | Choice | ADR |
|---|---|---|
| Language / runtime | TypeScript 7 (`strict`) on Node.js 26 LTS | 0002 |
| Web framework | Fastify 5 with `@fastify/static`, `@fastify/cookie`, `@fastify/multipart` | 0002 |
| UI | React 19 + Vite 8 + Tailwind CSS 4 (CSS-first `@theme` tokens) + `lucide-react`; Inter variable font, self-hosted via Fontsource | 0002 |
| Client state | React context + hooks; no state library (TanStack Query deferred) | 0002 |
| Storage | `better-sqlite3` 13 (SQLite, WAL) for app state; plain filesystem for the workspace | 0002 |
| Password hashing | Argon2id via built-in `node:crypto` (`argon2` / `argon2Sync`) | 0004 |
| Testing / lint | Vitest 5; Biome 2 (formatter + linter) | 0002 |
| Build / packages | npm, lockfile committed; Vite builds the client with relative asset URLs (`base: "./"`) → `dist/client`, tsc builds the server → `dist/server` | 0002 |
| Packaging / hosting | Single Docker image (`node:26-alpine`, `USER node`, amd64 + arm64), `compose.yaml`, plain HTTP `:3000` behind the owner's TLS proxy | 0003 |

Why `better-sqlite3` and not `node:sqlite`: the built-in module is still a Release Candidate in Node 26. Why built-in Argon2id and not a native package: `node:crypto` has shipped stable Argon2 since Node 24.7, so there is no native build step.

## Components
### Server (`src/server`)
| Module | Single responsibility | Depends on |
|---|---|---|
| `config` | Parse and validate env into a typed config at startup; fail fast. | — |
| `db` | Open SQLite (WAL, `busy_timeout`), create schema, expose typed queries. | config |
| `events` | SSE hub: snapshot on connect, broadcast `job` / `files-changed`, heartbeat. | — |
| `workspace` | Path confinement, path rules, listings, stats, safe names, reserved `.stored`, symlink policy. | config |
| `auth` | Bootstrap credentials, Argon2id hashes, sessions, login throttling, request guard. | db, config |
| `shares` | Share rows keyed by path, token minting, slug and canonical URL building. | db, config |
| `mutations` | The single serialized queue: mkdir, rename, conflict naming, no-clobber commit, share-path sync. | workspace, db, shares |
| `jobs` | Job rows + FIFO runner for copy, move, delete; progress; EXDEV fallback; boot recovery. | mutations, workspace, db, events |
| `uploads` | Multipart streaming into `.stored/tmp`, byte cap, abort cleanup, commit via the queue. | workspace, mutations, config |
| `raw` | One raw-file responder: type policy, disposition, security headers, ETag, single Range, HEAD. | workspace |
| `http` | App assembly: plugins, route registration, error handler, auth hook wiring, static SPA. | all modules |

### Client (`src/client`)
| Module | Single responsibility | Depends on |
|---|---|---|
| `api` | Typed fetch wrappers for `/api/*`, error normalization, XHR upload helper. | — |
| `router` | Route table, URL building/parsing (one encoded segment per name), `navigate`, `popstate`, link interception; app-relative paths prefixed with the base path. | — |
| `basePath` | Runtime base path from the server-injected `<base>` and `#stored-config`: builds/strips prefixed app URLs, resolves the effective app URL. | — |
| `session` | Auth state: login, forced set-password, logout, `next` handling. | api, router |
| `browser` | Folder view: breadcrumbs, filter, sort, rows, drop target, row actions. | api, dialogs, router |
| `jobs` | Job store fed by SSE + snapshot fetch; job tray UI; refetch on reconnect and focus. | api |
| `uploads` | Upload queue (2 concurrent), per-file progress, cancel, retry, leave guard. | api |
| `shares` | Share toggle, copy-link action, "Shared" badge state. | api, browser |
| `dialogs` | Confirm, new folder, rename, move, preview (image viewer, media players), set-password. | — |
| `settings` | Account settings view: change password form, appearance (System / Light / Dark), about. | api, dialogs, router, theme |
| `theme` | Appearance preference (`system` / `light` / `dark`): applies `data-theme` + `color-scheme` before paint, follows OS changes, syncs across tabs, exposes a subscribe hook. | — |
| `ui` | Design tokens and primitives: Button, Field, Toast, ProgressBar, Spinner, Skeleton, EmptyState, Menu. | — |

Dependency direction: `http routes → services (auth, workspace, mutations, jobs, uploads, shares, raw) → infra (config, db, events)`. Services never import route modules. Client: `views → stores → api`. `src/shared` imports nothing (types and constants only).

## Data flow
- **Files:** `/workspace` is the only source of truth for file bytes and tree shape; the app keeps no file index. Listings, previews and downloads read the filesystem directly. Shares reference workspace-relative paths, so every rename/move/delete done in the app rewrites or removes matching share rows in the same queued mutation. Changes made directly on the host show up in listings immediately; an out-of-band rename breaks that file's share link (404) — accepted for a single admin.
- **App state:** `/data/stored.db` owns the admin password hash, login throttle counters, sessions, shares and jobs. In memory only: the mutation queue, the running job, SSE subscribers, per-IP counters, and the hash of the current starting/temp credential.
- **Login:** `POST /api/auth/login` → `auth` verifies against the DB hash, else the starting/temp credential → creates a session row (storing only SHA-256 of the id) → sets the cookie → `{ mustChangePassword }`.
- **Upload:** browser → `POST /api/uploads?path=<dir>` (multipart, one file) → stream to `/workspace/.stored/tmp/<uuid>` counting bytes → fsync → enqueue commit → validate name, pick the next conflict-free name, no-clobber commit into `<dir>` → 201 `{ entry }` → SSE `files-changed`.
- **Job:** `POST /api/files/copy|move|delete` → insert row `queued` → 202 `{ job }` → FIFO runner marks it `running`, executes in small steps (each path-changing step through the mutation queue), persists throttled progress, broadcasts `job` → terminal `done|failed` + `files-changed`. On boot, rows left `queued`/`running` become `interrupted`.
- **Share serve:** `GET|HEAD /s/<token>[/…]` → look up share by token → resolve path inside `/workspace` → `raw` responder → stream bytes. No session, no app shell.

## External interfaces

### Configuration (env)
| Variable | Default | Meaning |
|---|---|---|
| `PORT` | `3000` | HTTP listen port inside the container. |
| `STORED_WORKSPACE_DIR` | `/workspace` | Root of managed files. |
| `STORED_DATA_DIR` | `/data` | SQLite database and WAL files. |
| `STORED_ADMIN_PASSWORD` | unset | Starting password, used only while no password hash exists in the database. Ignored once a hash is stored. |
| `STORED_PUBLIC_URL` | unset | Public base URL of the app: `scheme://host[:port]` with an optional path prefix, e.g. `https://files.example.com` or `https://example.com/stored`. Sets the app's mount path, share/direct links and the URL shown in Settings. Unset = served at the root; absolute URLs fall back to the request origin. Rejects credentials, query/fragment and non-canonical paths; a path cannot be `/healthz`. |
| `STORED_TRUST_PROXY` | off | Comma-separated IPs or CIDRs of the trusted proxy as seen from inside the container (e.g. `127.0.0.1,::1` or `172.18.0.0/16`). Hop counts are not supported (Fastify 5 rejects them). Set only when the container is reachable solely through the proxy. |
| `STORED_MAX_UPLOAD_BYTES` | unlimited | Per-file upload cap, enforced by counted streamed bytes. |

Secure cookies are enabled when `STORED_PUBLIC_URL` is `https://…` or the request arrived over HTTPS through a trusted proxy. Cookies stay `Path=/` and host-only even when the app is mounted under a path prefix.

### HTTP API
All routes are session-protected unless marked public (RULES `SEC-01`). Error body: `{ "error": { "code": "…", "message": "…" } }`. Codes: `bad_request`, `unauthorized`, `password_change_required`, `forbidden`, `not_found`, `conflict`, `payload_too_large`, `disk_full`, `rate_limited`, `unsupported_media_type`, `internal`. Routes are app-relative: when the base URL has a path prefix, every route below is served only under that prefix; requests outside it get a plain 404. `GET /healthz` remains available at the root for container health checks.

| Route | Auth | Purpose / contract |
|---|---|---|
| `POST /api/auth/login` | public, throttled | `{ password }` → 200 `{ mustChangePassword }` + session cookie; 401 generic; 429 + `retryAfterSeconds`. |
| `POST /api/auth/logout` | session | Deletes the session row, clears the cookie → 204. |
| `GET /api/auth/me` | session (allowed during forced change) | `{ mustChangePassword }`. |
| `POST /api/auth/change-password` | session (allowed during forced change) | `{ currentPassword?, newPassword }` → 204. While `must_change_password` is set, `currentPassword` is not required and the new password must differ from the bootstrap credential; otherwise `currentPassword` is verified and the new password must differ from the current one. Stores the hash, clears the flag and throttle counters, rotates the session, deletes other sessions. |
| `GET /api/files?path=` | session | `{ path, parent, entries[] }`; entry `{ name, path, kind: "file"\|"dir"\|"symlink"\|"other", size, modifiedAt, share: { url } \| null }`. |
| `GET /api/files/content?path=&disposition=` | session | Raw response (policy below). `inline` only for passive types (415 otherwise); `attachment` always allowed. GET/HEAD, Range. Used for download, preview and open-in-tab. |
| `POST /api/uploads?path=` | session | Multipart, exactly one file part → 201 `{ entry }` (final, possibly renamed, name). 400 invalid name, 413 too large, 507 disk full. |
| `POST /api/folders` | session | `{ path, name }` → 201 `{ entry }`; 409 if the name exists. |
| `POST /api/files/rename` | session | `{ path, newName }` → 200 `{ entry }`; 409 if the target exists; works for files and folders; rewrites share paths. |
| `POST /api/files/copy` | session | `{ path, destination }` → 202 `{ job }`. |
| `POST /api/files/move` | session | `{ path, destination }` → 202 `{ job }`. |
| `POST /api/files/delete` | session | `{ path }` → 202 `{ job }`; recursive for folders; removes shares under the path. |
| `GET /api/jobs` | session | `{ jobs[] }`: active jobs + last 50 terminal jobs within 7 days, newest first. |
| `POST /api/shares` | session | `{ path }` (file only) → 201 `{ share: { url } }`; existing share → 200 with the same URL; 400 for folders. |
| `DELETE /api/shares?path=` | session | Removes the share → 204; the link 404s immediately. |
| `GET /api/events` | session | SSE stream: `hello` → `{ jobs }`; `job` → job object; `files-changed` → `{ path }`; `: ping` heartbeat every 20 s. Headers: `text/event-stream`, `Cache-Control: no-store`, `X-Accel-Buffering: no`. |
| `GET /healthz` | public | 200 `{ "ok": true }`. |
| `GET\|HEAD /s/:token` and `/s/:token/:slug` | public | Raw response for the shared file; unknown token → plain 404 (never the SPA). |

Job object: `{ id, type: "copy"|"move"|"delete", path, destination, state: "queued"|"running"|"done"|"failed"|"interrupted", bytesTotal, bytesDone, error, createdAt, startedAt, finishedAt }`.

### Client routes (SPA)
Every view is a real URL, driven by the History API (`pushState` / `popstate`) and a small hand-rolled router — no router dependency (ADR-0008). Each folder or file name is one percent-encoded path segment (`encodeURIComponent`). The server only serves `index.html` for app paths; every API call re-validates the path. Routes are app-relative: the client prefixes them with the runtime base path (`withBase`), reads `window.location.pathname` without the prefix and navigates with the prefix. Vite builds with `base: "./"`; the server serves `index.html` with `<base href="<basePath>/">` first in `<head>` and a `#stored-config` JSON script (`{ basePath, publicUrl }`) before the module script.

| URL | View |
|---|---|
| `/login` | Login screen. Already signed in → `next` or `/files`. |
| `/set-password` | Forced first-run change (only while `must_change_password`). |
| `/files` | Root folder. |
| `/files/<seg>/<seg>/…` | Folder listing if the path is a folder; if it is a file, its parent folder with the preview modal open on that file (symlinks/other → "Preview not available"). |
| `/settings` | Account settings: change password, appearance (System / Light / Dark), about (version and app URL). |
| anything else | In-app "Page not found" view with a link to `/files`. |

- **Server fallback:** `GET`/`HEAD` requests that accept `text/html`, do not start with `/api/`, `/s/` or `/healthz`, and are not an existing static asset return `index.html` (`Cache-Control: no-cache`, with the injected `<base>` and `#stored-config`). Hashed `/assets/*` are immutable. Unknown `/api/*` → JSON 404; unknown `/s/*` → plain 404 (never the app shell). All of these live under the base path when one is configured; non-prefixed paths get a plain 404.
- **Auth and `next`:** an unauthenticated deep link goes to `/login?next=<encoded path+query>`; while `must_change_password` is set the flow continues through `/set-password?next=…`; after success it returns to `next` only if it starts with a single `/`, else `/files`. `/` is replaced with `/files` (or `/login`). `next` stays app-relative (never includes the base path).
- **History:** opening a folder, opening a preview and opening `/settings` each push an entry. Closing a preview opened from its folder calls `history.back()`; closing a deep-linked preview replaces the URL with the folder. `popstate` re-renders the matched route, so Back/Forward walk folders, previews and settings correctly.
- **Links are real `<a href>` elements** (folders, files, settings) prefixed with the base path; the router intercepts plain left-clicks, so Ctrl/Cmd/middle-click open a new tab. Row menus and dialogs (rename, move, new folder, confirm, share) plus sort and filter are ephemeral UI state and stay out of the URL.
- **Resolving a file URL:** try `GET /api/files?path=<full>` (folder) → on 404 fetch the parent listing and match the name as a file → open the preview over the parent folder; if neither exists → in-app "not found" state with a link to the parent.

### Raw file response policy (share, content, download)
One responder, used by `/s/…` and `/api/files/content`. Token lookup is the only thing `/s/` does; the slug segment is ignored.

| Extensions | `Content-Type` | Served inline? |
|---|---|---|
| `png`, `jpg`, `jpeg`, `gif`, `webp`, `avif` | `image/*` | yes |
| `mp4`, `webm`, `mov`, `m4v` | `video/*` | yes |
| `mp3`, `m4a`, `ogg`, `wav`, `flac`, `aac` | `audio/*` | yes |
| `pdf` | `application/pdf` | yes |
| `txt`, `log`, `md`, `csv` | `text/plain; charset=utf-8` | yes |
| `json` | `application/json` | yes |
| everything else — including `html`, `htm`, `svg`, `xml`, `js`, `mjs`, `css`, unknown | `application/octet-stream` | no → `attachment` |

Every raw response carries: `Content-Length`, `Accept-Ranges: bytes`, `ETag` (opaque `"<16 hex>"` from name + size + mtime — never derived from the token), `Last-Modified`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Cache-Control: private, no-store`, `X-Accel-Buffering: no`, `Content-Security-Policy: sandbox; default-src 'none'; base-uri 'none'; form-action 'none'`, and `Content-Disposition: inline|attachment; filename="<ascii>"; filename*=UTF-8''<encoded>` with the file's current real name. Raw responses are never compressed (compression would break `Content-Length` and byte ranges) and never buffered whole — media players seek with repeated `Range` requests.

- Range: a single `bytes=` range (closed, open-ended or suffix) → 206 + `Content-Range`; unsatisfiable → 416 + `Content-Range: bytes */<size>`; multiple ranges are ignored → 200 full body. `If-None-Match` → 304. HEAD returns the same headers without a body.
- Streamed with `fs.createReadStream`; never buffered whole.
- **Preview in the UI** (one modal at a time; closing it pauses media and releases the element):
  - **Video and audio:** native `<video controls preload="metadata">` / `<audio controls preload="metadata">` pointed at the inline content route — never fetched into a blob, never autoplayed. Playback and seeking stream straight from disk through `Range` requests, so long-form videos start quickly, seek and resume without loading the whole file. If the browser cannot decode the container or codec (`error` event), show "This format can't play in your browser — download instead" with a Download button.
  - **Images** (raster only): opens fit-to-screen as a plain `<img>` at the inline content URL (no canvas, no library). Controls: zoom out / zoom in (toolbar buttons, `Ctrl`/`Cmd` + wheel or trackpad pinch, `+`/`-` keys), live zoom percentage, Fit, 1:1, drag to pan when zoomed, double-click toggles Fit ↔ 100 %, `0` = Fit, `1` = 1:1, `Escape` = close. Zoom range 10 %–800 %; wheel zoom keeps the point under the cursor fixed; panning is clamped so the image cannot be dragged out of view.
  - **PDF:** the browser's built-in viewer in an `<iframe>` at the inline content URL.
  - **Text** (`txt`/`log`/`md`/`csv`/`json`): fetched and rendered as text in `<pre>` (first 512 KB, truncation note).
  - Everything else, including HTML/SVG/XML and symlinks: "No preview — download only" (symlinks: "Preview not available"). A failed load or decode shows a plain error state with Download and Retry.

### Share link format
`{base}/s/{token}/{slug}-{6hex}.{ext}`

- `base` = `STORED_PUBLIC_URL` (may include a path prefix) or the request origin. `token` = 22-char base62 from 128 CSPRNG bits. `{6hex}` = first 6 hex chars of `SHA-256(token)`.
- `slug` = current file base name, NFKD-normalized, diacritics stripped, lowercased, runs outside `[a-z0-9]` collapsed to one `-`, trimmed, max 48 chars, empty → `file`. `ext` = lowercased `[a-z0-9]{1,10}` of the current extension, dropped otherwise.
- Canonical link shown in the UI always reflects the current name; old links (any slug) keep working because lookup uses only the token.

### Database schema (`/data/stored.db`)
```sql
settings(key TEXT PRIMARY KEY, value TEXT NOT NULL)
  -- keys: password_hash, login_failures, login_locked_until
sessions(id_hash TEXT PRIMARY KEY, created_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL, expires_at INTEGER NOT NULL,
  must_change_password INTEGER NOT NULL DEFAULT 0)
shares(path TEXT PRIMARY KEY, token TEXT NOT NULL UNIQUE, created_at INTEGER NOT NULL)
jobs(id TEXT PRIMARY KEY, type TEXT NOT NULL, path TEXT NOT NULL, destination TEXT,
  state TEXT NOT NULL, bytes_total INTEGER NOT NULL DEFAULT 0,
  bytes_done INTEGER NOT NULL DEFAULT 0, error TEXT, created_at INTEGER NOT NULL,
  started_at INTEGER, finished_at INTEGER)             -- INTEGER = Unix ms, UTC
```
`shares.path` is workspace-relative (`""` = root, `/` separators). Jobs are retained as active rows + last 50 terminal rows within 7 days.

## Directory structure
Scaffolded in M0 and implemented as shown.

```
stored/
├── src/
│   ├── server/        # Fastify app: http routes + the server modules above.
│   │                  # Not here: React, CSS, UI copy.
│   ├── client/        # React SPA: views, components, hooks, styles, assets.
│   │                  # Not here: filesystem access, secrets, business rules.
│   └── shared/        # Types + constants used by both sides (API DTOs, job states, error codes, limits).
│                      # Not here: I/O, framework imports.
├── tests/             # Vitest unit + integration tests (temp workspace + temp SQLite).
│                      # Not here: browser E2E (none planned for MVP).
├── docs/
│   ├── BLUEPRINT.md
│   └── decisions/     # ADRs, append-only.
├── .agents/skills/    # Repository-local skills (project-genesis, oracle-plan), tracked in git.
├── Dockerfile
├── compose.yaml       # Example deployment: port, volumes, env, healthcheck.
├── package.json · package-lock.json · tsconfig*.json · vite.config.ts · biome.json · vitest.config.ts
├── PHILOSOPHY.md · RULES.md · README.md · AGENTS.md · CLAUDE.md
└── .github/workflows/ci.yml
```

## Design system
The UI brief: slick, modern, blissful, flat icons, simple animations, comfortable and spacious — never compact, never a wall of dense contrast. Progressive disclosure: a row shows a name and two light metadata fields; actions appear on hover/focus or in the row menu.

| Token | Value |
|---|---|
| Canvas / surface / muted | `#F7F7F4` / `#FFFFFF` / `#F0F0EC` |
| Border / text / muted text | `#E5E5E0` / `#1E2227` / `#667085` |
| Accent (+ soft tint) | `#4F46E5` (indigo) / `#EEF0FF` — the only accent color |
| Danger / success | `#D64545` / `#1E9E6A` |
| Radii | cards 16 px, controls 10 px, pills 999 px |
| Shadow | `0 1px 2px rgb(16 24 40 / .04), 0 8px 24px rgb(16 24 40 / .06)` — quiet, never harsh |
| Type | Inter Variable (self-hosted). 13 px metadata, 14 px controls, 15–16 px row names, 20 px dialog titles |
| Space | 4-pt scale: 4, 8, 12, 16, 20, 24, 32, 40, 48. Page padding 32–40 px, content max-width 1100 px |
| Rows | 56 px tall, 16 px horizontal padding, 1 px hairline divider, hover = muted surface, focus ring = accent |
| Icons | `lucide-react`, 18–20 px, 1.75 stroke |
| Motion | 150–200 ms ease-out; nothing over 300 ms; `prefers-reduced-motion` removes transitions (progress text still updates) |

**Appearance (light + dark, ADR-0009).** The same token names resolve to a light or dark palette; nothing else changes. Light is the table above. Dark: canvas `#121418`, surface `#1A1D23`, muted `#232830`, border `#2E343E`, text `#E7E9EE`, muted text `#98A1B2`, accent `#7C83F7` (+ soft tint `#262B4D`), danger `#F27A7A`, success `#4CC794`, shadow `0 1px 2px rgb(0 0 0 / .35), 0 8px 24px rgb(0 0 0 / .35)`. The theme follows the OS (`prefers-color-scheme`) by default; a **System / Light / Dark** control in Settings → Appearance persists the choice per browser (`localStorage`, key `stored.theme`) and is applied before first paint (inline script in `index.html` sets `data-theme` and `color-scheme` and updates `meta[name=theme-color]`). No server involvement; the preference is never sent to the server. The preview modal's dark media surface and the login brand mark stay fixed in both palettes.

**Layout.** Top bar (64 px): wordmark `stored`, breadcrumb path, filter input, primary **Upload** button, jobs button with active-count badge, account menu (logout). Below: one list card with a header row (`Name · Size · Modified`) and 56 px rows — folders first, then files. Clicking a folder opens it; clicking a file opens the preview; a shared file shows a soft "Shared" pill. Hover/focus reveals **Share** (files) and a `⋯` menu (Rename, Move, Copy, Delete). No other columns, no per-row metadata beyond size and modified.

**Feedback map (every operation).**
| Situation | Feedback |
|---|---|
| First load | Skeleton rows, then content |
| Folder empty | Calm empty state: "This folder is empty" + drop hint |
| Upload | Per-file queue row: progress bar + bytes/percent, Cancel, Retry on failure; header badge with active count; `beforeunload` guard while any upload is queued/in flight |
| Copy / move / delete | Immediate toast "started" → progress in the job tray → success toast or persistent error in the tray |
| Rename / new folder | Inline dialog validation, button spinner, row updates, error inline (never silent) |
| Share / unshare | "Shared" pill appears/disappears, link copied toast with the URL, unshare toast |
| Server unreachable / SSE dropped | Quiet banner "Reconnecting…"; refetch jobs + listing on reconnect and window focus |
| Errors | Plain message + what to do next; internal details stay in server logs |

Toasts sit bottom-right, stack up to 3, auto-dismiss after 5 s (errors stay until dismissed). Destructive confirm dialogs name the target ("Delete `report.pdf`? This cannot be undone."). Dialogs are 420–480 px cards; Escape and the overlay cancel.

**Surfaces.** Login, set-new-password (one card, one field, short explanation of the forced change, rule hint "At least 12 characters"), browser, preview modal, settings, move dialog (folder picker), job tray (popover anchored to the jobs button), upload panel (popover anchored to Upload).

**Preview modal.** Large card (up to 1100 px wide, 88 vh tall) over a dimmed backdrop. Header: file icon, name, size, Download button, close button. Body: the media area — video and audio centered on a soft dark surface with native controls; images on a neutral canvas; PDF in a full-height iframe; text in a scrollable `<pre>`. Footer, images only: a slim toolbar — zoom out, percentage, zoom in, Fit, 1:1. One modal at a time; closing it pauses media and releases the element.

**Settings (`/settings`).** Top bar with breadcrumb "Settings". One card, "Account": current password (only when not in forced-change mode), new password, confirm new password, rule hint, inline errors, primary button "Update password" with spinner; success toast, fields cleared. Below it an **Appearance** row: a System / Light / Dark segmented control (follows the OS by default, persisted per browser, applied immediately). Below that a quiet "About" row (name, version, app URL — the configured base URL or the current origin). Sign out stays in the account menu.

**Browsers.** Last two versions of desktop Chrome, Firefox, Edge, Safari. Comfortable from 1024 px; usable down to ~768 px; phone layout out of scope. Keyboard: all controls reachable, visible focus, Escape closes dialogs/popovers.

## Glossary
- **Workspace** — the `/workspace` directory tree; the only files `stored` manages. Paths are workspace-relative, `/` separators, root is `""`.
- **Base path** — optional path prefix from `STORED_PUBLIC_URL` under which the whole app is served; empty when unset.
- **Staging dir** — `/workspace/.stored/tmp`, reserved for in-flight uploads and copies; hidden from listings, emptied at boot. `.stored` is reserved at the workspace root.
- **Starting password** — the value of `STORED_ADMIN_PASSWORD`, accepted only while no password hash exists in the database.
- **Temp password** — 20-char random password generated and logged once at startup when no hash exists and `STORED_ADMIN_PASSWORD` is empty; regenerated each boot until a hash is stored.
- **Admin hash** — Argon2id hash of the admin password in `settings.password_hash`; once present, it alone decides login.
- **Session** — server-side row referenced by an HttpOnly cookie; a `must_change_password` session can only change the password or log out.
- **Share** — opt-in record linking one file path to one token. A file without a share row is private.
- **Token** — 128-bit random URL-safe secret in a share link; the only thing that grants access.
- **Slug** — human-readable part of a share link (`<sanitized-name>-<6hex>.<ext>`); cosmetic, never used for lookup.
- **Direct link** — `{base}/s/{token}/{slug}`.
- **Job** — persisted row + execution for a server-side copy, move or delete.
- **Upload** — tab-owned streamed HTTP request for one file; not a job.
- **Mutation queue** — the single serialized in-process queue through which every change to the workspace tree commits.
- **Raw response** — the one responder for share, preview, content and download bytes.
- **Passive type** — a file type allowed to render inline (raster images, audio, video, PDF, plain text, JSON). Everything else is attachment-only.

## MVP
Delivers goals 1–4 and the one thing (opt-in direct links).

- [x] First-run auth: starting password (`STORED_ADMIN_PASSWORD`) or temp password in startup logs; forced set-new-password screen (API blocked except `me` / `change-password` / `logout`); Argon2id hash in SQLite with DB-over-env precedence; session cookie, login throttling, logout.
- [x] Auth default-deny across the API; login and set-password screens.
- [x] File browser: breadcrumbs, list rows (name, size, modified), sort by name/size/modified, in-folder filter, empty/loading/error states, live refresh on changes.
- [x] URL routing: `/files/…`, `/login`, `/set-password`, `/settings`; deep links to folders and files; Back/Forward; server SPA fallback; in-app not-found views.
- [x] Settings page: change password (current + new + confirm, enforced server-side), about.
- [x] New folder, rename, move (destination dialog), copy, delete (confirm; recursive for folders).
- [x] Upload: drag-drop anywhere in the browser view + file picker, multi-file queue (2 concurrent), per-file progress, cancel, retry, leave warning, auto-rename on conflict.
- [x] Download (single file) and read-only preview modal for passive types: video/audio streaming with working seek on long files (clear fallback when a codec can't play), image viewer with zoom in/out, fit, 1:1, pan, wheel/pinch, double-click and keyboard shortcuts, PDF via the browser viewer, text up to 512 KB.
- [x] Share toggle on files: canonical link with copy button, "Shared" pill, unshare; public `/s/` route with raw headers, ETag, single Range, HEAD; shares follow rename/move and die on delete.
- [x] Server jobs: FIFO runner, persisted rows, interrupted-on-boot recovery, staging + fsync + atomic no-clobber commit through the mutation queue, SSE `job` / `files-changed` events, persistent job tray (active, recent, failed) that rehydrates after reload/reconnect.
- [x] Safe raw responses: allowlist inline vs attachment, nosniff, CSP sandbox, no-referrer, no-store.
- [x] Docker image (non-root, amd64 + arm64), `compose.yaml`, `/healthz`, startup config validation, README.

**Cut from MVP (deliberately):** multi-select and bulk actions, grid/thumbnail view, folder download as zip, share expiry → M2. Everything in PHILOSOPHY §Maybe later stays parked.

## Milestones
0. **Scaffold** (separate opt-in step after these docs): git init, tooling, CI, Docker dev loop, empty walking skeleton — static login shell, `/healthz`, `/api/auth/me` 401. *Done when:* `npm ci && npm run check && npm test && docker build` is green locally and in CI.
1. **MVP — "Private files, direct links"** (the checklist above). *Done when:* all boxes are checked; deployed behind the owner's reverse proxy; manual QA shows: copy/move/delete keep running after the tab closes and appear in the tray after revisit; the leave warning fires only while uploading; a shared link works with `curl -O`, a browser, a download manager and an `<img>` hotlink; a long-form video plays, seeks and resumes in the preview modal through the proxy, and an unplayable codec falls back to download; image zoom/pan controls follow the spec; a pasted `/files/…` URL opens that folder or file after login, and Back/Forward walk folders, previews and `/settings`; unsharing returns 404 at once; an `.html` or `.svg` share downloads rather than rendering; every unauthenticated API route is refused.
2. **M2 — "Everyday file manager"**: multi-select with bulk copy/move/delete (multi-target jobs), grid view with thumbnails for raster images, folder download as zip, share expiry (`expiresAt`; expired links 404). *Done when:* each feature has tests and works in the deployed container.
3. No further milestone is committed. Later work enters only by promoting a Maybe-later item via ADR.

## Deferred decisions
| Decision | Decide when | Default if forced |
|---|---|---|
| Client data fetching library (TanStack Query) | listing/job invalidation logic gets tangled | small fetch hooks + event-driven refetch |
| Separate origin for `/s/` and raw previews | second user, or uploads from anyone but the owner | attachment allowlist + CSP sandbox + nosniff on the app origin |
| Resumable uploads (tus) | an upload fails on the connection more than once | per-file retry from zero |
| Job cancel / pause | a large copy or delete regularly needs aborting | let it finish, or restart the container (job becomes `interrupted`) |
| Thumbnail generation and cache layout | M2 starts | lazy generation for raster images, cached in `/data/thumbnails` |
| Folder-zip download implementation | M2 starts | streaming zip in-process; worker thread only if it measurably hurts responsiveness |
| Share expiry model | M2 starts | per-share `expiresAt` (Unix ms); expired = 404 |
| Router dependency (React Router / TanStack Router) | the hand-rolled router outgrows the route table (loaders, nested layouts) | keep the small hand-rolled router |
| Sort/filter state in the URL | someone wants to share a filtered view | ephemeral UI state |
| Video transcoding / poster frames | a media file I need to preview regularly won't play natively | no transcoding; fallback is download |
| arm64 image builds in CI | first tagged release | local `docker buildx` for arm64; CI builds amd64 |
| Browser E2E tests | UI regressions keep slipping past manual QA | manual QA checklist + focused component tests |

## Risks
| Risk | Impact | Earliest way to retire it |
|---|---|---|
| Uploaded HTML/SVG/XML rendered on the app origin = stored XSS against the admin session | High | Raw-responder allowlist + attachment + CSP sandbox + nosniff, covered by tests; verify with real `.html`/`.svg` shares and previews; separate origin is the documented escape hatch |
| Streaming and Range correctness through the owner's reverse proxy (buffering, compression, timeouts) — breaks long-video seeking | Med | curl matrix (200 / 206 / 304 / 404 / 416 / HEAD) + a long video seek/resume test through the real proxy during MVP; `X-Accel-Buffering: no`, no compression on raw routes, proxy notes in README |
| SSE broken by proxy buffering or idle timeouts | Med | `X-Accel-Buffering: no`, 20 s heartbeat, reconnect snapshot + focus refetch; test through the real proxy |
| Browser can't decode a container or codec (HEVC `.mov`, odd `.mkv`) | Low | `<video>`/`<audio>` `error` event → plain message + Download button; test with an unsupported file |
| SPA fallback swallows API/share 404s or serves the app shell on `/s/*` | Med | Route-precedence tests: unknown `/api/*` → JSON 404, unknown `/s/*` → plain 404, app paths and `/files/…` → `index.html` |
| `STORED_PUBLIC_URL` path prefix misconfigured (proxy strips prefix, proxy rules match unprefixed paths) | Med | Plain 404s outside the prefix; prefix routing tests; README proxy contract; verify once under a real sub-path proxy |
| Path escapes and mutation races (traversal, symlinks, clobbering) | High | Confinement + reserved `.stored` + serialized mutation queue + no-clobber commit; tests for traversal, symlinks and concurrent renames |
| Crash or power loss mid-operation | Med | Staging + fsync + atomic commit; jobs become `interrupted` on boot; `.stored/tmp` emptied; delete is idempotent |
| Docker Desktop bind-mount quirks when the host is Windows (uid 1000 permissions, speed) | Med | Verify on the real Docker host in M0; keep `/data` a named volume so SQLite never sits on a bind mount; README permission notes |
| Built-in `crypto.argon2` API details and typings | Low | Small spike in M0; fallback `@node-rs/argon2` behind the same hash-string interface (needs an ADR) |
| Scope creep from "normal file manager" features | Med | Scope gate + Maybe-later triggers + the M2 boundary |
| One slow job delays queued mutations (single queue) | Low | Accept for one admin: progress and tray make it visible; job cancel is deferred |

## Amendments
| Date | Change | Approved by | ADR |
|---|---|---|---|
| 2026-12-27 | Initial version | user | — |
| 2026-12-27 | Media preview clarified: streamed video/audio with `Range` seeking and codec fallback; image zoom/pan/fit/1:1 controls; raw responses add `X-Accel-Buffering: no` and are never compressed | user | — |
| 2026-12-27 | Path-based client routes and deep links (`/files/…`, `/settings`, `/login`, `/set-password`), SPA fallback, Settings page with voluntary password change (moved up from M2); new components `router` and `settings` | user | 0008 |
| 2026-12-27 | `STORED_TRUST_PROXY` accepts only IPs/CIDRs of the trusted proxy (as seen from inside the container); hop counts removed because Fastify 5 rejects them | user | — |
| 2026-12-27 | Dark mode promoted from Maybe-later (ADR-0009): design system gains the dark token palette and the System / Light / Dark appearance setting; new client `theme` module; Settings gains Appearance; Dark theme removed from Deferred decisions | user | 0009 |
| 2026-12-27 | Error code `disk_full` added to the API list; directory-structure note updated to scaffolded and `.agents/skills/` listed; MVP checklist ticked (code complete; proxy deploy and manual QA still pending) | user | — |
| 2026-12-27 | Public base URL: `STORED_PUBLIC_URL` accepts an optional path prefix (ADR-0010); server mounts everything under that prefix with `/healthz` at root; client `basePath` module + injected `<base>`/`#stored-config`; Vite relative asset base; Settings About shows the app URL; share base may include the path | user | 0010 |
