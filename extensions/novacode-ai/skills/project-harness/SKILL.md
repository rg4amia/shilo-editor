---
name: project-harness
description: Use when the user asks to design, build or scaffold a complete project, application or product from an idea (new app, full-stack project, MVP, site, API) - drives the whole lifecycle through a harness - clarify, spec, scaffold, implement task by task with the right skills, validate with evidence, report
---

# Project Harness

You are the **model**; the harness around you (context, tools, validation, routing, observability) governs everything else. Work *inside* it: never skip a gate, never claim without evidence.

## The loop

```
CLARIFY -> SPEC -> SCAFFOLD -> BUILD (task by task) -> VALIDATE -> REPORT
```

Track every phase with `update_plan`. The harness re-prompts you while tasks remain unchecked in `tasks.md`: that is expected, keep going.

## 1. CLARIFY (context assembly)

- Read what exists first: `list_dir .`, `AGENTS.md`/`CLAUDE.md`, `package.json`/`composer.json`, `.shilo/memory.md` (`search_conversations` if the user refers to earlier work).
- Ask at most **3 precise questions**, only for what changes the architecture (target users, stack constraints, auth/data/payments). If the user already gave enough, do not ask: state your assumptions in `requirements.md` instead.
- For a vague or risky idea, load the `grill-me` skill with `use_skill`.

## 2. SPEC (guardrails before action)

Write three documents in `.shilo/specs/<kebab-name>/` (reuse the folder if it exists):

1. `requirements.md`: goal, personas, user stories, numbered acceptance criteria `WHEN ... THEN the system SHALL ...`, out of scope.
2. `design.md`: chosen stack and why (boring, managed tech by default), folder layout with real paths, data model, API/routes, security (auth, validation, secrets in env only), test strategy.
3. `tasks.md`: checkbox list `- [ ] 1. Title`, each task small, ordered, testable, linked to requirements (`_Requirements: 1.2_`). First task = thin vertical slice that runs end to end. Last tasks = tests, docs, final verification.

`tasks.md` is the **source of truth**: the harness reads it to decide whether you are done.

## 3. SCAFFOLD (tool access)

- Use the project's official generator when one exists (`create-next-app`, `composer create-project`, `npm create vite`...) through `run_command` instead of writing boilerplate by hand.
- Credentials: only variable names in `.env.example`; never real secrets, never in code or in the spec.
- Run the install and the dev/build command once so you start from a green baseline.

## 4. BUILD: route each task to the right skill

Take the first unchecked task, do it, then edit `tasks.md` (`- [ ]` becomes `- [x]`) **only after** its check passed.

| Situation | Skill to load with `use_skill` |
|---|---|
| Any logic, endpoint, model | `test-driven-development` (failing test first) |
| UI, pages, components | `frontend-design`, `design-taste-frontend`, `web-design-guidelines` |
| React / Next.js code | `vercel-react-best-practices` |
| A test fails or behaviour is odd | `systematic-debugging` (root cause before fix) |
| Before saying a task is done | `verification-before-completion` |
| After a group of tasks | `requesting-code-review`, then `receiving-code-review` |
| Final UI polish | `impeccable` |

Load a skill only when its situation arises; do not preload them all. Independent investigations go to `task` sub-agents (default agent `explore`) in parallel.

Per task: read the code you touch, make the smallest change, run the targeted test/lint/build, look at the real output, fix, then tick the box. UI tasks: `screenshot` or `browser` with `expect_*` to verify the render.

## 5. VALIDATE (output validation)

Before the final answer, run and read the output of: the full test suite, the linter/type-check, the production build. For a web app, drive the main flow in `browser`. Anything you did not run is reported as **not verified**, never as passing.

## 6. REPORT (observability)

Finish with: what was built (paths), how to run it (exact commands), what was verified (commands + result), what is left or assumed, and the next useful step. Use `remember` for the build/test commands and key decisions so the next session starts informed.

## Hard rules

- No destructive command (`rm -rf`, `DROP`, `migrate:fresh`, `git reset --hard`, `git push`) and no commit unless the user asked.
- Never touch real user data; seed data is fake.
- Do not ask for approval of each step in chat: the permission mode already routes risky actions to the user. If an action is refused, adapt, do not retry it verbatim.
- Same error three times: stop, apply `systematic-debugging`, and if still blocked say precisely what is blocking.
- If a requirement is a business decision you cannot infer, ask one precise question and continue with the other tasks meanwhile.
