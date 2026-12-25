import { createInterface } from 'node:readline';
import { comparePairs, type Pair } from '../src/lib/agent/evals/pairedPlanner';

async function report() {
  const rows: Pair[] = [];
  for await (const line of createInterface({ input: process.stdin })) {
    if (!line.trim()) continue;
    rows.push(JSON.parse(line) as Pair);
  }
  if (!rows.length) throw Error('No samples');
  console.log(JSON.stringify(comparePairs(rows), null, 2));
}

report().catch(() => {
  console.error('Expected nonempty benchmark JSONL without duplicate model/input pairs.');
  process.exitCode = 1;
});
