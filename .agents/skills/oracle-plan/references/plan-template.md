# Plan template

Use this structure for every plan. Sections marked (optional) can be dropped when they add
nothing. Keep prose tight — the implementer reads every word, so every word should earn
its place.

````markdown
# PLAN: <task title>

> Plan v1 · Oracle: <model> · Implementer: <model or "any"> · <date>

## Objective
<What we're building/fixing and why, 2–4 sentences.>

**Definition of done:** <the observable end state — tests green, endpoint returns X,
`terraform plan` shows no drift, etc.>

## Context snapshot
- **Stack:** <language/framework + versions that matter>
- **Key paths:** <the handful of dirs/files that matter most>
- **Conventions to follow:** <error handling, logging, test style, naming>
- **Reuse, don't rebuild:** <existing utilities/modules relevant to this task>
- **Evidence and assumptions:** <what was inspected or run; unverified facts and existing baseline failures>

## Key decisions
| # | Decision | Instead of | Why |
|---|----------|------------|-----|
| D1 | <chosen approach/library/pattern> | <tempting alternative> | <one line> |

## Watch-outs (cross-cutting)
- <edge case / risk that spans several nodes, stated once here>

## Map
```
N1 Recon & baseline ──► N2 <...> ──► N3 <...> ─┬─► N5 <...> ──► N6 Verify & report
                                              └─► N4 <...> ──┘
N2a <recovery node>  (only if N2 hits <condition>)
```

## Global guardrails
- <Don't modify X / keep public API Y stable / no new dependencies without noting it>
- <Never commit secrets; config comes from env/secret manager>
- Stop and escalate to the Oracle (see bottom) instead of changing a Key decision.

---

## Nodes

### N1 — <title>
**Status:** [ ]
**Goal:** <outcome>
**Why:** <reason this matters / what it unblocks>
**Explore:** `<path>`, `<path>::<symbol>`
**Consider:**
- <high-level point, pitfall, edge case>
**Done when:** <command passes / behavior observed>
**Signposts:**
- ✅ Success → N2
- ⚠️ If <specific failure shape> → N1a
- 🛑 If <assumption broken> → escalate to Oracle
**Notes:** _(implementer fills in: findings, deviations, open questions)_

### N2 — <title>
...

---

## Status protocol
Update each node's **Status** as you go and jot findings in **Notes** — they're your
memory between steps and the Oracle's input if we re-plan.

`[ ]` todo · `[~]` in progress · `[x]` done · `[!]` blocked · `[-]` skipped (say why)

## Report back to the Oracle
Stop and report when: a Key decision looks wrong, you'd need to cross a guardrail, the code
contradicts the plan's assumptions, or you're stuck after two honest attempts on a node.

Bring back:
1. This plan with Status/Notes filled in
2. The specific concern or blocker, with error output if any
3. What you tried and what you'd propose
4. Verification actually run and results, including pre-existing failures and checks that could not run
````

## Revised-plan additions

When re-planning, bump the version (`Plan v2`) and add right below the title block:

```markdown
## Changelog (v1 → v2)
- <what changed> — <why, referencing the implementer's note or finding>
```

Collapse completed nodes to one line, e.g. `### N1 — Baseline [x] (done in v1)`, and carry
forward any implementer notes that still matter.
