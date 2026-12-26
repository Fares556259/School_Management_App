# Current implementation and unfinished work

Last reconciled: 2026-11-22. This is a point-in-time handoff, not a substitute for inspecting the current checkout, schema or deployment.

## Before editing

Run `git status --short`. At this handoff, unrelated local work existed in Hnia payment/agent files and `scripts/createDemoSchoolSafely.ts`. Do not stage or revert it. Recheck rather than assuming the file list stays unchanged.

The active development branch in this session is `completed`. Work has been pushed to origin, but verify the current branch and remote before publishing. The workspace also contains separate mobile and voice-agent projects.

## December 6 security incident

The security patch removes the exposed Telegram and legacy Clerk literals from current source. Historical Git objects still need to be treated as exposed. Telegram starts disabled unless `TELEGRAM_ENABLED` is explicitly true. The owner requested that Telegram stay offline on December 6. The owner needs to revoke the old token with BotFather. A replacement should stay unconfigured today. Call sessions now require their own `CALL_SESSION_SECRET` of at least 32 characters.

The patch scopes student rosters, grades, report cards and Audit Log profile reads by server-verified school membership. Teacher roster access also checks class assignment. The legacy enrollment approval validates classes before creating records. School provisioning runs behind server-only callers. Provider activity and production behavior are unverified.

## School overview and dashboard shell

Start at `src/app/(dashboard)/admin/page.tsx` for the December 5 overview redesign and `src/app/(dashboard)/layout.tsx` for the shared shell. The overview uses content-width breakpoints, the shell uses a tablet icon rail and a mobile drawer, and wide tables scroll inside their own panels. Shared workspace and chart tokens are documented in [the brand system](../brand-system.md#school-workspace). The design was checked with fictional data in Playwright. Production verification is pending.

## Student and parent PDF importing

Implemented: authenticated deterministic PyMuPDF extraction, source-coordinate evidence, exact Unicode preservation, review/export, manual verification, and transactional creation/reuse of students and parents. The in-app AI audit was explicitly removed at the user's request.

Birthday is optional in the Student schema; absent values are NULL. No date file is required. Empty address and blood type remain empty strings. IDs remain strings with leading zeros. Whole guardian names are preserved rather than guessing their split. Exact guardian name + phone groups siblings; conflicts block the import. Existing matching students are skipped, differing records block the transaction. Parent accounts created by import are PENDING, without passwords. Exact classes are assigned separately.

Historical evidence from this session: the source register and exported records matched on 498 students across 33 pages; 17 were preparatory students. The user later showed 498 existing students and 378 reused guardians. These counts describe that import only, not future school data or test fixtures.

## Student search

The Students directory filters as the user types across its loaded school roster. Search normalizes Arabic and French names for comparison while preserving their display and storage, accepts either full-name order, and still supports student IDs. The payment summary uses the same search and class filters.

## Class assignment

The class assignment modal has a separate paste-list panel. It prioritizes 12-digit IDs, with exact normalized name matching only when no IDs are present. It rejects unknown/ambiguous students, duplicate entries, wrong levels and students assigned to another class. Expected count confirmation prevents a pasted multi-class document from being silently assigned to one class.

The roster action adds students without removing existing class members, validates capacity and tenant/level ownership, writes transactionally and verifies the result. Its advisory lock requires an explicit integer cast for the class ID. The older manual selection action in `crudActions.ts` has different replace-selection semantics; do not confuse the two.

## Parent mobile codes and A4 slips

Implemented entry points: class detail page and student list when a numeric class filter is selected → `Accès parents · Fiches A4`. The admin can view linked accounts, explicitly prepare access, then print one slip per child, laid out six per A4 page.

An eight-digit code is derived per school + parent using server-only PARENT_SLIP_SECRET, falling back to JWT_SECRET. Siblings across different classes receive the same code. Passwords remain bcrypt hashes. Reprints preserve the derived credential. Existing personal passwords are not reset or revealed; those cards request administrator assistance. Suspended/rejected accounts are not activated. Preparation assigns credentials and ACTIVE status to eligible passwordless parents; merely visiting the page does not.

The existing mobile phone/password sign-in accepts the code in the password field. A MobileRateLimit dependency check runs before preparing real accounts. The table was created and its columns verified through Supabase SQL Editor during this session.

Still unverified: real parent credential preparation/login, user password changes after using a paper code, and actual A4 print preview/pagination. The user previously asked to perform live testing themselves. Do not activate or reset real parent accounts just to test without renewed task authorization.

## Parent additional-child requests

The administrator inbox at `/admin/parent-requests` now presents child-link requests for existing registered students, consistent with school-provisioned phone/code accounts. It shows the requesting parent's already linked children/classes. Submission remains pending until school approval and does not create student/parent records or transfer another parent's child. Approval preserves credentials and rejects activation of unavailable/suspended accounts. Refusing an additional-child request preserves ACTIVE account status; revoking the last approved child retains the previous access-removal policy.

The request and delivery tables were restored in production on 2026-12-25. The inbox, badge and history now return data on the Horizon demo. A missing table still produces an explicit unavailable state. See [rollout notes](../parent-access-rollout.md).

## Production schema drift — important

Code and database migrations have diverged. Do not assume production matches schema.prisma merely because the build succeeds.

Applied and verified in Supabase during this session:

- Parent.accessStatus and Parent.preferredLocale exist.
- Student.birthday allows NULL.
- Student.tuitionOverrides exists as nullable JSONB.
- MobileRateLimit exists with key, count and resetAt; its migration enables RLS and revokes anon/authenticated access.

Schema findings and repair status (historical failures are not all still open):

- StudentServiceAssignment: previously missing, restored with the 2026-11-22 billing repair. The student-list compatibility fallback remains in code.
- ParentAccessRequest and ParentAccessDelivery were restored with the targeted November repair on 2026-12-25. Supabase schema checks and the Prisma migration record were verified.
- StudentChargeCategory and Payment.overtimeHours: restored with the 2026-11-22 billing repair, together with StudentCharge, StudentChargePayment, StudentBillingReceipt and Payment.overtimeRate. See the billing section below.
- Payment.overtimeFixedAmount: read-only checks on 2026-12-05 confirmed the missing production column blocks the partial tuition collection action before its write. Migration `20261106140000_teacher_overtime_fixed_amount` exists and remains unapplied in the verified database.

The student list must not show a query failure as a genuine zero-student result. Core fallback failures now throw an error instead.

Database CLI connections were unreliable. Supabase dashboard SQL succeeded after an explicitly approved termination of a particular idle transaction blocking DDL. That approval was for that session only; do not terminate other sessions automatically. The dashboard session can expire and require user sign-in/MFA. No passwords or tokens belong in these notes.

## Student billing repair — 2026-11-22

Production metadata confirmed that all five newer billing tables were absent; Payment also lacked its overtime columns. Applied the additive repair `20261122080000_repair_missing_student_billing` through Supabase SQL Editor. Read-back confirmed the five tables with RLS, required payment/receipt columns, restricted direct grants, preserved 498 student/378 parent totals, unchanged payment totals and level-fee fingerprint, and no new charges or receipts.

The billing API now returns a clear 503/BILLING_SCHEMA_REQUIRED for missing table/column errors instead of exposing raw Prisma errors. Static TypeScript/lint checks only; no live payment collected or test suite run. Direct SQL application does not reconcile Prisma history; review it before migration deployment. [Operational record](../student-billing-repair.md).

## Isolated demo account — 2026-11-22

Created a separate, clearly labelled demo school tenant in the existing application database on explicit user request. It has one ACTIVE administrator/auth identity, twelve fictional students (two unassigned), eight parents with shared siblings, three classes and teachers, three subjects, thirty-six grades and twenty-four attendance records. Seven levels and demonstration institution/announcements are configured. No payments/receipts/charges were seeded and no invites/messages were sent.

The create-only tool guards the project and duplicate email, writes transactionally, and verifies outside-tenant counts. Read-only post-creation checks confirmed the new admin/auth identity and hash, first-parent code/hash, siblings across classes, no demo payments and private credential-file permissions. No browser/mobile login or payment test was run. See [demo account notes](../demo-account.md). Credentials remain outside Git in a mode-0600 temporary file reported to the user. This is tenant isolation, not a separate staging database.

## Verification and deployment boundaries

Private-school showcase (2026-12-01): a second, isolated fictional school was provisioned with a populated timetable and sample tuition. Live administrator sign-in, selected dashboards, admin billing read, mobile parent sign-in and each sibling's timetable were verified. Mobile tuition and the family-data endpoint returned HTTP 500. The production Payment.overtimeFixedAmount column is absent; the existing migration was not applied as part of demo setup. See [demo walkthrough and verification](../demo-account.md#private-school-showcase--2026-12-01).

Known local checks: TypeScript, targeted lint, import/family/roster/code checks passed for their respective changes. Legacy tools were relocated, not executed or certified against the current schema. No production test import was run by the agent.

For any next task, inspect fresh logs/schema and verify only within the user's authorized scope. A missing migration is a deployment task, not a reason to invent data, drop relations, reset the database or broadly push the schema.

Hnia mobile tuition commands can prepare an editable confirmation card with the requested month and method. Confirmed student payments expose the official PDF and linked income entries by receipt ID in the updated mobile client. These changes are local and await device verification.

Hnia mobile formats monthly finance and its 12-month trend, class directories and timetable sessions from school-scoped tools. Edit shortcuts draft requests for the existing reviewed mutations. Device verification remains pending.

Hnia mobile presents student profiles, directory payment filters, balances and recent receipts. Student creation and updates accept identification, contact and per-month tuition fields. Deletion checks for financial history. The phone examples for short greetings and payment statements now have explicit routing paths. Live device verification is pending.

Mobile quick collection uses per-month tuition overrides and refreshes the school’s affected web caches after writes. Confirmed payments create linked revenue entries. Mobile expenses appear in the expense ledger and daily cash register. Live verification remains pending.

Hnia routes the demonstrated Derja second-year roster and unpaid-class requests through exact school reads. Guardian wording uses the student as the payment beneficiary and preserves the confirmation step.

Hnia name-only messages use student directory search and return selectable profiles with payment shortcuts.

Hnia mobile payment conversations and authenticated student selection now share typed, versioned continuation state. Payment cards expire after 30 minutes. Text acceptance opens the review card. The explicit card decision executes the payment. Web and mobile now share the Hnia turn handler, verified context, and reviewed mutations. Telegram remains disabled. Phase 4 verified additive reconciliation from clean and populated local databases. Live provider scoring is incomplete, and native device verification and a production-like migration rehearsal are open. See the change log for local verification and regression failures.

Phase 5 verified mixed-script payment corrections and compared native tool calling with structured intent on a fresh holdout. Sample coverage is insufficient for release. See [the Phase 5 report](hnia-phase-5.md).

Phase 6 added a default-off structured intent experiment for contextual reads. The [Phase 6 report](hnia-phase-6.md) records the provider results and release gates.

Explicit enrollment requests in supported French and Derja forms can open a persisted draft. Replies supply class, surname and the required sex field before the reviewed creation card. Derja payment-status and enrollment-status questions use school directory reads. Samsung verification of these changes is pending.

Verb-first Arabizi enrollment can carry a class and full name into the saved draft. An explicit typed confirmation can reopen the card even if the message includes an image. Creation requires the card decision.

Hnia mobile enrollment opens an editable card even when details are missing. Saving the form prepares an updated confirmation card. The editor is part of the mobile app build.

The native enrollment form groups identity, school and parent, contacts and fees. Month-specific tuition uses school-year options. Supported parent-and-photo messages update the pending enrollment and replace its confirmation card.

Hnia chat (2026-12-15, local only) preserves decisions in web history, rejects unavailable explicit conversation IDs and combines captions with voice transcripts. The sibling mobile client separates composer attachments from card requests. Run npm run benchmark:hnia:reliability for 87 synthetic scenarios. Local PostgreSQL, mobile HTTP and Chromium checks passed. Live model and device checks remain open.

2026-12-18 — Hnia student billing requires a consecutive YYYY-YYYY year for choices, revalidation and execution. The release leaves school settings and stored payments unchanged. The mobile client is a separate release. Use the production-build test in docs/HNIA_RELIABILITY.md for browser acceptance.

2026-12-25 — The Hnia release branch recognizes conversational turns before student lookup and school data verification. The companion mobile update refreshes revised cards and matches history by proposal ID. Verify the production alias and Expo group after publication.

2026-12-25 — The published web dashboard includes an admin-only Hnia launcher, a navigation link and a shared chat view at /list/assistant. The panel retains its draft when dismissed. History is scoped to this admin, school and month. Web decisions use the same server proposal and review flow as mobile. Dashboard sign-in, the panel, the class shortcut and a saved conversation were checked in the isolated demo.

2026-12-25 — The follow-up web release adds reviewed voice drafts, suggested replies, actionable rosters and editable finance, class and enrollment proposals. Explicit confirmation stays server-side. Verified both production domains and the Horizon demo with a synthetic French voice note, suggestions, payment, expense and enrollment edits and cancellations. The short French voice follow-up needs a repeat check after promotion. The parent-access summary reported SCHEMA_REQUIRED before the subsequent inbox repair. No schema, school-year or native binary changes.

2026-12-25 — The Hnia web page and panel now share a conversation view with history on demand. Class lists, cash, balances and attendance use structured reports. A monthly balance offers a reviewed payment for that exact period. A named payment without an amount still asks for the amount. Actions use the signed-in administrator’s latest verified read. Earlier text-only replies have presentation cleanup without retroactive controls. Check release status in the change log.

2026-12-25 — The previous web release was verified on both domains. A later screenshot exposed an accentless French roster request that bypassed the database. The fix routes it directly to the student directory. Unverified older class lists recognized by the history view offer a fresh check. Hnia web distinguishes tuition questions from payment proposals. An unspecified month means the current school-local month and appears on the card. Ambiguous names require a selection. No records are changed by the lookup.

2026-12-25 — Web Hnia uses the last verified school read for class and month follow-ups. Explicit school-wide shortcuts reset class filters. Tuition questions retain the requested month through student selection and the review button uses that month's outstanding line. School totals and class shortcuts appear in the web chat. Check the change log for release verification.

2026-12-25 — Hnia web displays class schedules by day, identifies draft weeks and warns about incomplete roll calls. A weekday in an attendance question means the most recent occurrence in Tunis, including today. A timetable weekday selects a recurring day. Typed class refinements preserve the student search and tuition period. History saves compare the original server timestamp to prevent stale overwrites. The two-tab tests cover stale decisions and unsent corrections. This does not provide real-time tab synchronization.

2026-12-25 — Hnia enrollment on web uses first name, last name and sex as required fields. Birth date, student identifier, class, student phone, address and tuition are optional. The shared confirmation service checks Tunis calendar dates, tuition and school-scoped conflicts before accepting edits or claiming an action. Only an explicit confirmation may enroll. Known identifier or phone conflicts that roll back the transaction stay editable. Other execution failures retain their existing safeguards. The original failed web proposal remains terminal. The latest owned enrollment that failed with a future birthday can start a separate draft for correction.

2026-12-25 — Hnia web enrollment uses the Students dialog, including the dashboard shortcut. It supports an optional parent selected within the school, a profile photo, the special tuition rate and ten individual monthly fees. Unchecked months inherit the normal billing policy. A checked 0 DT month stays free. The editor submits for review and requires a separate confirmation to enroll. Photos use the existing uploads bucket at review time and can remain there after cancellation. The web uploader accepts JPEG, PNG or WebP up to 4 MB and strips metadata. The normal student form shares the same monthly selector and calendar. No academic year settings were changed.

2026-12-25 — Hnia web supports direct PDF printing and download for confirmed student payments, linked income rows and the full daily cash register. Older daily cards can refresh the original date in place. Printing reads the posted record without confirming a payment again. Browsers without a PDF viewer can download the document.

2026-12-25 — Hnia engineering update. Exact follow-ups resolve verified school context. Focused prompts reduce declarations for single-domain turns. Named tuition and transport splits can be corrected on a replacement card before confirmation. The existing model chain remains active. No paid trials, schema changes, mobile binary, or school configuration updates. See [workflow controls and evaluation](hnia-workflows.md).

2026-12-25 — [Hnia benchmark](hnia-benchmark.md) selected Terra (301/305) over Luna (267/305). The deployed planner is enabled for the Horizon demo only. Both domains serve the same verified release. The first timetable query used rules and two follow-ups used Terra. The verified class carried across all three turns. Other schools retain the existing model routing.

2026-12-25 — Web attendance handles short Derja requests, defaults to the current Tunis day and preserves it on a class reply. A new named tuition question starts a separate lookup from the attendance filter. Status questions use fresh billing data, including pronouns after a verified read or a cancelled student payment card. Missing context prompts for a full name. See the change log for verification.

2026-12-25 — Both web domains serve the verified attendance and tuition fix. The authenticated Horizon replay matched the school and class attendance counts, the subject in another class and the current tuition status on a fresh pronoun follow-up. All four turns used deterministic reads.

2026-12-26 — Enrollment now accepts pasted list replies, compound surnames, sex before class, monthly tuition and specific-month overrides. The web thread shows the latest enrollment card when the server supersedes an earlier draft. Only the currently reviewed card can create a student.

2026-12-26 — The Hnia enrollment fix is live on both web domains. Horizon accepted a pasted name, sex before class, a monthly fee and a free month in one reviewable form. Cancellation closed it without changing student or payment counts. An intermittent React 418 on /admin did not reproduce on three direct Hnia reloads.

2026-12-26 — The [local Hnia and SnapSchool verification report](verification-hnia-2026-12-26.md) separates the work on `hnia/school-workflows-20261226` from the previous live enrollment release. Hnia now refines verified school reads, isolates payroll, and collects, reviews and confirms parent creation, parent address changes, enrollment and expense drafts. School-day finance queries, directories, profile data, registration previews, resource handling and announcement scope changed locally. The synthetic database and offline browser checks passed independently. A signed-in browser connected to the updated server remains unverified. No deployment or remote database change was made during the initial review.

2026-12-26 — The follow-up release candidate keeps explicit student birth dates and sex across corrections and requires review. The parent form no longer assigns a gendered avatar by default. Weekly class totals use local start and end times. The synthetic dashboard query and rendered chart agree on both sides of the Tunis year boundary. Tests used isolated services. See the [release entry](change-log.md) for verification scope and check Vercel for promotion status.

2026-12-26 — Branch `hnia/conversation-regressions-20261226` uses the last verified class payment read for French and Tunisian Latin filters. A fully scoped request can recover independently after a failed lookup. Parent drafts need a first name, surname and phone. Child linkage is separate. Enrollment previews keep supplied birth dates and sex. Web replies preserve fenced code and wrap at narrow widths. The checks use synthetic records and a mocked or disabled provider.

2026-12-26 — Web CI runs `npm run test:unit` and `npm run build` with isolated, step-specific settings. Vercel does its own build. Database integrations and Chromium tests remain separate. See the [change log](change-log.md) for validation.
