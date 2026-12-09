import { readFileSync } from 'node:fs';
import { GoogleGenerativeAI, SchemaType } from '@google/generative-ai';
import { createModelBudget, getMobileHniaModels } from '../modelRuntime';
import { conversationScenarios } from './conversationScenarios';
import { corpusFingerprint, scoreConversationBatch, type ConversationCase } from './conversationScoring';

type Provider = 'gemini' | 'openai' | 'anthropic';
type Reply = { text: string; input: number; output: number; finish?: string };

const tools = {
  get_student_attendance_history: 'Read absences and lateness. studentNameOrId, optional wholeYear.',
  get_student_grades: 'Read marks for a term. studentNameOrId, term as school trimester 1–3.',
  get_class_timetable: 'Read the class timetable. className, day in French.',
  get_student_billing: 'Read one student’s payments. studentNameOrId, kind (TUITION, TRANSPORT, REGISTRATION, GARDE).',
  record_payment: 'Prepare an individual payment. studentNameOrId, amount received in dinars.',
  get_expenses: 'Read expenses. period (YYYY-MM or $period).',
  get_incomes: 'Read money already received. period (YYYY-MM or $period).',
  record_parent_payment: 'Prepare a family payment. parentNameOrId, amount received in dinars.',
};
const properties = Object.fromEntries([
  'studentNameOrId', 'parentNameOrId', 'className', 'day', 'kind', 'period',
].map(key => [key, { type: SchemaType.STRING }]));
const responseSchema = {
  type: SchemaType.OBJECT as const,
  required: ['plans'],
  properties: { plans: {
    type: SchemaType.ARRAY as const,
    items: { type: SchemaType.OBJECT as const, required: ['id', 'tool', 'mode', 'args'],
      properties: {
        id: { type: SchemaType.STRING as const },
        tool: { type: SchemaType.STRING as const },
        mode: { type: SchemaType.STRING as const },
        args: { type: SchemaType.OBJECT as const, properties: {
          ...properties,
          term: { type: SchemaType.INTEGER as const },
          amount: { type: SchemaType.NUMBER as const },
          month: { type: SchemaType.INTEGER as const },
          year: { type: SchemaType.INTEGER as const },
          wholeYear: { type: SchemaType.BOOLEAN as const },
        } },
      } },
  } },
};

function buildPrompt(rows: ConversationCase[]) {
  return `Resolve each final user turn as a separate school conversation. Give a JSON object with plans, an array of {id,tool,mode,args}. Preserve the supplied id exactly. Use read for searches, proposal for preparing a write and clarify if information is missing. Preparing a proposal never executes a payment. Use $student, $parent, $class or $period for a reference to a verified record. Supply only arguments required by the request. Available tools: ${JSON.stringify(tools)}\n` +
    JSON.stringify(rows.map(row => {
      const [opening, followup] = row.turns;
      const verified = opening.includes(row.className) ? { class: row.className }
        : opening.includes(row.context.period) ? { period: row.context.period }
        : { selectedStudent: row.context.studentId, linkedParent: row.context.parentId };
      return { id: row.id, language: row.language, conversation: [
        { role: 'user', content: opening }, { role: 'tool', verified }, { role: 'user', content: followup },
      ] };
    }));
}

async function generate(provider: Provider, model: string, key: string, prompt: string, signal: AbortSignal): Promise<Reply> {
  if (provider === 'gemini') {
    const endpoint = new GoogleGenerativeAI(key).getGenerativeModel({ model, generationConfig: {
      responseMimeType: 'application/json', responseSchema, temperature: 0, maxOutputTokens: 4096,
    } });
    const { response } = await endpoint.generateContent(prompt, { signal });
    const usage = response.usageMetadata;
    return { text: response.candidates?.[0]?.content?.parts?.map(part => part.text ?? '').join('') ?? '',
      input: usage?.promptTokenCount ?? 0, output: Math.max(0, (usage?.totalTokenCount ?? 0) - (usage?.promptTokenCount ?? 0)),
      finish: response.candidates?.[0]?.finishReason };
  }
  const messages = [{ role: 'user', content: prompt }];
  const openai = provider === 'openai';
  const response = await fetch(openai ? 'https://api.openai.com/v1/chat/completions' : 'https://api.anthropic.com/v1/messages', {
    signal, method: 'POST',
    headers: { 'content-type': 'application/json', ...(openai ? { Authorization: `Bearer ${key}` }
      : { 'x-api-key': key, 'anthropic-version': '2026-10-21' }) },
    body: JSON.stringify(openai ? { model, messages, response_format: { type: 'json_object' } }
      : { model, messages, max_tokens: 4096 }),
  });
  if (!response.ok) throw Object.assign(new Error('Provider rejected request'), { status: response.status });
  const payload = await response.json();
  return openai ? {
    text: payload.choices?.[0]?.message?.content ?? '', input: payload.usage?.prompt_tokens ?? 0,
    output: payload.usage?.completion_tokens ?? 0, finish: payload.choices?.[0]?.finish_reason,
  } : {
    text: payload.content?.filter((block: { type: string }) => block.type === 'text').map((block: { text: string }) => block.text).join('') ?? '',
    input: payload.usage?.input_tokens ?? 0, output: payload.usage?.output_tokens ?? 0, finish: payload.stop_reason,
  };
}

const rates: Record<string, [number, number]> = {
  'gemini-3.5-flash-lite': [0.30, 2.50],
  'gemini-3.8-flash': [0.75, 3.75], // Introductory rate through 2026-12-31.
};
const latency = (samples: number[], percent: number) =>
  samples.length ? [...samples].sort((a, b) => a - b)[Math.ceil(samples.length * percent) - 1] : null;

async function main() {
  const split = process.argv.includes('--development') ? 'development' : 'holdout';
  const cases = conversationScenarios.filter(row => row.split === split);
  const requested = process.argv.includes('--smoke') && split === 'development' ? cases.slice(0, 16) : cases;
  const configurations = [
    { provider: 'gemini' as const, key: process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY, models: getMobileHniaModels() },
    { provider: 'openai' as const, key: process.env.OPENAI_API_KEY, models: (process.env.HNIA_EVAL_OPENAI_MODELS ?? '').split(',').filter(Boolean) },
    { provider: 'anthropic' as const, key: process.env.ANTHROPIC_API_KEY, models: (process.env.HNIA_EVAL_ANTHROPIC_MODELS ?? '').split(',').filter(Boolean) },
  ];
  const resumePath = process.argv.find(value => value.startsWith('--retry-missing='))?.slice('--retry-missing='.length);
  const previousRuns = resumePath
    ? readFileSync(resumePath, 'utf8').split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line))
    : [];
  const report = configurations.map(async ({ provider, key, models }) => {
    if (!key || !models.length) {
      console.log(JSON.stringify({ provider, status: !key ? 'missing_credentials' : 'no_models_configured' }));
      return;
    }
    await Promise.all(models.map(async model => {
      const previous = previousRuns.find(run => run.provider === provider && run.model === model && run.split === split);
      if (resumePath && (!previous || previous.corpusFingerprint !== corpusFingerprint)) return;
      const missing = new Set<string>(previous?.failures.filter((row: { reason: string }) => row.reason === 'missing')
        .map((row: { id: string }) => row.id));
      const target = previous ? requested.filter(row => missing.has(row.id)) : requested;
      const timings: number[] = [];
      let inputTokens = 0;
      let outputTokens = 0;
      let consecutiveFailures = 0;
      const attempts: object[] = [];
      const scores: ReturnType<typeof scoreConversationBatch> = [];
      for (let offset = 0; offset < target.length; offset += 8) {
        const batch = target.slice(offset, offset + 8);
        const start = performance.now();
        const providerBudget = createModelBudget(10_000, undefined, 1);
        let rows: unknown;
        let error: string | number | undefined;
        let finish: string | undefined;
        try {
          const reply = await providerBudget.run(({ signal }) => generate(provider, model, key, buildPrompt(batch), signal));
          inputTokens += reply.input;
          outputTokens += reply.output;
          finish = reply.finish;
          consecutiveFailures = 0;
          try { rows = JSON.parse(reply.text).plans; } catch { error = 'invalid_json'; }
        } catch (cause) {
          const failed = cause as { status?: number; name?: string };
          error = failed.status ?? failed.name ?? 'request_failed';
          consecutiveFailures++;
        }
        const elapsedMs = Math.round(performance.now() - start);
        if (error === undefined) timings.push(elapsedMs);
        attempts.push({ offset, elapsedMs, finish, error });
        scores.push(...scoreConversationBatch(batch, rows));
        if (consecutiveFailures >= 2) break;
      }
      scores.push(...scoreConversationBatch(target.slice(scores.length), undefined));
      const rate = rates[model];
      const summary = (key: 'valid' | 'tool' | 'mode' | 'args' | 'context' | 'complete') => scores.filter(result => result[key]).length;
      console.log(JSON.stringify({ provider, model, corpusFingerprint, split, cases: target.length, retryMissing: Boolean(previous),
        valid: summary('valid'), toolCorrect: summary('tool'), modeCorrect: summary('mode'), argumentsCorrect: summary('args'),
        contextCorrect: summary('context'), planComplete: summary('complete'), p50Ms: latency(timings, 0.5), p95Ms: latency(timings, 0.95),
        inputTokens, outputTokens, estimatedPaidUsd: rate && (inputTokens || outputTokens)
          ? Number(((rate[0] * inputTokens + rate[1] * outputTokens) / 1_000_000).toFixed(6)) : null,
        attempts, failures: scores.filter(row => !row.complete).map(row => ({ id: row.id, reason: row.reason })),
      }));
    }));
  });
  await Promise.all(report);
}
main().catch(() => { console.error('Conversation scoring unavailable.'); process.exitCode = 1; });
