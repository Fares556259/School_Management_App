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
| Parent child-link review | `src/lib/parentAccessAdmin.ts`, `parentAccessInbox.ts`, `parentAccess.ts` | Existing-child links; sibling context; parentAccessSchema.ts; request/outbox repair migration pending |
| Data authorization | `src/lib/studentProfile.ts`, `school.ts`, `role.ts` | Server-owned active admin + school membership |
| Database evolution | `prisma/schema.prisma`, `prisma/migrations/` | Generate Client and apply migrations are separate operations |
| Student billing / payment window | `src/lib/studentBilling.ts`, `src/app/api/admin/student-billing/route.ts`, student `StudentBillingModal.tsx` | Five billing tables restored in production 2026-11-22; see docs/student-billing-repair.md; Prisma history still needs reconciliation |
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
