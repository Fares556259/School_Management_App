import { GoogleGenerativeAI, SchemaType } from '@google/generative-ai';
import { z } from 'zod';
import type { Continuation } from './continuation';
import { bindVerifiedContext } from './conversationRuntime';
import { resolveSemanticIntent, semanticIntents, semanticIntentSchema } from './semanticIntent';
import type { ToolContext } from '@/lib/telegram/tools/readTools';

const schema = z.object({ intent: semanticIntentSchema, target: z.literal('verified_context') }).strict();

export function structuredIntentEnabled(env: Record<string, string | undefined> = process.env) {
  return env.HNIA_EXPERIMENT_STRUCTURED_INTENT === '1';
}

export async function extractStructuredIntent(
  provider: GoogleGenerativeAI, model: string, message: string,
  available: readonly string[], options: { timeout: number; signal: AbortSignal },
) {
  const response = await provider.getGenerativeModel({ model, generationConfig: {
    temperature: 0, maxOutputTokens: 400, responseMimeType: 'application/json',
    responseSchema: { type: SchemaType.OBJECT, required: ['intent', 'target'], properties: {
      intent: { type: SchemaType.STRING, format: 'enum', enum: [...semanticIntents, 'other'] },
      target: { type: SchemaType.STRING, format: 'enum', enum: ['verified_context', 'other'] },
    } },
  }}).generateContent([
    'Classify only the latest message. Labels: family_payment (received from family), student_payment (received for one student), timetable, billing_status, attendance, grades, expenses, revenue.',
    'The conversation has these verified reference types, if any: ' + available.join(', '),
    'Use verified_context only for a contextual reference. For an explicit new name, a correction, cancellation, task switch, multiple people or ambiguous reference, use other. Questions about prior payments are billing_status, not a payment proposal.',
    'Latest message: ' + JSON.stringify(message),
  ].join('\n'), options);
  try {
    return schema.safeParse(JSON.parse(response.response.text())).data ?? null;
  } catch { return null; }
}

/** The classifier can choose an intent, never an identity, amount or execution path. */
export async function resolveStructuredPlan(
  extracted: unknown, message: string, state: Continuation, context: ToolContext, permitted: ReadonlySet<string>,
) {
  const parsed = schema.safeParse(extracted);
  if (!parsed.success || state.expiresAt <= Date.now() || state.proposalId || state.proposalIds?.length || state.phase !== 'ready') return null;
  const plan = resolveSemanticIntent(parsed.data.intent, message, {
    studentId: state.studentId, parentId: state.parentId, className: state.classId ? '$class' : undefined, period: state.period,
  });
  if (!plan || !permitted.has(plan.tool)) return null;
  // All payment proposals stay on the existing confirmation-gated paths.
  if (plan.mode !== 'read') return null;
  return { ...plan, args: await bindVerifiedContext(plan.tool, plan.args, state, context) };
}
