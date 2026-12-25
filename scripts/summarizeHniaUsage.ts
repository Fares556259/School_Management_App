import { createInterface } from 'node:readline';
import { z } from 'zod';

const label = z.string().regex(/^[a-z0-9._-]{1,80}$/i);
const usage = z.object({
  event: z.literal('hnia.usage'), schoolKey: z.string().regex(/^[a-f0-9]{20}$/),
  source: z.enum(['web', 'mobile']), route: label, domain: label.optional(), tool: label.optional(),
  outcome: label, ms: z.number().nonnegative(),
  attempts: z.array(z.object({
    model: label, operation: label, usd: z.number().nonnegative().nullable(), ok: z.boolean(), ms: z.number().nonnegative(),
    input: z.number().optional(), output: z.number().optional(), cached: z.number().optional(),
  })),
});

async function summarize() {
  type Row = ReturnType<typeof usage.parse>;
  const totals = new Map<string, { count: number; latency: number[]; knownUsd: number; unknown: number;
    input: number; output: number; cached: number; calls: number; failedCalls: number; noCalls: number }>();
  const add = (key: string, ms: number, attempts: Row['attempts']) => {
    const s = totals.get(key) ?? { count: 0, latency: [], knownUsd: 0, unknown: 0,
      input: 0, output: 0, cached: 0, calls: 0, failedCalls: 0, noCalls: 0 };
    s.count++;
    s.latency.push(ms);
    if (!attempts.length) s.noCalls++;
    for (const a of attempts) {
      s.calls++;
      if (!a.ok) s.failedCalls++;
      if (a.usd === null) s.unknown++;
      else s.knownUsd += a.usd;
      s.input += a.input ?? 0;
      s.output += a.output ?? 0;
      s.cached += a.cached ?? 0;
    }
    totals.set(key, s);
  };
  let skipped = 0;
  for await (const line of createInterface({ input: process.stdin })) {
    if (!line.includes('hnia.usage')) continue;
    try {
      const outer = JSON.parse(line);
      const row = usage.parse(typeof outer.message === 'string' ? JSON.parse(outer.message) : outer);
      for (const key of ['total', 'school/' + row.schoolKey, 'source/' + row.source, 'route/' + row.route,
        'task/' + (row.tool ?? row.domain ?? row.route), 'outcome/' + row.outcome]) add(key, row.ms, row.attempts);
      for (const attempt of row.attempts) add('model/' + attempt.model + '/' + attempt.operation, attempt.ms, [attempt]);
    } catch { skipped++; }
  }
  if (!totals.size) process.exitCode = 1;
  console.log(JSON.stringify({ skipped, groups: Object.fromEntries([...totals].map(([key, { latency, ...s }]) => {
    latency.sort((a,b) => a-b);
    return [key, { ...s, p50ms: latency[Math.ceil(s.count * .5)-1], p95ms: latency[Math.ceil(s.count * .95)-1],
      usdPerEntry: s.unknown ? null : s.knownUsd / s.count }];
  })) }, null, 2));
}
void summarize();
