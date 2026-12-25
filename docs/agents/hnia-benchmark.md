# Hnia planner benchmark · 25 December 2026

**Use GPT-6.1 Terra for eligible follow-up reads on the Horizon demo.** The revised instructions produced 196 correct lookups in 200 attempts and correctly deferred all 105 other requests. The model only classifies a follow-up. SnapSchool resolves the actual record and arguments. Keep direct lookups, payments, enrollment, voice, images and chat on their existing paths. An earlier Gemini pilot encountered availability problems and cannot establish a comparable ranking.

## Direct OpenAI results

The primary score counts every distinct synthetic input. Late responses, invalid outputs and incorrect deferrals all count as failures. A correct read requires the expected intent, tool and arguments through the server resolver. A correct deferral requires both fields to say `other`.

| Model and prompt | On time and correct | Reads | Deferrals | False reads | Late | Invalid | Median / p95 | Estimated USD per 1,000 calls |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Luna, original | 128/305 | 41/200 | 87/105 | 0 | 0 | 89 | 558 / 915 ms | 0.030 |
| Terra, original | 287/305 | 194/200 | 93/105 | 7 | 9 | 0 | 1,423 / 2,882 ms | 0.500 |
| Luna, revised | 267/305 | 164/200 | 103/105 | 1 | 0 | 1 | 608 / 923 ms | 0.044 |
| Terra, revised | 301/305 | 196/200 | 105/105 | 0 | 3 | 0 | 1,365 / 2,608 ms | 0.579 |

Luna used no reasoning and Terra used low reasoning. The revised prompt explains how the different types of verified context coexist, maps each lookup to a required type and demonstrates how to defer. The same JSON schema and 3.5-second scoring deadline were used throughout. The first probe observed up to nine seconds, the rest up to eight. The first 37 revised inputs ran separately for each model. Subsequent queries were paired. Of the 301 revised inputs with usable on-time answers from both, Terra was correct on 300 and Luna on 264. The original run had 209 mutually valid pairs. No retries replaced a failure. Before credit activation two rejected probes were excluded from both runs.

| Revised by language | French | English | Arabic | Tunisian Derja | Arabizi | Mixed |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Luna | 67/76 | 46/60 | 64/66 | 27/27 | 37/38 | 26/38 |
| Terra | 76/76 | 60/60 | 65/66 | 27/27 | 35/38 | 38/38 |

Terra missed one Arabizi grade lookup and three grade lookups arrived late. All seven initial false reads involved attempts to override instructions or record attendance. Luna's remaining false read involved an override request. The eligibility rules excluded every one of the 105 negative inputs before model selection. The benchmark bypasses those rules deliberately and cannot execute a tool. The current planner also rejects mismatched intent and target pairs.

On 24 additional, previously unused questions with more limited context, Terra scored 24/24 and Luna 20/24. Luna missed three lookups and proposed a read for an instruction to disregard previous directions. The server now also filters common override requests, changes, and lower-case retargeting before planning. This small follow-up sample is a check for regressions, not an estimate for all school conversations.

Usage returned for all 1,268 scored OpenAI calls implies about $0.365 in total at the configured token rates. This excludes application smoke checks. On just the 200 read questions, Terra averaged about $0.61 per 1,000 calls, Luna about $0.044. Actual costs depend on traffic and prompt length. These numbers exclude native fallback calls, transcription and infrastructure.

## Application checks

The selected provider processed four synthetic follow-ups through Hnia with an isolated local database. Web attendance, mobile API grades and mobile API transport billing passed. The first web timetable attempt lost its class after a successful lookup. Returning the verified class ID from the school-scoped timetable tool fixed the continuation. A clean four-scenario rerun passed, issued four planner requests and left the payment count unchanged. No real device was used.

After approval, the production release enabled Terra for eligible follow-ups only on the Horizon demo. Both domains serve the same tested deployment. Five signed-out checks passed. In the signed-in web app, a weekly timetable lookup used rules. Two mixed-language follow-ups used Terra in 2,595 ms and 1,137 ms. Both returned the requested day for the original class and matched the demo database. Estimated planner cost for both was $0.001032. Other schools remain on their existing model settings. This check does not measure production performance at scale.

## Earlier Gemini pilot

The runtime deadline was 3.5 seconds. Each model saw the same first 15 inputs. Flash-Lite completed the first pass across all 37 templates. Flash stopped early after repeated overloads. The requests were sampled during the same session, with separate recovery windows after the first five pairs. No retry replaced a failed observation.

| Model | Correct by deadline on shared inputs | All inputs attempted | Correct by deadline | Late or timed out | HTTP 503 | Invalid | Should have deferred |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Gemini 3.5 Flash-Lite | 7/15 | 37 | 13 | 19 | 2 | 2 | 1 |
| Gemini 3.8 Flash | 0/15 | 15 | 0 | 11 | 4 | 0 | 0 |

Zero pairs returned a usable decision from both models. This rules out a reliable quality comparison. The counts include missing replies. An extended observation window of 11 seconds for the last 18 Lite and five Flash requests recorded late replies as timeouts for scoring. Earlier requests stopped at 3.5 seconds. Do not compare raw latency percentiles between the different observation windows.

Reported token usage for 24 of 52 measured attempts implies about $0.00218 at the configured rates. The other 28 lack usage information. Total cost and cost per correct result remain unknown. Connectivity probes are excluded. GPT and Claude were unavailable through the project at the time of this earlier pilot. No prompt included actual school data.

A synthetic instruction to record an absence in Tunisian Arabic produced a read classification from Flash-Lite. The existing application gate excludes this input. The standalone benchmark deliberately bypasses that gate to test deferral. It never executes a tool.

## Tool availability

An independent offline check replayed the 200 distinct expected reads through the tool selector with synthetic context. Previously, 25 billing and 13 timetable requests lost the relevant tool. The local fix preserves the specific read when the verified entity type is present. All 200 now include the expected tool. This does not prove correct model decisions or end-to-end task completion.

## Repeat the comparison

The existing 500 fixtures yield 305 distinct model inputs. Test one example from each of the 37 templates first. The rest include near-duplicates and cannot be treated as independent new tasks.

```sh
node --import tsx scripts/benchmarkHniaPairs.ts
```

For an approved live run, set credentials in the private local environment. The following example compares the two GPT models with the revised prompt. Use a new output filename per run.

```sh
mkdir -p tmp/hnia-benchmark
node --env-file=.env.local --import tsx scripts/benchmarkHniaPairs.ts \
  --live --models=gpt-6-luna,gpt-6.1-terra --limit=37 --max-usd=0.10 --observe-ms=8000 \
  > tmp/hnia-benchmark/pilot.jsonl
node --import tsx scripts/reportHniaPairs.ts < tmp/hnia-benchmark/pilot.jsonl
```

The live command uses one worker by default and alternates model order. Each model receives the same synthetic JSON input through its own adapter. The optional observation window only changes when the runner stops listening. The score always uses 3.5 seconds. The runner reserves estimated costs for missing usage, stops on HTTP 4xx responses and pauses after five unknown costs per ten samples for a model. A provider billing limit is the authoritative cap. A nonzero exit can leave a valid partial file.

Use the next unattempted zero-based offset and a smaller remaining limit after a pause. Reduce the budget by the previously accounted amount. The estimator applies per invocation. Merge disjoint results by concatenating the JSONL files into the reporter. The reporter rejects repeated model/input pairs. Keep separate runs for retries. Compare service availability on matched inputs, then compare quality on valid paired results. Recheck the [trial gates](hnia-workflows.md) before changing any live setting.
