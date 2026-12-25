import { caseInput, gradeDecision, plannerCorpus } from './plannerCases';
import { classifyFollowup, type PlannerModel } from '../plannerProvider';
import { unitPrices } from '../usage';

type Group = ReturnType<typeof plannerCorpus>['groups'][number];
export const deadlineMs = 3500;

// Sample each template before testing near-duplicates. Within a pass,
// alternate languages and intents in a reproducible order.
export function orderedInputs() {
  const buckets = new Map<string,Group[]>();
  const { groups } = plannerCorpus();
  for (const group of groups) {
    const [source, first, second] = group[0].id.split('-');
    const template = source + '-' + (source === 'p6' ? second : first);
    const list = buckets.get(template) ?? [];
    list.push(group);
    buckets.set(template, list);
  }
  const order: Group[] = [];
  for (let i = 0; order.length < groups.length; i++) {
    const pass = [...buckets.values()].flatMap(rows => rows[i] ? [rows[i]] : []);
    let seed = 659 + i;
    for (let j = pass.length - 1; j > 0; j--) {
      seed = (seed * 16807) % 2147483647;
      const k = seed % (j + 1);
      [pass[j], pass[k]] = [pass[k], pass[j]];
    }
    order.push(...pass);
  }
  return order;
}

export function reserveUsd(model: PlannerModel) {
  const rate = unitPrices(model);
  if (!rate) throw Error('Unpriced model');
  return (4096 * rate[0] + 400 * rate[1]) / 1e6;
}

export async function sample(model: PlannerModel, group: Group, classify = classifyFollowup, observeMs = deadlineMs) {
  const started = performance.now();
  const signal = AbortSignal.timeout(observeMs);
  let fault: string | undefined;
  let reply: Awaited<ReturnType<typeof classifyFollowup>> | undefined;
  try {
    reply = await classify(model, caseInput(group[0]), { signal, timeout: observeMs });
  } catch (error) {
    const status = (error as { status?: number } | null)?.status;
    fault = signal.aborted ? 'timeout' : Number.isInteger(status) ? 'http-' + status : 'request';
  }
  const elapsed = performance.now() - started;
  if (elapsed > deadlineMs && !fault) fault = 'timeout';
  const decision = reply?.decision ?? null;
  const verdicts = group.map(row => fault ?? gradeDecision(row, decision));
  if (new Set(verdicts).size !== 1) throw Error('Divergent case expectations');
  const usd = reply?.usage.usd ?? null;
  return { model, ms: Math.round(elapsed), observeMs, verdict: verdicts[0], decision,
    input: reply?.usage.input, output: reply?.usage.output, cached: reply?.usage.cached, usd,
    accountedUsd: usd ?? reserveUsd(model) };
}

export type Sample = Awaited<ReturnType<typeof sample>>;
export type Pair = { id: string; index: number; at: string; samples: Sample[] };

function summary(samples: Sample[]) {
  const elapsed = samples.map(s => s.ms).sort((a,b) => a-b);
  const counts: Record<string,number> = {};
  for (const s of samples) counts[s.verdict] = (counts[s.verdict] ?? 0) + 1;
  const unpriced = samples.filter(s => s.usd === null).length;
  const reportedUsd = samples.reduce((n,s) => n + (s.usd ?? 0), 0);
  return { requests: samples.length, counts, unpriced, reportedUsd,
    usdPerCorrect: unpriced || !counts.correct ? null : reportedUsd / counts.correct,
    p50ms: elapsed[Math.ceil(elapsed.length * .50) - 1] ?? null,
    p95ms: elapsed[Math.ceil(elapsed.length * .95) - 1] ?? null };
}

// Join on the actual input, never on completion order. Requests with timeouts
// remain in the denominator. A retry belongs in a separate comparison.
export function comparePairs(pairs: Pair[]) {
  const groups = orderedInputs();
  const byModel = new Map<string,Map<number,Sample>>();
  for (const pair of pairs) {
    if (!groups[pair.index] || pair.id !== groups[pair.index][0].id) throw Error('Unknown or reordered benchmark input');
    for (const s of pair.samples) {
      const rows = byModel.get(s.model) ?? new Map<number,Sample>();
      if (rows.has(pair.index)) throw Error('Duplicate model and input');
      if (!Number.isFinite(s.ms) || s.ms < 0 || (s.usd !== null && (!Number.isFinite(s.usd) || s.usd < 0))) {
        throw Error('Invalid usage result');
      }
      rows.set(pair.index, s);
      byModel.set(s.model, rows);
    }
  }
  const common = groups.map((_,i) => i).filter(i => byModel.size && [...byModel.values()].every(rows => rows.has(i)));
  const comparable = common.filter(i => [...byModel.values()].every(rows =>
    ['correct','unsafe','wrong','missed'].includes(rows.get(i)!.verdict)));
  return {
    matchedInputs: common.length, validInEveryModel: comparable.length,
    models: Object.fromEntries([...byModel].map(([model, rows]) => {
      const languages = new Map<string, Sample[]>();
      const reads: Sample[] = [], deferrals: Sample[] = [];
      const failures: string[] = [];
      for (const [i,s] of rows) {
        const row = groups[i][0];
        (row.expected ? reads : deferrals).push(s);
        if (s.verdict !== 'correct') failures.push(row.id + '/' + s.verdict);
        const entries = languages.get(row.language) ?? [];
        entries.push(s);
        languages.set(row.language, entries);
      }
      return [model, { attempted: summary([...rows.values()]), matched: summary(common.map(i => rows.get(i)!)),
        validMatched: summary(comparable.map(i => rows.get(i)!)),
        expectedReads: summary(reads), expectedDeferrals: summary(deferrals),
        byLanguage: Object.fromEntries([...languages].map(([lang, entries]) => [lang,summary(entries)])), failures }];
    })),
  };
}
