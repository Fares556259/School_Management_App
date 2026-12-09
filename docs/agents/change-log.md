# Agent change log

Append one entry per logical change. Update the root `AGENTS.md` Latest handoff in the same commit. Older Git history contains the full diffs; this log records behavior and handoff context.

## Baseline — work completed before this log

- Strict PDF importer: deterministic extraction, manual review/export, transactional students/guardians, duplicate protection and sibling grouping. In-app AI review was removed by user request. Birthdays became optional. See `docs/strict-pdf-staging.md`.
- Class roster assignment: paste lists and match IDs/exact names, block conflicts, require expected count, preserve existing class members. Commits `5cc81ab` and `9957c7c` introduced the flow and corrected the integer lock cast.
- Parent slips: class-scoped account view and repeatable sibling-consistent codes, six cut-out slips per A4 page. `8e9bca1` added the flow; `9556fa7` added its entry point to the class-filtered student list. No live login or print-preview verification recorded.
- Student-list compatibility: `d711e75` retries without optional service assignments and surfaces core query failures rather than reporting zero students.
- Database repairs were applied separately from commits: parent columns, optional birthdays, tuitionOverrides and MobileRateLimit verified. See current-state for unresolved schema drift; do not treat these repairs as a complete migration audit.
- Repository organization: `80ed277` grouped 102 old root utilities under scripts/legacy, archived five historical documents, corrected README/setup information and added developer guides and commands. TypeScript, offline checks, current documentation links and archived file locations passed. Runtime modules were not broadly reorganized.
- `c6a5f13` added the initial root AGENTS.md.

## 2026-11-20 — Establish mandatory living agent handoffs

- Request/reason: make the repository understandable to the next agent and record every future change in agent documentation.
- Changes: expanded root `AGENTS.md`; added `docs/agents/README.md`, `current-state.md`, `feature-map.md` and this log. Root guide requires a Latest handoff update and log entry with every logical change, plus relevant state/navigation corrections.
- Verification: checked documentation links and referenced feature entry-point paths. Documentation-only; no runtime tests required.
- Operations: no database operations, account activations, code generation, application changes or deployments performed as part of this update. Commit/push status is available in Git history.
- Remaining work: future agents must maintain these files with implementation commits. Known schema gaps and unverified mobile/print flows are listed in current-state.md; investigate within the next user's requested scope.

## 2026-11-20 — Add cofounder and technical partner handbook

- Request/reason: explain the whole project in detail for a cofounder, partner and future agents.
- Changes: added `docs/handbook/README.md`, `product-and-operations.md` and `engineering.md`; linked the handbook from root README, AGENTS.md and the agent index. Documented product areas, onboarding, shared-parent access, project boundaries, code navigation, configuration, release evidence and suggested responsibilities.
- Verification: inspected existing web architecture/setup/handoff notes, Prisma models, route inventory, deployment configuration and sibling mobile/voice manifests; checked local Markdown links and diff whitespace. No runtime tests run for this documentation-only change.
- Operations: no application, database, account or deployment changes. Sibling projects were read for context, not modified or fully audited.
- Remaining work: maintain these guides with behavior changes; current-state remains the source for unresolved production gaps. Named owners, commercial terms and sibling release readiness are not established by this guide.

## 2026-11-20 — Align parent inbox with school-provisioned child linking

- Request/reason: adapt the failing parent-requests page to parents adding another child under the school-provided account/code approach.
- Changes: child-link wording in FR/EN/AR and navigation/header, existing sibling context in the inbox DTO/UI, school-scoped related records, explicit schema-unavailable state and API responses, guarded approval account activation, preserved ACTIVE status on refusal, updated child-link notifications. Added additive request/outbox repair migration and revised rollout/partner documentation. Existing mocked test expectations updated without execution.
- Verification: TypeScript passed; targeted static lint/review and diff whitespace checks. No test suites or live browser/mobile tests run, respecting the user's testing preference.
- Operations: code and migration prepared only; no production SQL, credential changes, imports, real linking or notification dispatch performed by the agent. Production schema repair remains unapplied in the recorded evidence.
- Remaining work: reconcile/apply the request/outbox repair to the intended database and complete user-run acceptance. Scope is links to existing students, not new-student enrollment. Legacy self-signup remains separately implemented.

## 2026-11-22 — Restore missing production billing schema

- Request/reason: the payment collection modal failed because public.StudentCharge was missing despite visible saved level fees.
- Changes: additive migration restores the five billing tables, composite student identity index, payment overtime columns and missing supporting settings without rewriting financial records. Billing API maps Prisma P2021/P2022 to a clear 503/BILLING_SCHEMA_REQUIRED response. Added docs/student-billing-repair.md and updated current-state/navigation.
- Verification: production metadata inspected before SQL; transaction returned success; read-only post-repair checks confirmed tables/RLS/required columns, restricted direct grants, preserved 498 students and 378 parents, unchanged payment count/total and level-fee fingerprint, no new charges/receipts. Static TypeScript and targeted lint checks; no test suites or live payment tests.
- Operations: applied the additive SQL through the existing production Supabase dashboard. No account changes, charges, receipts, collected payments, resets or seeds. Prisma migration history was not marked/reconciled; API error-message code still requires normal deployment.
- Collaboration: integrated remote commit `be78a7e` (dependency-lock additions) with a normal merge before pushing; existing unrelated local assistant/payment files were left untouched.
- Remaining work: user acceptance by reopening the payment form; reconcile older migration history before future deployment. Parent-access schema issues are separate.

## 2026-11-22 — Create isolated fake-data account

- Request/reason: user requested a test account with fake data.
- Changes: added maintained scripts/createIsolatedDemoAccount.ts and docs/demo-account.md; updated scripts guide, agent handoff and state. Plan-only default, explicit create/project/email guards, transaction-only new records, private credential delivery, no existing password resets or tenant cleanup.
- Verification: focused TypeScript compile and plan-only run; schema/auth triggers inspected. Creation succeeded with expected 12 students, 8 parents, 3 classes/teachers, 36 grades and 24 attendance records; outside-tenant counts unchanged. Read-back confirmed auth/app membership, hash matches, shared siblings across classes, no demo payments and credential-file mode 0600. No application UI tests or test suite run.
- Operations: created only the requested synthetic school/auth/app records using the existing trusted database connection. No financial collections, email, push, invitations, destructive cleanup or updates to existing school records. Existing unrelated local seed script was preserved. Project guard was corrected to recognize the configured project URL's supabase.com suffix while still requiring the exact project match.
- Remaining work: user-run functional acceptance; credentials supplied through a private file outside Git. Demo records persist until explicit cleanup. This is an isolated tenant in the existing database, not a separate staging deployment.

## 2026-11-22 — Revert administrative workspace redesign

- Request/reason: the user asked to remove the newly pushed LaVieScolaire-familiar redesign.
- Changes: reverted commit `2397e199`, restoring the previous dashboard shell, navigation, Classes page, Students page and shared table presentation. Removed the redesign-only workspace components, copy module and design note.
- Verification: reviewed the staged revert. Git whitespace validation identified a pre-existing trailing space restored with the original Students implementation; it was left unchanged so the UI revert remains exact. No test suite or live/browser flow was run.
- Operations: revert prepared and committed for the `completed` branch; no database, account, schema or deployment changes. Unrelated Hnia/payment files and the untracked demo script were preserved.
- Remaining work: user acceptance of the restored interface after deployment.

## 2026-11-27 — Enable instant Arabic student search

- Request/reason: plain Arabic input did not find imported names with formatting marks.
- Changes and affected paths: `StudentListClient.tsx` indexes normalized names using `src/lib/studentListSearch.ts` and shares search and class matches with the payment summary. Name normalization handles Arabic marks and common letter variants, French accents and full names in either order. Student identifiers stay strings.
- Verification: TypeScript and targeted ESLint passed. Offline assertions covered Arabic marks and letter variants, French accents, empty normalized input and leading zeros.
- Operations: code-only release through Git. See Git history for push status. Production deployment is unverified.
- Remaining work: confirm with the school's roster after normal deployment.

## 2026-12-05 — Compact the Audit Log

- Request/reason: the panel showed a large white area below short results.
- Changes: `src/app/(dashboard)/admin/audit/page.tsx` sizes the panel to its content, wraps the toolbar, provides a localized empty state, and displays pagination only for multiple pages. Stale page links return to the first page with filters preserved.
- Verification: TypeScript, targeted ESLint and offline render checks passed for empty, single-page, multi-page and stale filtered page states.
- Operations: local working-tree change; no deployment.

## 2026-12-05 — Diagnose failed partial tuition collection

- Verification: a read-only request to the demo database reproduced Prisma P2022 for `Payment.overtimeFixedAmount` on the same full-record lookup used by `receiveStudentPayment`. The demo row remained partial and had no linked recovery income or payment audit entry.
- Operations: diagnostic only. No payment was submitted and no migration applied. Review the existing `20261106140000_teacher_overtime_fixed_amount` migration before a production schema repair.

## 2026-12-05 — Redesign the school overview

- The overview uses a compact KPI grid, a chart with adjacent financial breakdowns on wide screens, a shorter operations summary and denser payment tables. The dashboard shell has a tighter desktop sidebar, tablet icon rail and mobile drawer.
- The shadcn dashboard registry informed the layout. Implementation uses the existing UI and chart components. The workspace tokens are in `src/app/globals.css`. Overview components live under `src/app/(dashboard)/admin/components/`, and the shell and shared table are under `src/components/`.
- TypeScript and targeted ESLint passed. Playwright rendered the UI with fictional data, inspected English desktop and Arabic mobile screenshots, checked layout from 320 to 1440 pixels, and exercised the date picker, mobile drawer and transaction links. The date picker switches to one month where the two-month calendar would clip.
- The redesign is a code-only change on `completed`. Production deployment and end-to-end verification are pending. The implementation uses the existing data and actions.

## 2026-12-05 — Keep report card signatures inside the sheet

- The shared report card template measures both columns when sizing the sheet. Sparse cards space the administrative boxes below the term average when the grade sections leave insufficient room for the usual anchors.
- Individual and class previews contain horizontal scrolling on narrow screens. Both use the shared template for A4 printing.
- TypeScript, targeted lint and whitespace checks passed. Playwright used fictional data to check sparse and populated cards for all six primary levels, including horizontal overflow at 390 pixels. Chromium produced one A4 page for the individual card and eight A4 pages for eight class cards. Rendered PDF inspection covered a sparse card and a populated sixth-year card.
- Code-only fix on `completed`. Production verification is pending.

## 2026-12-06 — Harden school isolation and disable Telegram

- A read-only source review confirmed hardcoded Telegram and legacy Clerk credentials and unscoped student and report-card queries. Reviewed adjacent grade, legacy enrollment, Audit Log and provisioning paths. No live probes used exposed credentials or school records.
- Removed hardcoded credentials from the Telegram integration and legacy Clerk scripts. Telegram setup, webhook processing, outbound calls and the local bot runner are disabled by default. Attachments use stored URLs without bot credentials. Call-token signing uses a dedicated secret.
- Enforced school membership on roster, grades and report-card routes, scoped Audit Log identities, prevalidated legacy enrollment classes and moved provisioning out of the exported Server Action module.
- Verification used TypeScript, targeted lint, the offline security and mobile security suites, mocked roster and report-card authorization checks, and a redacted credential-pattern scan of tracked working files. No matches remained for the reported formats in the working files.
- Code-only security fix on `completed`. BotFather access timed out and provider-side revocation requires owner completion. Leave Telegram offline on December 6. Review provider and application logs for abuse, retire the exposed Clerk key, verify production deployment, and plan history cleanup with collaborators after rotation.

## 2026-12-06 — Match the Net result card to the KPI row

- `FinancialKpiSection.tsx` uses the same white panel as the neighboring cards, with a blue icon accent and rose text for a negative balance. Updated the workspace guidance in `docs/brand-system.md`.
- TypeScript, targeted ESLint and whitespace checks passed. Production verification is pending.

## 2026-12-08 — Connect Hnia mobile collections to receipts and cashbook entries

- Request/reason: Complete a student tuition payment from a phone after the demo command returned a billing lookup.
- Changes: The named-payment parser recognizes French and English payment commands and preserves an explicit tuition period and supported payment method. Existing action cards provide the editable review. Confirmation and history return the saved receipt ID. The mobile admin receipt route serves the official PDF and income lines scoped to the authenticated school and receipt reference. The sibling mobile app exposes both actions on the executed card.
- Verification: Web TypeScript and the offline Hnia payment draft suite passed, including a full French command through the mobile agent that produced a review with zero payment writes.
- Operations: Local changes only. No database writes, push, deployment or live device test in this change.

## 2026-12-08 — Add Hnia mobile views for finance, timetable and classes

- Added structured finance cards with monthly category totals, collection rate and a 12-month trend. Revenue and expense detail links preserve the selected month.
- Added class and timetable cards with roster, schedule and edit shortcuts. Existing action proposals show labeled changes. Timetable moves require a unique source session and room edits check conflicts. Direct financial edits reject ledger entries linked to source operations.
- Web and mobile TypeScript, Hnia accuracy and 18 mobile message/action-card tests passed. Changes are local. No deployment or device session was used.

## 2026-12-08 — Expand Hnia student records and payment access

- Added directory payment filters, student identity and contact cards, monthly tuition and billing rows, and recent receipt PDF and cashbook access. Existing confirmed checkout handles multiple tuition months and services.
- Expanded confirmed student create and edit fields, using the shared identifier lock. Creation does not fabricate birth dates or addresses. Deletion rejects records with payment, receipt or charge history.
- Added explicit routing for Ahla bik, exact first-name payment statements and pronoun-based payment statements with one preceding verified student. Ambiguity requires clarification and payment still requires confirmation.
- Operations: Local changes only. No live data writes, deployment or device walkthrough. Bulk import and app-sharing parity still need work.
- Verification: Both TypeScript checks, Hnia data accuracy, Hnia payment drafts and 18 mobile card tests passed. The payment test covers the three phone phrases and confirms that draft generation performs no payment write.

## 2026-12-09 — Align mobile quick collection with the web ledger

- Quick-pay search, outstanding balances and collection use per-month tuition overrides. Pending amounts do not count as cash received.
- The mobile cash endpoint invalidates the affected school’s student, income, expense and finance caches after writes. The web daily register reads income and expense rows for the Tunis business date.
- TypeScript, cash register and student billing tests passed. The cash test verifies the status and linked ledger writes with mocked Prisma. Live cache and phone verification remain pending.

## 2026-12-09 — Fix Hnia routing from the phone demo

- Second-year roster and unpaid-class questions in Derja use school-scoped reads. Guardian wording including the reported typo prepares a draft for the named student. Disambiguation accepts an explicit replacement identity.
- Completed mobile action cards hide earlier draft instructions.
- Web TypeScript, Hnia data accuracy and payment draft tests passed. Live device verification is pending.

## 2026-12-09 — Add selectable student search in Hnia

- Name-only chat messages use the school-scoped student directory with paginated results. Each row opens its exact student record or starts a payment review for that student.
- Search cards show the entered name and more results in the initial preview. Changes are local and device verification is pending.
