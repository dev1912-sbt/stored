# <Project name>: Rules

> [!IMPORTANT]
> **Governed document. Read this before editing.**
> - **Purpose:** project-wide policies that apply everywhere, always. Precedence: `PHILOSOPHY.md` > these rules.
> - **Keep it current, with consent.** When work shows a rule is missing, outdated, unenforced or blocking legitimate work, *propose* an update. Don't work around it, and never change it silently.
> - **AI agents and implementers:** never edit this file on your own initiative. Present each material change and its reason as a clear standalone statement mapped to the exact diff; offer the diff on request. Edit only after the user explicitly approves the corresponding statements. Approval of a task is not approval to edit this file.
> - **Protect the intent.** Adding, changing, relaxing or removing any rule **also needs an ADR**. Never weaken a rule to make a task pass.
> - **Record it.** Each approved change gets a row in *Amendments* below. Do not edit or remove this header.
>
> Status: Draft | Accepted · Last changed: YYYY-MM-DD via ADR-NNNN
> **MUST** = never broken without an ADR. **SHOULD** = default; deviations explained in the PR.

## How to read a rule
`ID` **Rule.** *Why:* reason (→ principle/ADR). *Enforced by:* tool / CI / hook / review.

## Scope (SCOPE)
- `SCOPE-01` MUST: **New user-facing capability passes the scope gate in PHILOSOPHY.md.** *Why:* keeps the project what it was made to be. *Enforced by:* review / agent instructions.
- `SCOPE-02` MUST: **Non-goals are not implemented without a superseding ADR.** *Why:* direction changes must be deliberate. *Enforced by:* review.
- `SCOPE-03` MUST: **Founding docs (PHILOSOPHY, BLUEPRINT, RULES, ADRs) are edited only after explicit user approval of the specific change.** *Why:* prevents gradual drift from the original purpose. *Enforced by:* governed-document headers, agent instructions, review (optionally CODEOWNERS).

## Structure (STRUCT)
- `STRUCT-01` MUST: **...**

## Code style & linting (STYLE)

## Naming (NAME)

## Git (GIT)

## Testing (TEST)

## Dependencies (DEP)

## Errors & logging (ERR)

## Configuration & secrets (CONF)

## Security (SEC)

## Documentation (DOC)

## CI (CI)

## Release & versioning (REL)

## <Type-specific section, e.g. API / CLI / AI>

## Agents (AGENT)
<Only if AI agents contribute; see rules-catalog §C.>

## Changing these rules
1. Prepare the exact diff and identify rule IDs added/changed/removed; present each material change and its reason as a standalone statement mapped to that diff, and offer the diff on request.
2. Only after explicit user approval: write the ADR in `docs/decisions/`, apply the edit, add an Amendments row.
3. Update tooling (lint config, CI, hooks) in the same change so enforcement matches the text.
4. Retired rule IDs are never reused.

## Amendments
| Date | Change | Approved by | ADR |
|---|---|---|---|
| YYYY-MM-DD | Initial draft | Pending user approval | 0001 (Proposed) |
