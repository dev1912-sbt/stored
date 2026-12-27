# Rules catalog

Candidate rules to *propose from*, not to copy wholesale. Choose what fits the project's size, principles and ADRs; adjust wording; drop the rest. Tools named are common examples. Verify current versions, maintenance and config syntax before recommending, and prefer whatever the chosen stack's ecosystem treats as standard.

Each final rule needs: ID · statement · MUST/SHOULD · why · enforcement.

## Contents
- A. Baseline (every project)
- B. Type packs
- C. AI-agent-assisted development
- D. Anti-patterns in rule writing

---

## A. Baseline

### STRUCT: Project structure
- Top-level layout is the one in BLUEPRINT; new top-level dirs need an ADR. *(review)*
- Each module/package has one responsibility; no `utils`/`helpers`/`misc` dumping grounds (or: one, with a size cap). *(review)*
- Dependency direction is fixed (e.g. `ui → app → domain ← infra`; domain imports nothing from infra). *(import-lint tool, e.g. dependency-cruiser / import-linter / ArchUnit)*
- Tests live in `<location>` mirroring source layout. *(review / test runner config)*
- Generated files are never hand-edited and are marked or git-ignored. *(CI diff check)*

### STYLE: Code style, formatting, linting
- Formatter `<tool>` with committed config; CI fails on unformatted code. *(formatter --check in CI + pre-commit)*
- Linter `<tool>` with `<preset>` + listed additions; zero warnings on main. *(CI)*
- Type checking `<strict mode>` where the language supports it. *(CI)*
- No disabled lint rules inline without a reason comment. *(lint rule / review)*
- Max file / function size guideline (SHOULD). *(lint where available)*

### NAME: Naming
- File/dir naming case convention. Symbol naming per language idiom. Domain terms from the glossary in BLUEPRINT; one name per concept. *(lint where possible, review)*

### GIT: Version control
- Commit format (e.g. Conventional Commits: `type(scope): summary`). *(commit-msg hook / CI)*
- Branching model (trunk-based with short-lived branches / GitHub flow / other). *(branch protection)*
- `main` always builds and passes tests; no direct pushes if team. *(branch protection + required checks)*
- Merge strategy (squash / rebase / merge commits). *(repo setting)*
- One logical change per commit/PR; no unrelated drive-by changes. *(review)*
- Never commit secrets, large binaries, build output. *(.gitignore + secret scanner, e.g. gitleaks, pre-commit + CI)*

### TEST: Testing
- Test pyramid ratio / layers used (unit, integration, e2e) and what each covers. *(review)*
- Every bug fix adds a regression test. *(review)*
- Code in `<core/domain>` MUST have unit tests; coverage floor `<n>%` on that path only (global coverage targets invite junk tests). *(coverage tool in CI)*
- Tests are deterministic: no real network/time/randomness without control. *(review / flaky-test detection)*
- Test command is a single documented entry point (`make test` / `npm test`). *(CI uses it)*

### DEP: Dependencies
- Adding a runtime dependency requires a stated reason (in PR or ADR if significant): maintained? license compatible? size? could we write it in < N lines? *(review)*
- Lockfile committed; versions pinned/ranged per policy. *(CI install from lockfile)*
- Automated update cadence (e.g. Renovate/Dependabot weekly, grouped). *(bot config)*
- Allowed licenses list. *(license checker in CI)*
- Vulnerability scan; high/critical block release. *(audit tool in CI)*

### ERR: Errors & logging
- Errors are handled at defined boundaries; no swallowed exceptions. *(lint where possible, review)*
- User-facing errors are actionable; internal details not leaked. *(review)*
- Structured logging with levels; never log secrets/PII/tokens. *(review, log scrubbing)*

### CONF: Configuration & secrets
- Config from env vars / config file per ADR; validated at startup, fail fast. *(startup validation)*
- Secrets only via env / secret manager; `.env` git-ignored; `.env.example` committed with dummy values. *(secret scanner)*
- Environments: `<dev/test/prod>`; no prod credentials on dev machines. *(process)*

### SEC: Security
- Validate all external input at the boundary. *(review, schema validation lib)*
- Least privilege for tokens, DB users, CI. *(review)*
- Threat-relevant rules from the type pack (auth, injection, SSRF, etc.).

### DOC: Documentation
- README: what, why, quickstart, how to test, links to founding docs. *(review)*
- Public APIs/commands documented where defined. *(lint for docstrings on public API, if wanted)*
- Significant decisions → ADR. Founding docs updated in the same PR as the change they describe. *(review)*
- CHANGELOG maintained (or generated from commits). *(release tooling)*

### CI: Continuous integration
- CI runs: format check, lint, typecheck, tests, build, secret scan, dep audit. Required to merge. *(CI config + branch protection)*
- CI time budget (e.g. < 10 min) SHOULD hold. *(monitor)*

### REL: Release & versioning
- Versioning scheme (SemVer / CalVer / none for apps). *(release tooling)*
- How to release, how to roll back, written down. *(doc)*
- Releases are reproducible from a tag. *(CI release job)*

### SCOPE: Scope governance (always include)
- New user-facing capability must pass the scope gate in PHILOSOPHY.md. *(review / agent instruction)*
- Non-goals are not implemented without a superseding ADR. *(review)*
- Maybe-later items are promoted only when their trigger fires, via ADR. *(review)*
- PHILOSOPHY.md / RULES.md change only via ADR. *(CODEOWNERS / review)*
- Founding docs are edited only after explicit user approval of the specific change; every edit gets an Amendments row. *(governed-document headers, agent instructions, review)*

---

## B. Type packs

### Web app (frontend)
- Supported browsers/devices list. Accessibility target (e.g. WCAG 2.2 AA) with automated checks (axe) + keyboard nav. Performance budget (bundle size, LCP/INP targets) checked in CI. State management approach fixed by ADR. Component structure and styling approach fixed. No secrets in client bundles. i18n: in or explicitly non-goal.

### API / backend service
- API style (REST/GraphQL/RPC) and versioning policy; breaking-change policy. Schema/contract is the source of truth (OpenAPI etc.), validated in CI. Migrations: forward-only, reviewed, reversible plan, never edited after merge. Timeouts/retries on every outbound call. AuthN/AuthZ checked at one layer. Rate limiting. Health/readiness endpoints. Observability: logs + metrics + tracing minimums. Idempotency for mutating endpoints where retried.

### CLI tool
- Exit codes defined. stdout for data, stderr for messages. `--help` complete; `--json` (or similar) for machine output if scripted use is a goal. No interactive prompts when not a TTY. Config precedence (flags > env > file > defaults). Backward compatibility of flags/output per versioning.

### Library / SDK
- Public API surface explicit (exports list); everything else private. SemVer strictly; deprecation policy (warn ≥ 1 minor before removal). Minimal runtime deps. Supported runtime versions matrix tested in CI. Docs + examples for every public symbol. No global side effects on import.

### Mobile app
- Min OS versions. Offline behaviour defined. Permissions: request only when needed, with rationale. App size budget. Crash reporting. Store release process and staged rollout. Secrets not shipped in binary.

### Bot / integration (Discord, Slack, etc.)
- Requested permissions/intents minimal and listed. Rate limits respected (central client). Command surface listed in BLUEPRINT; new commands go through scope gate. Graceful reconnect. User data retention defined. Token handling per CONF.

### AI / LLM application
- Model(s) and provider fixed by ADR; prompts versioned in repo, not inline strings scattered around. Eval set exists for core behaviours; prompt/model changes must not regress it. Cost budget per request/day with monitoring. Untrusted content (user input, retrieved docs, tool output) never treated as instructions; tool permissions least-privilege. Timeouts, retries, fallbacks. PII policy for what is sent to providers. Output validation (schemas) at boundaries.

### Data / ML pipeline
- Data sources and ownership documented. Schemas validated at ingestion. Pipelines idempotent and re-runnable. Datasets/models versioned; experiments reproducible (seeds, env lock). Notebooks are exploration only; production code in modules with tests. PII handling and retention.

### Infrastructure / IaC
- All infra as code; no click-ops (or: listed exceptions). Plan reviewed before apply; apply only from CI or named people. State remote + locked. Tagging/naming convention. Least-privilege IAM. Cost alerts. Rollback/DR documented.

### Game
- Target platforms + frame budget. Engine/version fixed. Asset pipeline and naming. Save-format versioning. Deterministic simulation if multiplayer/replays are goals.

### Embedded / self-hosted / homelab (e.g. Raspberry Pi)
- Resource budgets (RAM/CPU/disk). Runs as non-root service with restart policy. Updates and rollback path. Backups for any persistent state. Works without internet if that's a constraint.

---

## C. AI-agent-assisted development

Include when agents will write much of the code; agents follow explicit written rules well and implicit norms poorly.
- Agents read PHILOSOPHY.md and RULES.md before starting work.
- Agents run the scope gate before adding user-facing capability; on failure, stop and ask.
- Agents don't add dependencies, top-level dirs, services or config surface without approval.
- Agents don't edit founding docs except via a proposed ADR.
- Every agent change passes the same CI as human changes; "done" requires passing checks.
- Agents keep changes scoped to the task; adjacent issues are reported, not fixed.

---

## D. Anti-patterns in rule writing

- **Platitudes**: "write clean, maintainable code". Not checkable → cut or make concrete.
- **Restating tool defaults** one by one → reference the preset.
- **Unenforceable MUSTs**: if nothing checks it and it isn't critical, make it SHOULD or drop it.
- **Global coverage %**: encourages junk tests; scope coverage to core code.
- **Rules contradicting principles**: e.g. "minimal deps" principle + rules that mandate heavy frameworks.
- **Too many rules**: past ~40 for a small project, nobody remembers them. Merge, automate, or cut.
- **Rules without why**: they get "optimized away" by the first person (or agent) who finds them inconvenient.
