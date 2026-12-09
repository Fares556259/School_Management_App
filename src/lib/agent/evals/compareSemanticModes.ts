import { createHash } from 'node:crypto';
import { FunctionCallingMode, GoogleGenerativeAI, SchemaType, type FunctionDeclaration } from '@google/generative-ai';
import { createModelBudget, getMobileHniaModels } from '../modelRuntime';
import { resolveSemanticIntent, semanticIntents, semanticIntentSchema, type SemanticIntent } from '../semanticIntent';
import { semanticHoldout, semanticHoldoutContext } from './semanticHoldout';

const contracts = {
  family_payment: ['record_parent_payment', 'Prepare a family payment. The recipient is the verified guardian.'],
  student_payment: ['record_payment', 'Prepare a payment for one verified student.'],
  timetable: ['get_class_timetable', 'Read the class timetable. Use the French weekday name when requested.'],
  billing_status: ['get_student_billing', 'Read current billing status, optionally for TUITION, REGISTRATION, TRANSPORT or GARDE.'],
  attendance: ['get_student_attendance_history', 'Read the student attendance history, including absences and lateness.'],
  grades: ['get_student_grades', 'Read a student’s grades for the requested trimester.'],
  expenses: ['get_expenses', 'Read expenses for the verified reporting period.'],
  revenue: ['get_incomes', 'Read collected revenue for the verified reporting period.'],
} satisfies Record<SemanticIntent, [string, string]>;
const fields: Record<SemanticIntent, [string, SchemaType.STRING | SchemaType.NUMBER][]> = {
  family_payment: [['parentNameOrId', SchemaType.STRING], ['amount', SchemaType.NUMBER]],
  student_payment: [['studentNameOrId', SchemaType.STRING], ['amount', SchemaType.NUMBER]],
  attendance: [['studentNameOrId', SchemaType.STRING]],
  grades: [['studentNameOrId', SchemaType.STRING], ['term', SchemaType.NUMBER]],
  timetable: [['className', SchemaType.STRING], ['day', SchemaType.STRING]],
  billing_status: [['studentNameOrId', SchemaType.STRING], ['kind', SchemaType.STRING]],
  expenses: [['period', SchemaType.STRING]], revenue: [['period', SchemaType.STRING]],
};
const declarations: FunctionDeclaration[] = semanticIntents.map(intent => ({
  name: contracts[intent][0], description: contracts[intent][1],
  parameters: { type: SchemaType.OBJECT, properties: Object.fromEntries(fields[intent].map(([name, type]) => [name, type === SchemaType.STRING ? { type: SchemaType.STRING as const } : { type: SchemaType.NUMBER as const }])) },
}));
const digest = createHash('sha256').update(JSON.stringify(semanticHoldout)).digest('hex');

async function main() {
  const key = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  if (!key) throw new Error('No configured Gemini credentials');
  const client = new GoogleGenerativeAI(key);
  for (const provider of ['openai', 'anthropic']) console.log(JSON.stringify({ provider, available: false, reason: 'credentials_missing_in_this_workspace' }));

  const requestedModel = process.argv.find(arg => arg.startsWith('--model='))?.slice('--model='.length);
  const models = getMobileHniaModels().filter(model => !requestedModel || model === requestedModel);
  const batchSize = process.argv.includes('--serial') ? 1 : 4;
  const runs = models.flatMap(model => (['native', 'intent'] as const).map(mode => ({ model, mode })));
  const evaluate = async ({ model, mode }: typeof runs[number]) => {
    const generator = client.getGenerativeModel(mode === 'native' ? {
      model, tools: [{ functionDeclarations: declarations }],
      toolConfig: { functionCallingConfig: { mode: FunctionCallingMode.ANY } },
      generationConfig: { temperature: 0, maxOutputTokens: 900 },
    } : {
      model, generationConfig: { temperature: 0, maxOutputTokens: 900, responseMimeType: 'application/json',
        responseSchema: { type: SchemaType.OBJECT, properties: { intent: { type: SchemaType.STRING, format: 'enum', enum: [...semanticIntents] } }, required: ['intent'] } },
    });
    const rows: { id: number; valid?: boolean; tool?: boolean; args?: boolean; ms?: number; error?: string | number; input?: number; output?: number }[] = [];
    let failureStreak = 0;
    for (let offset = 0; offset < semanticHoldout.length; offset += batchSize) {
      const outcomes = await Promise.all(semanticHoldout.slice(offset, offset + batchSize).map(async ([language, message, expected, args], index) => {
        const id = offset + index;
        const start = performance.now();
        const prompt = 'The previous conversation turn verified the referenced student, linked guardian, class and monthly period. ' +
          'The final user turn may be French, Arabic, Tunisian Derja or Arabizi. Distinguish checking payment status from preparing a newly received payment. ' +
          (mode === 'native' ? 'Call one tool. Use $student, $parent, $class, or $period for a verified reference. Amounts are numeric TND from the final turn only.' :
            'Return a JSON object with only the intent. Labels and meanings: ' + semanticIntents.map(label => label + ' = ' + contracts[label][1]).join('; ')) +
          '\nFinal user turn (' + language + '): ' + message;
        try {
          const outcome = await createModelBudget(7500, undefined, 1).run(options => generator.generateContent(prompt, options));
          const response = outcome.response;
          const usage = response.usageMetadata;
          let call: { tool: string; args: Record<string, unknown> } | null = null;
          if (mode === 'native') {
            const calls = response.functionCalls();
            if (calls?.length === 1) call = { tool: calls[0].name, args: calls[0].args as Record<string, unknown> };
          } else {
            const label = semanticIntentSchema.safeParse(JSON.parse(response.text()).intent);
            if (label.success) call = resolveSemanticIntent(label.data, message, semanticHoldoutContext);
          }
          const actualArgs = call?.args ?? {};
          const correctTool = call?.tool === contracts[expected][0];
          const correctArgs = Object.keys(actualArgs).length === Object.keys(args).length && Object.entries(args).every(([key, value]) => actualArgs[key] === value);
          return { id, valid: Boolean(call), tool: correctTool, args: correctArgs, ms: Math.round(performance.now() - start),
            input: usage?.promptTokenCount, output: (usage?.totalTokenCount ?? 0) - (usage?.promptTokenCount ?? 0) };
        } catch (error) {
          const failure = error as { status?: number; name?: string };
          return { id, error: failure.status ?? failure.name ?? 'unknown', ms: Math.round(performance.now() - start) };
        }
      }));
      rows.push(...outcomes);
      failureStreak = outcomes.every(row => 'error' in row) ? failureStreak + 1 : 0;
      if (failureStreak >= (batchSize === 1 ? 5 : 2)) break;
    }
    const valid = rows.filter(row => row.valid);
    const timing = valid.flatMap(row => row.ms ?? []).sort((a, b) => a - b);
    console.log(JSON.stringify({ model, mode, digest, requested: semanticHoldout.length, attempted: rows.length,
      valid: valid.length, toolCorrect: valid.filter(row => row.tool).length,
      complete: valid.filter(row => row.tool && row.args).length, p50Ms: timing.length ? timing[Math.ceil(timing.length / 2) - 1] : null, rows }));
  };
  if (batchSize === 1) for (const run of runs) await evaluate(run);
  else await Promise.all(runs.map(evaluate));
}

main().catch(() => { console.error('Semantic comparison unavailable.'); process.exitCode = 1; });
