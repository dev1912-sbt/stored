## Project constitution (read before any work)

This project is constrained by design. Before starting a task:
1. Read `PHILOSOPHY.md` (purpose, goals, non-goals, principles, scope gate) and `RULES.md` (project-wide policies). `docs/BLUEPRINT.md` describes structure and architecture; `docs/decisions/` records why.
2. Any new user-facing capability must pass the **scope gate** in PHILOSOPHY.md. If it fails, or touches a **non-goal**, stop and ask: drop it, park it in Maybe-later, or propose an ADR.
3. Follow every MUST rule in RULES.md. If a rule blocks the task, report it and propose an ADR; don't silently deviate.
4. Don't add dependencies, top-level directories, services, or new config surface without approval.
5. The founding docs (`PHILOSOPHY.md`, `RULES.md`, `docs/BLUEPRINT.md`, `docs/decisions/`) are **governed documents**. Keep them current by *proposing* updates when your work reveals something they should reflect: prepare the exact diff, present each material change and its reason as a standalone statement mapped to that diff, and offer the diff on request. Edit them only after the user explicitly approves the corresponding statements; approval of a task is not approval to edit them. Follow each file's header (ADR requirements, Amendments log), and never weaken or reinterpret existing goals, non-goals, principles or rules to make a task fit.
6. Use the repository-local skills when applicable. Read `.agents/skills/project-genesis/SKILL.md` (and its referenced resources) for founding, amending or scope-checking the project. When a coordinating agent is planning implementation for a separate coding agent, read and follow `.agents/skills/oracle-plan/SKILL.md` and its referenced resources. Use the environment's skill-loading mechanism when available; otherwise read these files directly. Follow higher-priority instructions and do not create agents unless authorized.
7. Keep changes scoped to the task. Report adjacent issues instead of fixing them.
