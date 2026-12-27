# 0003. Ship one Docker container with two volumes behind the owner's TLS proxy

> [!IMPORTANT]
> **Governed record. Read this before editing.** ADRs are the project's memory of *why*.
> - New ADRs start as `Proposed`. Only the user can move one to `Accepted`.
> - Once Accepted, the body is never rewritten. To change the decision, write a new ADR that supersedes this one; the only edit allowed here is setting the status to `Superseded by NNNN`, after user approval.
> - AI agents and implementers: never create, accept or modify an ADR on your own initiative. Propose it to the user first.

- Status: Accepted
- Date: 2026-12-27
- Deciders: user (owner); drafted with AI
- Affects: docs/BLUEPRINT.md §Stack, §Configuration, §Directory structure; RULES CONF-01, CI-02, SELF-01, DOC-01

## Context
The owner runs `stored` for themselves and wants it trivially portable (`docker compose up`). Share links are public and must be reachable over HTTPS; the app itself should not manage certificates. Files must remain plain files the owner can read, back up and move; app state must survive restarts and be easy to back up separately. The host may be Linux or Docker Desktop on Windows.

## Options
1. **Single container, plain HTTP on `:3000`, TLS terminated by the owner's existing reverse proxy; two volumes** (`/workspace` plain files, `/data` SQLite): tiny ops surface, portable, certificates stay where they already work / the owner owns proxy config (streaming, Range, SSE buffering, body size) and must set `STORED_PUBLIC_URL` / `STORED_TRUST_PROXY` correctly.
2. **App terminates TLS itself (bundled Caddy/ACME)**: one-stop HTTPS / certificate lifecycle, ports 80/443 and ACME inside the app, more moving parts and failure modes.
3. **Add services (Postgres, Redis, bundled proxy)**: more capable / contradicts "no external services, one container, trivial to self-host".

## Decision
Option 1.

- **Image:** multi-stage build on `node:26-alpine` (verified published for amd64 + arm64, 2026-12-27); production stage installs only production deps and `dist/`, runs with `USER node` (the official image defaults to root, so `USER node` is explicit), listens on `PORT` (default 3000), `EXPOSE 3000`.
- **Volumes:** `/workspace` (bind mount or named volume; plain files + reserved `.stored/tmp`) and `/data` (named volume; `stored.db` + WAL). SQLite never sits on a bind mount.
- **Compose example:** `compose.yaml` publishes `3000`, mounts the workspace, the `/data` volume, passes `STORED_ADMIN_PASSWORD` / `STORED_PUBLIC_URL` (commented examples), and declares a healthcheck on `GET /healthz`. README explains restricting the published port to the proxy and `chown`ing a host bind mount to uid 1000 (the `node` user), or overriding `user:` in compose.
- **Proxy contract (documented in README):** pass `Range`/`Content-Range` through untouched and never compress or buffer `/s/` or `/api/files/content` (long-video seeking depends on it); disable response buffering for `/api/events` (SSE) and ideally for `/api/uploads`; allow request bodies up to the upload cap (`nginx`: `client_max_body_size`, `proxy_request_buffering off`); generous read timeouts for media streams; forward `X-Forwarded-Proto`/`Host` and set `STORED_TRUST_PROXY` only when the container is reachable exclusively through the proxy.
- **Share links:** base is `STORED_PUBLIC_URL` if set, else the request origin.
- **Backups:** `/workspace` is ordinary files; `/data/stored.db` holds the password hash, sessions, shares and job history — losing `/data` resets the first-run password flow and revokes every share link.
- **Cross-platform note:** the host may be Docker Desktop on Windows; verify bind-mount permissions and I/O early (M0), keep `/data` in a named volume.

## Consequences
- Positive: one image, one compose file; plain-files workspace; HTTPS reuse of an existing proxy; no certificate code.
- Negative / accepted costs: TLS and proxy correctness are the owner's responsibility; a wrong proxy config can break SSE, Range or uploads (documented, tested during MVP); uid 1000 mismatch is a common bind-mount stumble (documented).
- Revisit if: the tool must be exposed without a reverse proxy (then revisit TLS) or must run on a host without Docker (not a goal).
