# Interview guide

A question bank, not a script. Pick what the project needs, skip what's already known or inferable, and ask in rounds of 3–6 with your recommended answer attached. Order roughly follows the phases.

## Contents
1. Discovery (Phase 0–1)
2. Boundaries (Phase 2)
3. Decisions (Phase 3)
4. Blueprint (Phase 4)
5. Working rules (Phase 5)
6. Vagueness signals and how to push

---

## 1. Discovery

**Context & size**
- Is this a throwaway experiment, a personal tool, a long-lived product, or a library others will depend on?
- Solo or team? Will AI agents write much of the code? (If yes, rules must be explicit and machine-checkable; agents follow written rules, not vibes.)
- How long should it live? What happens if it's abandoned in 6 months?

**Problem**
- What problem, for whom, in one sentence? What do they do today instead?
- Why doesn't an existing tool solve it? (If one nearly does, maybe the project is "a thin layer on X", which is itself a scope decision.)
- Why now? What triggered this?

**Success**
- In 3 months, what would make you say "this worked"? Observable, not felt.
- What's the one thing it must do excellently, even if everything else is mediocre?

**Constraints**
- Hard constraints: platform/hardware (e.g. must run on a Pi), budget (hosting $/month), deadline, languages you know or want to learn, offline requirements, compliance/privacy.
- Is learning a goal? (Legit, but it changes decisions: "learn Rust" may beat "ship fastest". Make it explicit so it isn't a hidden principle.)

## 2. Boundaries

**Non-goals.** Ask in the form "would someone reasonably expect it to…?"
- Who is explicitly *not* the user?
- Which adjacent features will people ask for that you'll refuse? (Accounts, multi-tenancy, plugins, mobile app, i18n, admin UI, sync, analytics, AI features, theming, import/export, a public API…)
- Which platforms/environments are explicitly unsupported?
- Which scale is explicitly out of scope? ("Single user, < 10k records" is a powerful constraint.)

**Maybe-later**
- What do you *want* eventually but not now? For each: what would have to be true to start it?

**Principles.** Force trade-offs:
- Simplicity vs. flexibility? Speed of shipping vs. polish? Convention vs. configurability? Fewer deps vs. less code? Correctness vs. latency? Privacy vs. convenience? Offline-first vs. always-fresh?
- When two of these conflict, which wins? Rank them.

**Scope gate.** Propose 3–5 questions derived from goals, non-goals and principles, e.g.:
- Does it directly serve one of the goals?
- Does it touch a non-goal?
- Can it be done without a new runtime dependency / service / persistent state?
- Would we still want it if it took 3× the estimate?
- Does it keep the core user flow at most N steps?

## 3. Decisions

For each candidate decision ask: is it expensive to reverse? Do many rules depend on it? If neither, defer it with a trigger.

Common founding decisions: language & runtime version · framework · architecture style (monolith / modular monolith / services / serverless / library + thin CLI) · data storage & schema ownership · hosting / deployment / distribution channel · auth model · repo layout (single package / monorepo) · package manager · license · versioning scheme · supported OS/browsers/devices.

Per decision present: options (2–3) · how each scores against the ranked principles · cost of reversal · recommendation.

## 4. Blueprint

- What are the main components, and what is each one's *single* responsibility?
- What talks to what? Where does data enter, live, and leave?
- What's the minimum set of features that delivers the one excellent thing? (= MVP). What did we cut to get there?
- What are the 2–4 milestones after MVP, each a coherent, shippable increment?
- What are the top risks (technical, scope, time) and the earliest way to retire each?

## 5. Working rules

- How strict? (Personal tool: few, automated rules. Team/product: more, with review.)
- Commit style, branching model, PR/merge policy, protected branches?
- Test expectations per layer; what must never ship untested?
- Dependency policy: who can add one, criteria, pinning, update cadence?
- Error handling & logging conventions; what must never be logged?
- How are config and secrets supplied? Which environments exist?
- Docs: what must be documented, where?
- Release: versioning, changelog, how to ship and roll back?
- For AI-agent-heavy projects: what may agents do unasked, and what needs approval?

## 6. Vagueness signals and how to push

| Signal | Push with |
|---|---|
| "fast", "performant" | Which operation, on what hardware, what number, at what percentile? |
| "simple", "clean", "easy to use" | Simple for whom? Measured how: steps, concepts, lines, setup time? |
| "scalable" | To what: users, data, requests, contributors? By when? Is that real or hypothetical? |
| "flexible", "extensible", "pluggable" | Which concrete extension do you expect in the next 6 months? If none, it's a non-goal or a maybe-later. |
| "secure" | Against whom, protecting what? |
| "for everyone" | Name the first 10 users. Who are they *not*? |
| "and also…" mid-conversation | "Goal, non-goal, or maybe-later with which trigger?" |
| A principle with no losing side | "What does this principle make us give up?" If nothing → cut. |
