# Hnia Phase 3 unified runtime

## Runtime changes

- The mobile chat endpoint and web assistant call the same Hnia turn handler. Web derives the school and administrator from the session. The web assistant uses verified roster selections and fingerprinted confirmation cards. The older web executor now returns a confirmation-required error.
- Verified student, parent, class and period context lives in typed conversation state. The model can refer to that context through structured tool arguments. Referenced identities are checked against the current school before they reach a tool. Explicit names supplied for a new task remain explicit.
- The registry wraps existing school tools with argument validation, read or confirmation policy, a validated result envelope, and structured failures. Student directory, parent directory, class and grade reads also validate their domain payloads.
- Single actions can be interrupted by a read and resumed as a fresh proposal. An amount correction replaces the old card. Batches retain separate confirmation cards and are invalidated when the conversation switches. Confirmation uses a compare-and-set claim. Text acceptance can display a card, and it cannot execute a mutation.
- A random trace ID links intent, model, tool, Prisma and response stages. Structured spans contain the stage, operation, outcome and elapsed time. They omit prompts, arguments, query values and school records. The model call budget applies a shared deadline and call cap across generation and fallback attempts. Deterministic reads remain available during provider outages.

## Verification

| Check | Actual result |
| --- | --- |
| Prisma migration replay | All 22 migrations applied on an empty disposable PostgreSQL database. A prerequisite migration restores the tenant columns and configuration tables expected by the historical timetable migration without modifying its checksum. |
| TypeScript | Passed. |
| Web regressions | 85 passed, 0 failed. The five Phase 2 baseline failures were fixed with production masking and corrected test fixtures. Authorization and output assertions remain in place. |
| Mobile Jest | 105 passed in 19 suites. The Jest setup uses the installed package's native AsyncStorage mock. |
| Multi-turn PostgreSQL workflow | Passed. The same selected student reached actual grade and attendance tools. Tests covered payment and family revenue, expense interruption and correction, stale and duplicate decisions, cross-school rejection, and verified shortcuts during a simulated provider outage. |
| Offline multilingual corpus | All 320 scenario bindings and tool policies passed. The corpus has 128 development and 192 holdout scenarios across French, Arabic, Tunisian Derja and Arabizi. Offline checks use expected plans to exercise the runtime. |
| Live provider health probe | One endpoint returned successfully in 535 ms. The other returned HTTP 503 after about 3.7 seconds. |
| Live holdout scoring | Gemini 3.5 Flash Lite returned 12 valid plans out of 192 attempted cases, with zero exact matches before a schema-validation failure. Gemini 3.8 Flash returned zero scored plans before the deadline. Model quality remains unverified. |

## Remaining work

- Historical migration replay succeeds, but the replayed schema still differs from the current Prisma datamodel. The diff includes 18 missing tables, among them the Hnia conversation tables. Integration used a separate disposable database created from the current datamodel. Resolving the full schema drift needs a reviewed reconciliation of the deployed schema.
- Domain-specific payload schemas currently cover four reads. Other tools use their argument declarations, confirmation policies and the common result envelope. Extend strict result contracts as domain roles migrate.
- Single proposals resume after a read. Batches and superseded mutations need a new request. Natural-language edits beyond the supported parameters use the existing card workflow where the client provides an editor.
- The web server adapter and synthetic runtime were checked in the regression suite. Browser and device walkthroughs remain open.
- Complete provider scoring before changing model selection. Telegram remains disabled. No production changes or deployments were made.

## Entry points

- [Shared turn handler](../../src/lib/agent/mobileAgent.ts)
- [Verified context binding](../../src/lib/agent/conversationRuntime.ts)
- [Tool registry](../../src/lib/agent/toolRegistry.ts)
- [Review workflow](../../src/lib/agent/actionContinuation.ts)
- [Integration test](../../src/__tests__/hnia-continuation-integration.test.ts)
- [Conversation corpus](../../src/lib/agent/evals/conversationScenarios.ts)
- [Provider scoring runner](../../src/lib/agent/evals/scoreConversations.ts)
