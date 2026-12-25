import { z } from 'zod';
import { normalizeSpokenText } from './semanticIntent';
import { contextTypes, contextualReadCandidate } from './decisionRouter';
import { classifyFollowup, plannerForSchool } from './plannerProvider';
import type { createModelBudget } from './modelRuntime';
import { routeUsage } from './usage';
import { traceStage } from './tracing';
import type { Continuation } from './continuation';
import { bindVerifiedContext } from './conversationRuntime';
import { resolveSemanticIntent, semanticIntentSchema } from './semanticIntent';
import type { ToolContext } from '@/lib/telegram/tools/readTools';

const schema = z.object({ intent: semanticIntentSchema, target: z.literal('verified_context') }).strict();

export function structuredIntentEnabled(env: Record<string, string | undefined> = process.env) {
  return env.HNIA_EXPERIMENT_STRUCTURED_INTENT === '1';
}

// Unambiguous short follow-ups need no model. Keep the same resolver and
// permission checks as the optional classifier for less predictable phrasing.
export function exactFollowup(text: string) {
  const q = normalizeSpokenText(text).trim().replace(/[?؟!.]+$/, '').trim().replace(/^(?:et |and |w )/, '');
  if (/^(?:ses notes|his grades|her grades|notes mte?3ou|اعداده)(?: (?:du )?(?:premier|deuxieme|troisieme|awel|theni|theleth) trimestre)?$/u.test(q)) return 'grades';
  if (/^(?:ses absences|his attendance|her attendance|غياباته|8yeb mte3ou)$/u.test(q)) return 'attendance';
  if (/^(?:ses paiements|son solde|his balance|her balance|خلص ولا لا|khallas walla le)$/u.test(q)) return 'billing_status';
  if (/^(?:les depenses du meme mois|expenses for the same month|مصاريف نفس الشهر)$/u.test(q)) return 'expenses';
  if (/^(?:les recettes du meme mois|income for the same month|مداخيل نفس الشهر)$/u.test(q)) return 'revenue';
  return null;
}

export async function planContextualRead(input: {
  message: string; state: Continuation; context: ToolContext; permitted: ReadonlySet<string>;
  domain: string; fallback: string; budget: ReturnType<typeof createModelBudget>; timeout: number;
}) {
  const { message, state, context, permitted, budget } = input;
  if (state.intent !== 'read' || state.phase !== 'ready' || state.proposalId || state.proposalIds?.length ||
      state.expiresAt <= Date.now() || !permitted.size) return null;
  const intent = exactFollowup(message);
  const resolve = (value: unknown) => resolveStructuredPlan(value, message, state, context, permitted);
  if (intent) return resolve({ intent, target: 'verified_context' });
  const planner = plannerForSchool(context.schoolId, input.fallback);
  const available = contextTypes(state);
  if (!planner || !available.length || !contextualReadCandidate(message)) return null;
  routeUsage('planner', input.domain);
  const query = (model: string, escalate = false) => traceStage('model', () => budget.run(
    options => classifyFollowup(model, { message, available }, options, undefined, escalate),
    Math.min(3500, Math.floor(input.timeout / 3)),
  ), escalate ? 'escalation' : 'structured_intent');
  try {
    let { decision } = await query(planner);
    if (!decision && planner === 'gpt-6-luna' && process.env.HNIA_ESCALATION_MODEL === 'gpt-6.1-terra' && budget.available()) {
      decision = (await query('gpt-6.1-terra', true)).decision;
    }
    return resolve(decision);
  } catch {
    // Provider failure before a read. Native fallback shares the remaining budget.
    return null;
  }
}

/** The classifier can choose an intent, never an identity, amount or execution path. */
export async function resolveStructuredPlan(
  extracted: unknown, message: string, state: Continuation, context: ToolContext, permitted: ReadonlySet<string>,
) {
  const parsed = schema.safeParse(extracted);
  if (!parsed.success || state.intent !== 'read' || state.expiresAt <= Date.now() || state.proposalId || state.proposalIds?.length || state.phase !== 'ready') return null;
  const plan = resolveSemanticIntent(parsed.data.intent, message, {
    studentId: state.studentId, parentId: state.parentId, className: state.classId ? '$class' : undefined, period: state.period,
  });
  if (!plan || !permitted.has(plan.tool)) return null;
  // All payment proposals stay on the existing confirmation-gated paths.
  if (plan.mode !== 'read') return null;
  return { ...plan, args: await bindVerifiedContext(plan.tool, plan.args, state, context) };
}
