import { AsyncLocalStorage } from "node:async_hooks";
import { createHash } from "node:crypto";

// Standard USD per million tokens. A missing rate or missing provider usage
// is an unknown cost, including timeouts. Never count such a call as free.
export const prices = {
  "gemini-3.5-flash-lite": [0.30, 2.50, 0.03],
  "gemini-3.8-flash": [0.75, 3.75, 0.075],
  "gemini-transcribe-1": [1.25, 7.50],
  "gemini-3.5-transcribe": [2, 12],
  "gpt-6-luna": [0.10, 0.50, 0.01, 0.125],
  "gpt-6.1-terra": [1, 5, 0.05, 1.25],
  "claude-haiku-5-5": [0.1, 0.5, 0.01, 0.125],
} as const;

export function unitPrices(model: string, date = new Date()) {
  if (!Object.hasOwn(prices, model)) return;
  if (model === "gemini-3.8-flash" && date >= new Date("2027-01-01T00:00:00Z")) return [1.50, 7.50, 0.15];
  return prices[model as keyof typeof prices];
}

const count = (value: unknown) => typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : undefined;

export function tokenUsage(model: string, metadata: unknown) {
  const raw = (metadata ?? {}) as Record<string, unknown>;
  const details = raw.input_tokens_details as Record<string, unknown> | undefined;
  const cached = count(raw.cachedContentTokenCount ?? raw.cache_read_input_tokens ?? details?.cached_tokens) ?? 0;
  const writes = count(raw.cache_creation_input_tokens ?? details?.cache_write_tokens) ?? 0;
  const prompt = count(raw.promptTokenCount ?? raw.input_tokens ?? raw.total_input_tokens);
  const total = count(raw.totalTokenCount);
  const output = total !== undefined && prompt !== undefined && total >= prompt ? total - prompt :
    count(raw.output_tokens ?? raw.total_output_tokens) ?? (count(raw.candidatesTokenCount) !== undefined
      ? Number(raw.candidatesTokenCount) + (count(raw.thoughtsTokenCount) ?? 0) : undefined);
  const input = prompt === undefined ? undefined : model.startsWith("claude-") ? prompt + cached + writes : prompt;
  const rate = unitPrices(model);
  const usd = !rate || input === undefined || output === undefined || cached + writes > input ||
    (cached && !rate[2]) || (writes && !rate[3]) ? null :
    ((input - cached - writes) * rate[0] + output * rate[1] + cached * (rate[2] ?? 0) + writes * (rate[3] ?? 0)) / 1e6;
  return { input, output, cached, writes, usd };
}

type Operation = "planner" | "escalation" | "chat" | "voice" | "image";
type Attempt = ReturnType<typeof tokenUsage> & { model: string; operation: Operation; ms: number; ok: boolean };
type Turn = { attempts: Attempt[]; limit: number; route: string; domain?: string; tools?: number; contextChars?: number };
const turns = new AsyncLocalStorage<Turn>();

export function routeUsage(route: string, domain?: string, tools?: number, contextChars?: number) {
  const current = turns.getStore();
  if (current) Object.assign(current, { route, domain, tools, contextChars });
}

export async function measuredCall<T>(model: string, operation: Operation, run: () => Promise<T>, usage: (result: T) => unknown): Promise<T> {
  const current = turns.getStore();
  if (!current) return run();
  if (current.attempts.length >= current.limit) throw new Error("Hnia model call limit reached");
  const entry: Attempt = { model, operation, ms: 0, ok: false, ...tokenUsage(model, undefined) };
  current.attempts.push(entry);
  const start = performance.now();
  try {
    const result = await run();
    Object.assign(entry, tokenUsage(model, usage(result)), { ok: true });
    return result;
  } finally {
    entry.ms = Math.round(performance.now() - start);
  }
}

export async function measureTurn<T>(school: string, source: "mobile" | "web", operation: "chat" | "voice", run: () => Promise<T>) {
  const start = performance.now();
  const turn: Turn = { attempts: [], route: operation === "chat" ? "rules" : "voice",
    limit: Math.min(6, Math.max(1, Number.parseInt(process.env.HNIA_MAX_MODEL_CALLS || "", 10) || 4)) };
  return turns.run(turn, async () => {
    let outcome = "error";
    let tool: string | undefined;
    try {
      const result = await run();
      if (typeof result === "object" && result !== null) {
        outcome = "success" in result && !result.success ? "rejected" :
          "pendingConfirmation" in result && result.pendingConfirmation ? "proposal" : "answered";
        if ("executedTool" in result && typeof result.executedTool === "string" && /^[a-z_]{1,64}$/.test(result.executedTool)) tool = result.executedTool;
      } else outcome = result ? "answered" : "empty";
      return result;
    } finally {
      const schoolKey = createHash("sha256").update("hnia-usage:" + school).digest("hex").slice(0, 20);
      console.info(JSON.stringify({ event: "hnia.usage", schoolKey, source, outcome, tool, ...turn,
        ms: Math.round(performance.now() - start), at: new Date().toISOString() }));
    }
  });
}
