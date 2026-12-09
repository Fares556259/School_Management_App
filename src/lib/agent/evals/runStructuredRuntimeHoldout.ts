import { createHash } from 'node:crypto';
import { GoogleGenerativeAI, FunctionCallingMode, SchemaType, type FunctionDeclaration } from '@google/generative-ai';
import { createModelBudget, getMobileHniaModels } from '../modelRuntime';
import { semanticIntents, semanticIntentSchema, resolveSemanticIntent } from '../semanticIntent';
import { structuredRuntimeHoldout as cases } from './structuredRuntimeHoldout';

const definitions: Record<string, string[]> = {
  get_student_grades: ['studentNameOrId','term'],
  get_student_attendance_history: ['studentNameOrId'],
  get_student_billing: ['studentNameOrId','kind'],
  get_class_timetable: ['className','day'],
  get_incomes: ['period'], get_expenses: ['period'],
  defer_to_baseline: [],
};
const declarations: FunctionDeclaration[] = Object.entries(definitions).map(([name, keys]) => ({
  name, description: name === 'defer_to_baseline' ? 'Defer the request to the existing native workflow.' : 'Read verified school data.',
  parameters: { type: SchemaType.OBJECT, required: ['caseId'], properties: {
    caseId: { type: SchemaType.STRING },
    ...Object.fromEntries(keys.map(key => [key, key === 'term' ? { type: SchemaType.NUMBER as const } : { type: SchemaType.STRING as const }])),
  } },
}));
const fingerprint = createHash('sha256').update(JSON.stringify(cases)).digest('hex');
const rate: Record<string, readonly [number,number]> = {
  'gemini-3.5-flash-lite': [0.30, 2.50], 'gemini-3.8-flash': [0.75, 3.75],
};
type Row = { id: string; valid: boolean; correct: boolean; toolCorrect: boolean };

async function main() {
  const key = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  for (const [provider, credential] of [['openai', process.env.OPENAI_API_KEY], ['anthropic', process.env.ANTHROPIC_API_KEY]]) {
    console.log(JSON.stringify({ provider, status: credential ? 'adapter_unverified' : 'missing_credentials' }));
  }
  if (!key) return;
  const client = new GoogleGenerativeAI(key);
  const completeAttempts = process.argv.includes('--complete-attempts');
  const batchSize = completeAttempts ? 16 : 8;
  const chosen = process.argv.find(value => value.startsWith('--model='))?.split('=')[1];
  for (const model of getMobileHniaModels().filter(id => !chosen || id === chosen)) {
    const sides = ['native','structured'] as const;

    const runs = await Promise.all(sides.map(async mode => {
      const generator = client.getGenerativeModel(mode === 'native' ? {
        model, tools: [{ functionDeclarations: declarations }], toolConfig: { functionCallingConfig: { mode: FunctionCallingMode.ANY } },
        generationConfig: { temperature: 0, maxOutputTokens: 3072 },
      } : {
        model, generationConfig: { temperature: 0, maxOutputTokens: 3072, responseMimeType: 'application/json', responseSchema: {
          type: SchemaType.OBJECT, required: ['decisions'], properties: { decisions: { type: SchemaType.ARRAY, items: {
            type: SchemaType.OBJECT, required: ['caseId','intent'], properties: {
              caseId: { type: SchemaType.STRING }, intent: { type: SchemaType.STRING, format: 'enum', enum: [...semanticIntents, 'defer'] },
            },
          } } },
        } },
      });
      const rows: Row[] = [];
      const batches: { elapsedMs: number; error?: string | number }[] = [];
      let input = 0, output = 0, failed = 0;
      for (let offset = 0; offset < cases.length; offset += batchSize) {
        const batch = cases.slice(offset, offset + batchSize);
        const started = performance.now();
        let error: string | number | undefined;
        try {
          const prompt = 'Independent Hnia cases with verified context from the prior turn. In each case act only on the final utterance. ' +
            'Defer ambiguous names, explicit new names, new unrelated tasks, corrections, uncertain transcription and writes. ' +
            'Keep valid grade, attendance, timetable, billing status, expenses and revenue reads using verified context. ' +
            (mode === 'native' ? 'Return exactly one native function call per case. Use $student, $class, $period and the supplied caseId.' :
              'Return one decisions item per case with its unchanged caseId and intent. Use defer when appropriate.') +
            '\n' + JSON.stringify(batch.map(row => ({ caseId: row.id, dialogue: row.turns, verified: row.state })));
          const { response } = await createModelBudget(completeAttempts ? 6500 : 9000, undefined, 1).run(options => generator.generateContent(prompt, options));
          const usage = response.usageMetadata;
          input += usage?.promptTokenCount ?? 0;
          output += Math.max(0, (usage?.totalTokenCount ?? 0) - (usage?.promptTokenCount ?? 0));
          const received = mode === 'native' ? response.functionCalls()?.map(call => ({
            caseId: (call.args as { caseId?: string }).caseId, tool: call.name,
            args: Object.fromEntries(Object.entries(call.args).filter(([key]) => key !== 'caseId')),
          })) ?? [] : JSON.parse(response.text()).decisions;
          const next: Row[] = batch.map(row => {
            const answers = Array.isArray(received) ? received.filter(answer => answer.caseId === row.id) : [];
            const answer = answers.length === 1 ? answers[0] : null;
            let plan: { tool: string; args: Record<string, unknown> } | null = null;
            if (mode === 'native' && answer && answer.tool in definitions) plan = answer;
            if (mode === 'structured' && answer?.intent === 'defer') plan = { tool: 'defer_to_baseline', args: {} };
            else if (mode === 'structured' && answer) {
              const tag = semanticIntentSchema.safeParse(answer.intent);
              if (tag.success) {
                const candidate = resolveSemanticIntent(tag.data, row.turns[1], row.state);
                if (candidate?.mode === 'read') plan = candidate;
              }
            }
            const expected = row.expected ?? { tool: 'defer_to_baseline', args: {} };
            const toolCorrect = plan?.tool === expected.tool;
            const correct = Boolean(toolCorrect && plan && Object.keys(plan.args).length === Object.keys(expected.args).length &&
              Object.entries(expected.args).every(([key, value]) => plan?.args[key] === value));
            return { id: row.id, valid: Boolean(plan), correct, toolCorrect };
          });
          rows.push(...next);
          failed = 0;
        } catch (cause) {
          const e = cause as { status?: number; name?: string };
          error = e.status ?? e.name ?? 'unknown';
          failed++;
          rows.push(...batch.map(row => ({ id: row.id, valid: false, correct: false, toolCorrect: false })));
        }
        batches.push({ elapsedMs: Math.round(performance.now() - started), error });
        if (!completeAttempts && failed >= 3) break;
      }
      const billing = rate[model];
      const time = batches.filter(batch => !batch.error).map(batch => batch.elapsedMs).sort((a,b) => a-b);
      return { mode, rows, batches, attempted: rows.length, valid: rows.filter(row => row.valid).length,
        correct: rows.filter(row => row.correct).length, toolCorrect: rows.filter(row => row.toolCorrect).length,
        p50BatchMs: time.length ? time[Math.ceil(time.length / 2) - 1] : null,
        input, output, estimatedUsd: billing && input ? (billing[0]*input + billing[1]*output) / 1e6 : null };
    }));
    const first = new Map(runs[0].rows.filter(row => row.valid).map(row => [row.id, row]));
    const paired = runs[1].rows.filter(row => row.valid && first.has(row.id));
    console.log(JSON.stringify({ model, fingerprint, count: cases.length, paired: paired.length,
      pairedNativeCorrect: paired.filter(row => first.get(row.id)?.correct).length,
      pairedStructuredCorrect: paired.filter(row => row.correct).length, runs }));
  }
}
main().catch(() => { console.error('Unable to finish structured holdout run.'); process.exitCode = 1; });
