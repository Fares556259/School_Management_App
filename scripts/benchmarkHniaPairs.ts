import { isPlannerModel, plannerKey, type PlannerModel } from '../src/lib/agent/plannerProvider';
import { orderedInputs, reserveUsd, sample, type Pair } from '../src/lib/agent/evals/pairedPlanner';

const argv = process.argv.slice(2);
const get = (name: string) => argv.find(s => s.startsWith('--' + name + '='))?.split('=')[1];

async function main() {
  const inputs = orderedInputs();
  if (!argv.includes('--live')) {
    console.log(JSON.stringify({ distinct: inputs.length, cases: inputs.flat().length, providerCalls: 0 }));
    return;
  }
  const models = [...new Set(get('models')?.split(',') ?? [])];
  const budget = Number(get('max-usd'));
  const offset = Number(get('offset') ?? 0);
  const limit = Number(get('limit'));
  const observeMs = Number(get('observe-ms') ?? 3500);
  const workers = Number(get('workers') ?? 1);
  if (models.length < 1 || !models.every(isPlannerModel) || !Number.isFinite(budget) || budget <= 0 ||
      !Number.isInteger(observeMs) || observeMs < 3500 || observeMs > 12000 || ![1,2,3].includes(workers) || !Number.isInteger(offset) || offset < 0 ||
      !Number.isInteger(limit) || limit < 1 || offset + limit > inputs.length) throw Error('Invalid comparison settings');
  if (!models.every(model => plannerKey(model))) throw Error('Missing credentials');
  const reservation = models.reduce((n, m) => n + reserveUsd(m), 0);
  let spent = 0, stopped = '';
  const recent = new Map<PlannerModel,boolean[]>();
  for (let i = offset; i < offset + limit; i += workers) {
    const batch = inputs.slice(i, Math.min(i + workers, offset + limit));
    if (spent + batch.length * reservation > budget) { stopped = 'estimated budget'; break; }
    const pairs = await Promise.all(batch.map(async (group, j): Promise<Pair> => {
      const index = i + j;
      const at = new Date().toISOString();
      const order = index % 2 ? [...models].reverse() : models;
      const samples = await Promise.all(order.map(model => sample(model, group, undefined, observeMs)));
      return { id: group[0].id, index, at, samples };
    }));
    for (const pair of pairs) {
      console.log(JSON.stringify(pair));
      for (const result of pair.samples) {
        spent += result.accountedUsd;
        const history = [...(recent.get(result.model) ?? []), result.usd === null].slice(-10);
        recent.set(result.model, history);
        if (result.verdict.startsWith('http-4') || (result.usd === null && result.decision)) stopped = result.verdict;
        if (history.filter(Boolean).length >= 5) stopped = 'provider failures';
      }
    }
    if (stopped) break;
  }
  console.error(JSON.stringify({ stopped: stopped || undefined, accountedUsd: spent }));
  if (stopped) process.exitCode = 1;
}
main().catch(error => {
  console.error(error instanceof Error ? error.message : 'Comparison failed');
  process.exitCode = 1;
});
