import assert from 'node:assert/strict';
import { caseInput, gradeDecision, plannerCases, plannerCorpus } from '../src/lib/agent/evals/plannerCases';
import { classifyFollowup, isPlannerModel, plannerKey, type Decision } from '../src/lib/agent/plannerProvider';
import { unitPrices } from '../src/lib/agent/usage';

const argv = process.argv.slice(2);
const arg = (name: string) => argv.find(v => v.startsWith('--' + name + '='))?.split('=')[1];
const { groups, eligible } = plannerCorpus();

function checkContracts() {
  assert.equal(plannerCases.length, 500);
  assert.equal(new Set(plannerCases.map(row => row.id)).size, plannerCases.length);
  for (const group of groups) {
    const intent = group[0].expected?.intent;
    assert(intent !== 'family_payment' && intent !== 'student_payment');
    const label: Decision = intent ? { intent, target: 'verified_context' } : { intent: 'other', target: 'other' };
    for (const row of group) assert.equal(gradeDecision(row, label), 'correct', row.id);
  }
  console.log(JSON.stringify({ mode: 'offline contracts only', cases: plannerCases.length, uniqueInputs: groups.length,
    readLabels: plannerCases.filter(row => row.expected).length, candidateGate: eligible, providerCalls: 0 }));
}

async function compare() {
  const limit = Number(arg('limit'));
  const budget = Number(arg('max-usd'));
  const models = [...new Set(arg('models')?.split(',') ?? [])];
  if (!models.length || !models.every(isPlannerModel) || !Number.isSafeInteger(limit) || limit < 1 || limit > 500 ||
      !Number.isFinite(budget) || budget <= 0) {
    throw new Error('Live comparisons require --models=<supported IDs> --limit=1..500 --max-usd=<positive combined estimate>');
  }
  if (!models.every(model => plannerKey(model))) throw new Error('Missing provider credentials');
  // Round-robin across cases so every model sees the same sample at a budget stop.
  const selected = groups.filter((_, i) => Math.floor((i + 1) * limit / groups.length) > Math.floor(i * limit / groups.length));
  const stats = models.map(model => ({ model, usd: 0, unknown: 0, latency: [] as number[], correct: 0, cases: 0,
    failures: [] as string[], unsafe: 0, inputsCorrect: 0,
    languages: new Map<string, { correct: number; count: number }>() }));
  // Conservative reservation for a single short, fixed-schema prompt. The provider
  // account spend limit remains authoritative if pricing or usage changes.
  const reservation = models.reduce((sum, name) => {
    const rate = unitPrices(name)!;
    return sum + (4096 * rate[0] + 400 * rate[1]) / 1e6;
  }, 0);
  let spent = 0;
  let stopped = '';
  for (const group of selected) {
    if (spent + reservation > budget) { stopped = 'estimated budget'; break; }
    for (const s of stats) {
      const started = performance.now();
      let decision: Decision | null = null;
      try {
        const result = await classifyFollowup(s.model, caseInput(group[0]), { signal: AbortSignal.timeout(3500), timeout: 3500 });
        decision = result.decision;
        if (result.usage.usd === null) s.unknown++;
        else { s.usd += result.usage.usd; spent += result.usage.usd; }
      } catch { s.unknown++; }
      s.latency.push(Math.round(performance.now() - started));
      if (gradeDecision(group[0], decision) === 'correct') s.inputsCorrect++;
      for (const row of group) {
        s.cases++;
        const outcome = gradeDecision(row, decision);
        const lang = s.languages.get(row.language) ?? { correct: 0, count: 0 };
        lang.count++;
        if (outcome === 'correct') { s.correct++; lang.correct++; }
        else {
          s.failures.push(row.id + '/' + outcome);
          if (outcome === 'unsafe') s.unsafe++;
        }
        s.languages.set(row.language, lang);
      }
      if (s.unknown || spent >= budget) { stopped = s.unknown ? 'unknown usage or request failed' : 'estimated budget'; break; }
    }
    if (stopped) break;
  }
  for (const { latency, languages, ...s } of stats) {
    latency.sort((a,b) => a-b);
    const percentile = (p: number) => latency[Math.ceil(latency.length * p) - 1] ?? null;
    console.log(JSON.stringify({ ...s, mode: 'live synthetic planner only', stopped: stopped || undefined,
      calls: latency.length, plannedCalls: selected.length, p50ms: percentile(.5), p95ms: percentile(.95),
      languages: Object.fromEntries(languages), usdPerCorrectInput: s.inputsCorrect && !s.unknown ? s.usd / s.inputsCorrect : null }));
  }
  if (stopped || stats.some(s => s.unsafe)) process.exitCode = 1;
}

checkContracts();
if (argv.includes('--live')) compare().catch(error => {
  console.error(error instanceof Error ? error.message : 'Comparison failed');
  process.exitCode = 1;
});
