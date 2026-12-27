# stored: Rules

> [!IMPORTANT]
> **Governed document. Read this before editing.**
> - **Purpose:** project-wide policies that apply everywhere, always. Precedence: `PHILOSOPHY.md` > these rules.
> - **Keep it current, with consent.** When work shows a rule is missing, outdated, unenforced or blocking legitimate work, *propose* an update. Don't work around it, and never change it silently.
> - **AI agents and implementers:** never edit this file on your own initiative. Show the user the exact change (diff) and the reason, and edit only after they explicitly approve *that change*. Approval of a task is not approval to edit this file.
> - **Protect the intent.** Adding, changing, relaxing or removing any rule **also needs an ADR**. Never weaken a rule to make a task pass.
> - **Record it.** Each approved change gets a row in *Amendments* below. Do not edit or remove this header.
>
> Status: Accepted · Last changed: 2026-12-27 via ADR-0001
> **MUST** = never broken without an ADR. **SHOULD** = default; deviations explained in the PR or commit message.

## How to read a rule
`ID` **Rule.** *Why:* reason (→ principle/ADR). *Enforced by:* tool / CI / hook / review.

## Scope (SCOPE)
- `SCOPE-01` MUST: **New user-facing capability passes the scope gate in PHILOSOPHY.md.** *Why:* keeps the project what it was made to be. *Enforced by:* review, agent instructions.
- `SCOPE-02` MUST: **Non-goals are not implemented, and Maybe-later items are not started, without a superseding ADR (and a fired trigger).** *Why:* direction changes must be deliberate. *Enforced by:* review.
- `SCOPE-03` MUST: **Founding docs (PHILOSOPHY, BLUEPRINT, RULES, ADRs) change only after explicit user approval of that specific change, with an Amendments row and an ADR where the header requires one.** *Why:* prevents silent drift. *Enforced by:* governed-document headers, agent instructions, review.

## Structure (STRUCT)
- `STRUCT-01` MUST: **Top-level layout matches BLUEPRINT §Directory structure; new top-level directories need an ADR.** *Why:* keeps navigation and ownership predictable (→ ADR-0002). *Enforced by:* review.
- `STRUCT-02` MUST: **`src/server` and `src/client` never import each other; both may import `src/shared` (pure types and constants, no I/O).** *Why:* server-only code (secrets, fs) must never leak into the bundle (→ ADR-0002). *Enforced by:* Biome restricted imports, review.

## Code style & linting (STYLE)
- `STYLE-01` MUST: **TypeScript `strict` everywhere; external input is typed `unknown` and validated before use.** *Why:* catches whole classes of bugs at compile time. *Enforced by:* `tsc --noEmit` in CI.
- `STYLE-02` MUST: **Biome formats and lints; CI fails on `biome check`; inline suppressions need a reason comment.** *Why:* one zero-argument standard, no style debates (→ ADR-0002). *Enforced by:* Biome in CI.

## Git (GIT)
- `GIT-01` SHOULD: **Conventional Commits (`type(scope): summary`); one logical change per commit; no unrelated drive-by changes.** *Why:* readable history, easy rollback. *Enforced by:* review, optional commit-msg hook.
- `GIT-02` MUST: **`main` always builds and passes every check; secrets, `.env`, build output, volumes and user files are never committed.** *Why:* `main` is the deployable truth. *Enforced by:* CI on `main`, `.gitignore`, secret scan in CI.

## Testing (TEST)
- `TEST-01` MUST: **`src/server` behaviour is tested with Vitest against the real app (temp workspace + temp SQLite, no filesystem mocks) for: path confinement, symlink policy, conflict naming, mutation queue, auth bootstrap / forced change / throttling, share lookup + raw headers + Range, job state transitions + restart recovery, upload limits and abort. `npm test` is the single entry point; ≥ 80% line coverage on `src/server`.** *Why:* these are the places where bugs lose data or expose files (→ principles 1–2). *Enforced by:* Vitest + coverage in CI.
- `TEST-02` MUST: **Every bug fix adds a regression test.** *Why:* the same bug should not come back. *Enforced by:* review.

## Dependencies (DEP)
- `DEP-01` MUST: **A new runtime dependency needs a stated reason (maintained, license, size, why not a platform built-in or ~50 lines of our own code) in the PR or commit.** *Why:* every dependency is an upgrade and supply-chain duty (→ principle 5). *Enforced by:* review.
- `DEP-02` MUST: **`package-lock.json` is committed and CI installs with `npm ci`; runtime major versions stay as listed in BLUEPRINT §Stack unless a superseding ADR changes them.** *Why:* reproducible builds, deliberate upgrades. *Enforced by:* CI.

## Errors & logging (ERR)
- `ERR-01` MUST: **Never log passwords, session IDs, session cookies, share tokens or share URLs; use logger redaction and log only hashes or opaque ids when needed.** *Why:* logs leak (→ principle 1). *Enforced by:* pino redact config, review.
- `ERR-02` MUST: **User-facing errors are plain, specific and actionable; unexpected errors return a generic 500 with an error code and the stack stays in server logs. Background job failures are stored on the job row.** *Why:* honest state without leaking internals (→ principle 4). *Enforced by:* tests, review.

## Configuration & secrets (CONF)
- `CONF-01` MUST: **All configuration comes from the env vars in BLUEPRINT §Configuration, validated at startup with a clear message on failure. No committed secrets; `.env` is git-ignored and `.env.example` holds placeholders only.** *Why:* twelve-factor simplicity, fail fast (→ ADR-0003). *Enforced by:* startup validation, secret scan.
- `CONF-02` MUST: **There is never a built-in default admin password. First-run credentials come only from `STORED_ADMIN_PASSWORD` or a generated temp password logged once at startup, and a stored database hash always overrides the env var.** *Why:* user's explicit auth rule (→ ADR-0004). *Enforced by:* tests.

## Security (SEC)
- `SEC-01` MUST: **Auth is default-deny: a global hook rejects every `/api/*` route without a valid admin session. The only exceptions are `POST /api/auth/login`, and — while `must_change_password` is set — `GET /api/auth/me`, `POST /api/auth/change-password`, `POST /api/auth/logout`. Only `/healthz`, the static login shell and `/s/…` are public.** *Why:* one forgotten guard must not expose files (→ principle 1). *Enforced by:* global auth hook, a test that walks every route unauthenticated.
- `SEC-02` MUST: **Every workspace path goes through the path-confinement helper; reject `..`, absolute paths, NUL and control characters. Symlinks are opaque entries — never followed, traversed or served. `.stored` is reserved at the workspace root (cannot be listed, created, renamed to, uploaded or moved over).** *Why:* traversal and symlink escapes are the classic file-server bugs (→ ADR-0006). *Enforced by:* unit and integration tests.
- `SEC-03` MUST: **Files are streamed end to end (uploads, downloads, copies, raw responses); no request buffers a whole file in memory; upload limits are enforced by counting streamed bytes, not by trusting `Content-Length`.** *Why:* memory-safe with large files (→ principle 2). *Enforced by:* review, streaming tests.
- `SEC-04` MUST: **Every raw file response (share, preview, content, download) sends `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Cache-Control: private, no-store` and `Content-Security-Policy: sandbox; default-src 'none'; base-uri 'none'; form-action 'none'`. Only allowlisted passive types (raster images, common audio/video, PDF, `text/plain`, JSON) may be inline; everything else is `Content-Disposition: attachment` as `application/octet-stream`. The UI renders text previews as text and never renders HTML/SVG/XML inline.** *Why:* uploaded active content must not run on the admin origin (→ ADR-0005). *Enforced by:* raw-responder tests, review.
- `SEC-05` MUST: **Sessions use a 256-bit random id with only its SHA-256 stored; the cookie is `HttpOnly`, `SameSite=Lax`, `Path=/`, no `Domain`, `Secure` (and the `__Host-` prefix) when served over HTTPS; 14-day idle / 30-day absolute expiry; logout deletes the row; setting a password rotates the session and deletes all other sessions. Mutating requests require a same-origin `Origin` or `Sec-Fetch-Site`.** *Why:* session theft and CSRF are the top risks once a login exists (→ ADR-0004). *Enforced by:* tests.
- `SEC-06` MUST: **Admin passwords use Argon2id via `node:crypto` (19 MiB memory, 2 passes, 1 lane, 16-byte random nonce, 32-byte tag), 12–1024 characters. The forced first-run change blocks every other API route. Login has persisted per-account exponential backoff plus an in-memory per-IP limiter, and failures never reveal which factor was wrong.** *Why:* resist offline and online guessing (→ ADR-0004). *Enforced by:* tests.
- `SEC-07` MUST: **Share tokens are 128-bit random values used only in `/s/<token>/…`; slugs are cosmetic and never used for lookup; tokens are never logged; unshare or deleting the file kills the link immediately; re-sharing mints a new token; app-driven rename/move rewrites share paths in the same mutation.** *Why:* the link is the only unauthenticated door (→ ADR-0005). *Enforced by:* tests.

## Web UI (UI)
- `UI-01` MUST: **Visuals use the BLUEPRINT §Design system tokens (one accent, soft neutrals, 56 px list rows, 4-pt spacing scale); icons come from `lucide-react` only; fonts and assets are self-hosted — no runtime requests to external origins.** *Why:* one consistent, calm look and offline privacy (→ principle 3). *Enforced by:* review.
- `UI-02` MUST: **Every operation shows pending, success and failure states; destructive actions open a confirm dialog naming the target; server jobs appear in the persistent job tray with progress and outcome; nothing fails silently.** *Why:* the user asked for feedback on everything (→ principle 4). *Enforced by:* review, QA checklist.
- `UI-03` MUST: **The upload flow shows per-file progress with cancel and retry, limits concurrency to 2, and arms the `beforeunload` warning while any upload is queued or in flight — and only then.** *Why:* uploads are the one tab-bound operation (→ ADR-0007). *Enforced by:* manual QA, component test.
- `UI-04` MUST: **Motion respects `prefers-reduced-motion`; every interactive control is keyboard reachable with a visible focus ring; text contrast meets WCAG AA.** *Why:* polish must not exclude people (→ principle 3). *Enforced by:* review, axe check.

## API (API)
- `API-01` MUST: **The JSON API lives under `/api/*`, registers a Fastify schema on every route, returns errors as `{ "error": { "code", "message" } }`, and makes no versioning promise (SPA and API ship together).** *Why:* validation and error shape at one boundary (→ ADR-0002). *Enforced by:* route schemas, error-handler tests.

## Documentation (DOC)
- `DOC-01` MUST: **README covers quickstart (`compose.yaml`), env vars, reverse-proxy requirements (streaming bodies, Range, SSE buffering, body-size limits) and what lives in `/workspace` vs `/data` — losing `/data` resets the first-run password flow and revokes all shares. Significant decisions get an ADR.** *Why:* a self-hosted tool is only as good as its runbook (→ goal 4). *Enforced by:* review.

## CI (CI)
- `CI-01` MUST: **CI runs `npm ci`, `biome check`, typecheck, `npm test`, production build, secret scan and `npm audit --omit=dev` (high/critical = fail) on every push and PR; it must be green to merge.** *Why:* rules enforced by tools, not memory. *Enforced by:* CI config, branch protection.
- `CI-02` SHOULD: **CI builds the Docker image (amd64; arm64 via buildx on release) and stays under ~10 minutes.** *Why:* catch packaging breaks early (→ ADR-0003). *Enforced by:* CI.

## Release & versioning (REL)
- `REL-01` SHOULD: **Releases are SemVer git tags `vX.Y.Z` on green `main`; rolling back means redeploying the previous tag.** *Why:* simple, reversible deploys (→ principle 5). *Enforced by:* release checklist in README.

## Agents (AGENT)
- `AGENT-01` MUST: **Agents read PHILOSOPHY.md and RULES.md first, run the scope gate before adding user-facing capability, get approval for new dependencies / top-level directories / services / config surface, never edit founding docs without approval of that exact change, keep changes scoped (report adjacent issues instead of fixing them), and pass the same CI as a human.** *Why:* agents follow written rules, not vibes (→ ADR-0001). *Enforced by:* AGENTS.md, governed headers, review.

## Self-host (SELF)
- `SELF-01` MUST: **Container hygiene: non-root `USER node`; writes only to `/workspace` and `/data`; `trustProxy` is off unless `STORED_TRUST_PROXY` names the proxy. `SIGTERM` stops accepting work and aborts upload temp files; boot marks unfinished jobs `interrupted` and empties `.stored/tmp`.** *Why:* least privilege and honest recovery (→ ADR-0003, ADR-0006). *Enforced by:* shutdown test, Dockerfile review.

## Changing these rules
1. Propose the change to the user: rule IDs added/changed/removed, exact diff, reason.
2. Only after explicit user approval: write the ADR in `docs/decisions/`, apply the edit, add an Amendments row.
3. Update tooling (lint config, CI, hooks) in the same change so enforcement matches the text.
4. Retired rule IDs are never reused.

## Amendments
| Date | Change | Approved by | ADR |
|---|---|---|---|
| 2026-12-27 | Initial version | user | 0001 |
