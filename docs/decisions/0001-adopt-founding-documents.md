# 0001. Adopt founding documents and the change protocol

> [!IMPORTANT]
> **Governed record. Read this before editing.** ADRs are the project's memory of *why*.
> - New ADRs start as `Proposed`. Only the user can move one to `Accepted`.
> - Once Accepted, the body is never rewritten. To change the decision, write a new ADR that supersedes this one; the only edit allowed here is setting the status to `Superseded by NNNN`, after user approval.
> - AI agents and implementers: never create, accept or modify an ADR on your own initiative. Propose it to the user first.

- Status: Accepted
- Date: 2026-12-27
- Deciders: user (owner); drafted with AI
- Affects: PHILOSOPHY.md, RULES.md, docs/BLUEPRINT.md

## Context
`stored` is a solo, personal tool with public source code, built in conversations with AI agents. The risk is not lack of ideas but drift: each locally reasonable "while I'm here" feature pushes it toward a multi-user suite or a cluttered UI. Agents follow written rules well and implicit norms poorly. At the same time this is not a product with a team, a roadmap or a compliance regime — ceremony must stay small enough to actually be read.

## Options
1. **No founding docs; rely on the chat and ADRs only**: zero ceremony / nothing durable to check proposals against, no scope gate, principles live only in the owner's head.
2. **Full product-engineering package** (PRD, SRS, test plans, roadmap, style guide): thorough / far more than a personal tool will maintain; unread docs constrain nothing.
3. **Compact founding set with governance**: PHILOSOPHY.md (direction, non-goals, maybe-later with triggers, principles, scope gate), docs/BLUEPRINT.md, RULES.md, append-only ADRs, governed headers with Amendments logs, plus an agent entry in AGENTS.md / CLAUDE.md: durable and scannable / a few minutes of ceremony per founding-doc change.

## Decision
Option 3. PHILOSOPHY.md constrains everything; BLUEPRINT and RULES may not contradict it. Every founding doc carries the governed-document header and an Amendments log. ADRs are append-only; superseding replaces rewriting. Every change to a founding doc needs the user's explicit approval of that exact change; changes to philosophy, rules, stack, structure, components or MVP also need an ADR. New user-facing capability must pass the scope gate; failures go to drop, park in Maybe-later with a trigger, or amend via ADR. README.md carries the pitch and links; AGENTS.md (imported by CLAUDE.md) tells agents to read the docs first.

## Consequences
- Positive: direction and trade-offs survive sessions and agents; "no, park it" is cheap because Maybe-later names the trigger; decisions have a dated, human-approved record.
- Negative / accepted costs: founding-doc edits take an approval round and an ADR; docs must be kept honest (drift gets proposed as a change, never silently patched).
- Revisit if: the project goes dormant or is handed to someone else — the docs are then the handover.
