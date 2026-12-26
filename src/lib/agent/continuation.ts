import { enrollmentNeedsDetails } from './enrollmentDraft';
import { normalizeSpokenText } from './semanticIntent';
import { z } from 'zod';
import prisma from '@/lib/prisma';
import { actionReviewFingerprint } from './actionReview';
import type { Prisma } from '@prisma/client';

const stateSchema = z.object({
  version: z.number().int().positive(),
  expiresAt: z.number(),
  intent: z.enum(['read', 'payment', 'action']),
  phase: z.enum(['ready', 'awaiting_entity', 'awaiting_amount', 'awaiting_fields', 'awaiting_enrollment', 'awaiting_confirmation', 'paused', 'cancelled', 'completed', 'failed']),
  studentId: z.string().optional(),
  parentId: z.string().optional(),
  classId: z.number().int().optional(),
  period: z.string().regex(/^\d{4}-\d{2}$/).optional(),
  amount: z.number().positive().optional(),
  paymentMethod: z.string().optional(),
  items: z.array(z.object({ kind: z.string(), period: z.string(), amount: z.number().positive() })).optional(),
  paidOn: z.string().optional(),
  operation: z.object({ name: z.string(), args: z.record(z.unknown()) }).optional(),
  action: z.enum(['record_payment', 'record_parent_payment']).optional(),
  required: z.array(z.enum(['entity', 'amount', 'confirmation'])).optional(),
  proposalId: z.string().optional(),
  proposalIds: z.array(z.string()).max(10).optional(),
  readId: z.string().optional(),
  selectionReadId: z.string().optional(),
  targetRole: z.enum(['student', 'parent']).optional(),
});
type PersistedContinuation = z.infer<typeof stateSchema>;
export type Continuation = PersistedContinuation & { proposalArguments?: Prisma.InputJsonValue; proposalFingerprint?: string };
type Draft = Omit<PersistedContinuation, 'version' | 'expiresAt'>;
type Scope = { adminId: string; schoolId: string };

function ownership(scope: Scope) {
  return { adminId: scope.adminId, status: 'ACTIVE', admin: { schoolId: scope.schoolId, status: 'active' } };
}
const stateId = (conversationId: string) => 'hnia_state_' + conversationId;

export async function loadContinuation(conversationId: string, scope: Scope, db: Prisma.TransactionClient = prisma): Promise<Continuation | null> {
  const row = await db.aIToolCall.findFirst({
    where: { id: stateId(conversationId), conversationId, toolName: 'hnia_continuation', conversation: ownership(scope) },
    select: { result: true },
  });
  const parsed = stateSchema.safeParse(row?.result);
  if (!parsed.success) return null;
  const state = parsed.data;
  if (!state.proposalId) return state;
  const proposal = await db.aIToolCall.findFirst({
    where: { id: state.proposalId, conversationId, requiresConfirm: true, conversation: ownership(scope) },
    select: { status: true, arguments: true },
  });
  if (!proposal) return { ...state, phase: 'failed' as const };
  if (proposal.status === 'EXECUTED') return { ...state, phase: 'completed' as const, required: [] };
  if (proposal.status === 'REJECTED') return { ...state, phase: 'cancelled' as const, required: [] };
  if (proposal.status === 'EXPIRED' || proposal.status === 'FAILED') return { ...state, phase: 'failed' as const, required: [] };
  const args = proposal.arguments as Record<string, unknown>;
  if (state.operation) {
    const fields = { ...args };
    // Derived prices are reloaded and signed on each preview, never treated
    // as operator input. Keep the complete original for the atomic comparison.
    delete fields.enrollmentTerms;
    if (state.operation.name === 'create_student' && fields.parentNameOrPhone) delete fields.parentName;
    return { ...state, phase: state.phase === 'awaiting_enrollment' && !enrollmentNeedsDetails(args) ? 'awaiting_confirmation' : state.phase, operation: { ...state.operation, args: fields }, proposalArguments: args as Prisma.InputJsonValue,
      proposalFingerprint: actionReviewFingerprint(state.proposalId, state.operation.name, args) };
  }
  const values = paymentContinuation(state.action!, args, state.proposalId, state, state.readId);
  return { ...state, amount: values.amount, period: values.period, paymentMethod: values.paymentMethod,
    phase: values.phase, required: values.required, items: values.items, paidOn: values.paidOn, proposalArguments: args as Prisma.InputJsonValue,
    proposalFingerprint: actionReviewFingerprint(state.proposalId, state.action!, args) };

}

export async function transitionContinuation<T>(
  conversationId: string, scope: Scope, expected: Continuation | null,
  transition: (tx: Prisma.TransactionClient) => Promise<{ state: Draft; value: T }>,
  requirePending = false,
) {
  const started = performance.now();
  const result = await prisma.$transaction(async tx => {
    const id = stateId(conversationId);
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${id}))`;
    if (!await tx.aIConversation.findFirst({ where: { id: conversationId, ...ownership(scope) }, select: { id: true } })) return null;
    const current = await loadContinuation(conversationId, scope, tx);
    if (current?.version !== expected?.version || current?.proposalFingerprint !== expected?.proposalFingerprint) return null;
    if (current?.proposalId) {
      const revoked = await tx.aIToolCall.updateMany({
        where: { id: current.proposalId, conversationId, status: 'PENDING',
          ...(current.proposalArguments ? { arguments: { equals: current.proposalArguments } } : {}) },
        data: { status: 'REJECTED' },
      });
      if (!revoked.count && (requirePending || current.proposalFingerprint || await tx.aIToolCall.findFirst({ where: { id: current.proposalId, conversationId, status: 'EXECUTING' } }))) return null;
    }
    if (current?.proposalIds?.length) {
      const batch = await tx.$queryRaw<{ status: string }[]>`
        SELECT "status" FROM "AIToolCall"
        WHERE "conversationId" = ${conversationId} AND id = ANY(${current.proposalIds}::text[])
        ORDER BY id FOR UPDATE
      `;
      if (batch.some(row => row.status === 'EXECUTING')) return null;
      await tx.aIToolCall.updateMany({
        where: { id: { in: current.proposalIds }, conversationId, status: 'PENDING' }, data: { status: 'REJECTED' },
      });
    }
    const { state, value } = await transition(tx);
    const result = stateSchema.parse({ ...state, version: (current?.version ?? 0) + 1, expiresAt: Date.now() + 30 * 60_000 });
    await tx.aIToolCall.upsert({
      where: { id },
      create: { id, conversationId, toolName: 'hnia_continuation', status: 'STATE', arguments: {}, result: JSON.parse(JSON.stringify(result)) },
      update: { result: JSON.parse(JSON.stringify(result)) },
    });
    return value;
  });
  console.info(JSON.stringify({ event: 'hnia.continuation_transition', outcome: result === null ? 'stale_or_unavailable' : 'applied',
    latencyMs: Math.round(performance.now() - started) }));
  return result;
}

export function paymentContinuation(
  action: NonNullable<Continuation['action']>, args: Record<string, unknown>,
  proposalId: string, entities: Pick<Continuation, 'studentId' | 'parentId' | 'classId'>, readId?: string,
): Draft {
  const amount = typeof args.amount === 'number' ? args.amount : undefined;
  const items = stateSchema.shape.items.safeParse(args.items);
  return {
    ...entities, items: items.success ? items.data : undefined,
    paidOn: typeof args.paidOn === 'string' ? args.paidOn : undefined, intent: 'payment', phase: amount === undefined ? 'awaiting_amount' : 'awaiting_confirmation',
    action, amount, paymentMethod: typeof args.paymentMethod === 'string' ? args.paymentMethod : undefined,
    period: typeof args.year === 'number' && typeof args.month === 'number'
      ? `${args.year}-${String(args.month).padStart(2, '0')}` : undefined,
    required: amount === undefined ? ['amount', 'confirmation'] : ['confirmation'], proposalId, readId,
  };
}

export function isExplicitReviewRequest(message: string) {
  return /^(?:je\s+)?confirm[ez](?:\s+l[’']inscription)?[.!]*$/iu.test(message.trim());
}

export function continuationReply(message: string) {
  const text = message.trim().toLowerCase().replace(/[.!؟?]+$/u, '').trim();
  if (/^(non|annule(?:r)?|cancel|le|لا|الغ[يِ])$/u.test(text)) return { kind: 'cancel' } as const;
  if (isExplicitReviewRequest(text) || /^(oui|yes|ey|ay|اي|إي|نعم)$/u.test(text)) return { kind: 'review' } as const;
  if (/^(reprends?|reprendre|continue|kammel|كمل)$/u.test(text)) return { kind: 'resume' } as const;
  const amount = normalizeSpokenText(text).match(/^(?:(?:finalement|actually|bel?7a9)\s+)?(\d+(?:[.,]\d{1,3})?)\s*(?:tnd|dt|دينار)?$/u);
  if (amount) return { kind: 'amount', amount: Number(amount[1].replace(',', '.')) } as const;
  const month = text.match(/^(?:(?:w|et|pour|same student,? (?:but )?for|même élève,? (?:mais )?pour|و)\s*)(octobre|october|oktober|أكتوبر|oct|novembre|november|نوفمبر|décembre|decembre|december|ديسمبر|janvier|january|جانفي|février|fevrier|february|فيفري|mars|march|مارس|avril|april|أفريل|mai|may|ماي|juin|june|جوان|juillet|july|جويلية|août|aout|august|أوت|septembre|september|سبتمبر)$/u);
  if (month) {
    const months = ['janvier january جانفي', 'février fevrier february فيفري', 'mars march مارس', 'avril april أفريل', 'mai may ماي', 'juin june جوان', 'juillet july جويلية', 'août aout august أوت', 'septembre september سبتمبر', 'octobre october oktober أكتوبر oct', 'novembre november نوفمبر', 'décembre decembre december ديسمبر'];
    return { kind: 'month', month: months.findIndex(names => names.split(' ').includes(month[1])) + 1 } as const;
  }
  if (/^(son père|son pere|son parent|b ouh|bouh|بوه|والده)$/u.test(text)) return { kind: 'guardian' } as const;
  const method = /^(?:par |en |bel |بال)?(carte|cash|espèces|especes|chèque|cheque|virement|شيك|نقدا|كاش)$/u.exec(text)?.[1];
  if (method) {
    const paymentMethod = /carte/.test(method) ? 'Carte' : /chèque|cheque|شيك/.test(method) ? 'Chèque'
      : /virement/.test(method) ? 'Virement' : 'Espèces';
    return { kind: 'method', paymentMethod } as const;
  }
  if (/^(lui|elle|houwa|howa|hiya|هو|هي)$/u.test(text)) return { kind: 'student' } as const;
  return { kind: 'other' } as const;
}

export async function studentContext(studentId: string, schoolId: string) {
  const row = await prisma.student.findFirst({
    where: { id: studentId, schoolId },
    select: { id: true, parent: { select: { id: true, schoolId: true } }, class: { select: { id: true, schoolId: true } } },
  });
  if (!row) return {};
  return {
    studentId: row.id,
    ...(row.parent?.schoolId === schoolId ? { parentId: row.parent.id } : {}),
    ...(row.class?.schoolId === schoolId ? { classId: row.class.id } : {}),
  };
}
