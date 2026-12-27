---
name: project-genesis
description: >-
  Found a new software project properly before (or while) code is written — interview the user, make and record key decisions as ADRs, and write the founding documents that keep the project scoped, predictable and constrained by design: PHILOSOPHY.md (purpose, goals, non-goals, maybe-later, principles, scope gate), docs/BLUEPRINT.md (architecture, stack, structure, MVP, milestones), RULES.md (project-wide policies from structure, linting and git to testing, dependencies, security and type-specific rules) and an agent entry in CLAUDE.md/AGENTS.md. Use this whenever the user is starting, bootstrapping, kicking off, instantiating or planning a new project/app/tool/service/library, has a rough idea and wants the details, features, stack and rules worked out for them, wants to define a project's scope, philosophy, vision, non-goals, ground rules, conventions, guardrails or "constitution", wants to retrofit these onto a young project that is drifting or bloating, or asks whether a proposed feature fits a project's documented scope — even if they don't name these files. Not for implementing features or planning a single code change inside an already well-defined project.
---

# Project Genesis

A project with no written boundaries grows in whichever direction the latest request pushes it. This skill turns an idea into a small set of founding documents that make **direction, scope, design and rules explicit**, so every later change, by the user or by an agent, can be checked against them. The goal is a project that stays what it was made to be unless someone *deliberately* decides otherwise.

## What you produce

| File (default location) | Answers | Changes |
|---|---|---|
| `PHILOSOPHY.md` | Why it exists, what it is, what it is **not**, how to decide | Rarely, and only via an ADR |
| `docs/BLUEPRINT.md` | How it is built: architecture, stack, structure, MVP, milestones | As design evolves, via ADRs |
| `RULES.md` | How we work, everywhere, always: policies + why + enforcement | Via ADR (the change protocol is defined inside it) |
| `docs/decisions/NNNN-title.md` | Why each significant choice was made | Append-only; superseded, never rewritten |
| Agent entry in `CLAUDE.md` / `AGENTS.md` | Points agents at the above and the scope gate | With the docs |

Precedence: **PHILOSOPHY constrains everything.** BLUEPRINT and RULES must not contradict it; ADRs are the only way any of them change.

### Governed documents

The founding docs must stay current as the project grows, but **no AI may change them on its own**. Otherwise each small, locally reasonable edit erodes the original purpose until nothing of it is left. So every generated founding doc carries, verbatim from its template:
- a **governed-document header** at the top: what the file is for, "propose updates, don't let it go stale", "AI agents edit only after the user explicitly approves that specific change (approval of a task is not approval to edit this file)", how approval by standalone statements works, what additionally needs an ADR, and "don't remove this header";
- an **Amendments** log at the bottom (PHILOSOPHY, BLUEPRINT, RULES): date, change, approved by (always the user, never an AI), ADR.

Keep the headers intact when filling templates; adapt only the purpose line if the project needs it. The same rule binds *you* when this skill is used on an existing project: propose, wait for approval, then edit and log. Creating the initial draft of a new file requested as part of founding is allowed; mark it Draft and its initial approval as pending. Do not overwrite an existing governed document, even a draft, without the approval required by its governing instructions. Acceptance and changes to existing governed documents require explicit approval of the specific changes.

These names and paths are defaults. If the user or an existing repo already has conventions (e.g. `docs/adr/`, `CONTRIBUTING.md`), adapt and say so. Templates live in `assets/`; question banks and rule catalogs in `references/`. Read them when you reach the phase that needs them, not up front.

If your own operating rules forbid you from writing project files directly, delegate the writing to whoever may; the process is unchanged.

## Approve the substance, not the paperwork

Present initial drafts and later changes as a short, numbered list of **standalone statements** in plain language. Each statement contains one independently understandable fact, assumption, decision or rule: be concrete about scope and consequences, avoid vague terms and unexplained jargon, and label assumptions as assumptions. Say what changes from the previously approved position when relevant. Group by topic and offer small batches rather than a wall of text; prioritize material choices. Example: "The app stores all images on this device; it will not sync them between devices." Do not present that as an established fact if it is a proposal.

Before asking, prepare the actual draft or exact diff and map every material statement to the affected document sections and ADRs. Tell the user that approving a statement authorizes its corresponding mapped draft content or specific changes, including the related record updates; offer the full draft or diff on request. Do not require the user to read documents or learn ADR terminology. Cover all material claims, constraints, decisions and trade-offs in the statements; do not hide consequential changes in the paperwork. Administrative formatting, links and approval metadata may follow from an approved statement but must not alter its substance.

Ask the user to approve, reject or revise each numbered statement; they may explicitly approve all or a named subset at once. Silence, proceeding with a task, or a vague acknowledgement is not approval. Track each response and its document mapping. If a statement is revised, show the revised wording and obtain approval for that wording. Apply only approved, internally consistent changes; leave rejected or unanswered items pending. If an item depends on an unapproved item, do not apply it until the dependency is resolved. Once all material statements for a document are approved, their approval authorizes accepting the corresponding draft or applying the mapped diff; no second document-level approval is needed. Record the user and date accurately. If a later wording or diff introduces a new material claim, present it for approval first.

Respect existing documents' own approval requirements: if an existing governed header requires the user to see an exact diff or imposes a stricter process, follow it unless the user explicitly approves changing that requirement. Never silently rewrite a stricter header.

## Engagement modes: how much the user wants to drive

Users arrive with very different amounts of detail and appetite for questions. Some have a clear vision and want it captured faithfully. Others have a one-line idea and want you to **come up with the substance**: goals, non-goals, features, stack, rules. Pick a mode from their opening message (ask in one line only if it's genuinely unclear), and let them switch at any time, including per topic ("you pick the stack, I care about scope").

| Mode | User says something like | You do |
|---|---|---|
| **Interview** | "Help me define…", has strong opinions | Ask in rounds with recommended defaults; user decides everything. |
| **Co-design** (default) | Has an idea and some opinions | Propose concrete drafts per phase; ask only about what matters or is risky; user edits. |
| **Generate** | "Here's my idea, you figure out the details", "fill it in", "surprise me" | Flesh the idea out yourself end to end; minimal questions; user reviews afterwards. |

**Generate mode, done well:**
- Ask at most one short round up front, and only about **hard facts you cannot safely invent**: platform/hardware, budget, deadline, solo vs team, anything legal/compliance. Everything else you design. If the user says "no questions", assume those too and state them.
- Be a real product thinker, not a form-filler: study the idea, think about who would use it and why, look at comparable tools to find the gap, and propose a **sharp, opinionated** version: a crisp one-thing, real non-goals, a small MVP. Inventing a sprawling feature list defeats the purpose of this skill; your job is to make it *coherent and constrained*, not big.
- Mark everything you invented, inline, as `[assumed]` (and note when an option was a close call), so the user can see at a glance what they stated vs. what you made up. Decisions you made go into ADRs with `Status: Proposed` and `Deciders: AI (pending review)`.
- Finish with an **Assumptions to review** list, ranked by impact (what would change most if wrong), each with a one-line alternative. The user can accept all, or correct a few and you cascade the changes through the docs.
- Still run Phase 7. Generated docs must be just as internally consistent as interviewed ones.

## How to work with the user

- **Interview in rounds, not a questionnaire dump** (Interview/Co-design modes). 3–6 questions per round, one theme per round. Attach your recommended answer + a one-line reason to each question so the user can reply "yes" or "defaults" and move fast. Users get tired of open questions; they rarely get tired of confirming good proposals.
- **Infer before asking.** Read what already exists: the conversation, notes, README, repo, manifests. Only ask what you can't reasonably infer, and state the inferences you made so they can be corrected.
- **Push back on vagueness.** "Fast", "simple", "scalable", "user-friendly" decide nothing. Ask for the measurable or comparative version ("p95 < 200 ms on a Pi 5", "a new user gets value within 2 minutes"). See `references/interview-guide.md` for vagueness signals.
- **Catch scope creep during founding itself.** When the user adds "and it could also…", offer to park it in Maybe-later with a trigger condition. This is the skill's whole point, and practising it in the founding conversation teaches the habit.
- **You recommend, the user decides.** Record each decision as soon as it's made (ADR or draft section), not at the end. Long conversations lose decisions; files don't.
- **Draft → statements → revise.** Write a draft file with `Status: Draft`, present its material content as standalone statements, iterate, and accept it when all applicable statements are explicitly approved. Writing drafts to disk early also lets the work survive across sessions.
- **Short beats complete.** A document nobody reads constrains nothing. Philosophy ≤ ~2 pages; rules a scannable list; ADRs ≤ 1 page each.
- **Don't scaffold code unprompted.** This skill defines the project. Copying the two repository-local skills and writing the agent entry in Phase 6 are part of new-project setup; application directories, configs and CI remain a separate opt-in step.

## Process

Depth scales with the project. Establish early how serious and long-lived it is: a weekend CLI needs a one-page philosophy, ~10–15 rules and 1–3 ADRs; a multi-year product with collaborators needs all of it in full. Skip or compress phases accordingly and tell the user what you're compressing.

### Phase 0 — Orient
1. **Mode**: *New* (empty/nonexistent dir) or *Retrofit* (code exists). In retrofit mode, survey structure, manifests, lint/test/CI config, recent git history and existing docs first. Rules must describe reality, or name an explicit migration. Never write a rule the code already violates without flagging the gap.
2. **Placement**: confirm the target directory and doc locations; note any existing `CLAUDE.md`/`AGENTS.md`/`CONTRIBUTING.md`.
3. **Size & lifespan**: throwaway / personal tool / long-lived product / library others depend on; solo or team. This sets depth for everything after.
4. **Engagement mode**: Interview / Co-design / Generate (see above). In Generate mode, Phases 1–5 become "draft it yourself, mark assumptions"; the phase guidance below still says *what* good output looks like.
5. **Skills**: for a new project, locate the installed `project-genesis` and `oracle-plan` skill directories through the environment's skill mechanism. Note unavailable skills and any existing target files before Phase 6.

### Phase 1 — Discover (the why)
Use `references/interview-guide.md` §1. Cover: the problem and who has it; why existing alternatives don't suffice; what success looks like (observable); hard constraints (time, budget, platform, hardware, skills, team); lifespan; the **one thing it must do excellently**. Summarize back in 3–5 lines. In Interview or Co-design mode, confirm material uncertainties before Phase 2; in Generate mode, state assumptions and proceed to a draft for review.

### Phase 2 — Philosophy
Write `PHILOSOPHY.md` from `assets/philosophy-template.md`. The hard, valuable part is **boundaries**; push for quality here:
- **Goals**: few (3–5), outcome-shaped, each with a success signal.
- **Non-goals**: concrete things a reasonable person *would* expect or request. "Not a CMS" is weak; "No user-generated content; all content is authored in the repo" is strong. Each with a one-line reason.
- **Maybe-later**: each item with a **trigger condition** for reconsidering ("if >3 users ask", "after v1 is stable for 3 months"). This is the pressure valve that makes saying "no, not now" cheap.
- **Principles**: ranked trade-offs in "X over Y" form. A principle that doesn't help choose between two *good* options is a platitude; cut it.
- **Scope gate**: 3–5 yes/no questions every proposed feature must pass, derived from the above.

In Interview or Co-design mode, obtain approval of the philosophy's material statements before treating it as accepted. In Generate mode, proceed with a Draft; downstream documents and ADRs remain Draft or Proposed until reviewed. Everything else derives from this document.

### Phase 3 — Decide
List the decisions the project needs *now*: only those that are expensive to reverse or that many rules depend on (language/runtime, architecture style, data & storage, hosting/deployment/distribution, auth, key frameworks, repo layout, license). Explicitly defer the rest with a "decide when…" condition.

For each: 2–3 realistic options → trade-offs judged against the ranked principles → your recommendation → the user decides → write an ADR from `assets/adr-template.md`, numbered `0001-…`. In Generate mode, document the recommendation as Proposed and leave the user decision pending. Group small related decisions in one round. Also record **ADR 0001: adopt these founding documents and the change protocol**; it makes the governance itself a recorded decision.

Verify current facts about recommended tools (latest stable version, maintenance status, license, pricing, breaking changes) with docs or web lookup instead of memory. A project founded on a deprecated library starts in debt.

### Phase 4 — Blueprint
Write `docs/BLUEPRINT.md` from `assets/blueprint-template.md`: system overview, components and their single responsibilities, data flow, external interfaces, directory structure (each top-level dir with its purpose **and what does not belong there**), MVP (strictly a subset of the goals; list what was cut), milestones, deferred decisions, top risks. Link ADRs instead of re-arguing them.

### Phase 5 — Rules
Use `assets/rules-template.md` and `references/rules-catalog.md`:
1. Walk the baseline categories every project needs (structure, code style & lint, naming, git, testing, dependencies, errors & logging, config & secrets, security, docs, CI, release & versioning).
2. Add the matching project-type pack(s) (web app, API, CLI, library, mobile, bot, AI/LLM app, data/ML, infra, game…).
3. Propose a concrete rule set with defaults; the user edits.

Each rule: ID (`GIT-01`), imperative and checkable statement, level (MUST/SHOULD), one-line **why** (linked to a principle or ADR where possible), and **enforcement** (linter, formatter, hook, CI, test, review). Prefer rules a tool enforces; a rule enforced only by memory will be broken, so keep those few and important. Don't restate tool defaults rule by rule ("ruff defaults + these 3 additions" is enough). Drop generic advice ("write clean code"). Include the **change protocol** section.

### Phase 6 — Wire it in
- **Repository-local skills (new projects)**: copy the complete `project-genesis` and `oracle-plan` skill directories, including each `SKILL.md` and its supporting resources, into `.agents/skills/project-genesis/` and `.agents/skills/oracle-plan/`. Use real files, not links to machine-specific paths, so a checkout works on other devices. Discover sources through the environment's skill mechanism; do not assume a home-directory location or fetch external copies. Check the destinations first: preserve existing or locally modified files, never copy a directory into itself, and report conflicts rather than overwriting them. If a source is unavailable, copy what is available, report the missing skill and avoid claiming setup is complete. Make sure these files can be tracked by Git; report ignore rules that prevent tracking. Do not commit or push unless authorized.
- **Agent entry**: add the section from `assets/agent-entry.md` to the project-root `AGENTS.md` (create it if absent; if one exists, show the diff and ask before editing). Adapt skill paths to any existing project convention; if a skill was not copied, do not claim its local path exists, and report the omission. If a project also uses `CLAUDE.md`, link it to `AGENTS.md` or add the same guidance following that project's conventions. The entry tells agents when and how to load the local skills, read PHILOSOPHY + RULES, run the scope gate and propose an ADR instead of silently deviating.
- **README** (new projects): one-paragraph pitch + links to the founding docs.
- **Offer, don't do**: scaffold application directories, formatter/linter/test config, git init + hooks, CI workflow, all matching the rules. It is a separate, opt-in step because it writes code and config.

### Phase 7 — Consistency review
Before declaring done, check and fix:
- every goal maps to the MVP or a milestone; nothing in the MVP serves no goal
- no blueprint element or rule contradicts a non-goal or principle
- every deferred decision is listed with its trigger; ADRs are linked where relied on
- every MUST rule has an enforcement mechanism, or is explicitly marked manual
- the docs are short enough that someone would actually read them
- Draft documents and Proposed ADRs are clearly marked; pending approval is never attributed to the user
- every founding doc has its governed-document header intact and (where applicable) an Amendments log with the initial row
- for new projects, both local skill directories contain their `SKILL.md` and referenced supporting files, and `AGENTS.md` points to the paths actually copied; report missing sources, conflicts or ignored files

Report: files created, decisions made (ADR list), open questions, suggested next step. In Generate mode, lead with the ranked **Assumptions to review**. Once the user explicitly approves the mapped standalone statements, accept only documents and decisions whose material content is fully approved; leave the rest pending and record the approval accurately. On initial acceptance, replace the pending initial Amendments row with the actual approval date and approver; do not claim approval before it occurs.

## Implementation planning with multiple agents

When the setup has a coordinating agent and at least one separate agent available to do the main coding or implementation, use the **oracle-plan** skill whenever producing implementation tasks or a handoff for that implementer. The coordinator loads and follows the available `oracle-plan` skill and its referenced plan template, then gives the resulting plan to the implementer through the available handoff mechanism. Use actual skill instructions, not a reconstructed or merely similar task list. Apply the skill's recon, node, verification and re-planning workflow; when the implementer reports a blocker or a decision proves wrong, the coordinator uses its re-planning process and checks the resulting work.

Ground the plan in the founding documents, approved standalone statements, current project state and relevant instructions. Identify pending decisions as unapproved; do not instruct the implementer to act on them as accepted. The plan must respect the scope gate, existing governance, user authorization and the environment's agent/delegation rules. Planning is not authorization to scaffold, implement or make other changes; proceed with implementation only when requested or otherwise authorized.

Discover `oracle-plan` from the environment's available skills and load its `SKILL.md` and referenced resources using that environment's skill mechanism; for a bootstrapped project, use the repository-local copy. Do not assume a particular home-directory installation path. If it is unavailable or cannot be loaded, say so and ask the user to make it available before claiming to have used it. Continue independent founding work in the meantime. Do not require or invent a second agent: when no separate implementation agent is available, use the normal single-agent founding workflow instead.

## Later use: amending and scope checks

**Every change to an existing founding doc follows the same loop:** prepare the exact diff and identify whether an ADR is needed → present each material change as a standalone statement mapped to the diff → get explicit approval of those statements → apply only approved, internally consistent edits, write the ADR if required, and add an Amendments row. Offer the full diff on request, or show it when existing governance requires it. Partial approval → apply only the approved part. No answer → no edit. Never batch doc edits into an unrelated task's changes.

**Keeping docs current.** When you notice drift (code or structure no longer matches BLUEPRINT, a rule nobody enforces, a Maybe-later trigger that has fired, a deferred decision that got made implicitly), raise it and propose the update. Stale docs lose authority just as surely as rewritten ones.

When the founding docs exist and the user proposes a feature or a change of direction:
1. Run the scope gate from `PHILOSOPHY.md` and say plainly which questions pass or fail.
2. Pass → proceed (note if it needs a blueprint/rules update).
3. Fail or on a non-goal → offer three exits: **drop it**, **park it** in Maybe-later with a trigger, or **amend the philosophy** deliberately via a new ADR that supersedes the relevant part. Never edit PHILOSOPHY.md quietly; the friction is the feature.
4. Maybe-later item whose trigger has fired → promote via ADR, then update blueprint/milestones.
