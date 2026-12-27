# 0006. Run copy/move/delete as server jobs with a serialized mutation queue

> [!IMPORTANT]
> **Governed record. Read this before editing.** ADRs are the project's memory of *why*.
> - New ADRs start as `Proposed`. Only the user can move one to `Accepted`.
> - Once Accepted, the body is never rewritten. To change the decision, write a new ADR that supersedes this one; the only edit allowed here is setting the status to `Superseded by NNNN`, after user approval.
> - AI agents and implementers: never create, accept or modify an ADR on your own initiative. Propose it to the user first.

- Status: Accepted
- Date: 2026-12-27
- Deciders: user (owner) requires ops that outlive the tab; design drafted with AI
- Affects: docs/BLUEPRINT.md §Data flow, §HTTP API, §Database schema, §Glossary; RULES SEC-02, SELF-01

## Context
Server-side operations must keep running when the tab closes, and the UI must still show their progress or outcome when the user comes back. Every operation needs visible feedback; nothing may silently overwrite a file; there is no Redis or message broker and no second process. A single admin makes concurrency tiny — which is an advantage if the design embraces it instead of fighting it.

## Options
1. **Do the work inside the HTTP request** (client reconnects/polls): no persistence work / closing the tab kills the operation; contradicts the core requirement.
2. **External queue (Redis/BullMQ) or a worker process**: familiar, scalable / adds a second service or process, violates "one container, no external service", more failure modes.
3. **In-process job runner + persisted job rows + one serialized mutation queue**: survives tab close, no new service, naturally race-free between our own operations / jobs vanish from memory on restart (rows stay, marked `interrupted`), one huge job delays queued mutations.

## Decision
Option 3.

- **Mutation queue.** One in-process FIFO queue through which *every* change to the workspace tree commits: mkdir, rename, upload commit, each copy/delete/move step that creates or removes a path, and the matching share-row updates. Path validation, conflict naming and the commit itself run inside the queued step, so two of our operations can never pick the same target or observe each other half-done. Single process only (no clustering).
- **Jobs.** `POST /api/files/copy|move|delete` inserts a `jobs` row (`queued`) and returns 202 `{ job }`. A runner executes jobs FIFO, one at a time, updating the row (`running` → `done|failed`) and broadcasting the full job over SSE. `bytes_done` / `bytes_total` are persisted throttled (≥ 250 ms and ≥ 1% change); for folders the total grows as files are discovered. Job ids are random 128-bit ids. Retention: active rows + last 50 terminal rows within 7 days.
- **Copy.** Resolve source inside `/workspace`; stream regular files in 1 MiB chunks into `/workspace/.stored/tmp/<jobId>-<n>`; fsync; then one queued commit: pick the first free name (`name (1).ext`, `name (2).ext`, … for files and folders), commit without clobbering, and continue with the next entry. Directories are created through the queue; symlinks are recreated as symlinks from their target string without ever being followed. On failure, remaining temp files are deleted and the job ends `failed` with a plain message.
- **Move.** Same filesystem: one queued no-clobber rename — the job completes immediately. Across filesystems (`EXDEV`): copy to destination staging, commit, then delete the source; if the copy fails the source is untouched.
- **Delete.** Post-order walk inside `/workspace`; symlinks are unlinked, never followed; per-entry errors are collected and the walk continues. Shares under the deleted path are removed in the same queued step that removes the entry. The job ends `done`, or `failed` with a summary (e.g. "3 of 12 items could not be deleted: …"). Deletion is idempotent; partial deletion after a crash is possible and reported honestly (`interrupted`).
- **No-clobber commit.** Inside a queued step: pick the conflict-free name, then commit the staged file with `link(temp, final)` + `unlink(temp)` where hard links are supported, falling back to an existence check + `rename` (single process owns all internal mutations). A file that already exists at the target is never replaced.
- **Staging.** `/workspace/.stored/tmp/` sits on the same filesystem as the workspace; `.stored` is reserved at the workspace root — excluded from listings, refused as a create/rename/upload/move target. Boot empties `.stored/tmp`.
- **Restart.** On boot, rows left `queued`/`running` become `interrupted` (with `finishedAt`); staging is cleaned. No automatic resume — the user sees what was interrupted and can redo it.
- **Events.** `/api/events` sends `hello` with a job snapshot on connect, then `job` and `files-changed` events; heartbeat comment every 20 s; `X-Accel-Buffering: no`. The client refetches jobs + the current listing on SSE reconnect and on window focus, so missed events self-heal.
- **SQLite.** WAL + `busy_timeout`; better-sqlite3 is synchronous and single-process, so writes are serialized naturally.

## Consequences
- Positive: operations outlive tabs; feedback is persistent and honest; no external service; internal races and silent overwrites are designed out; crash leaves no partial *final* file from copies/uploads.
- Negative / accepted costs: a large copy delays commits of other mutations (visible in the tray; cancel deferred); a crash mid-delete or mid-EXDEV-move can leave a partially deleted tree or a committed copy plus an undeleted source (`interrupted`); host-side changes made while a job runs can still race with it (single-admin assumption).
- Revisit if: jobs need cancel/pause, or zip/thumbnails turn out to be CPU-heavy enough to need a worker thread (new ADR).
