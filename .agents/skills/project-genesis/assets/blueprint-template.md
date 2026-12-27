# <Project name>: Blueprint

> [!IMPORTANT]
> **Governed document. Read this before editing.**
> - **Purpose:** how the project is built: stack, components, structure, MVP, milestones. It must never contradict `PHILOSOPHY.md`.
> - **Keep it current, with consent.** When work changes or reveals something this file describes (a new component, a moved directory, a finished milestone, a deferred decision now made), *propose* an update so it matches reality. Never change it silently.
> - **AI agents and implementers:** never edit this file on your own initiative. Present each material change and its reason as a clear standalone statement mapped to the exact diff; offer the diff on request. Edit only after the user explicitly approves the corresponding statements. Approval of a task is not approval to edit this file.
> - **Protect the intent.** Changes to stack, components, dependency direction, top-level structure or MVP scope **also need an ADR**. Small factual updates (glossary, checking off milestones) need user approval but no ADR.
> - **Record it.** Each approved change gets a row in *Amendments* below. Do not edit or remove this header.
>
> Status: Draft | Accepted · Last changed: YYYY-MM-DD

## Overview
<2–4 sentences + optional diagram (mermaid/ASCII) of the system at the highest level.>

## Stack
| Concern | Choice | ADR |
|---|---|---|
| Language / runtime | <e.g. TypeScript on Node 22> | 0002 |
| Framework | | |
| Storage | | |
| Hosting / distribution | | |
| Package manager / build | | |

## Components
| Component | Single responsibility | Depends on |
|---|---|---|
| <name> | <one sentence> | <components> |

Dependency direction: <e.g. `cli → app → domain ← infra`; domain depends on nothing internal>.

## Data flow
<Where data enters, how it's transformed, where it lives, where it leaves. Note what is persistent and who owns each piece of state.>

## External interfaces
<APIs consumed/exposed, CLIs, files, events. Contract location (e.g. `openapi.yaml`).>

## Directory structure
```
<root>/
├── src/            # <purpose>. Not here: <what doesn't belong>
├── tests/          # <purpose>
├── docs/
│   ├── BLUEPRINT.md
│   └── decisions/  # ADRs, append-only
├── PHILOSOPHY.md
├── RULES.md
└── README.md
```

## Glossary
<Domain terms, one name per concept. Code uses these names.>

## MVP
Delivers: <the one thing + which goals>.
- [ ] <capability>
- [ ] ...

Cut from MVP (deliberately): <items, each → milestone or Maybe-later>.

## Milestones
1. **<Name>**: <coherent shippable increment>. Done when: <criteria>.
2. ...

## Deferred decisions
| Decision | Decide when | Default if forced |
|---|---|---|
| <e.g. caching layer> | <trigger> | <fallback> |

## Risks
| Risk | Impact | Earliest way to retire it |
|---|---|---|

## Amendments
| Date | Change | Approved by | ADR |
|---|---|---|---|
| YYYY-MM-DD | Initial draft | Pending user approval | — |
