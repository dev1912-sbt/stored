# 0007. Uploads: one streamed request per file, staging dir, atomic commit

> [!IMPORTANT]
> **Governed record. Read this before editing.** ADRs are the project's memory of *why*.
> - New ADRs start as `Proposed`. Only the user can move one to `Accepted`.
> - Once Accepted, the body is never rewritten. To change the decision, write a new ADR that supersedes this one; the only edit allowed here is setting the status to `Superseded by NNNN`, after user approval.
> - AI agents and implementers: never create, accept or modify an ADR on your own initiative. Propose it to the user first.

- Status: Accepted
- Date: 2026-12-27
- Deciders: user (owner) asked for smooth, industry-standard uploading; design drafted with AI
- Affects: docs/BLUEPRINT.md §Data flow, §HTTP API; RULES SEC-03, UI-03

## Context
Uploads are the one operation that cannot outlive the tab: bytes stream from the browser, so closing the tab or losing the connection ends them. The owner asked for "smooth, industry-standard" uploading: multi-file, drag-and-drop, real progress, cancel/retry, no silent overwrites, and a leave warning while an upload is in flight (and only then). The server must stay memory-safe for large files and must never expose a half-written file, even if the process dies mid-upload.

## Options
1. **Resumable protocol (tus)**: survives network loss, chunked / a protocol dependency, session state, more surface than the personal-tool scope justifies for v1 (Maybe-later).
2. **One request per file, `fetch()` + FormData**: simple / `fetch` has no upload progress events, so the core "visible progress" requirement fails.
3. **One multipart request per file, streamed to staging, committed through the mutation queue**: native upload progress via XHR, per-file cancel/retry, memory-safe, atomic / network loss means retrying that file from zero; a lost success response can produce a `(1)` duplicate on retry.

## Decision
Option 3.

- **Endpoint.** `POST /api/uploads?path=<dir>` — multipart with exactly one file part (field `file`) via `@fastify/multipart`; one HTTP request per file.
- **Server.** Stream the part to `/workspace/.stored/tmp/<uuid>`, counting bytes as they arrive; abort with 413 `payload_too_large` once `STORED_MAX_UPLOAD_BYTES` is exceeded (never trust `Content-Length`). If `Content-Length` is present and the received byte count differs, discard (400). On client abort/disconnect, delete the temp file. When complete: fsync, then one mutation-queue commit — validate the name (Unicode NFC; reject `/`, `\`, NUL, control characters, `.`, `..`, `.stored` at root, > 255 UTF-8 bytes), pick the first free conflict name (`name (1).ext`, …), no-clobber commit. Success: 201 `{ entry }` (the final name may differ from the sent one). Errors: 400 invalid name, 413 too large, 507 disk full (`ENOSPC`), 401/403 as usual.
- **Client.** XHR per file for upload progress. Queue selected or dropped files; at most 2 concurrent. Per-file states: queued → uploading (bar with percent and bytes) → done / failed (message + Retry). Cancel aborts the request (server deletes the temp). Drop anywhere in the browser view uploads into the current folder; the Upload button opens the picker. On completion the folder listing refreshes and new entries are highlighted. `beforeunload` is armed while any upload is queued or uploading — server jobs never arm it.
- **Naming.** Files keep their original name (any language) unless invalid; conflicts are auto-renamed, never overwritten; empty files are allowed.
- **Proxy notes (README):** request bodies must stream through the proxy — nginx: `proxy_request_buffering off`, `client_max_body_size` at least the upload cap, generous read timeout.

## Consequences
- Positive: accurate native progress; memory-safe streaming; no partial visible files; cancel and per-file retry; consistent with the same staging + no-clobber commit used by copy jobs.
- Negative / accepted costs: a dropped connection restarts that file from zero; no resume; retrying after a lost success response can add a `(1)` copy (visible after refresh); upload speed is bounded by 2 concurrent requests.
- Revisit if: resumable uploads become a Maybe-later promotion (tus), or multiple files per request turn out to simplify anything (they do not).
