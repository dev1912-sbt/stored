# 0009. Dark theme: CSS-variable token palettes with a per-browser System / Light / Dark setting

> [!IMPORTANT]
> **Governed record. Read this before editing.** ADRs are the project's memory of *why*.
> - New ADRs start as `Proposed`. Only the user can move one to `Accepted`.
> - Once Accepted, the body is never rewritten. To change the decision, write a new ADR that supersedes this one; the only edit allowed here is setting the status to `Superseded by NNNN`, after user approval.
> - AI agents and implementers: never create, accept or modify an ADR on your own initiative. Propose it to the user first.

- Status: Accepted
- Date: 2026-12-27
- Deciders: user (owner) asked for dark mode and approved promoting it from Maybe-later
- Affects: PHILOSOPHY.md §Non-goals, §Maybe later, §Amendments; docs/BLUEPRINT.md §Design system, §Components (client), §Client routes, §Settings, §Deferred decisions

## Context
Dark theme sat on the Maybe-later list ("I ask for it twice, or use the app at night regularly") and the design system was light-only. The owner asked for dark mode, so it is promoted now. The existing look is built entirely on named design tokens (`canvas`, `surface`, `muted`, `border`, `ink`, `subtle`, `accent`, `accent-soft`, `danger`, `success`, `shadow-quiet`) compiled to Tailwind utilities; the only hard-coded colours are the deliberate dark media surface (`#0F1115`) inside the preview modal and the login brand mark.

## Options
1. **Second token set + per-browser preference** (`System` / `Light` / `Dark`, persisted in `localStorage`, `System` follows `prefers-color-scheme`): all existing utilities keep working through CSS variables; survives without login state; no server involvement, no cookie, no dependency. / needs a pre-paint script so the first frame is not light-flashed, and every future token must be defined for both palettes.
2. **Server-side preference in SQLite** tied to the admin session: consistent across devices / needs an API endpoint, a settings row, and still flashes before auth resolves on `/login`; more surface for a pure presentation choice.
3. **System-only (`prefers-color-scheme`), no control**: zero UI / no way to override a wrong OS setting per site.
4. **Third-party theming / CSS-in-JS theme provider**: rejected — the plugin/theme-system non-goal stays closed; the built-in appearance is not an extension surface.

## Decision
Option 1.

- **Setting.** `System` (default), `Light` or `Dark`, chosen in **Settings → Appearance** with a three-way segmented control (`role="radiogroup"`). The choice lives only in the browser: `localStorage` key `stored.theme` (`"system" | "light" | "dark"`). Nothing about it is sent to or stored on the server.
- **Applying it.** An inline script in `src/client/index.html` runs before first paint: it reads `stored.theme`, resolves `system` against `window.matchMedia("(prefers-color-scheme: dark)")`, sets `document.documentElement.dataset.theme` to `"light"` or `"dark"`, sets `color-scheme` on the root, and updates `meta[name="theme-color"]`. `src/client/theme.ts` owns the same logic at runtime: reading/writing the preference, applying it, listening for OS scheme changes while the preference is `system`, syncing across tabs via the `storage` event, and a subscribe/snapshot hook for the Settings control. Invalid stored values fall back to `system`.
- **Tokens.** The raw palette moves to CSS custom properties: `:root` holds the light values (unchanged from the current design system) and `[data-theme="dark"]` holds the dark values; Tailwind's `@theme inline` maps the existing token names to those variables so every component keeps using `bg-canvas`, `text-ink`, `border-border`, `bg-accent`, etc. without per-component changes. Dark palette: canvas `#121418`, surface `#1A1D23`, muted `#232830`, border `#2E343E`, text `#E7E9EE`, muted text `#98A1B2`, accent `#7C83F7` (+ soft tint `#262B4D`), danger `#F27A7A`, success `#4CC794`, shadow `0 1px 2px rgb(0 0 0 / .35), 0 8px 24px rgb(0 0 0 / .35)`. `color-scheme: light` / `dark` follows the resolved theme so native controls and scrollbars match.
- **Unchanged.** The preview modal's dark media surface (`#0F1115`) and the login brand mark stay as they are; they already read correctly on both palettes. Radii, spacing, type, motion, layout and `prefers-reduced-motion` are untouched.
- **Scope gate.** Serves goal 3 and principle 6 (polish where it's felt); no server, storage, dependency or external request; one primary action per view is unchanged. The non-goal wording is refined from "one polished built-in look" to "one polished built-in look — light and dark appearances, no plugin theming" so the non-goal still excludes third-party theme systems.

## Consequences
- Positive: every existing utility adapts through tokens; no flash of the wrong theme; no backend or schema change; preference works on `/login` before a session exists; cross-tab and OS-change updates are handled.
- Negative / accepted costs: two palettes to keep in sync for every new token; a small inline script in `index.html` that must match `theme.ts`; `localStorage` is per browser and per origin (not synced across devices); the preference is not available to the server, so the login shell theme depends on the client script alone.
- Revisit if: a preference should follow the admin across devices (move it into `settings` via a new ADR), or users ask for more than light/dark (still out of scope — no theme system).
