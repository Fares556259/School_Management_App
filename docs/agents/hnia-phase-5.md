# Hnia Phase 5 semantic optimization

## Phase 4 regression diagnosis

The Phase 4 holdout is now regression data. It recorded 37 argument mismatches among valid responses while the tool, review mode, and contextual reference matched. Its output retains the case IDs and failure categories. It does not retain the raw model arguments, so an incorrect value and an extra argument cannot always be distinguished.

| Category | Phase 4 mismatches | Phase 5 change |
| --- | ---: | --- |
| Family payments | 16 | Family drafts use an exact tenant-scoped parent resolution. The server handles allocation. An omitted amount stays pending. |
| Individual payments | 9 | The current message supplies the amount. Arabic and Eastern Arabic digits and decimal separators are accepted. Payment preparation and confirmation still validate the selected student and billing allocation. |
| Timetable queries | 7 | The backend normalizes an explicitly named weekday in French, Arabic, Derja or Arabizi into the scheduling argument. It leaves the rest of the model’s arguments intact. |
| Billing status | 5 | The backend normalizes an explicit tuition, registration, transport or childcare category. Checking a status remains a read. |

Multiple stated amounts do not produce a guessed total. The runtime retains explicit card confirmation and the existing tenant and idempotency checks. The structured intent comparison is an evaluation path, and the application still uses its existing native tool calling path.

## Fresh holdout and provider availability

The 20 fresh cases were frozen before scoring. They use French, Arabic, Derja and Arabizi and simulate a verified prior turn. The corpus SHA-256 is `1a67e71eea6524060a8f68be97ab661a2b31a30a5262ed191b99dc83c41eb388`. Controlled tests confirmed that the argument resolver produced the expected plan parameters in all 20 cases given the correct intent. This checks the resolver, independently of the live model.

| Gemini 3.5 Flash Lite, serial run | Native tool calling | Intent extraction plus deterministic resolution |
| --- | ---: | ---: |
| Attempted | 20 | 20 |
| Valid responses | 11 | 14 |
| Correct tool among valid responses | 11 | 14 |
| Complete plan among valid responses | 10/11 (90.9%) | 14/14 (100%) |
| Complete plans out of all attempted cases | 10/20 (50%) | 14/20 (70%) |
| Median latency for valid responses | 1.49 s | 1.36 s |

Only seven cases had valid responses in both modes. Native completed six and intent extraction completed seven. The native failure was an Arabizi timetable case with an argument mismatch. On the initial parallel run, Flash Lite completed three of three valid native calls and six of six valid intent responses. The other attempts failed with provider timeouts, HTTP 503, or rate limiting. Gemini 3.8 Flash returned zero valid plans in eight attempts per mode. OpenAI and Anthropic had no configured credentials in this workspace.

The 14/14 result is promising. The sample, provider coverage and paired overlap are too small to establish the 95% semantic release target. The experiment measures a correct next-action plan, separately from whether an administrator completes the real workflow.

[Per-case results, provider errors, and latency](evaluations/hnia-phase-5-results.json)

## End-to-end verification and release gates

- Web regressions passed 91 tests. Mobile Jest passed 105 tests across 19 suites. TypeScript passed.
- The actual mobile HTTP workflow selected a student by card, accepted an Arabic-digit amount, replaced it with a mixed French/Arabic correction, rejected both stale cards, and posted one 55 DT payment under concurrent confirmation. The Chromium assistant posted one reviewed expense on retry. The first browser run hit a development hydration exception.
- The populated PostgreSQL rehearsal preserved 10 synthetic schools, 20 students, 17 payments, 228 tool calls and 1,240 DT in total payments. It used a local multi-school clone. A production-like snapshot with representative volume, data anomalies and role grants was unavailable.
- Android Debug Bridge found no attached device. The installed emulator had no configured Android Virtual Device. Native Android execution is still pending.
- Two focused end-to-end workflows passed on the successful run. They are insufficient to establish 95% completion on a representative cohort. A larger fresh end-to-end evaluation is still a release gate.

Telegram remains disabled. No production configuration, selected model, schema or deployment changed.
