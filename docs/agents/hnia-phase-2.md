# Hnia Phase 2 implementation and verification

## Status

The mobile payment continuation works on a synthetic PostgreSQL database. This phase is local. Telegram remains disabled, the production AI model is unchanged, and no production deployment or database migration was performed.

## What changed

| Area | Behavior |
| --- | --- |
| Conversation state | The backend stores a validated, versioned continuation in the existing `AIToolCall` table. It tracks the active intent, resolved student, parent and class IDs, period, amount, method, allocations, missing fields, verified read, pending proposal and expiration. |
| Student selection | A card tap submits the verified read ID and selected student ID. The backend checks that the admin owns the conversation, the school matches, and the student appeared in the current verified results. It resumes the pending task without a model call. |
| Parent and class lookup | The same ranking engine handles names, spelling variants, Arabic transliteration and Arabizi. Candidate ranking supports selection. Payment drafts use a verified beneficiary ID. |
| Payment review | A correction creates a replacement card and invalidates the previous one in the same transaction. A paused payment is revalidated before it is presented again. New continuation cards have a 30-minute validity window. |
| Confirmation | “Oui” displays the review card. “Non” or “annule” rejects the proposal. Only the explicit card confirmation can claim and execute it. A competing confirmation cannot execute the same proposal again. |

## Example conversation

1. “Adem khales” returns matching students with their classes.
2. The admin taps the intended student. Hnia remembers the selected student and asks for the amount.
3. “100” sets the amount. “Finalement 120” replaces the proposal. “W octobre” updates the period.
4. A class lookup can interrupt the payment. “Reprends” prepares a fresh review against current balances.
5. “Oui” displays the current card. Pressing **Confirmer** records the payment.

For a student with a linked parent, “son père” uses the linked parent record. The data model identifies the guardian relationship. It does not verify that the guardian is the father. “Lui” can return to the selected student.

## Actual verification results

| Check | Result |
| --- | --- |
| TypeScript | Passed. |
| Synthetic PostgreSQL workflow | Passed. Verified the selected IDs, read and payment tools, workflow transitions, old-card rejection, expiry, cancellation, and final database writes. Two concurrent confirmations posted one student payment. A separate family payment also reached revenue. |
| Ranking benchmark | Eight cases measured 90.9% precision, 100% recall and 100% top-one accuracy. The separate 320-case benchmark measured recall and found all expected candidates. |
| Web regression suite | 77 passed, 5 failed. The same five failures reproduced at the checked-in baseline. |
| Mobile Jest | 102 tests passed across 18 suites. One suite failed to start because the native AsyncStorage mock was missing. |
| Additional regression scripts | Database audit, business cases, audio and vision fallback, and cron checks passed. Legacy partial-payment, attendance, and security/audit scripts did not pass on the fixture because they expect fixed seed data. |

The five web failures are in `hnia-experience`, `hnia-photo-purchase`, `student-admin-mutations`, `student-profile`, and `web-mutation-isolation`. The first two fail on existing expectations for parent display and greeting routing. The remaining three fail on missing imports in their test mocks.

Clean migration replay failed at a historical timetable migration because it expects `TimetableSlot.schoolId`. The workflow test ran on a disposable localhost database generated from the current Prisma schema.

## Remaining work

- Web chat and non-payment actions still use their existing flows. Telegram remains disabled.
- Provider evaluations have not produced comparable scored results. The production model stays unchanged.
- Family payment proposals currently support cash. Family receipts and additional payment methods still need the dedicated billing workflow.
- Device testing and broader transliteration coverage, including larger schools, remain open.

## Code and test entry points

- [State storage and concurrency](../../src/lib/agent/continuation.ts)
- [Payment follow-ups and review cards](../../src/lib/agent/paymentContinuation.ts)
- [Verified student selection](../../src/lib/agent/studentSelection.ts)
- [Entity ranking](../../src/lib/agent/entityResolution.ts)
- [Synthetic PostgreSQL integration test](../../src/__tests__/hnia-continuation-integration.test.ts)
- [Ranking test](../../src/__tests__/hnia-entity-ranking.test.ts)
