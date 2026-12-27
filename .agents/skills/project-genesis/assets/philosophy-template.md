# <Project name>: Philosophy

> [!IMPORTANT]
> **Governed document. Read this before editing.**
> - **Purpose:** the project's direction and boundaries: why it exists, what it is, what it is *not*. It constrains every other document and every line of code.
> - **Keep it current, with consent.** When work reveals something this file should reflect (scope pressure, a Maybe-later trigger firing, a principle that no longer fits), *propose* an update. Don't let it go stale, and never change it silently.
> - **AI agents and implementers:** never edit this file on your own initiative. Present each material change and its reason as a clear standalone statement mapped to the exact diff; offer the diff on request. Edit only after the user explicitly approves the corresponding statements. Approval of a task is not approval to edit this file.
> - **Protect the intent.** Changes refine or extend deliberately; they never quietly remove, weaken or reinterpret goals, non-goals, principles or the scope gate. **Every change here also needs an ADR.**
> - **Record it.** Each approved change gets a row in *Amendments* below. Do not edit or remove this header.
>
> Status: Draft | Accepted · Last changed: YYYY-MM-DD via ADR-NNNN

## In one sentence
<What it is, for whom, and the value it delivers.>

## The problem
<Who has it, what they do today, why that's not good enough. 2–4 sentences.>

## The one thing
<The single capability it must do excellently, even if everything else is mediocre.>

## Goals
1. **<Goal>**: <outcome>. *Success signal:* <observable measure>.
2. ...
<3–5 goals max.>

## Non-goals
Things a reasonable person might expect, which this project deliberately does not do.
- **<Non-goal>**: <one-line reason>.
- ...

## Maybe later
Wanted eventually, explicitly not now. Promoted only via ADR when the trigger fires.
| Idea | Trigger to reconsider |
|---|---|
| <idea> | <condition, e.g. "3+ users ask", "after v1 stable for 3 months"> |

## Principles
Ranked. When two conflict, the higher one wins.
1. **<X> over <Y>**: <what this means in practice; what we give up>.
2. ...

## Constraints
<Hard limits that are facts, not preferences: platform, hardware, budget, time, team, compliance.>

## Scope gate
Every new user-facing capability must answer all of these with "yes" (or get an ADR):
1. Does it directly serve a goal above?
2. Does it stay clear of every non-goal?
3. <project-specific, e.g. "Can it work without new persistent state or services?">
4. <project-specific, derived from the top principle>

## Changing this document
1. Prepare the exact diff and identify the ADR it needs; present each material change and its reason as a standalone statement mapped to that diff, and offer the diff on request.
2. Only after explicit user approval: write the ADR in `docs/decisions/`, apply the edit, add an Amendments row, all in the same change.

## Amendments
| Date | Change | Approved by | ADR |
|---|---|---|---|
| YYYY-MM-DD | Initial draft | Pending user approval | 0001 (Proposed) |
