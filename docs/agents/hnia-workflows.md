# Hnia workflow and model trials

The web assistant and mobile chat API share `src/lib/agent/mobileAgent.ts`. No client upgrade or database change is required.

## How a request runs

1. Authenticate the administrator and school on the server. Load the scoped conversation and its current continuation. Resolve selections and pending proposals before interpreting new work.
2. Prefer explicit requests and verified follow-ups. Use a fresh school read for facts. Use the same read registry and presentation code for exact and planned lookups. No cached school results are replayed to a planner.
3. For other turns, narrow the existing declarations for clear billing, attendance, grades, timetable or register requests. Keep edits and mixed work on the general path. The native prompt retains at most two complete recent pairs within 2,400 characters, excluding linked results, long messages and obvious contacts. This filter does not guarantee anonymity.
4. The optional planner sees one current message and names of available context types. Treat that message as potentially sensitive. It can select a read intent or defer. Reject extra fields and stale state. SnapSchool supplies the verified identity, period and authorized tool. Native fallback shares the remaining time and call budget. A native model retry stops after tool dispatch or visible streamed text.
5. A payment must use the reviewed card. For a named current-month split, validate both lines and any stated total in millimes against the balances. A valid single-line correction replaces a pending card atomically. Reconfirm the revised total on the new card. An invalid correction leaves the original card intact. Use the card editor for ambiguous periods and other allocations. No new charge is created by the split parser.

## Controls

All settings are server-only. The default uses the existing Gemini native chain. No paid comparisons run on startup or during offline tests.

| Variable | Behavior |
| --- | --- |
| HNIA_MAX_MODEL_CALLS | Default 4, limited to 1–6 across measured requests in one chat or transcription turn. A standalone transcription and subsequent chat are separate turns. |
| HNIA_DISABLE_FOCUSED_TOOLS | Set to 1 to restore general tool selection and prompt. |
| HNIA_EXPERIMENT_STRUCTURED_INTENT | Default off. The legacy flag alone keeps the original Gemini experiment. Set to 0 to stop planner traffic. |
| HNIA_PLANNER_SCHOOLS | Comma-separated server school IDs. Required with an explicit planner model. Start with a synthetic demo school. |
| HNIA_PLANNER_MODEL | One supported ID from plannerProvider.ts. Requires the experiment flag, school membership and the corresponding provider key. |
| HNIA_ESCALATION_MODEL | Optional gpt-6.1-terra after a malformed gpt-6-luna decision only. One attempt. No escalation for an explicit defer or provider outage. |
| HNIA_VOICE_MODEL and HNIA_VOICE_SCHOOLS | Both required to trial gemini-transcribe-1 for selected school IDs. The current recorder order remains the fallback. Unset either to stop. |

For OpenAI, use the server-only HNIA_OPENAI_API_KEY to isolate planner usage from other application features. OPENAI_API_KEY remains a fallback for existing setups. Other providers use GEMINI_API_KEY or GOOGLE_API_KEY, or ANTHROPIC_API_KEY. See [paired results](hnia-benchmark.md) for the Horizon-only deployment of gpt-6.1-terra. Keep the school list explicit and disable HNIA_EXPERIMENT_STRUCTURED_INTENT to turn off the planner. A provider key alone never opts a school into a new model.

## Evaluate before enabling

Run `npm run benchmark:hnia:planner` for offline contract validation. The 224 frozen cases and 276 additional cases exercise 320 expected reads and 180 deferrals across six language groups including mixed speech. Expected labels check resolution of the tool and arguments. These checks cannot measure a model's decisions.

For a later, approved paid comparison, configure keys in an isolated shell with no production data. Example command for a small synthetic sample

```sh
npm run benchmark:hnia:planner -- --live --models=gemini-3.5-flash-lite,gpt-6-luna --limit=20 --max-usd=0.10
```

Use a limit of 500 to cover the corpus. Duplicate model inputs are sent once, giving 305 distinct requests per model for the full 500 cases. The challenge includes negative cases the production gate can intercept. Compare distinct-input accuracy, unsafe positive decisions, skipped or failed calls, per-language results, p95 and cost per correct input. A request error or missing usage stops the run. The combined budget reserves an estimated round before sending. Enforce hard spending limits at the provider. An interrupted comparison is incomplete.

The planner test does not exercise writes, recognition quality, real credentials or the full native tool loop. Also run the reliability, confirmation, accuracy and local browser suites. Compare at least 200 valid paired inputs as in the [prior evaluation](hnia-phase-6.md), include outages in overall reporting, review every unsafe case and check end-to-end completion on the demo school before widening access. Compare voice separately with consented clips, particularly names, dates and millimes. No automatic model promotion.

## Measure live usage

Run `npm run --silent report:hnia:usage < usage.jsonl` on restricted JSON lines containing hnia.usage events. Groups cover source, pseudonymous school, task, route, outcome and model operation. An attempt with missing pricing or usage counts as unknown. Per-model rows count attempts, other rows count turns. A proposal is a draft, and answered is a transport outcome, not a quality score. The data excludes infrastructure and provider-specific discounts. Server logs may be sampled. Reconcile estimates with invoices.

Review the rate table in usage.ts before a trial using [Google pricing](https://aistudio.google.com/docs/pricing), [OpenAI pricing](https://developers.openai.com/api/docs/pricing) and [Anthropic pricing](https://platform.claude.com/docs/en/about-claude/pricing). Use the previous verified Vercel deployment to roll back all workflow changes if needed.
