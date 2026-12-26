# Working in SnapSchool Web

## Start here

Read the [partner and engineering handbook](docs/handbook/README.md) for whole-project context. Read `README.md`, `docs/architecture.md` and `CONTRIBUTING.md`. For local setup, use `docs/getting-started.md`. These describe the current repository; `docs/archive/` contains historical material.

This repository is the Next.js web app and mobile API backend. The sibling `SnapSchool_Mobile` and `voice-agent` directories are separate projects. Check their own instructions before working there.

## Find the feature before editing

- Pages and route-local actions: `src/app/(dashboard)/`.
- Mobile API and authentication: `src/app/api/mobile/`.
- Shared UI: `src/components/`.
- Business rules, tenant authorization and integrations: `src/lib/`.
- Database schema and chronological migrations: `prisma/`.
- Python PDF worker: `api/student_pdf.py` and `services/student-pdf-import/`.
- Focused checks: `src/__tests__/`.

Trace the component's actual imports to identify the active implementation. Prefer route-local actions and focused domain modules over adding more unrelated behavior to `src/lib/crudActions.ts`. Do not move runtime modules wholesale without updating and verifying their callers.

## Preserve collaboration work

Inspect `git status` before editing. Existing modifications may belong to the user or another collaborator; do not revert, stage or commit unrelated changes. Keep commits focused and explain what changed, how it was checked, and what remains unverified.

## Data and authorization

Authenticate mutations and scope records to the server-owned school ID. Validate that referenced classes, students and parents belong to that school. Client IDs alone do not authorize access.

Student national identifiers are strings, including leading zeros. One parent account can have multiple children across classes. Parent access codes belong to parents, not children. Preserve existing personal passwords when preparing class slips.

Do not infer missing personal data, merge ambiguous guardians, or assign classes through fuzzy name matching. Use explicit review for conflicts. Keep multi-record imports transactional and verify saved records before commit.

Do not log passwords, paper codes, secrets, student PDFs or exported personal records. Do not commit private artifacts or put them in `public/`.

## Database operations

Generating Prisma Client does not apply migrations. Update the schema and add a chronological migration for schema changes. Verify the target environment and deployed schema before applying it.

Never run database resets, blanket schema pushes, seeds or historical repair scripts as an automatic setup step. Production actions must be within the user's authorized scope. Do not claim a database repair, deployment or live flow is verified based only on a code change.

## Checks

- `npm run typecheck`: TypeScript.
- `npm run lint`: lint.
- `npm run test:unit` runs the offline TypeScript suite via Node and tsx. PostgreSQL and Chromium checks require separate runs.
- `npm run test:imports`: offline import, family, class-roster and parent-code checks.
- Other checks: inspect the relevant test and `scripts/README.md` before running. `npm test` is payroll-only; `test:all` includes integration/database operations.

Use checks appropriate to the change. Do not run live imports, activate accounts, send messages or generate real credentials just to test a UI without authorization. Respect session-specific instructions when the user prefers to perform live testing themselves.

## Historical tooling

`scripts/legacy/INDEX.md` maps old root filenames to their new locations. These tools are preserved reference material, not maintained application entry points. Many rewrite source files or change database contents; read them before considering use.

## Mandatory handoff maintenance — every change

The user requires this guide to stay current for the next agent. This applies to code, UI, tests, configuration, migrations, operational repairs and documentation changes.

Before starting, read:

1. This file and `docs/agents/README.md`.
2. `docs/agents/current-state.md` for implemented behavior, verified results and open issues.
3. The latest entries in `docs/agents/change-log.md`.
4. `docs/agents/feature-map.md` for the feature you will change.

For every logical change, before committing or handing work back:

- Update the relevant feature/state notes when behavior, paths, requirements or deployment status changes.
- Append a dated entry to `docs/agents/change-log.md`: what changed and why, affected paths, checks actually performed, database/deployment actions, remaining limitations and the next useful step.
- Update this file's **Latest handoff** below with the date and a short description/link. Every change must therefore include an `AGENTS.md` update, even when details live in the folder.
- Include handoff updates in the same commit as the implementation. For uncommitted work, describe its status explicitly; do not commit unrelated collaborators' files to satisfy this rule.
- Record failed or blocked operations accurately. Distinguish code committed, code pushed, deployment ready, schema applied and live behavior verified.
- Never put credentials, hashes, private PDFs, student identifiers or personal records in these notes. Link to code and describe evidence without copying sensitive data.

Keep entries factual and concise. Correct stale current-state notes rather than appending contradictory instructions. Use Git history for line-by-line changes; the handoff log explains the meaningful result. If more detail is needed, add a focused file under `docs/agents/` and link it from its index.

These instructions govern this web repository. They do not automatically update sibling repositories; when working there, maintain their own applicable handoff guides too.

## Latest handoff

2026-12-09 — [Benchmarked the opt-in Phase 6 structured intent runtime](docs/agents/hnia-phase-6.md). Valid paired coverage, live completion, Android and migration rehearsal remain release gates.

2026-12-10 — Fixed the Hnia enrollment continuation and Derja status routing locally. See [the change log](docs/agents/change-log.md) for database verification and device status.

2026-12-10 — Extended Arabizi enrollment and typed review locally. See [the change log](docs/agents/change-log.md) for verification and device status.

2026-12-10 — Added the editable mobile enrollment card. See [the change log](docs/agents/change-log.md) for review and verification details.

2026-12-10 — Grouped the mobile enrollment form and added monthly tuition overrides and parent/photo follow-ups. See [the change log](docs/agents/change-log.md) for local verification.

2026-12-15 — Fixed optional addresses and save feedback for parent creation. See [the change log](docs/agents/change-log.md).

2026-12-15 — Enabled partial class roster assignment for exact matches. See [the change log](docs/agents/change-log.md).

2026-12-15 — Reconciled 97 reviewed Leaders class assignments. See [the change log](docs/agents/change-log.md).

2026-12-15 — Reconciled the last 2A/2C roster difference by exact educational ID. See [the change log](docs/agents/change-log.md).

2026-12-15 — Reconciled the 14 remaining Leaders student exceptions. See [the change log](docs/agents/change-log.md).

2026-12-15 — Assigned the reviewed section 6 5 student to Leaders 6E. See [the change log](docs/agents/change-log.md).

2026-12-15 — Completed the final reviewed Leaders student exception using the approved surname placeholder. See [the change log](docs/agents/change-log.md).

2026-12-15 — Allowed teacher profiles without a birth date, sex, or salary. See [the change log](docs/agents/change-log.md).

2026-12-15 — Applied the optional teacher-profile schema update and imported 32 Leaders teachers. See [the change log](docs/agents/change-log.md).

2026-12-15 — Added and verified the source phone numbers for 32 Leaders teachers. See [the change log](docs/agents/change-log.md).

2026-12-15 — Assigned the source subjects for all 32 Leaders teachers. See [the change log](docs/agents/change-log.md).

2026-12-15 — Added half-hour timetable sessions for the Leaders schedule. See [the change log](docs/agents/change-log.md).

2026-12-15 — Repaired Hnia chat history, draft handling and purchase parsing locally. See the [change log](docs/agents/change-log.md).

2026-12-18 — Prepared Hnia on the current production base with an academic-year guard. See the [change log](docs/agents/change-log.md).

2026-12-24 — Hnia mobile audio format handling is documented in the change log.

2026-12-25 — Prepared the Hnia conversation and mobile card release. See the [change log](docs/agents/change-log.md).

2026-12-25 — Added the local admin Hnia panel and full chat workspace. See the [change log](docs/agents/change-log.md).

2026-12-25 — Published the dashboard chat and added voice drafts, follow-ups and more editable Hnia cards. See the [change log](docs/agents/change-log.md).

2026-12-25 — Verified web review flows in Horizon and tuned short French voice requests. See the [change log](docs/agents/change-log.md).

2026-12-25 — Redesigned the Hnia web conversation and verified school reports and review cards. See the [change log](docs/agents/change-log.md).

2026-12-25 — Hnia now checks colloquial class-list requests and tuition questions against school records. See the [change log](docs/agents/change-log.md).

2026-12-25 — Restored the production parent inbox tables, verified Horizon reads and tested school-scoped counts and review controls. See the [change log](docs/agents/change-log.md).

2026-12-25 — Tested Hnia across school tasks and fixed class and month follow-ups on web. See the [change log](docs/agents/change-log.md).

2026-12-25 — Hnia web calendar cards, typed class refinements and multi-tab chat recovery. See [the change log](docs/agents/change-log.md) for release checks.

2026-12-25 — Hnia student enrollment validation and safe draft correction. See [the change log](docs/agents/change-log.md) for verification and recovery limits.

2026-12-25 — Hnia now uses the shared student profile dialog and monthly tuition grid. See [the change log](docs/agents/change-log.md) for confirmation behavior and verification.

2026-12-25 — Hnia now prints original student receipts and daily cash registers on the web. See the [change log](docs/agents/change-log.md) for older chats and browser checks.

2026-12-25 — Hnia shares exact conversational reads, focused routing, reviewed payment splits and turn cost measurement across web and mobile API. [Workflow and trial guide](docs/agents/hnia-workflows.md). New model trials remain disabled.

2026-12-25 — [GPT-6.1 Terra for Hnia](docs/agents/hnia-benchmark.md) is live on both web domains for eligible Horizon demo follow-ups only. See [release verification](docs/agents/change-log.md).

2026-12-25 — [Hnia attendance and tuition questions](docs/agents/change-log.md) use scoped reads even with informal French or Derja. Keep the model trial restricted to Horizon.

2026-12-25 — The [Hnia status fix](docs/agents/change-log.md) is live on both SnapSchool domains. The four-turn Horizon replay passed without a model call or payment proposal.

2026-12-26 — [Hnia enrollment](docs/agents/change-log.md) keeps pasted names, class and sex in either order, and explicit rates on the pending form. Check the release entry before assuming live availability.

2026-12-26 — [Hnia enrollment verified on Horizon](docs/agents/change-log.md). Both domains serve the updated workflow. A separate intermittent /admin rendering issue is documented in the release entry.

2026-12-26 — [Local Hnia and SnapSchool regression fixes](docs/agents/verification-hnia-2026-12-26.md) cover verified follow-ups, directories, timetable reads, reviewed school actions, billing and dashboard workflows. Isolated on `hnia/school-workflows-20261226` for review without deployment. Horizon checks were read-only.

2026-12-26 — [Horizon release checks](docs/agents/change-log.md) cover enrollment details, neutral parent profiles, elapsed timetable minutes and nonzero dashboard graphs. Use the Vercel deployment and both domain aliases to verify live status.

2026-12-26 — [Hnia conversation fixes](docs/agents/change-log.md) cover Derja payment filters, class-first recovery, parent and enrollment previews, and safe web Markdown. Verified with synthetic data only.

2026-12-26 — [Web CI](docs/agents/change-log.md) uses separate loopback settings for the offline TypeScript tests and the application build. Vercel builds from source with its project settings. Check Actions and both aliases for release status.
