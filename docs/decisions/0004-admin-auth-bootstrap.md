# 0004. Single admin auth: DB password hash, env starting password, forced first-run change

> [!IMPORTANT]
> **Governed record. Read this before editing.** ADRs are the project's memory of *why*.
> - New ADRs start as `Proposed`. Only the user can move one to `Accepted`.
> - Once Accepted, the body is never rewritten. To change the decision, write a new ADR that supersedes this one; the only edit allowed here is setting the status to `Superseded by NNNN`, after user approval.
> - AI agents and implementers: never create, accept or modify an ADR on your own initiative. Propose it to the user first.

- Status: Accepted
- Date: 2026-12-27
- Deciders: user (owner) set the bootstrap flow; hardening details drafted with AI
- Affects: docs/BLUEPRINT.md §Data flow, §HTTP API, §Glossary; RULES CONF-02, SEC-05, SEC-06

## Context
There is exactly one admin and the whole app must be inaccessible without that login. The owner's rules: `STORED_ADMIN_PASSWORD` is the starting default password while the DB password hash is unset; the UI must not let the user proceed until they set a new password, which then writes the hash to the DB; the DB hash always takes precedence over the env var; if `STORED_ADMIN_PASSWORD` is empty, a temp password is printed in the logs. Around that: no built-in default credentials, brute-force resistance, session theft, CSRF, and a recovery path when the password is forgotten.

## Options
1. **Env password only** (compare `STORED_ADMIN_PASSWORD` at every login): simplest / the password lives in compose forever with no rotation, and it contradicts the owner's DB-precedence and forced-change rules.
2. **First-run setup wizard on a public route**: no env needed, self-service / exposes an unauthenticated setup surface and a race if the instance is reachable before setup completes.
3. **Bootstrap credential → forced change → DB hash** (owner's flow): env value or generated temp password is only a first-run credential; the real password exists only as an Argon2id hash in SQLite / one extra screen on first login; the temp password appears in startup logs (owner's explicit request, risk accepted below).

## Decision
Option 3, with these specifics.

- **Storage.** `settings.password_hash` holds a self-describing Argon2id string (`$argon2id$…`): 19 MiB memory (`m=19456` KiB), 2 passes, 1 lane, 16-byte random nonce, 32-byte tag, via built-in `node:crypto` `argon2`. One admin account; no username field.
- **Bootstrap order at boot.** (1) DB hash present → it alone decides login; `STORED_ADMIN_PASSWORD` is ignored (neither used nor logged). (2) No hash, env var non-empty → `STORED_ADMIN_PASSWORD` is the **starting password**; only an in-memory Argon2id hash of it is kept. (3) No hash, env var empty or unset → generate a 20-char base62 **temp password**, log it once at info level, keep only its in-memory hash; a new temp password is generated on every boot until a hash is stored. There is never a built-in default password.
- **Forced first-run change.** Logging in with a bootstrap credential (starting or temp) creates a session with `must_change_password = 1`. While set, the API allows only `GET /api/auth/me`, `POST /api/auth/change-password`, `POST /api/auth/logout`; every other `/api/*` call returns 403 `password_change_required`, and the UI renders only the set-new-password screen.
- **Setting the password.** `POST /api/auth/change-password` takes `{ newPassword }`: 12–1024 characters, must not equal the bootstrap credential just used. On success: store the Argon2id hash in `settings.password_hash`, delete `login_failures` / `login_locked_until`, clear the flag, rotate the session id (new cookie, old row deleted), delete all other sessions, reset bootstrap state in memory. From then on only the DB hash is checked. A forgotten password is recovered by deleting `stored.db`'s settings row (or `/data`), which restarts the first-run flow and revokes sessions and shares.
- **Sessions.** 256-bit random id (base64url); DB stores only its SHA-256; sliding 14-day idle (`last_seen_at`), 30-day absolute expiry; expired rows pruned on access. Cookie name `__Host-stored_session` when Secure, else `stored_session`; `HttpOnly`, `SameSite=Lax`, `Path=/`, no `Domain`, `Secure` when `STORED_PUBLIC_URL` is HTTPS or the request is HTTPS via a trusted proxy. Logout deletes the row and clears the cookie.
- **CSRF.** Every mutating `/api/*` request must carry a same-origin `Origin` (or `Sec-Fetch-Site: same-origin`); otherwise 403. State-changing routes accept JSON (uploads: multipart).
- **Login throttling.** Persisted per-account backoff in `settings`: after 5 consecutive failures the delay starts at 30 s and doubles up to 15 min; success resets it; a blocked request returns 429 with `retryAfterSeconds`. On top, an in-memory per-IP limiter (~30 attempts / 15 min) uses `request.ip` per `STORED_TRUST_PROXY`. Failures return one generic 401 — never which factor was wrong.
- **Accepted risk.** The temp password is printed in startup logs at the owner's request. Mitigations: logged once per boot, only while no hash exists, a new one each boot, every other credential/token/session is redacted from logs, and the login is unusable for anything until the password is changed. README warns that logs may be retained by the container runtime.

## Consequences
- Positive: first login always sets a real password in the DB; the env var stops working the moment a hash exists; no open setup route; one dependency-free hash implementation; recovery from forgetting the password is documented and deterministic.
- Negative / accepted costs: two-step first login; temp passwords in logs are readable by anyone with log access (owner accepted; see "Revisit if"); clearing `/data` resets shares/job history too.
- Revisit if: logs are shipped off-host or shared — then write the temp password to `/data/initial-password` (mode 0600) instead of logging it. Upgrading the hash parameters later needs a new ADR plus a rehash-on-login path.
