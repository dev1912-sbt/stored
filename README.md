# stored

A private-by-default, single-admin file manager in one Docker container. Files stay in a plain workspace folder; nothing is reachable without the admin login except the files you explicitly share — each share becomes a clean direct link to the raw file (`/s/<token>/<name>-<6hex>.<ext>`) that works in download managers, hotlinks and other sites.

**Status:** MVP slices A–E implemented (2026-12-27): uploads (server stream + client upload queue, drag-drop, leave guard) join server-side auth, client auth flows, read API, file browser + preview, shares, mutations, server jobs, SSE, job tray and row actions. Final QA pending a real browser. What exists now: `/healthz`, startup config validation, SQLite state at `/data/stored.db`, Argon2id password hashing, first-run bootstrap, sessions, login throttling, the `/api/auth/*`, `/api/files*`, `/api/uploads`, `/api/shares`, `/api/folders`, `/api/jobs`, `/api/events` and public `/s/*` routes, and the client login / forced set-password / route guards / settings shell / file browser with upload button + panel, drag-drop, new folder, rename, copy, move, delete, live job tray, download, preview (image, video, audio, PDF, text) and per-file share links. Light/dark appearance follows your system by default, with a System / Light / Dark control in Settings.

## Founding documents

- [PHILOSOPHY.md](PHILOSOPHY.md) — why it exists, goals, non-goals, Maybe-later triggers, principles, scope gate.
- [docs/BLUEPRINT.md](docs/BLUEPRINT.md) — stack, components, API, design system, MVP checklist, milestones, risks.
- [RULES.md](RULES.md) — project-wide rules and how each one is enforced.
- [docs/decisions/](docs/decisions/) — ADRs: why each significant choice was made.

## At a glance

- **Self-host:** one container, a workspace volume (`/workspace`) and a state volume (`/data`), plain HTTP on `:3000` behind your own TLS reverse proxy. Non-root, amd64 + arm64, `compose.yaml` included.
- **Admin auth:** first login uses `STORED_ADMIN_PASSWORD` (or a temp password printed once in the startup logs if that env var is empty); the UI forces a new password before anything else, then stores only its Argon2id hash in SQLite, which always wins over the env var.
- **File manager:** browse, sort, filter, new folder, upload (drag-drop, per-file progress), download, rename, move, copy, delete, read-only preview (image viewer with zoom/pan, streamed video/audio with seeking, PDF, text), and a share toggle on files. Copy, move and delete run as server jobs with a persistent job tray that survives reloads and tab closes; uploads live in the open tab and arm a leave warning.
- **Real URLs:** every view is addressable — `/files/…`, `/settings`, `/login` — so reload, back/forward and pasting a folder or file link from the address bar work (all behind the admin login). `/settings` holds the account password change.
- **Private by default:** no public listings, no folder shares, no predictable file URLs. Shared links serve raw bytes (correct `Content-Type`, filename, `ETag`, single `Range`); HTML/SVG/XML and unknown types always download instead of rendering.
- **License:** MIT ([LICENSE](LICENSE)).

## Development

Target runtime is **Node 26 LTS** (as in Docker and CI); local Node **≥24.7** (npm 12) works for development.

```sh
npm ci
npm run check          # Biome check + server/client typecheck + Vitest
npm test               # Vitest only
npm run build          # Vite -> dist/client, tsc -> dist/server
```

Two dev processes (Vite proxies `/api` and `/healthz` to `127.0.0.1:3000`):

```sh
npm run dev:server     # tsx watch src/server/index.ts
npm run dev:client     # vite
```

The Vite dev server always serves the app at the root `/`; a `STORED_PUBLIC_URL` path prefix applies to the built app (`npm run build` + `npm start`), not the dev server.

Production start: `npm run build && npm start` (listens on `PORT`, default `3000`, host `0.0.0.0`).

**Local dev without Docker:** the default `STORED_DATA_DIR=/data` and `STORED_WORKSPACE_DIR=/workspace` are container paths. Point them at local directories instead:

```sh
STORED_DATA_DIR=./data STORED_WORKSPACE_DIR=./workspace npm start
```

Windows PowerShell:

```powershell
$env:STORED_DATA_DIR="./data"; $env:STORED_WORKSPACE_DIR="./workspace"; npm start
```

## Run in Docker

```sh
docker build -t stored .
docker run -d --name stored \
  -p 127.0.0.1:3000:3000 \
  -e STORED_ADMIN_PASSWORD="your-starting-password" \
  -v "$PWD/workspace:/workspace" \
  -v stored-data:/data \
  stored
```

Or with `compose.yaml` (creates `./workspace` and the `stored-data` volume):

```sh
docker compose up -d --build
```

The container runs as `node` (uid 1000). On first start, `./workspace` is created root-owned by Docker — `chown 1000:1000 ./workspace` (or set `user: "0:0"` in compose) so the app can write to it. Publish the port only to your reverse proxy (e.g. `127.0.0.1:3000:3000`), not to the public internet.

## First-run & accounts

There is one admin account and no built-in default password:

- **No password hash in `/data/stored.db` yet:** `STORED_ADMIN_PASSWORD` is the starting password. If it is empty or unset, a random 20-character temp password is generated and logged **once** in the startup logs, with a new one generated on every boot until a password is set. Container runtimes may retain logs, so avoid leaving the temp password in shipped logs.
- **First sign-in forces a password change:** logging in with the starting or temp password creates a session marked `must_change_password`; only `GET /api/auth/me`, `POST /api/auth/change-password` and `POST /api/auth/logout` are allowed until a new password of 12–1024 characters is set. That writes an Argon2id hash to `settings.password_hash`, revokes all sessions and rotates the current one. Once a hash exists, `STORED_ADMIN_PASSWORD` is ignored entirely (never used or logged) and only the DB hash decides login.
- **Sessions:** a random 256-bit id in an `HttpOnly`, `SameSite=Lax` cookie; only its SHA-256 is stored. 14 days idle / 30 days absolute expiry. `Secure` (and the `__Host-` prefix) when `STORED_PUBLIC_URL` is HTTPS or the request is HTTPS through a trusted proxy.
- **Login throttling:** after 5 consecutive failures, further attempts are refused with `429` and `Retry-After`, starting at 30 s and doubling up to 15 min; a successful login clears the counter. An in-memory per-IP limit of 30 attempts / 15 min applies on top. Mutating API requests also require a same-origin `Origin` or `Sec-Fetch-Site: same-origin`.
- **Forgot password:** delete the `password_hash` row from `settings` in `/data/stored.db`, or delete `/data` entirely, to restart the first-run flow. Deleting `/data` also revokes all sessions and share links.

## Configuration

Copy `.env.example` as a reference; values come from environment variables and are validated at startup.

| Variable                  | Default      | Meaning                                                                                                                                                                                                                                                                                                                                                                            |
| ------------------------- | ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PORT`                    | `3000`       | HTTP listen port inside the container.                                                                                                                                                                                                                                                                                                                                             |
| `STORED_WORKSPACE_DIR`    | `/workspace` | Root of managed plain files.                                                                                                                                                                                                                                                                                                                                                       |
| `STORED_DATA_DIR`         | `/data`      | SQLite database and WAL files.                                                                                                                                                                                                                                                                                                                                                     |
| `STORED_ADMIN_PASSWORD`   | unset        | Starting password, used only while no password hash exists. Ignored once a hash is stored; never a built-in default.                                                                                                                                                                                                                                                               |
| `STORED_PUBLIC_URL`       | unset        | Public app base URL — origin or origin + path prefix, e.g. `https://files.example.com` or `https://example.com/stored`. Sets the mount path, share/direct links and the URL shown in Settings → About. Unset = served at the root with absolute URLs falling back to the request origin. Rejects credentials, query/fragment and non-canonical paths; a path cannot be `/healthz`. |
| `STORED_TRUST_PROXY`      | off          | Comma-separated IPs or CIDRs of the trusted proxy as seen from inside the container (e.g. `127.0.0.1,::1` or `172.18.0.0/16`); off by default. Set only when the container is reachable solely through the proxy.                                                                                                                                                                  |
| `STORED_MAX_UPLOAD_BYTES` | unlimited    | Per-file upload cap, enforced by counted streamed bytes.                                                                                                                                                                                                                                                                                                                           |

## Deploying to production (HTTPS with TLS termination)

Run `stored` on a private network and put your own TLS-terminating proxy — any reverse proxy, ingress or load balancer — in front of it. The proxy owns the public HTTPS endpoint and forwards plain HTTP to the container on port `3000`; the app needs no TLS configuration of its own.

1. **Start the container on a private address.** Publish port `3000` only to the proxy or to loopback — never to the public internet. Keep `./workspace` and the `/data` volume on persistent storage and back them up (see [Backup & data](#backup--data)).
2. **Terminate TLS at the proxy.** Give it a certificate for your hostname, redirect `http://` to `https://`, and have it send HSTS — the app does not send HSTS itself. Forward requests for that hostname to the container's port `3000`.
3. **Set the environment:**
   - `STORED_PUBLIC_URL=https://files.example.com` — your exact public base URL: origin (scheme + host, including a non-default port if you use one), optionally followed by a path prefix such as `https://example.com/stored`. With a prefix, the whole app is served only under that path (non-prefixed paths return a plain 404), while `/healthz` stays at the root for the container healthcheck. Share links are built from it, Settings → About shows it as the App URL, and an HTTPS value makes the session cookie `Secure` with the `__Host-` prefix regardless of forwarded headers. Changing the origin or path breaks previously issued share links and changes cookie scope — sign in again afterwards. Always set it in production.
   - `STORED_TRUST_PROXY=<proxy address or CIDR>` — the address the proxy connects from, as seen inside the container's network (comma-separated if there are several). Set it **only** when the container is reachable exclusively through the proxy. It lets the app see the real client IP (used by the per-IP login rate limit) and honour the forwarded protocol. Leave it unset if the container can be reached directly, otherwise clients could spoof the forwarded headers.
   - `STORED_ADMIN_PASSWORD` for the first run (or read the one-time temp password from the startup logs), then change it at first sign-in; after that the database hash decides login and the env var is ignored.
   - `STORED_MAX_UPLOAD_BYTES` if you want a per-file upload cap; allow the same (or slightly larger) request size in the proxy.
4. **Have the proxy preserve what auth and streaming rely on** (every proxy can do these):
   - Forward the original `Host` header — including a non-default port if your public URL has one — instead of rewriting it to the container's hostname. Mutating requests must be same-origin: the app compares the browser's `Origin` with the forwarded `Host`, so a rewritten `Host` makes sign-in and every create, rename, move, copy, delete and upload fail with `403` "Cross-origin request refused." Forward `X-Forwarded-Proto: https` and the client address in `X-Forwarded-For` as well.
   - If `STORED_PUBLIC_URL` includes a path prefix, **preserve the path prefix unchanged** (e.g. no `proxy_pass` trailing-slash stripping). The app mounts itself under that path; a proxy that strips it gets 404s.
   - Pass `Range` / `Content-Range` through untouched, and never compress or cache `/s/…`, `/api/files/content` or `/api/*` — including their prefixed forms (`/stored/s/…`, `/stored/api/files/content`, `/stored/api/*`) — since seeking and the authenticated API depend on byte ranges and fresh responses.
   - Disable response buffering for `/api/events` (the live job/listing stream) and, ideally, for `/api/uploads` (and their prefixed forms, e.g. `/stored/api/events` and `/stored/api/uploads`); use generous read timeouts for media streams, SSE and large uploads.
   - Leave cookies untouched — no rewriting, and no stripping of the `__Host-` prefix or `Secure` attribute.

**How auth works over TLS termination.** The browser talks HTTPS to the proxy only; the proxy talks plain HTTP to the container. The session cookie is issued to the public host as `__Host-stored_session` (`HttpOnly`, `SameSite=Lax`, `Secure`, host-only), so browsers store it and send it only over the HTTPS connection to that exact host — it is never exposed to page scripts or other hosts. The plain-HTTP hop between proxy and container carries that cookie inside your private network, so keep port `3000` unreachable from anywhere else. The cookie name depends on whether the app considers requests secure: changing `STORED_PUBLIC_URL` or adding/removing `STORED_TRUST_PROXY` makes existing sessions invisible — sign out before switching, or simply sign in again afterwards.

## Backup & data

`/workspace` holds ordinary files — back it up with your normal file tools. `/data/stored.db` (plus WAL) holds the admin password hash, sessions, shares and job history. **Losing `/data` resets the first-run password flow and revokes every share link**; back it up together with your workspace if you want links and credentials to survive a rebuild.

## Agents

Read [AGENTS.md](AGENTS.md) before working in this repository.
