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

## 2026-12-01 — Prepare a private-school showcase account

- Request/reason: prepare a working fictional school for a private-school presentation. The first demo's temporary credential file was unavailable.
- Changes and affected paths: added a private-school showcase option to `scripts/createIsolatedDemoAccount.ts`, including Arabic student names, 45 published lessons and two sample tuition records. New demo accounts use a randomized non-routable phone prefix to avoid reusing the first demo's numbers.
- Verification: TypeScript, plan-only and diff checks passed. Live admin sign-in, eight authenticated web pages, billing read, parent sign-in with two linked children, both daily timetables, mobile student/attendance/results reads and database fixture counts were checked. Web pages were checked over authenticated HTTP.
- Operations: provisioned a new fictional tenant in the existing database. Outside-tenant counts checked unchanged. Credential file mode verified as 0600. No shared database migration or deployment was performed.
- Remaining work: mobile tuition and family-data reads returned HTTP 500. The database reproduced Prisma P2022 for missing Payment.overtimeFixedAmount; review the existing migration separately. No device UI or payment collection tested.

## 2026-12-01 — Keep income controls visible on narrow windows

- Request/reason: narrowing the dashboard clipped the Add Income button because the header forced its controls onto one row.
- Changes: `list/incomes/IncomesListClient.tsx` lets the title, search, month selector and actions wrap to fit the available panel width. Summary cards reflow with the panel and wide tables keep their own horizontal scroll.
- Verification: TypeScript and targeted ESLint passed. An offline Chromium fixture rendered the page component and checked all four toolbar controls and page/table overflow at six widths from 320 to 1,440 pixels in EN, FR and AR.
- Operations: local working-tree change. Live deployment and live interactions were not checked.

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

## 2026-12-08 — Prepare a fresh private-school demo

- Created a fresh fictional Horizon tenant with the guarded create-only provisioning script. The transaction checked 12 students, eight parents, three classes, 45 timetable sessions, two fictional tuition records, and unchanged outside-tenant counts.
- Verified live administrator authentication and HTTP responses for the dashboard, students, parents, classes, timetable, grades, cash register, and partial payments. Parent mobile authentication returned two linked children. Parent data and payments returned HTTP 500, and a read-only schema query confirmed the missing `Payment.overtimeFixedAmount` column.
- Credentials were saved outside Git with private permissions. No payment was collected and no shared schema was changed. Keep the presentation on the verified web pages until the mobile billing blocker is repaired and retested.

## 2026-12-08 — Populate Horizon finance and staff

- Added fictional September–December ledger entries and three staff profiles to the existing isolated demo school. The transaction verified the demo tenant and its student IDs before writing and confirmed eight income entries, eight expenses and three staff records. No payment was collected.

## 2026-12-08 — Expand the Horizon showcase rosters

- Expanded the existing isolated fictional tenant. The transaction verified 72 students (eight unassigned), 48 parent records, 12 teachers, 193 grades, 294 attendance records, and 31 paid and 16 partial December tuition examples. New parents are pending and the original demo credentials still apply. No live payments were collected. Counts were verified in the database.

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

## 2026-12-09 — Hnia engine audit and typed student selection

- Added an authenticated student-selection event backed by the original school-scoped result and a repeatable payment proposal ID. The mobile adapter sends student IDs directly.
- Added bounded student fuzzy fallback, privacy-safe selection latency events and a 320-case synthetic entity benchmark. See the engine audit for measured results and provider failures.
- Local changes only. No schema migration, deploy or Telegram activation.

## 2026-12-09 — Persist Hnia payment continuations

[Detailed implementation and verification report](hnia-phase-2.md)

- Mobile chat and student card selection now use the same validated continuation state, stored in the existing tool-call table. State tracks intent, school-scoped entity IDs, period, amount, method, allocations, required fields, verified reads, expiry and version. Proposal rows own the status of decisions and edits. Prose is no longer used to reconstruct payment continuations.
- Student selections and payment follow-ups create review cards. Corrections revoke the previous card in the same transaction. Paused drafts revalidate current balances before presenting a new card. Parent and class lookups use shared candidate ranking, and the existing family payment transaction now locks and reads its student balances in the same transaction.
- Verified TypeScript and the synthetic PostgreSQL flow from a homonym roster through selection, corrections, interruption, resumption, cancellation, expiration, concurrent confirmation and revenue. The web regression suite reported 77 passed and 5 baseline failures. Mobile Jest reported 102 passing tests and one suite blocked at startup by the missing native AsyncStorage mock. Eight ranking cases measured 90.9% precision, 100% recall and 100% top-one accuracy. The separate 320-case benchmark measured candidate recall.
- The database audit, business cases, audio/vision fallback and cron checks passed on the synthetic database. Legacy partial-payment, attendance and security/audit scripts depend on fixed seed tenants and records and did not pass on this fixture. Empty-database migration replay failed at the historical timetable migration because its input schema lacks `TimetableSlot.schoolId`. Integration ran on a disposable database initialized from the current Prisma datamodel.
- Local changes only. Telegram remains disabled and no production model, deployment or schema changed. The web chat adapter and non-payment actions still need continuation integration. Live provider scoring, device validation, and large-school transliteration coverage remain open. Family proposals support cash; receipts and other methods need the family workflow migration onto the dedicated billing service.

## 2026-12-09 — Share the Hnia runtime across web and mobile

Web and mobile now share verified conversation context, tool policies, confirmation cards and bounded provider calls. The native Jest mock and five baseline web failures were fixed. On disposable PostgreSQL, migration replay passed and 85 web tests passed. All 105 mobile Jest tests passed. The 320-case offline benchmark passed its context-binding and policy assertions. Live holdout scoring is incomplete, and the historical migration chain still differs from the full datamodel. No production changes or deployments. [Phase 3 report](hnia-phase-3.md)

## 2026-12-09 — Verify Hnia intelligence and rehearse reconciliation

Validated the multilingual scorer with controlled outputs and measured Gemini on the frozen holdout. Restored 18 missing tables and verified clean replay and two populated upgrades locally. Fixed web assistant tenant scoping, added remaining read-result contracts, and passed Chromium, mobile HTTP, 89 Web tests, 105 mobile Jest tests and TypeScript. Native execution, complete provider comparison and a production-like migration rehearsal remain open. No production changes. [Phase 4 readiness report](hnia-phase-4.md)

## 2026-12-09 — Benchmark Hnia intent extraction and deterministic argument resolution

Moved unambiguous money and read qualifiers into deterministic parsing, extended exact tenant-scoped family payment resolution, and compared native calling with structured intent on 20 new frozen scenarios. Flash Lite scored 10 of 11 valid native plans and 14 of 14 valid intent plans in the serial run, with seven paired responses. Web (91), mobile Jest (105), mixed-script mobile HTTP payment and Chromium checks passed, with a browser retry. The populated local migration rehearsal preserved counts and totals. Native Android, a production-like snapshot and both 95% release gates remain open. [Phase 5 report](hnia-phase-5.md)

## 2026-12-09 — Add the structured intent experiment

Added a default-off contextual read path with native fallback before execution and ran a 224-case paired comparison. See [Phase 6 verification](hnia-phase-6.md).

## 2026-12-10 — Preserve enrollment replies and resolve payment-status names

Hnia retains an enrollment draft while collecting class, surname and the required sex field. It verifies the class within the current school and opens the existing confirmation card when the details are complete. An early affirmative reply repeats the missing field. Cancellation discards the draft or proposal. Derja payment-status questions ignore an initial acknowledgment and use the directory read. Supported Derja enrollment-status questions also use a directory read. TypeScript and 96 web tests passed, including PostgreSQL verification that canceling a prepared enrollment creates no student. Local verification only. No deployment or production data changes.

## 2026-12-10 — Route Arabizi enrollment to the confirmation card

Verb-first Arabizi enrollment now captures the supplied class and name in a saved draft. Explicit typed confirmation, including a common typo and an accompanying image, reopens the current card without processing the image or creating a student. Unsupported model prose that claims to prepare enrollment uses the existing recovery path. TypeScript and 97 web tests passed. Disposable PostgreSQL verified that typed review reopens the same proposal and cancellation leaves no student. The live interruption's cause and Samsung behavior remain unverified. No deployment or production data changes.

## 2026-12-10 — Open an editable enrollment form from Hnia mobile

Supported enrollment requests now return a persisted card with any recognized name and class prefilled. The mobile editor captures identity, optional school and parent details, contact fields, tuition and a profile photo. Class and parent options use the authenticated school scope. Submitting edits uses the existing review decision and cannot create a student. The local PostgreSQL regression verified missing-field rejection, foreign-school rejection, stale card handling and exactly one student after explicit confirmation. Web TypeScript and 97 Web tests passed. No deployment or production data changes.

## 2026-12-10 — Structure the enrollment form for phones

The mobile form follows the web sections for identity, class and parent, contacts and tuition. The enrollment options endpoint supplies school-year periods for per-month overrides, including 0 DT. A supported parent-and-photo chat reply updates the active enrollment and replaces the prior review card. Parent matching requires a unique full name in the same school. The photo upload does not invoke the vision model. Web and mobile TypeScript checks passed, with 97 web and 106 mobile tests. PostgreSQL verified proposal replacement and persistence of a 0 DT override after confirmation. Photo storage was mocked. No push, deployment or Samsung verification for this change.

## 2026-12-15 — Parent creation with no address

- Family enrollment stores an empty address when omitted and invalidates the school’s parent and student caches after saving. The parent form now waits for the server and preserves entries on failure.
- Changed `src/lib/crudActions.ts` and `src/components/CrudFormModal.tsx`. TypeScript and diff checks passed. No schema change is required. Verify parent creation and linking on the deployed build.

## 2026-12-15 — Partial class roster assignments

- Exact matches can be assigned when some roster rows have anomalies. The expected count still checks the source roster. Confirmation rechecks the previewed student IDs, capacity, school, grade and existing class assignment. The UI shows how many rows will be skipped.
- Changed `src/components/ClassRosterImport.tsx` and `src/app/(dashboard)/list/classes/rosterActions.ts`. TypeScript, import checks and diff checks passed. No migration is required.

## 2026-12-15 — Leaders sections 1 and 2 reconciliation

- Updated 97 existing student class assignments using the confirmed source section mapping of 1 to A, 2 to B and 3 to C. A serializable production transaction verified the Leaders tenant, unique educational IDs, grades, prior classes, capacities, assignments and final class counts.
- The operation changed only student class assignments. La Vie Scolaire was used read-only. Other roster differences remain for review.

## 2026-12-15 — Leaders 2A and 2C exact roster reconciliation

- Moved one existing student from 2C to 2A in a serializable production transaction. Both resulting rosters matched their source educational ID lists exactly, with 17 students in 2A and 13 in 2C. No source system edits.

## 2026-12-15 — Leaders student exception follow-up

- Verified 14 educational IDs against the source student-file register and the Leaders tenant. Five existing records already matched, two existing students were assigned, and six missing records were created and verified. One new record remains unassigned pending section mapping, and one source record has a masked surname.
- The transaction used the application’s national-ID and class-roster lock keys. No source system edits, guardian changes or billing actions were performed.

## 2026-12-15 — Leaders 6E follow-up

- Applied and verified the approved 6E assignment for the existing Grade 6 student. Only the student’s class changed. The source record with a masked surname is the remaining student exception.

## 2026-12-15 — Final Leaders student exception

- Created and verified the remaining reviewed student in 4C with the source surname placeholder explicitly approved by the user. This completes the 14 known student exceptions. The source system was read-only.

## 2026-12-15 — Teacher data with missing personal and salary fields

- Made teacher birth date, sex, and salary optional in Prisma and the teacher creation paths. The import asks for source values and stores null for missing fields. Teacher payment actions require configured compensation.
- Updated teacher and payroll views to accommodate incomplete profiles. Added a targeted Teacher migration with no data rewrite. TypeScript and 30 payroll checks passed.

## 2026-12-15 — Leaders teacher register import

- Applied the approved Teacher column change directly to production and verified that the fields accept null. Verified that commit `101f618b` was live before importing.
- A Leaders-scoped transaction inserted and verified 32 teacher profiles by normalized source name. Salary, date of birth, sex, and contact fields were left blank. Imported accounts are inactive. No source records or timetables were changed.

## 2026-12-15 — Leaders teacher phones

- Matched all 32 imported teacher profiles to the source register, checked phone conflicts, and saved and verified the numbers in a Leaders-scoped transaction. No existing phone values were replaced and no sign-in access was activated.

## 2026-12-15 — Leaders teacher subjects

- Applied and verified 44 subject links for all 32 teachers. Added two missing curriculum subjects for Mathematics and Scientific Awakening. Reused the existing Social Studies subject for the combined source label. No timetable or source edits.

## 2026-12-15 — Leaders timetable draft preparation

- The timetable editor and server validation now support 30-minute lessons. The source contains 22 such sessions.
- TypeScript and all 23 timetable editor tests passed. The read-only production preflight resolved 338 source sessions across 20 numbered classes, including 31 teachers and all subjects. It found no teacher, room, or class time conflicts. The preschool source schedule was empty.

## 2026-12-15 — Hnia chat reliability

- SnapAssistant, AssistantClient and AssistantSidebar restore full-page chat, searchable history on narrow screens, saved titles and action outcomes, and block overlapping sends and decisions. Extended scripts/testHniaBrowserAndMobileHttp.ts for reopening a completed review.
- src/lib/agent/mobileAgent.ts rejects unavailable explicit chats and uses the combined transcript and caption for history and intent. purchaseDraft.ts now reads grouped dinar amounts and recognizes spaced minus signs. The sibling mobile HniaChatScreen preserves staged drafts during card requests and updates existing streaming replies.
- The first reliability run hit an unreachable configured database because the mock missed transactions. scripts/hniaOfflineDatabase.ts now replaces Prisma before agent imports. Updated benchmarkHniaReliability.ts read fixtures and added regression cases.
- Passed TypeScript, 87/87 offline scenarios, semantic intent, photo purchase, payment draft, mocked Chromium send/confirm/reopen and 32 mobile tests. Follow-up on the isolated Hnia branch passed all 28 web test entries, 30 mobile Hnia tests, both type checks and PostgreSQL-backed mobile HTTP and Chromium checks. Verified conversation context, tool validation, stale review rejection, single payment execution and reopened history. Only a disposable local database was used for integration. No deployment. Live model and device checks remain open.

## 2026-12-18 — Hnia web and backend release candidate

Reapplied Hnia reliability changes on the production base to retain existing timetable, teacher and class work. Guarded studentPaymentChoices in src/lib/agent/paymentActions.ts against invalid years. Added payment choice and PostgreSQL continuation regressions, including invalidation after review. No school configuration change, production data write, migration or mobile release.

Passed typecheck, 28 Hnia test entries, 87 offline scenarios and the optimized build. The first standalone check lacked a database URL and was rerun with the disposable local database. Next development mode showed an intermittent chunk syntax error in Chromium. Four production-mode browser and mobile API runs passed using local PostgreSQL and synthetic authentication. Confirm the release alias after promotion and verify live AI-provider behavior separately.

## 2026-12-24 — Mobile voice release

The backend forwards MPEG, WebM and FLAC audio formats to transcription. The mocked reliability benchmark checks MPEG input. The installed A56 app showed the spoken greeting and Hnia's reply before release. Both platform bundles exported and 113 mobile tests and 87 backend scenarios passed.

## 2026-12-25 — Hnia conversation and mobile card release

Updated mobileAgent, schoolRead, dataAccuracy and hniaPrompt to handle conversational questions consistently, recognize more follow-ups and localize failed verification. The mobile client retains voice notes for retry and refreshes revised cards in batches. History uses server proposal IDs. The first export included web and required an unavailable web dependency. Explicit Android and iOS exports succeeded.

Backend accuracy and confirmation checks, 87 offline scenarios, 115 mobile tests and both TypeScript checks passed. No database changes. This commit precedes production promotion. Check the Vercel aliases and Expo production group after publishing. Live provider and device behavior remain unverified for this release.

## 2026-12-25 — Hnia dashboard chat and full workspace

- Added an administrator launcher in Navbar and an entry below Home in Menu. The panel and full page share the composer, history, student selection and review cards, including grouped proposals. Simplified the assistant page queries and reused the agent's image upload. Validated amount and student payment edits before sending to the existing confirmation service.
- The first browser run exposed a French chart hydration mismatch. Deferred initial locale switching in LanguageContext. TypeScript, focused ESLint, confirmation checks and Chromium with local synthetic authentication and PostgreSQL passed. The standalone confirmation suite required the local database URL. Verified dashboard draft recovery, a class list shortcut, mobile API payment, edited expense review, single execution and history after reload. Inspected desktop and narrow browser layouts.
- Local web changes only. Production and the native app were outside this UI pass. Live model responses and physical devices were not tested. Review the interface before release.

## 2026-12-25 — Web voice, suggestions and review

- Pushed and promoted the first dashboard release. Both public domains served it. Checked the demo admin panel, draft, class list and history. The French dashboard rendered inconsistent thousands separators. ActionCenter now uses the app locale. The separate parent inbox returned SCHEMA_REQUIRED. No migration was attempted.
- Added browser voice drafts with a one-minute limit, cancellation and editable transcription. Updated SnapAssistant, HniaActionCard, hniaActions and the assistant workspace to handle interactive follow-ups, selection, correction and review. Kept numeric voice replies, aligned the default class capacity with execution and added quoted class lookups for nonstandard names.
- Tested an isolated database and Chromium with fake media. The first roster test exposed an unrecognized class code. A dev server rerun produced a script syntax error during dashboard hydration. A concurrent type check raced Next's generated route files. Rechecked TypeScript separately and used a production-mode run for acceptance. Subsequent checks covered a cancelled payment, revised expense, single execution, history and a draft enrollment. TypeScript, focused lint, model runtime, data, confirmation, continuation and 87 offline benchmark cases passed. No changes to school settings, native builds or production financial records. Next verify the staged release and demo voice input before reporting live status.

## 2026-12-25 — French dictation and demo acceptance

- Promoted web voice and editable cards to both production domains. Checked the compact and full chat with a demo administrator. Confirmed no automatic voice send, one confirmation after correction and no active button on reopening the cancelled expense. Verified class-to-payment selection, payment method editing, a greeting and cash follow-up, and enrollment questions and edits. Cancelled each demo proposal. Actual execution was tested only on synthetic local records. No school configuration or schema changes.
- A synthetic class-list request with a greeting worked unchanged. The short French version was misheard as English. Tested the same audio against the two existing models. HniaVoiceInput and hniaActions now pass the UI language to mobileAgent. French web requests use school vocabulary and the instruction-following model first. schoolRead accepts the singular spoken variant.
- The first regression run caught a missing locale parameter. After correction, the real model routed the short synthetic recording to the class list. TypeScript, focused lint, voice fallback, confirmation, data and all 87 benchmark checks passed. Verify the short phrase in Horizon after deployment. No physical device tested.

## 2026-12-25 — Hnia web conversation and school reports

- Replaced the permanent second sidebar with searchable history. The web page and dashboard panel share a composer, readable results and contextual actions. webReports.ts selects display fields and webText.ts cleans up older text.
- Covered informal enrollment, class shorthand, mixed-script named payments, absence search with class follow-up and attendance editing. Balance clicks propose only the selected tuition month. Student selection, attendance and payment drafts require a scoped read. Edits require a separate confirmation.
- Verified TypeScript, focused lint, chat and voice tests, confirmation and data checks, 87 reliability cases, the production build and local Chromium and HTTP scenarios using synthetic data. The first attendance browser selector timed out. Querying the status combobox by accessible name fixed that test. Checked desktop and narrow layouts.
- No schema, production school configuration or native client changes. Verify the staged build and smoke-test Horizon with cancelled proposals before reporting live status. Older chats retain their original stored replies.

## 2026-12-25 — Verify class lists and monthly tuition

- Compared the demo class directory to the roster in an affected chat. The generated names did not match. Updated schoolRead.ts, dataAccuracy.ts and mobileAgent.ts to route natural roster requests and require verified reads. Older unverified lists identified by webText.ts offer a fresh check.
- Added scoped monthly tuition checks by question and row button in webBilling.ts, webReports.ts, HniaReport.tsx and the authenticated web actions. No matching name, multiple matches and missing charges have distinct outcomes.
- TypeScript, focused lint, eight web and voice tests, data accuracy and confirmation checks, 87 benchmark cases and the production build passed. Initial regression fixtures had literal backslash sequences in place of line breaks. Corrected them and reran. Chromium and HTTP tests ran against local synthetic records. No migration, school configuration change or native release. Verify both deployed domains and repeat the demo questions against the student directory.

## 2026-12-25 — Restore the parent child-link inbox

- Horizon's menu summary failed with SCHEMA_REQUIRED. Production had the parent columns and rate-limit table but lacked the request and delivery tables despite the original approval migration record.
- Reproduced the failure in local PostgreSQL. Ran the existing 20261120110000_repair_parent_child_link_requests migration twice there, preserving a pending request. Applied just that repair in production via Supabase, verified columns, indexes, foreign keys, RLS and restricted grants, then recorded and verified the repair in Prisma. Parent, student and existing link totals stayed unchanged. No live decisions or messages.
- In parentAccessInbox.ts and the admin parent-access route, the badge and counts follow the same school scope as the list. Refresh is read-only. ParentAccessInbox.tsx clears stale rows on filter changes, accepts empty totals on full refresh, and uses Tunis time consistently. Added missing-schema, isolation and recovery coverage to parent-access.test.ts.
- TypeScript, targeted lint, parent-access mocks, local SQL and production build passed. Local synthetic tests covered submission, deduplication, approval, refusal, revocation, outbox, cross-school filtering and preserving sibling links. Local Chromium initially used the loopback IP, which Next normalized to localhost. Retesting on localhost passed with origin protection unchanged.
- Horizon after the schema repair had zero pending requests, three classes, and successful summary, history, search, class and narrow-screen checks. An empty decision list returned the expected validation error. No live family decisions or push delivery tested. Verify both domains and repeat the Horizon reads after promoting the web release.

## 2026-12-25 — Hnia class and month follow-ups

- Horizon exposed a class follow-up returning the school-wide unpaid list, plus a lost month after an individual tuition lookup. Checked independent school aggregates. The dashboard launcher preserved a draft on close and reopen.
- Added webReadQueries.ts, scoped prior evidence and tuition periods in webBilling.ts, and class, count, attendance, payment and schedule routing in mobileAgent.ts. Personal context is cleared on unrelated web reads. Monthly tuition reviews in webAttendance.ts bind the verified student, billing period and outstanding amount. HniaReport.tsx and webReports.ts add class shortcuts, school totals, explicit scope and draft schedule labels. An unknown class offers a lookup.
- Updated hnia-web-chat.test.ts and testHniaBrowserAndMobileHttp.ts. Corrected a TypeScript narrowing error and reran the checks. Passed TypeScript, focused lint, 11 web and voice tests, 30 accuracy datasets, confirmation checks and 87 offline reliability cases. The dev server launcher timed out. The production build passed, including the Chromium and mobile HTTP tests on disposable PostgreSQL. Synthetic tests exercised enrollment, payment, attendance and expense controls, ambiguous names, month-specific draft cancellation and class recovery.
- No schema changes or mobile binary. Horizon checks create demo chat history only. Verify the staged build, then repeat the follow-ups on the deployed web app.

## 2026-12-25 — Calendar conversations and stale Hnia tabs

- Reproduced a weekday being treated as a pupil and a lost class after a relative date. Added Tunis calendar reads, class pickers, date validation and follow-up handling in schoolCalendar.ts, webReadQueries.ts, mobileAgent.ts, webAttendance.ts and webBilling.ts. The class timetable tool selects one school-scoped version across the week before filtering the day. Sunday cannot fall through to Monday.
- Added HniaTimetable.tsx and updated webReports.ts, HniaReport.tsx and SnapAssistant.tsx for expandable weekdays, group labels, draft visibility, roll-call warnings, tuition status and long-thread navigation. Shortened the composer hint after viewing a narrow screenshot.
- Reproduced a rejected stale decision overwriting corrected chat history. AssistantClient.tsx and the chat now carry server timestamps. aiActions.ts checks them atomically on save. hniaActions.ts checks for outdated sends before interpreting a follow-up. A conflict reloads the owned history without submitting a stale typed correction.
- Extended hnia-web-chat.test.ts and testHniaBrowserAndMobileHttp.ts. Fixed the initial two-page test setup and a TypeScript syntax error. Passed production build, typecheck, focused lint, 15 web and voice tests, legacy isolation, 30 accuracy datasets, confirmation safeguards and 87 offline reliability cases. Disposable PostgreSQL, Chromium at six widths and mobile HTTP covered duplicate names, stale tabs, interrupted payments, overlapping groups, empty days and incomplete attendance. Production-build browser runs passed twice. No physical device, schema change or live school transaction. Horizon aggregate checks were read-only. Verify the staged routes and repeat the demo flow after promotion.

## 2026-12-25 — Correct Hnia student enrollment

- Fixed a name-free Tunisian opener, localized the enrollment questions and review, added student phone and address fields, and kept invalid drafts editable. Validate dates in Tunis and check tuition and duplicate identifiers before claiming an action. Reopen only known rolled-back student field conflicts.
- A historical failure with a verifiable future birth date can produce one new pending proposal for the same administrator and active conversation. Recheck the failed record, ownership and continuation on the server. No automatic submission or mutation retry.
- Verified the production build, typecheck, focused lint, 20 web, enrollment and voice tests, 30 accuracy datasets, confirmation safeguards and 87 offline scenarios. Chromium and mobile HTTP used disposable localhost records. Web checks covered date correction, history recovery, duplicate identifiers, a phone conflict after review and a single confirmed enrollment. No migration, model switch, physical phone test or live enrollment. Verify staged routes and check a cancellable Horizon demo draft after promotion.

## 2026-12-25 — Share full student enrollment with Hnia

- Reused the regular student profile dialog and sections, extracted monthly tuition controls, and added school-scoped parent selection and photo upload. The server checks each override and revalidates the guardian before confirmation. Sharp is now a direct dependency for profile photo decoding and resizing.
- Browser checks caught the form behind the dashboard panel. Render the portal inside the native dialog and cover opening and returning there. Test the full chat flow with a simulated storage endpoint, two schools, a guardian, free months, decimal rates, clearing rates, history recovery, conflicts and exactly one confirmed synthetic enrollment.
- Local production build, typecheck, focused lint, confirmation and continuation tests, 21 focused tests, 30 accuracy datasets, 87 reliability scenarios, mobile HTTP and Chromium passed. Checked the shared grid in the regular student modal as well. No migration, physical device, live photo upload or live enrollment. Verify signed-out routes before promotion and cancel the Horizon draft after review.

### 2026-12-25 — Print directly from Hnia payments and daily cash

- Added printable previews and downloads for confirmed student payments, receipted daily income and the full register. Removed the stale payment review prompt after execution. HniaPrint uses the existing admin PDF routes. HniaReport refreshes legacy cash cards by their verified French date without replacing stored history.
- The web tool context, daily finance read and web report now preserve school-checked receipt references. Excluded non-cash deferred revenue adjustments to match the register. Manual income and expenses receive no student receipt controls.
- Local production build, typecheck, focused lint, 22 focused tests, 30 accuracy datasets, 87 reliability scenarios, confirmation checks, mobile HTTP and Chromium passed. scripts/testHniaBrowserAndMobileHttp.ts checks an edited cheque, PDF bytes, print dispatch, history refresh, a foreign receipt denial, retry, download fallback and unchanged payment counts. One early dashboard hydration error did not recur in the two complete French browser passes.
- Read-only Horizon checks matched three confirmed payments to their original receipts. No migration or physical print. Verify both historical cards after rollout.

## 2026-12-25 — Hnia workflow, spending and evaluation

- Shared web and mobile API routing reduces model context, resolves precise follow-ups, validates tool selection and limits attempts. Added optional school-scoped planner and voice trials, usage reporting and a synthetic paired comparison command. See [guide](hnia-workflows.md).
- Added exact split review, correction and supersession checks on an isolated local database. An initial sandbox connection failed. The local retry passed. Corrected routing for mixed expense and teaching requests, timetable lookup, and availability of scoped arrears and yesterday's register. Tests now check the requested class and date. Fixed type and lint findings.
- The production build, changed source lint, type check, 56 Node tests, 30 accuracy datasets, confirmation safeguards, 87 reliability checks and 500 offline planner contracts passed. Chromium and mobile HTTP passed on synthetic records, with existing console noise including simulated receipt failures. No device or paid provider trial. The 305 distinct inputs await a live comparison.
- Release candidate verified locally. No migration, model activation, production school changes or client binary. After deployment verify both domains and authenticated demo requests. Keep trials off until performance, cost and safety checks justify them.

## 2026-12-25 — Evaluate Hnia follow-ups and select Terra locally

- Compared Luna and Terra on 305 distinct synthetic inputs with the original and revised instructions. The original two probes failed before credit activation. The revised run produced 301 mutually valid comparisons, zero false reads for Terra and one for Luna. On 24 fresh questions Terra scored 24 and Luna 20. See [results and limits](hnia-benchmark.md).
- Added the resumable paired runner and split read and deferral reporting. Updated plannerProvider.ts with clearer GPT instructions, strict field agreement and a Hnia-only key option. Hardened contextualReadCandidate and preserved missing read tools. Fixed loss of the verified class after a timetable lookup in timetableTools.ts. Regression coverage includes the school allowlist and the next conversation turn.
- Corrected a test environment type error. TypeScript, changed-file lint, 40 focused tests, the local continuation integration test, 87 offline reliability checks and 500 offline contracts passed. All four read-only synthetic backend scenarios passed with Terra after the timetable fix. No device or production school records were used in these model tests.
- Isolated production build succeeded with the Supabase Edge runtime and image lint warnings. The disposable database has been stopped.
- Local release preparation only. Automatic approval review rejected uploading the private OpenAI key to production without specific permission. Verified no new Hnia settings in Vercel. No push, deployment, schema or school changes. Obtain explicit approval for production secret storage and Horizon activation, then verify the demo before considering a wider release.

## 2026-12-25 — Horizon planner rollout verified

- The owner explicitly approved protected production key storage, push, deployment and activation for Horizon after the initial block. The release branch was pushed and verified. Vercel stored the dedicated server secret only in production. The planner model, feature flag and single-school allowlist were checked separately.
- The staged release passed five signed-out route checks before promotion. Both production aliases resolved to the same ready build. Authenticated Horizon testing confirmed the weekly class timetable and two specific weekdays against the demo database. The direct request used no model. Both follow-ups used Terra once and returned the same class. No browser errors or payment-count changes occurred. The five-minute production error scan was clear.
- No other school was opted in. No schema, academic year, confirmation policy, voice model or mobile binary changes. No physical phone test. Keep the demo scope while reviewing additional read types. To stop the planner, set HNIA_EXPERIMENT_STRUCTURED_INTENT to 0 and redeploy, or restore the prior verified deployment.

## 2026-12-25 — Hnia attendance and tuition question routing

- Reproduced a missed attendance request and a question misclassified as a payment statement. Updated src/lib/agent/{webReadQueries,webBilling,paymentDraft,mobileAgent}.ts. Short attendance requests use the dated web report, including its missing roll call count. A later named tuition lookup does not inherit the attendance class.
- Missing punctuation, spoken apostrophes and abbreviated yes/no tags now route to reads. A cancelled student proposal can supply the verified subject of a fresh check while it remains in scope. No payment is inferred from it. Unbound pronouns prompt for the name. Actual collection statements still require a reviewed proposal.
- Added regression coverage in src/__tests__/hnia-web-chat.test.ts and hnia-continuation-integration.test.ts. TypeScript, focused ESLint, 64 offline tests, one disposable PostgreSQL integration test and 87/87 reliability cases passed. The integration replay includes a student from a different class, ambiguous names, a cancelled proposal and mobile billing reads.
- No changes to the schema, school year, approval controls, credentials, model settings or mobile binary. No physical phone test. At this commit only local checks are complete. Verify a staged build and replay the four read-only turns in Horizon after release.

## 2026-12-25 — Hnia status release verified

- Pushed the web and API changes on the release branch. The staged Vercel production build passed the five signed-out checks before promotion. Verified the promoted build on both domains.
- Replayed the reported four turns through the authenticated Horizon web UI. The report indicated missing roll calls, retained the date when narrowed by class, checked the named student in a different class and repeated the lookup with a pronoun. Compared the results to tenant-scoped database aggregates. No new payment proposals, payments or attendance records. The four web requests used rules and no model calls. No browser errors or deployment error logs were observed during the check.
- Only the demo chat and normal request records were generated by live testing. Cancellation and mobile API behavior were verified with synthetic data. The phone, school configuration and model trial allowlist were unchanged. Historical chats retain their earlier replies. Continue to review other informal expressions with synthetic tests.

## 2026-12-26 — Keep Hnia enrollment open across pasted answers

- A pasted dash stopped name parsing, retiring the pending proposal and returning to generic chat. Updated src/lib/agent/{enrollmentDraft,mobileAgent}.ts to normalize list prefixes during enrollment, preserve compound surnames and handle sex, class and explicit tuition edits while pending. Invalid classes and rates preserve the current draft. SnapAssistant.tsx keeps one current form on replacement. Explicit cancellations remain visible.
- src/__tests__/hnia-enrollment-draft.test.ts and hnia-continuation-integration.test.ts cover names, out-of-order replies, class narrowing, free months, decimal edits, stale approval and cancellation. TypeScript, focused ESLint, 66 offline Hnia tests, the disposable PostgreSQL replay on web and mobile API and 87/87 reliability cases passed.
- No database migration, configuration change, model change or mobile release. Local verification only at this commit. Check the staged production build and replay enrollment on the Horizon demo, ending with cancellation.

## 2026-12-26 — Hnia enrollment rollout and Horizon verification

- The staged Vercel build passed five protected-route and public-route checks. Both production domains resolved to the promoted web and backend build.
- Replayed the seven-turn enrollment script twice on Horizon in Chromium. Each revision showed one current card. Verified compound name parsing, sex before class, monthly tuition, a zero override and typed cancellation. The second run passed every browser assertion, including one cancelled card and no confirm controls. Both replays used rules only, with no model attempts. No student or payment counts changed. The test proposals are rejected and no enrollment is pending. No production confirmation, migration, school setting or mobile binary change.
- The first run reported a browser error on the dashboard before opening Hnia. Isolated a separate intermittent React 418 on /admin reloads with the finance and pending-finance sections remounting. No error in three direct /list/assistant reloads or Vercel runtime errors in the check window. Investigate the streamed dashboard in a separate change, including locale timing for the finance sections. No dashboard rendering changes in this enrollment release.

## 2026-12-26 — Verified Hnia reads, reviewed school operations and SnapSchool regressions

- Follow-ups were losing their filters, the teacher lookup included payroll, and planning questions could use placeholder lesson dates. Updated the web read and presentation code in `src/lib/agent/`, application entry points and tenant-scoped Telegram tools to use verified context, a minimal directory, explicit payroll access, enrollment counts and timetable intervals.
- Parent, enrollment and expense details could be lost on the initial turn or on correction. Added typed field collection, scoped entity review, explicit defaults and financial terms, and current-card checks across `src/lib/agent/`, `src/lib/telegram/tools/` and the web action editor. Checked the persisted result, cancellation, conflicts, failed lookup and repeated confirmation on synthetic records.
- Fixed calendar boundaries and report grouping, manual money validation, stale income categories and audit display. Updated dashboard and list pages, teacher associations, birth dates, registration previews, resource viewers, announcements and localized controls. See [verification and affected paths](verification-hnia-2026-12-26.md).
- Verification passed for 73 Hnia tests, 19 complementary tests, 7 PostgreSQL integration tests, 87 offline reliability cases, import checks, targeted offline Chromium checks, TypeScript, lint and an isolated Next.js build. The discount test initially used an out-of-calendar fixture and now follows the billing calendar. Lint and build emitted image and local Node warnings.
- Packaged on `hnia/school-workflows-20261226` for a Git-only push. The `vercel.json` deployment exclusion matches this branch alone. The source and test files match the isolated test copy. Horizon history and aggregates were read-only. No remote database writes, external messages, migration, deployment or model changes. The disposable local PostgreSQL server was stopped.
- Next verify the complete signed-in browser flow against an isolated server with notifications disabled. The prior provider error, legacy date provenance, privacy and linking decisions, subjectless grades and suspended mail reports remain open.

## 2026-12-26 — Horizon follow-up and release candidate

- In `src/lib/agent/schoolActionDraft.ts`, a standalone sex marker could be swallowed by the birth date. Parse the two explicit values independently through review and corrections. Missing or conflicting sex still needs a reply. Invalid dates block confirmation.
- The parent edit form inferred sex from a photo and could store a gendered avatar when saving. The Parent model has no sex field. Updated `CrudFormModal.tsx`, `avatar.ts` and `crudActions.ts` to keep the default neutral and preserve existing photos. Hnia requests and displays first name, surname and phone before confirmation. Existing rows are untouched.
- `ScheduleGrid.tsx`, `schoolInsights.ts` and `timetableTools.ts` use `src/lib/timetableDuration.ts` to read school wall times. Class totals count parallel groups once. The old grid trusted a two-hour schema default.
- Added checks in `src/__tests__/` for the student and parent workflows, actual durations, and ledger totals by Tunis day including year-end. Offline tests passed (94), as did isolated PostgreSQL integrations (8), offline Hnia reliability cases (87), four import checks, three Chromium scripts, TypeScript, lint and a local Next.js production build with webpack disk caching disabled in the temporary copy. Image lint, Edge dependency and local Node warnings remain.
- Used a separate synthetic database, now stopped. No live model, external messages, live record writes or migrations. Exclude tests and local artifacts from Vercel uploads. At commit time the production domains still served the earlier enrollment release. Stage this branch in the existing SnapSchool project, verify the revision, smoke-test signed-out routes, then promote and check both aliases. Authenticated Horizon workflows require separate user verification.

## 2026-12-26 — Local web conversation regressions

- Reproduced the payment opening and both profile preview routing misses through the web actions with the model disabled. These fell through to the provider. Production provider calls and messages were not replayed.
- Updated `src/lib/agent/webReadQueries.ts` to match Derja fee questions, class filters and explicit class-first requests. Reuse verified reads and query the payment ledger for outstanding amounts including partial balances. Multiple candidate classes need clarification.
- Updated `schoolActionDraft.ts` and `schoolActionTurn.ts` to handle preview instructions around supplied fields, compound names with phone, parent-only review, explicit dates, sex and class. The existing confirmation endpoint controls every school write. The integration suite caught an invalid fee correction displacing the reviewed card during development. Standalone tuition changes now stay with the enrollment validator.
- Web model output in `mobileAgent.ts` bypasses Telegram string rewriting. `webText.ts`, `SnapAssistant.tsx` and `HniaMarkdown.tsx` keep code literal and contain wide content. Raw HTML and Markdown images remain disabled.
- Added web action regressions under `src/__tests__` and a mocked provider check in `scripts/benchmarkHniaReliability.ts`. Passed 157 offline tests, 11 isolated PostgreSQL integrations, 88 mocked reliability cases, four import checks, all four Chromium scripts, typecheck, lint and the standard production build. Supabase Edge, browser data and image warnings remain.
- Local verification only. No live model, production access, migrations, messages to people, push or deployment. Next verify these conversations on an authorized isolated model-backed test environment before considering a release.

## 2026-12-26 — Separate local CI runner correction

- The web workflow invoked Jest directly on the test directory. The repository uses TypeScript with Node tests and standalone assertions, without a Jest TypeScript transformer. The earlier parsing failures prevented test execution.
- Updated `.github/workflows/ci.yml`, `package.json` and `scripts/runUnitTests.mjs` to use Node with tsx for the offline suite. Browser scripts, helpers and isolated PostgreSQL tests are outside the unit command.
- The new command passed 157 tests locally on Node 25. Type checking, lint and the standard build passed. All 11 database checks and four browser scripts passed separately. No changes to CI credentials, live data, deployment settings or schema. No push. Verify the Node 22 workflow on GitHub after a future authorized push.

## 2026-12-26 — Isolate Prisma configuration in offline CI

- [GitHub Actions run 60](https://github.com/Fares556259/School_Management_App/actions/runs/51988121587) failed in 38 test files because Prisma received an undefined datasource at import. The release stopped before production staging.
- In `.github/workflows/ci.yml`, only the unit step now sets both database URLs to a credential-free loopback endpoint on port 1. The runner, tests and build environment are unchanged.
- Verified the resolved Prisma host and ran the same command in a clean copy with network access denied. All 157 tests passed with none skipped. No database or credential changes. Verify the next Node 22 run before staging.

## 2026-12-26 — Isolate the GitHub application build

- [Run 61](https://github.com/Fares556259/School_Management_App/actions/runs/51988847897) passed all 157 tests and failed during page data collection. Varying one synthetic setting at a time reproduced the invalid URL in the compiled absence-alert module only with a malformed Prisma database URL.
- Only the build environment in `.github/workflows/ci.yml` changed. It uses loopback Prisma and Supabase endpoints and a non-secret test key. No CI output is deployed.
- With network disabled, 157 tests and 88 mocked Hnia cases passed. The report-card font needs network access. The standard build with font access generated all 72 static pages and included the absence-alert and Hnia routes. No credentials, security settings or database records changed. Verify the full workflow and Vercel deployment separately.
