# 0008. Path-based client routes with deep links to folders and files

> [!IMPORTANT]
> **Governed record. Read this before editing.** ADRs are the project's memory of *why*.
> - New ADRs start as `Proposed`. Only the user can move one to `Accepted`.
> - Once Accepted, the body is never rewritten. To change the decision, write a new ADR that supersedes this one; the only edit allowed here is setting the status to `Superseded by NNNN`, after user approval.
> - AI agents and implementers: never create, accept or modify an ADR on your own initiative. Propose it to the user first.

- Status: Accepted
- Date: 2026-12-27
- Deciders: user (owner) required URL-synced navigation, back/forward and direct folder/file links; design drafted with AI
- Affects: docs/BLUEPRINT.md §Client routes, §Components, §HTTP API, §MVP; RULES API-01

## Context
The owner wants the address bar to reflect wherever they are — a folder, a previewed file, settings or any future segment — so that Back/Forward work, reload lands on the same view, and the URL shown in the UI can be pasted to open that exact folder or file directly. The earlier blueprint had a single route (`/?folder=<path>`). Folder and file names can contain spaces, Unicode, `#`, `?`, `%`; the share route `/s/<token>/…` already owns its own URL space and must never serve the app shell.

## Options
1. **Query strings** (`/?folder=a/b&file=x.jpg`): no server fallback needed / ugly, one flat namespace, every future segment becomes another query key.
2. **Hash fragments** (`/#/files/a/b`): zero server work / `#` in copied URLs, nothing meaningful reaches the server, legacy feel.
3. **Clean path routes with the History API + SPA fallback** (`/files/a/b`, `/settings`): readable, reloadable, deep-linkable, room for future segments; the server serves `index.html` for app paths only / needs fallback precedence rules and careful segment encoding.

## Decision
Option 3, with a tiny hand-rolled router (no router dependency yet).

- **Route table:** `/login`, `/set-password`, `/files` (root), `/files/<seg>/<seg>/…` (folder listing, or — if the path is a file — its parent folder with the preview modal open), `/settings` (account: change password, about), anything else → in-app "Page not found" with a link to `/files`. `/` → replace with `/files` (or `/login`).
- **Encoding:** each name is one `encodeURIComponent` segment; parsing splits on `/`, decodes each segment, rejects empty/`.`/`..` segments. The server never trusts the URL — every API call re-validates the path.
- **History:** folder navigation, opening a preview and opening `/settings` push entries; `popstate` re-renders the matched route. Closing a preview that was opened from its folder calls `history.back()`; closing a deep-linked preview replaces the URL with the folder. Dialogs (rename, move, new folder, confirm, share) and sort/filter stay ephemeral, out of the URL.
- **Real links:** folders, files and settings render as `<a href>`; the router intercepts plain left-clicks so Ctrl/Cmd/middle-click still open a new tab.
- **Auth and `next`:** an unauthenticated deep link goes to `/login?next=<encoded path+query>`; when `must_change_password` is set the flow continues through `/set-password?next=…`; on success it returns to `next` only if it starts with a single `/`, else `/files`.
- **Server fallback:** `GET`/`HEAD` accepting `text/html` that is not `/api/*`, `/s/*`, `/healthz` or an existing static asset returns `index.html` (`Cache-Control: no-cache`); hashed `/assets/*` are immutable; unknown `/api/*` → JSON 404; unknown `/s/*` → plain 404, never the shell.
- **File URL resolution:** try `GET /api/files?path=<full>` (folder) → on 404 fetch the parent listing and match the name as a file → open the preview over the parent; missing → in-app "not found" state with a link to the parent.
- **Settings segment:** adding `/settings` comes with one real section — **Account → Change password** (current + new + confirm; 12–1024 chars; new ≠ current). This promotes the voluntary password change from M2 into the MVP: `POST /api/auth/change-password` takes `{ currentPassword?, newPassword }`; while `must_change_password` is set `currentPassword` is not required and the new password must differ from the bootstrap credential, otherwise `currentPassword` is verified and the new password must differ from the current one. Same post-conditions as the forced change (hash stored, flag/throttle cleared, session rotated, other sessions deleted). Sign out stays in the account menu.

## Consequences
- Positive: bookmarkable, reloadable, shareable (behind login) URLs; Back/Forward behave like a normal web app; file preview is a first-class URL; settings has a concrete home; zero new dependencies.
- Negative / accepted costs: SPA fallback adds server routing precedence that needs tests; non-ASCII and spaced names make long percent-encoded URLs; the router is ours to maintain; a second password-change branch to test.
- Revisit if: the route table grows into loaders or nested layouts — then adopt a router library (deferred decision). A path for "open file in new tab" beyond in-app preview is not added; the content route stays API-only.
