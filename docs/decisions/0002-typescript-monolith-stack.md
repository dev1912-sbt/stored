# 0002. Use a TypeScript monolith: Node LTS, Fastify, React SPA, SQLite

> [!IMPORTANT]
> **Governed record. Read this before editing.** ADRs are the project's memory of *why*.
> - New ADRs start as `Proposed`. Only the user can move one to `Accepted`.
> - Once Accepted, the body is never rewritten. To change the decision, write a new ADR that supersedes this one; the only edit allowed here is setting the status to `Superseded by NNNN`, after user approval.
> - AI agents and implementers: never create, accept or modify an ADR on your own initiative. Propose it to the user first.

- Status: Accepted
- Date: 2026-12-27
- Deciders: user (owner) accepted the recommended stack; drafted with AI
- Affects: docs/BLUEPRINT.md §Stack, §Components, §Directory structure; RULES STYLE-01/02, DEP-02, API-01

## Context
One solo developer, one container, no external services at runtime. The hard parts are: streamed raw HTTP responses (Range, HEAD, Content-Disposition), long-running server-side jobs that outlive the tab, SSE, single-admin auth, and a UI that is genuinely pleasant. Friction is expensive; streaming and header control must be explicit, not hidden behind framework conventions. Any stack choice must be maintainable in 2027 by one person.

## Options
1. **TypeScript monolith: Node 26 LTS + Fastify 5 + React 19 (Vite 8) SPA + SQLite**: one language; direct control of headers, streams, Range and SSE on Node/`fastify`; React + Tailwind is the largest ecosystem for a polished UI; built-in Argon2id in `node:crypto`; SQLite needs no server / two build steps (client, server) in one image; heavier image than Go; single process only (accepted).
2. **SvelteKit full-stack (Node adapter)**: less client code / server route conventions fit streaming and SSE less directly; smaller ecosystem for UI components and patterns.
3. **Go backend + React SPA**: small static binary, excellent streaming / two languages, SQLite needs CGO or an alternative driver, slower UI iteration for a solo dev.
4. **Next.js full-stack**: familiar / serverless-oriented conventions fight a long-lived in-process job runner; heavier runtime.

## Decision
Option 1, pinned at founding (verified 2026-12-27 against release pages and npm):

- **Runtime/language:** Node.js 26 LTS (Active LTS; Docker tag `node:26-alpine`, amd64 + arm64) and TypeScript 7 in `strict` mode.
- **Server:** Fastify 5 with `@fastify/static`, `@fastify/cookie`, `@fastify/multipart`; route schemas for validation. Range and SSE are handled by our own code (`raw` responder, `events` hub), not a framework plugin.
- **Client:** React 19 + Vite 8 + Tailwind CSS 4 (CSS-first `@theme` tokens) + `lucide-react`; Inter variable font self-hosted. State is React context + hooks; no state library for now.
- **Storage:** `better-sqlite3` 13 (WAL) for app state, because `node:sqlite` is still a Release Candidate in Node 26 and better-sqlite3 ships prebuilt binaries. Files stay on the filesystem.
- **Crypto:** Argon2id via built-in `node:crypto` (`argon2` / `argon2Sync`, stable since Node 24.7) — no native hashing dependency.
- **Tooling:** npm with committed lockfile; Vitest 5 for tests; Biome 2 for format + lint (one binary, lowest config); Vite builds the client, `tsc` builds the server.

## Consequences
- Positive: one language and toolchain; full control of streaming, headers and background work; no native hashing build; few runtime dependencies.
- Negative / accepted costs: two build outputs in one image; Node image is larger than a Go binary; single-process design (no clustering — scaling out is a non-goal); two ecosystems (server and client) to keep upgraded.
- Revisit if: `node:sqlite` becomes stable (swap the driver behind `db`); or client build tooling becomes a maintenance burden. Any change here needs a superseding ADR.
