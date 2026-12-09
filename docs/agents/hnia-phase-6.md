# Phase 6 structured intent validation

The experimental server flag `HNIA_EXPERIMENT_STRUCTURED_INTENT=1` enables a classifier for eligible contextual reads after deterministic routing. It is disabled by default. The classifier returns an allowed intent and a verified-context target. The server resolves tool arguments against current school records and executes through the existing authorized registry. New or ambiguous names, action workflows, and audio or image payloads continue through established routing. Text containing voice transcription errors is represented in the benchmark.

The classifier has a 3.5-second ceiling and shares the turn's existing model budget. Schema rejection, timeout, or inability to resolve verified context can fall back to native calling before tool execution. Once a structured read starts, that route does not invoke the native fallback. Payments and expenses still use existing proposals, explicit confirmation, and idempotent transaction handling.

## Paired live evaluation

The frozen set contains 224 fixture and scenario pairs, including 128 verified-context reads and 96 cases expected to defer. It covers multi-turn context, ambiguity, corrections, task switching, noisy transcripts and mixed Tunisian languages. The runner checks exact tool and arguments against synthetic fixture IDs. Its latency is for batched evaluation requests. Its costs are modeled from reported token usage, excluding failed requests with no usage reported.

| Gemini 3.5 Flash-Lite | Native | Structured |
| --- | ---: | ---: |
| Attempts | 224 | 224 |
| Valid results | 65 | 82 |
| Correct among valid | 21/65 (32.3%) | 80/82 (97.6%) |
| Correct among 27 pairs valid in both modes | 9/27 (33.3%) | 26/27 (96.3%) |
| Successful HTTP batches out of 14 | 5 | 6 |
| Successful batch median latency | 3,801 ms | 3,654 ms |
| Estimated reported usage cost | $0.00783 | $0.00912 |

Each mode hit three HTTP 503s and three client deadlines. Native hit three HTTP 429s and structured hit two. These distinguish service and rate-limit responses from client deadlines. The available observations do not establish the provider-side cause of the 503s or deadlines. A separate Gemini 3.8 Flash probe timed out on all six requests. OpenAI and Anthropic had no configured evaluation credentials. The paired subset is small and can be biased by provider and output failures.

The live runner measures plan correctness and defer behavior. Full conversational completion with live providers and database effects has no measured rate for this corpus. See [per-case results and provider attempts](evaluations/hnia-phase-6-results.json).

## Runtime and database checks

- Web passed 94 tests and TypeScript passed. Mobile passed 105 tests across 19 suites. The focused structured-intent suite passed 3 tests, including controlled resolution across the corpus.
- PostgreSQL integration exercised a flagged grade read, school-scoped identity resolution, rejection of a model-supplied ID, and native attendance fallback. The continuation regression suite also checks explicit confirmation and idempotent payment behavior.
- Local mobile HTTP and Chromium smoke tests passed on a synthetic school with the flag enabled and provider credentials disabled. Mobile lookup was 111 ms initially and 59 ms warm. Chromium took 8,928 ms to load and propose an expense in a cold development server and 303 ms to confirm it.
- Both reconciliation SQL migrations replayed on a local clone of the prior synthetic multi-school rehearsal. The clone retained 10 schools, 17 payments, 228 tool calls and a paid total of 1,240. An upgrade against a production-representative snapshot is still open.
- ADB found no attached Android device and the SDK reported no configured emulator. Native Android verification remains open.

The release gates remain open for 200 valid head-to-head pairs, live end-to-end completion, native Android, and a production-representative migration rehearsal. The experiment remains off by default. No deployment was performed.
