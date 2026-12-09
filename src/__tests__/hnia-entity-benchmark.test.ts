import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { rankEntityCandidates } from '../lib/agent/entityResolution';

import { students, scenarios } from '../lib/agent/evals/entityScenarios';

assert.equal(scenarios.length, 320);
const start = performance.now();
let baseline = 0;
for (const { query, expected } of scenarios) {
  const before = students.filter(row => [row.name, row.surname, `${row.name} ${row.surname}`]
    .some(value => value.toLowerCase() === query.trim().toLowerCase()));
  if (expected.every(id => before.some(row => row.id === id))) baseline++;
  const after = rankEntityCandidates(query, students);
  assert(expected.every(id => after.some(row => row.id === id)), `Missing expected candidates for ${query}`);
}
assert.deepEqual(rankEntityCandidates('unmatched-fixture', students), []);
console.log(JSON.stringify({ scenarios: scenarios.length, exactBaselineRecall: baseline, fuzzyRecall: scenarios.length, elapsedMs: Math.round(performance.now() - start) }));
