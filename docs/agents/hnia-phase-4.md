# Hnia Phase 4 readiness report

## Release status

The local runtime, migrations and Chromium flow passed. Live model coverage and native device verification remain release blockers. Telegram remains disabled, model selection is unchanged, and no production system was migrated, modified or deployed.

## Evaluation diagnosis and results

Controlled scoring tests covered correct plans, reordered answers, equivalent period encodings, invalid output, duplicate IDs, wrong beneficiaries, unsafe review modes and unexpected arguments. The earlier scorer matched responses by position and discarded a whole batch when one row failed validation. It also asked for argument names without specifying the tool contracts or showing the verified result of the preceding turn. The new scorer matches by case ID, records individual failures, and separates transport errors from invalid model output and incorrect plans.

The frozen corpus has 192 holdout cases. Its SHA-256 fingerprint is `cd180f0439644bb21748f99029536892573ecd0407581adf0d5cc0e8d2229a8f`. Each case includes an opening request, a synthetic verified tool result and the follow-up. A 16-case development run checked the new envelope before holdout scoring. Gemini 3.5 Flash Lite returned eight completely correct development plans and one batch failed with HTTP 503. Model settings in the application were unchanged.

| Holdout metric | Gemini 3.5 Flash Lite | Gemini 3.8 Flash |
| --- | ---: | ---: |
| Distinct cases submitted across both passes | 192 of 192 | 16 of 192 |
| Valid plans received | 153 | 0 |
| Correct tool / correct read-or-proposal mode | 153 / 153 | Unscored |
| Correct contextual reference | 153 | Unscored |
| Correct arguments and complete plan | 116 | Unscored |
| Successful batch latency, p50 / p95 | 1.65 s / 6.69 s | No successful batches |
| Reported input / output tokens | 17,876 / 9,479 | No usage returned |
| Estimated paid-tier cost of returned usage | $0.0291 | Unavailable |

Across the first pass and one bounded retry of unanswered cases, the 116 complete plans represent **75.8% of returned plans and 60.4% of the full holdout**. Thirty-seven valid responses had argument errors. Sixteen involved family payments, nine individual payments, seven timetables and five student billing requests. Six HTTP 503 responses and one deadline affected Flash Lite across both runs. Thirty-nine cases remained unanswered. Gemini 3.8 Flash reached the 10-second deadline four times. The results point to a combination of the earlier output-contract/scoring issues, current provider availability, and remaining argument accuracy errors.

The task score measures a valid next-action plan on the synthetic conversation. The evaluation does not execute model-proposed changes. Mutation completion was measured separately through the application workflows. No OpenAI or Anthropic credentials were available, so neither vendor was scored. The runner accepts explicit model identifiers through `HNIA_EVAL_OPENAI_MODELS` and `HNIA_EVAL_ANTHROPIC_MODELS`.

- [Batch timings and every failed case ID](evaluations/hnia-phase-4-results.json)
- [Gemini paid-tier rates used for the estimate](https://ai.google.dev/gemini-api/docs/pricing/)
- [OpenAI Chat Completions reference](https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create)
- [Anthropic Messages reference](https://platform.claude.com/docs/en/api/messages/create)

## Database reconciliation

The additive migration restored all 18 missing tables, including the five Hnia tables, and added missing columns, enum values, indexes and foreign keys. A second migration removes four older globally unique indexes only after checking the table, exact column order and validity of each scoped replacement. This allows different schools to share ordinary identifiers such as level 1. Existing table rows and legacy email columns are preserved. New tables receive default-deny row-level security.

| Database check | Result |
| --- | --- |
| Clean PostgreSQL installation | All 24 migrations applied from an empty database. The mobile HTTP and Chromium workflows ran against the resulting schema. |
| Populated legacy upgrade | The seeded 170 DT payment, student/parent link, school assignment and both legacy emails were preserved. |
| Populated current-schema upgrade | A clone retained 10 synthetic schools, 20 students, 17 payments, 228 tool calls and a 1,240 DT aggregate payment amount. |
| Residual Prisma diff | No missing tables or fields. Legacy email columns and indexes, existing foreign-key semantics and the receipt payment-method default remain intentionally preserved. |

The old migration that historically dropped the Attendance table has not been rewritten. The new migration creates the current Attendance schema after that migration. Existing deployments that already lost historical rows need a separate backup recovery procedure. Before release, replay the upgrade against a sanitized snapshot representing the deployment. Local test fixtures do not establish production data compatibility or migration lock duration.

## Runtime and end-to-end checks

- Every approved read has a domain result contract. The registry rejects malformed finance, attendance and other read payloads before presenting them as verified. A confirmed tool that returns an ambiguous acknowledgment stays in the verification state, so retrying the same card cannot post twice.
- A provider timeout leaves room within the same deadline for a configured backup model. Deterministic reads remain available during provider failures. No provider was promoted based on these results.
- The web assistant page now scopes its data and history to the verified school and user. It selects only the grade aggregate and counts lessons in the database. Interrupting a pending action reuses the already-loaded proposal version instead of fetching it again.
- **Web regressions** passed 89 tests. **Mobile Jest** passed 105 tests in 19 suites. TypeScript passed.
- **Mobile HTTP** ran through the actual local Next.js endpoints. It selected a student, replaced a card, rejected the stale card and produced one payment from two concurrent confirmations. Lookup was **401 ms** including first-use compilation and **123 ms** on the warm follow-up.
- **Chromium** used the real assistant page and Server Actions with a loopback identity fixture. The page omitted a foreign-tenant conversation and posted one reviewed expense. Page load plus proposal took **5.42 s** in the development server, including compilation. Confirmation took **221 ms**. These are individual local observations rather than production latency percentiles.
- A native Maestro roster-selection flow is available in the mobile repo. It expects a synthetic signed-in admin and a test build already open on Hnia. Native execution was blocked because this machine has neither a usable Xcode simulator nor an Android emulator.

## Reproduction

Run the web suite and the Chromium/mobile HTTP script with a disposable localhost database whose name ends in `_test`. Apply the checked-in migrations first. The end-to-end script starts its own Next.js process and local authentication fixture.

```sh
node --import tsx --test src/__tests__/*.test.ts
node --import tsx scripts/testHniaBrowserAndMobileHttp.ts
node --env-file=.env --import tsx src/lib/agent/evals/scoreConversations.ts --development --smoke
node --env-file=.env --import tsx src/lib/agent/evals/scoreConversations.ts > /tmp/hnia-holdout.jsonl
node --env-file=.env --import tsx src/lib/agent/evals/scoreConversations.ts --retry-missing=/tmp/hnia-holdout.jsonl
```

The remaining release gates are full holdout coverage across available providers, native device verification, and production-like migration rehearsal. Cross-vendor runtime failover remains disabled.
