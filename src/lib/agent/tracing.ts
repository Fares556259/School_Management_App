import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';

type Stage = 'intent' | 'model' | 'tool' | 'database' | 'response' | 'confirmation';
const traceContext = new AsyncLocalStorage<string>();

export function traceTurn<T>(work: () => Promise<T>) {
  return traceContext.run(randomUUID(), work);
}

export async function traceStage<T>(stage: Stage, work: () => Promise<T>, operation?: string): Promise<T> {
  const traceId = traceContext.getStore();
  if (!traceId) return work();
  const start = performance.now();
  let outcome = 'failed';
  try {
    const result = await work();
    outcome = result && typeof result === 'object' && 'success' in result && result.success === false ? 'rejected' : 'ok';
    return result;
  } finally {
    console.info(JSON.stringify({ event: 'hnia.runtime', traceId, stage, operation, outcome,
      latencyMs: Math.round(performance.now() - start) }));
  }
}
