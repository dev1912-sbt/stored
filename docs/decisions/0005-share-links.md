# 0005. Share files as raw direct links at /s/<token>/<slug>-<6hex>.<ext>

> [!IMPORTANT]
> **Governed record. Read this before editing.** ADRs are the project's memory of *why*.
> - New ADRs start as `Proposed`. Only the user can move one to `Accepted`.
> - Once Accepted, the body is never rewritten. To change the decision, write a new ADR that supersedes this one; the only edit allowed here is setting the status to `Superseded by NNNN`, after user approval.
> - AI agents and implementers: never create, accept or modify an ADR on your own initiative. Propose it to the user first.

- Status: Accepted
- Date: 2026-12-27
- Deciders: user (owner) set the link look and the raw requirement; token/header hardening drafted with AI
- Affects: docs/BLUEPRINT.md §Share link format, §Raw file response policy, §HTTP API; RULES SEC-04, SEC-07

## Context
Sharing is the core feature. Files are private by default — no direct link exists for an unshared file. Sharing one file yields a direct link that returns the raw file, no application, usable by download managers, hotlinkers, `<img>`/`<video>` tags and other sites: correct `Content-Type`, filename, `Range`/`HEAD` support. The owner asked for the file name visible in the URL with a 6-digit hash at the end, sanitized so the URL stays clean. A 6-hex-char suffix is only 24 bits and can be enumerated, so it cannot be the secret. Serving user-uploaded bytes on the app's own origin also risks stored XSS (HTML/SVG).

## Options
1. **Short `/s/<6hex>/<name>`**: the literal ask / 24 bits is guessable; unacceptable for private files.
2. **Opaque long token only (`/s/<22-char token>`)**: secure / tells the receiver nothing about the file and is ugly to read.
3. **Readable slug + 6-char hash + 128-bit token** (`/s/<token>/<slug>-<6hex>.<ext>`): readable, clean URL, secure token / two identifiers in one path.
4. **Folder shares / public listings**: more than asked, and conflicts with the "per-file opt-in only" non-goal.

## Decision
Option 3.

- **Model.** One share per file, opt-in, `shares(path PK, token UNIQUE, created_at)`; `path` is workspace-relative. App-driven rename/move rewrites rows (prefix rewrite for folders) inside the same queued mutation; deleting the file or a parent folder removes them. Out-of-band changes on the host are not tracked — a renamed file's link 404s (accepted).
- **Token.** 128 bits from the CSPRNG, 22-char base62; the only value used for lookup. It is stored in plaintext in `stored.db` so the UI can show/copy the link at any time; the DB lives in the owner's state volume and is never world-readable; tokens are never logged and never sent in `Referer` (`Referrer-Policy: no-referrer`). No rate limit on `/s/` — guessing 128 bits is infeasible. Unshare deletes the row → 404 immediately; sharing again mints a new token and the old link stays dead.
- **URL.** `{base}/s/{token}/{slug}-{6hex}.{ext}` — `base` is `STORED_PUBLIC_URL` or the request origin. `slug` = current file base name, NFKD-normalized, diacritics stripped, lowercased, runs outside `[a-z0-9]` collapsed to `-`, trimmed, max 48 chars, empty → `file`. `ext` = lowercased `[a-z0-9]{1,10}` of the current extension, omitted otherwise. `6hex` = first 6 hex chars of `SHA-256(token)`. The slug always reflects the current name; any slug is accepted for a valid token, so old links keep working and the UI always copies the canonical one. `/s/<token>` without a slug also works.
- **Raw response** (one responder shared by `/s/…` and `/api/files/content`): GET/HEAD only; streamed. `Content-Type` from a built-in extension map. Inline is allowed only for passive types — raster images (`png jpg jpeg gif webp avif`), audio (`mp3 m4a ogg wav flac aac`), video (`mp4 webm mov m4v`), PDF, plain text (`txt log md csv` as `text/plain; charset=utf-8`) and `json`. Everything else — including `html`, `svg`, `xml`, `js`, `css`, unknown — is `Content-Disposition: attachment` with `Content-Type: application/octet-stream`. Inline uses `Content-Disposition: inline` with the file's real current name (`filename` ASCII fallback + `filename*` RFC 5987). No auth route ever serves active types inline (415); the preview UI never renders HTML/SVG.
- **Headers on every raw response:** `Content-Length`, `Accept-Ranges: bytes`, opaque `ETag` (`"<16 hex>"` from name + size + mtime — never token-derived), `Last-Modified`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Cache-Control: private, no-store`, `X-Accel-Buffering: no`, `Content-Security-Policy: sandbox; default-src 'none'; base-uri 'none'; form-action 'none'`. Raw responses are never compressed and never buffered whole — media players seek with repeated `Range` requests.
- **Range/conditional:** single `bytes=` range (closed, open-ended, suffix) → 206 + `Content-Range`; unsatisfiable → 416 + `Content-Range: bytes */<size>`; multi-range ignored → 200; `If-None-Match` → 304; HEAD = same headers, no body.
- **Unknown/revoked token:** plain 404 (never the SPA), identical for both.

## Consequences
- Positive: links are readable (name + short hash) yet carry 128 bits of entropy; links survive app renames; active content cannot execute on the admin origin; downloaders see stable filename, length, validator and byte ranges.
- Negative / accepted costs: tokens are readable in `/data/stored.db` (deliberate: links must stay copyable later, and `/data` access already implies host access); moving or renaming files outside the app breaks their links; a hostile page on the same host (only if the admin origin serves untrusted content) could read the token from history — separate origin remains in Maybe-later.
- Revisit if: the app gains another user or external uploaders (separate share origin), or share links need expiry/limits (M2 / Maybe-later).
