# Feature entry points for agents

Paths are relative to the web repository root. Follow actual imports before editing; this is a navigation map, not an exhaustive API inventory.

| Task | Start with | Rules/dependencies |
|---|---|---|
| School overview and dashboard navigation | `src/app/(dashboard)/admin/page.tsx`, `src/app/(dashboard)/layout.tsx` | Overview components in `admin/components/`; shared navigation in `src/components/Menu.tsx` and `Navbar.tsx`; workspace tokens in `src/app/globals.css` |
| Report card preview and A4 printing | `src/components/report-card/OfficialTunisianReportCard.tsx` | Individual and class print routes under `src/app/(dashboard)/admin/grades/` share the template. Size the sheet to contain the grade and signature columns. |
| Student list, search and class filter | `src/app/(dashboard)/list/students/page.tsx`, `StudentListClient.tsx` | Tenant-scoped server query; optional service-relation fallback; instant client search via `src/lib/studentListSearch.ts` |
| PDF import UI | `src/app/(dashboard)/list/students/StrictPdfImport.tsx` | `src/app/api/admin/student-pdf-import/route.ts` |
| PDF source extraction | `src/lib/studentPdfImport/extract.ts`, `api/student_pdf.py` | `services/student-pdf-import/extract.py`, pinned `requirements.txt`; signed internal call |
| Import validation/commit | `src/lib/studentPdfImport/prepare.ts`, `commit.ts`, `schema.ts` | Exact guardian grouping; nullable birthdays; matching reimports; transaction/read-back |
| Class-list matching | `src/components/ClassRosterImport.tsx`, `AssignStudentsModal.tsx` | `src/lib/classRoster.ts`, `src/app/(dashboard)/list/classes/rosterActions.ts` |
| Parent slips | `src/app/(dashboard)/list/classes/[id]/parent-access/` | `src/lib/parentSlipCode.ts`; admin-only generation; private code handling |
| Parent account directory | `src/app/(dashboard)/list/parents/` | Shared parent ID links all siblings |
| Phone lookup / sign-in | `src/app/api/mobile/login/route.ts`, `auth/route.ts` | `src/lib/parentAccess.ts`, `mobileAuth.ts`, `mobileRateLimit.ts` |
| Parent child-link review | `src/lib/parentAccessAdmin.ts`, `parentAccessInbox.ts`, `parentAccess.ts` | Existing-child links; sibling context; parentAccessSchema.ts; request/outbox repair applied on 2026-12-25, shared badge and list scope in parentAccessInbox.ts |
| Data authorization | `src/lib/studentProfile.ts`, `school.ts`, `role.ts` | Server-owned active admin + school membership |
| Database evolution | `prisma/schema.prisma`, `prisma/migrations/` | Generate Client and apply migrations are separate operations |
| Student billing / payment window | `src/lib/studentBilling.ts`, `src/app/api/admin/student-billing/route.ts`, student `StudentBillingModal.tsx` | Five billing tables restored in production 2026-11-22; see docs/student-billing-repair.md; Prisma history still needs reconciliation |
| Income list and responsive toolbar | `src/app/(dashboard)/list/incomes/IncomesListClient.tsx` | Controls and summary cards fit the available panel width; shared table scrolls independently |
| Audit Log | `src/app/(dashboard)/admin/audit/page.tsx` | Content-height panel, paginated audit records, shared table horizontal scrolling |
| Isolated fake-data accounts | `scripts/createIsolatedDemoAccount.ts`, `docs/demo-account.md` | Plan-only default; create/project/email guards; private external credentials; no existing account resets |
| Hnia and Telegram | `src/lib/agent/`, `src/lib/telegram/` | Existing unrelated local changes may be in these folders |

Focused local checks:

- `src/__tests__/student-pdf-staging.test.ts`
- `src/__tests__/student-pdf-family.test.ts`
- `src/__tests__/class-roster.test.ts`
- `src/__tests__/parent-slip-code.test.ts`

Operational and historical tools: read `scripts/README.md` and `scripts/legacy/INDEX.md`. Do not execute a script solely because its filename says check, fix or test.

Hnia mobile student collections use `src/lib/agent/paymentDraft.ts` for parsing and `src/lib/agent/mobileConfirmation.ts` for confirmation. The official PDF and receipt-linked income entries are available through `src/app/api/mobile/admin/billing-receipt/[id]/route.ts`.

Hnia finance, class and timetable cards derive from `src/lib/agent/readPresentation.ts` and render in the mobile repository's `HniaDataCard.tsx` and `HniaWidgets.tsx`. Edit requests reuse the confirmation workflow.

Student directory and profile tools are in `src/lib/telegram/tools/{readTools,academicTools}.ts`. Hnia presents their results via `src/lib/agent/readPresentation.ts` and reuses the authenticated billing receipt route.

Mobile quick payment and expense writes use `src/app/api/mobile/admin/caisse/route.ts`. The web daily register reads the shared ledger through `src/lib/cashRegister.ts`.

Derja roster and unpaid-class shortcuts are in `src/lib/agent/schoolRead.ts`. Guardian payment drafts and identity clarification are in `src/lib/agent/paymentDraft.ts`.

Name-only student searches use the exact read router in `src/lib/agent/schoolRead.ts` and existing student directory cards.

The Hnia engine audit is in `docs/agents/hnia-engine-audit.md`. Typed mobile student selections use `src/lib/agent/studentSelection.ts`, with fuzzy ranking in `src/lib/agent/entityResolution.ts`.

Hnia payment continuation state and concurrency are in `src/lib/agent/continuation.ts`. The payment workflow uses `paymentContinuation.ts`, `studentSelection.ts` and `mobileConfirmation.ts` in the same directory. The PostgreSQL integration lives in `src/__tests__/hnia-continuation-integration.test.ts`. It requires a disposable localhost database with a name ending in `_test`.

The unified web and mobile runtime, tool registry and Phase 3 test results are described in [the Phase 3 report](hnia-phase-3.md).

The evaluation commands, migration audit and Chromium workflow are documented in [the Phase 4 readiness report](hnia-phase-4.md).

The Phase 5 semantic argument resolver is in `src/lib/agent/semanticIntent.ts`. The holdout and provider comparison are under `src/lib/agent/evals/`.

Phase 6 structured classification and deterministic tool resolution are in `src/lib/agent/structuredIntent.ts`. The mobile runtime uses the experimental server flag `HNIA_EXPERIMENT_STRUCTURED_INTENT`.

Enrollment draft parsing is in `src/lib/agent/enrollmentDraft.ts`. The shared turn handler persists the draft through `continuation.ts` and sends complete details through `actionContinuation.ts`. Derja status reads route through `schoolRead.ts`.

Explicit typed review phrases are recognized by `isExplicitReviewRequest` in `src/lib/agent/continuation.ts` and handled before image analysis in the shared agent.

Mobile enrollment forms edit the existing `create_student` action card via `mobileConfirmation.ts`. The class and parent picker data comes from `src/app/api/mobile/agent/enrollment-options/route.ts`.

The enrollment options endpoint also returns tuition periods. Parent-and-photo chat follow-ups are parsed in `enrollmentDraft.ts` and update the active card in `mobileAgent.ts`.

For the web Hnia experience, start at src/components/HniaLauncher.tsx and src/app/(dashboard)/list/assistant/AssistantClient.tsx. Both views use admin/components/SnapAssistant.tsx and HniaActionCard.tsx with admin/actions/hniaActions.ts. Run scripts/testHniaBrowserAndMobileHttp.ts against an isolated local test database as described in docs/HNIA_RELIABILITY.md.

HniaVoiceInput.tsx records on request. The authenticated transcribeHniaWebNote action returns editable text only. SnapAssistant.tsx renders suggestions, class rosters and student actions. HniaActionCard.tsx collects edits. Review and execution are separate requests through mobileConfirmation.ts. Check schoolRead.ts for deterministic shortcut handling.

French web voice uses the school-context model first via transcribeMobileAudio. Native audio keeps its original order. Run node --import tsx --test src/__tests__/hnia-web-voice.test.ts for the model order, fallback, silence and amount regression.

For Hnia web reports, follow src/lib/agent/mobileAgent.ts into webReports.ts, admin/components/SnapAssistant.tsx and HniaReport.tsx. webText.ts formats older messages for display. webAttendance.ts scopes follow-up searches and report row selections. hniaActions.ts validates edits and HniaActionCard.tsx shows the review. Exercise with src/__tests__/hnia-web-chat.test.ts and scripts/testHniaBrowserAndMobileHttp.ts against an isolated localhost test database.

Class-list parsing and unverified list detection share src/lib/agent/rosterQuery.ts. The server uses it from schoolRead.ts and mobileAgent.ts. The history view uses webText.ts. Web tuition questions use webBilling.ts, the scoped row handler in webAttendance.ts, and webReports.ts. HniaReport.tsx provides the read-only Scolarité button. Cover both typed questions and clicks when changing billing or roster behavior.

Hnia month and class follow-ups use src/lib/agent/webReadQueries.ts with the scoped previous read in webBilling.ts. See webAttendance.ts for binding tuition review to a returned billing line. Class shortcuts live in HniaReport.tsx. Exercise the fixtures in hnia-web-chat.test.ts and the local browser and HTTP suite.

Hnia calendars use src/lib/agent/schoolCalendar.ts and webReadQueries.ts. Check the scoped picker in webBilling.ts and mobileAgent.ts, timetableTools.ts for published weeks, webReports.ts for presentation, and HniaTimetable.tsx plus HniaReport.tsx for controls. For stale web tabs follow AssistantClient.tsx and SnapAssistant.tsx to hniaActions.ts and aiActions.ts. Use the localhost-only scripts/testHniaBrowserAndMobileHttp.ts with a production build for browser regressions.

Hnia enrollment uses enrollmentDraft.ts and actionContinuation.ts for the conversation, enrollmentValidation.ts for calendar and tuition checks and enrollmentFields.ts for localized rows. HniaActionCard.tsx keeps rejected edits. SnapAssistant.tsx and hniaActions.ts handle correction from history. Follow mobileConfirmation.ts through academicTools.ts and studentIdentifier.ts for scoped validation and transactional conflicts. Browser regression coverage lives in scripts/testHniaBrowserAndMobileHttp.ts.

HniaEnrollmentEditor.tsx and HniaParentPicker.tsx use StudentProfileDialog.tsx and StudentTuitionMonths.tsx. The dashboard uses a native modal, so mount the nested form inside that dialog. Both CrudFormModal.tsx and the Hnia editor use studentTuitionSchedule.ts for the ten enrollment months, decimal amounts and validation. See hniaActions.ts for authenticated parent search and photo uploads, mobileConfirmation.ts for exact guardian and schedule checks, and academicTools.ts for enrollment. Run scripts/testHniaBrowserAndMobileHttp.ts only with a disposable local database.

Hnia web printing uses HniaPrint.tsx from HniaActionCard.tsx and HniaReport.tsx. hniaActions.ts resolves the authenticated administrator’s executed payment and receipt by school, student and idempotency key. financeTools.ts and webReports.ts carry validated receipt references and the register day for web requests. The existing student billing receipt and cash register PDF routes authorize each download. Never infer receipts from names or amounts.

Hnia model workflow (2026-12-25) — mobileAgent.ts coordinates web and mobile chat. decisionRouter.ts and schoolRead.ts select exact reads and focused tools. structuredIntent.ts, plannerProvider.ts and voiceProvider.ts isolate opt-in providers. paymentDraft.ts, paymentSplit.ts and paymentContinuation.ts validate service allocations and replace pending cards. usage.ts emits per-turn metrics. scripts/evaluateHniaPlanner.ts and scripts/summarizeHniaUsage.ts support evaluation. See [operator notes](hnia-workflows.md).

Hnia paired tests (2026-12-25) use scripts/benchmarkHniaPairs.ts, scripts/reportHniaPairs.ts, src/lib/agent/evals/pairedPlanner.ts and src/__tests__/hnia-paired-planner.test.ts. See [benchmark and rollout](hnia-benchmark.md). plannerProvider.ts uses HNIA_OPENAI_API_KEY for Hnia and requires both the experiment flag and an explicit school allowlist for Terra. decisionRouter.ts and mobileAgent.ts preserve eligible read tools. timetableTools.ts retains the class ID. Monitor hnia.usage for planner calls, costs and fallback.

Hnia status questions (2026-12-25) — In src/lib/agent, paymentDraft.ts separates question cues from collection statements. webBilling.ts parses the subject and school period, verifies context and limits class carryover. mobileAgent.ts uses the same question rules for mobile reads. webReadQueries.ts handles attendance and class refinements. See src/__tests__/hnia-web-chat.test.ts and hnia-continuation-integration.test.ts.

Hnia enrollment follow-ups (2026-12-26) — src/lib/agent/enrollmentDraft.ts parses pasted answers and rates with src/lib/studentTuitionSchedule.ts. src/lib/agent/mobileAgent.ts routes edits while the enrollment is pending. src/app/(dashboard)/admin/components/SnapAssistant.tsx removes retired draft cards when a replacement arrives. Tests live in src/__tests__/hnia-enrollment-draft.test.ts and hnia-continuation-integration.test.ts.

### Local regression work on 2026-12-26

- For web follow-ups, start with `src/lib/agent/webReadQueries.ts`, `webBilling.ts`, `schoolInsights.ts`, `webReports.ts` and the school-scoped tools in `src/lib/telegram/tools/`. Check `toolRegistry.ts` and `mobileAgent.ts` for tool access.
- For reviewed school actions, start with `src/lib/agent/schoolActionDraft.ts`, `schoolActionTurn.ts`, `schoolActionReview.ts` and `mobileConfirmation.ts`. Trace the server review and card through `src/app/(dashboard)/admin/`.
- For school-day aggregates and manual finance, see `src/lib/dashboardFinance.ts`, `dashboardTrendQuery.ts`, `expenseAmount.ts`, `incomeCategories.ts` and `auditAmount.ts`.
- For profiles, fees, visibility and attachments, see `src/lib/crudActions.ts`, `studentCharges.ts`, `teacherDirectory.ts`, `noticeScope.ts` and `attachment.ts`. See the [full path list and tests](verification-hnia-2026-12-26.md).
- `vercel.json` excludes only `hnia/school-workflows-20261226` from Git deployments for this review.
- Student field collection lives in `src/lib/agent/schoolActionDraft.ts`. Parent form and avatar behavior live in `src/components/CrudFormModal.tsx`, `src/lib/avatar.ts` and `src/lib/crudActions.ts`. The Parent model has no sex column.
- `src/lib/timetableDuration.ts` supplies actual elapsed minutes for the timetable grid and agent tools. Run `node --import tsx src/__tests__/school-summaries.browser.ts` for offline planning header and dashboard tooltip coverage. Pair it with `dashboard-finance-integration.test.ts` against an isolated local test database.
- Hnia chat regressions use `src/__tests__/hniaWebHarness.ts` to load the real web actions with test-only request identity. Run the school reads and actions integration tests against an isolated localhost database ending in `_test` with provider keys unset. The chat renderer lives in `src/app/(dashboard)/admin/components/HniaMarkdown.tsx`. Check code fidelity and wrapping with `node --import tsx src/__tests__/hnia-markdown.browser.ts`.
- The web unit command in `.github/workflows/ci.yml` calls `scripts/runUnitTests.mjs` through `npm run test:unit`. It selects `*.test.ts` under `src/__tests__` and leaves `*-integration.test.ts` for a disposable database.
