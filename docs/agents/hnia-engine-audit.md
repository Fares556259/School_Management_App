# Hnia engine audit

| Area | Existing behavior | Migration priority |
| --- | --- | --- |
| Mobile | Authenticated JSON and SSE call mobileAgent. Deterministic shortcuts coexist with model parsing and prose-based follow-ups. | Move structured events behind an authenticated engine entry point. |
| Web | The web app owns the database and domain workflows. The active Hnia chat entry point in this checkout is the mobile API. | Reuse the engine from a future web transport. |
| Telegram | The webhook calls telegram/agent. It has a separate tool loop and callback execution path. | Migrate in dry-run first. Keep the integration disabled as requested. |
| State | AIConversation, AIMessage and AIToolCall store messages, arguments and results. Some follow-ups reconstruct intent from recent prose. | Persist typed continuation state in existing tool-call records before considering schema changes. |
| Identity | Roster search, legacy entity resolvers and payment exact matching each use different rules. | Separate fuzzy candidate ranking from authoritative selection. |
| Writes | Mobile uses proposal fingerprints, server-side revalidation and a conditional execution claim. Student billing also has a transactional idempotency key. Telegram has its own confirmation path. | Consolidate the lifecycle after auditing each effect, replay behavior and permissions. |
| Runtime | Mobile has deadlines and process-local circuit state. Telegram and mobile have separate model loops. | Add privacy-safe stage metrics and compare providers on a frozen corpus. |
| Evaluation | Offline Hnia checks cover actions, accuracy, language and runtime behavior. Telegram has a separate evaluator. | Use a shared, labeled benchmark without production records. |

The first phase uses the existing conversation and read records to authorize student selection. It leaves the other channel runtimes and the confirmation executor in place.

## Phase 1 verification

- Web and mobile TypeScript passed. Student selection, Hnia accuracy, confirmation and payment draft suites passed. Mobile message and action card suites passed (18 tests).
- The 320-case synthetic entity benchmark exercised exact names, homonyms, inverted names, accent variants, whitespace, and misspellings. The simple exact baseline retrieved every expected candidate in 157 cases. Fuzzy ranking retrieved every expected candidate in 320 cases in 55 ms for the local run. This measures candidate recall in a fixture directory, not production precision or model accuracy.
- The same corpus was submitted to the configured Gemini models. Gemini 3.5 Flash Lite returned HTTP 503 and Gemini 3.8 Flash returned a request failure at the 20-second deadline. Neither returned scored cases. The runner can be invoked with named model IDs once access is available.
- The new student-selection API uses persisted, actor-scoped result IDs. It rejects students outside the originating list and creates at most one payment proposal per lookup and student. The existing review and confirmation flow still controls actual payment execution. No schema changes or production writes were performed.

## Remaining phases

1. Persist typed pending intent, including original purpose, amount, period and selected entities, to support clarification across turns. The current explicit selection resumes a verified list result into a profile read or fresh payment proposal.
2. Expand the bounded fuzzy resolver beyond student search and validate precision, Arabizi/transliteration behavior and homonym handling on real-world synthetic conversations.
3. Consolidate channel orchestration, typed tool payload validation and proposal execution. Audit each domain’s transaction and replay semantics before migrating Telegram or adding web chat.
4. Extend trace instrumentation to all stages and channels. Complete provider evaluation, including mixed-language intent, contextual references and mutation safety, before changing the production model or prompt.
