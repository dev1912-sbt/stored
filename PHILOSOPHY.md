# stored: Philosophy

> [!IMPORTANT]
> **Governed document. Read this before editing.**
> - **Purpose:** the project's direction and boundaries: why it exists, what it is, what it is *not*. It constrains every other document and every line of code.
> - **Keep it current, with consent.** When work reveals something this file should reflect (scope pressure, a Maybe-later trigger firing, a principle that no longer fits), *propose* an update. Don't let it go stale, and never change it silently.
> - **AI agents and implementers:** never edit this file on your own initiative. Show the user the exact change (diff) and the reason, and edit only after they explicitly approve *that change*. Approval of a task is not approval to edit this file.
> - **Protect the intent.** Changes refine or extend deliberately; they never quietly remove, weaken or reinterpret goals, non-goals, principles or the scope gate. **Every change here also needs an ADR.**
> - **Record it.** Each approved change gets a row in *Amendments* below. Do not edit or remove this header.
>
> Status: Accepted · Last changed: 2026-12-27 via ADR-0001

## In one sentence
`stored` is a private-by-default, single-admin file manager for my own files: one Docker container over one workspace folder, with opt-in share links that are clean, direct, raw file URLs.

## The problem
My files live in folders I want to reach from a browser and hand to other tools as direct links. Full file managers are built for many users and expose a whole web app and predictable file URLs; cloud drives put my files on someone else's server and hide them behind their app. I want the opposite trade: everything private behind one admin login, and a clean, unguessable raw URL only for the files I explicitly share.

## The one thing
**Opt-in direct links.** Sharing a file produces a readable URL that serves the raw bytes — right type, filename, range support — usable by download managers, hotlinkers and other sites, with no trace of the app. Nothing else is ever reachable without the admin login.

## Goals
1. **Private by default.** No file bytes are served without an admin session, except files I explicitly share. *Success signal:* every app/API route refuses unauthenticated requests (login, health, the static login shell and `/s/<token>/…` are the only public routes); no predictable file URL exists.
2. **Share links that just work.** *Success signal:* a shared link returns the raw file with correct `Content-Type`, filename and `Range`/`HEAD` support; it works with `curl -O`, a browser, a download manager and an `<img>`/`<video>` hotlink; unsharing returns 404 at once.
3. **Calm, honest file management.** *Success signal:* every operation shows pending, success or failure; server-side operations outlive the tab and are still shown after reload or revisit; nothing silently overwrites or loses a file; the screen stays sparse — one primary action, light metadata, actions on demand.
4. **Trivial to self-host.** *Success signal:* one container + one workspace mount + env password = running behind my proxy, with no database server, cache, queue or other external service.

## Non-goals
Things a reasonable person might expect, which this project deliberately does not do in its current direction. A Maybe-later row below is the only route back in: its trigger fires, then an ADR supersedes the matching non-goal.

- **Multi-user anything**: no accounts, roles, permissions, groups or shared workspaces. There is exactly one admin.
- **Public browsing**: no public directory listings, folder share links or index pages. Sharing is per file.
- **Editing files in the browser**: no text/markdown/office editor; previews are read-only.
- **Other storage or sync**: no S3/cloud drivers, desktop sync clients, mobile apps or WebDAV.
- **Resumable uploads**: an upload lives in its open tab; a dropped connection means retrying that file.
- **Trash, versioning, undo**: deletes are permanent (behind a confirm dialog); no history or snapshots.
- **Encryption at rest, quotas, per-tenant hardening**: the host and the workspace are the trust boundary.
- **Plugins, a theme system, i18n, phone-first layouts, analytics, outbound requests**: no extension surface, one polished built-in look — light and dark appearances, no plugin theming — English, desktop browsers first, zero phone-home or CDN calls.
- **Scaling out**: one process, one container, one admin; no clustering or high availability.

## Maybe later
Wanted eventually, explicitly not now. Promoted only via ADR when the trigger fires.

| Idea | Trigger to reconsider |
|---|---|
| Folder share links (public folder listing) | 3 months of single-file sharing keeps forcing me to hand over many files one by one |
| Trash / restore | an accidental delete gets past the confirm dialog once |
| Share password or download limit | a link needs a secret to open it or a cap on downloads |
| Resumable uploads | a real upload fails on my connection more than once |
| In-browser text/markdown editing | I need to edit a file in the browser twice in a month |
| Separate origin for share links | the app ever gains a second user, or anyone other than me can upload files |
| Job cancel / pause | a large copy or delete regularly needs aborting |

## Principles
Ranked. When two conflict, the higher one wins.

1. **Private by default over convenience.** Nothing unauthenticated serves file bytes unless it is an explicit share; new routes are auth-required unless justified. *Give up:* easy public URLs or embeds for anything unshared.
2. **Safe data over fast operations.** Never overwrite, never leave a half-written file visible; path checks, conflict auto-rename, reserved staging, serialized mutations, fsync and atomic commit. *Give up:* a little latency and implementation complexity on every operation.
3. **Calm clarity over density.** Generous spacing, one accent, at most a couple of metadata fields per row, actions revealed on demand, one primary action per view. *Give up:* compact power-user density and "everything at a glance".
4. **Honest state over optimistic UI.** The UI mirrors server truth: progress, failures and job state survive reloads and say when something failed. *Give up:* instant-looking updates that lie when the server disagrees.
5. **Boring and self-contained over clever.** One Node container, SQLite, built-in crypto, filesystem streams, self-hosted assets; no external services or CDNs at runtime. *Give up:* horizontal scale and shiny infrastructure.
6. **Polish where it's felt over feature count.** The few operations I use daily must feel smooth and predictable; a missing nice-to-have is cheaper than a janky one. *Give up:* long feature checklists.

## Constraints
- Solo developer/owner, personal use, public source (MIT license).
- Runtime: one Docker container (`linux/amd64` + `linux/arm64`), non-root, no external services at runtime.
- Storage: one plain-files workspace volume (`/workspace`) and one state volume (`/data`, SQLite).
- Exposure: plain HTTP on an internal port behind my TLS-terminating reverse proxy; share links use the same host.
- Clients: current desktop Chrome, Firefox, Edge and Safari; phones are not optimized.
- Offline-capable: no runtime calls to CDNs or third-party services.

## Scope gate
Every new user-facing capability must answer all of these with "yes" (or get an ADR):
1. Does it directly serve one of the four goals above?
2. Does it stay clear of every non-goal (single admin, private by default, per-file sharing only)?
3. Can it run in the same single container with only SQLite and the filesystem — no external service, and a new runtime dependency only if justified?
4. Does it keep the UI calm: sparse rows, one primary action, feedback for every state?
5. Would I still want it at twice the estimate — and would a simpler version already cover the need?

## Changing this document
1. Propose the change to the user: exact diff + reason + which ADR it needs.
2. Only after explicit user approval: write the ADR in `docs/decisions/`, apply the edit, add an Amendments row, all in the same change.

## Amendments
| Date | Change | Approved by | ADR |
|---|---|---|---|
| 2026-12-27 | Initial version | user | 0001 |
| 2026-12-27 | Dark theme promoted from Maybe-later (row removed); the theme non-goal is refined to exclude plugin theming while allowing the built-in light and dark appearances | user | 0009 |
