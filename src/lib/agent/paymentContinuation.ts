import { parseLineCorrection } from './paymentSplit';
import prisma from '@/lib/prisma';
import type { ToolContext } from '@/lib/telegram/tools/readTools';
import { buildActionCardMetadata } from './actionCards';
import { continuationReply, paymentContinuation, studentContext, transitionContinuation, type Continuation } from './continuation';
import { schoolMonth } from './dataAccuracy';
import { proposalMessage, outputText } from './outputLanguage';
import { exactPerson, preparePaymentAction } from './paymentActions';

export async function prepareContinuationPayment(
  conversationId: string, context: ToolContext, state: Continuation | null,
  action: NonNullable<Continuation['action']>, args: Record<string, unknown>, requirePending = false,
) {
  const { month, year } = schoolMonth(
    typeof args.month === 'number' ? args.month : undefined,
    typeof args.year === 'number' ? args.year : undefined,
  );
  const scopedArgs = { ...args, month, year };
  const parent = action === 'record_parent_payment'
    ? await exactPerson('parent', args.parentNameOrId, context.schoolId) : null;
  if (action === 'record_parent_payment' && args.paymentMethod && args.paymentMethod !== 'Espèces') {
    throw new Error('Sélectionnez un élève pour un règlement familial autre qu’en espèces.');
  }
  const prepared = action === 'record_payment'
    ? await preparePaymentAction(action, scopedArgs, context)
    : parent && { args: { ...scopedArgs, parentNameOrId: parent.id, paymentMethod: 'Espèces' }, display: { beneficiary: `${parent.name} ${parent.surname}` } };
  if (!prepared) throw new Error('Vérifiez le bénéficiaire du paiement.');
  const preparedArgs: Record<string, unknown> = prepared.args;
  const entities = action === 'record_payment'
    ? await studentContext(String(preparedArgs.studentNameOrId), context.schoolId)
    : { studentId: state?.studentId, classId: state?.classId, parentId: parent?.id };
  const message = proposalMessage(context.language, preparedArgs.amount === undefined);
  const card = await transitionContinuation(conversationId, context, state, async tx => {
    const record = await tx.aIToolCall.create({ data: {
      conversationId, toolName: action, status: 'PENDING', arguments: JSON.parse(JSON.stringify(preparedArgs)), requiresConfirm: true,
      result: { continuation: true, proposalDisplay: JSON.parse(JSON.stringify(prepared.display)) },
    } });
    await tx.aIMessage.create({ data: { conversationId, role: 'assistant', content: message, toolCallId: record.id } });
    return {
      state: paymentContinuation(action, preparedArgs, record.id, entities, state?.readId),
      value: buildActionCardMetadata(record.id, action, preparedArgs, message, prepared.display),
    };
  }, requirePending);
  return card
    ? { success: true, conversationId, message, pendingConfirmation: card, widget: { type: 'action_card' as const, data: card } }
    : { success: false, conversationId, error: 'STALE_CONTINUATION', message: 'La discussion a changé. Réessayez avec les détails à jour.' };
}

export async function handlePaymentContinuation(
  message: string, conversationId: string, context: ToolContext, state: Continuation | null,
) {
  const reply = continuationReply(message);
  const correction = parseLineCorrection(message);
  if (reply.kind === 'other' && !correction) return null;
  const respond = async (content: string) => {
    await prisma.aIMessage.create({ data: { conversationId, role: 'assistant', content } });
    return { success: true, conversationId, message: content };
  };
  if (!state || state.expiresAt <= Date.now() || state.phase === 'cancelled') {
    return respond('Aucune proposition active. Précisez votre demande.');
  }
  const proposal = state.proposalId && await prisma.aIToolCall.findFirst({
    where: { id: state.proposalId, conversationId, status: 'PENDING' },
  });
  if (correction) {
    if (!proposal || proposal.toolName !== 'record_payment' || state.phase !== 'awaiting_confirmation' ||
        state.intent !== 'payment' || !state.studentId || !correction.amount ||
        state.items?.filter(line => line.kind === correction.kind).length !== 1) {
      return respond(outputText(context.language, 'Vérifiez le mois et le montant dans la carte. Aucun changement.',
        'Check the month and amount on the card. Nothing changed.', 'تحقق من الشهر والمبلغ في البطاقة. لم يتغير شيء.'));
    }
    const [year, month] = (state.period ?? '').split('-').map(Number);
    try {
      return await prepareContinuationPayment(conversationId, context, state, 'record_payment', {
        studentNameOrId: state.studentId, paymentMethod: state.paymentMethod, paidOn: state.paidOn,
        ...(year && month ? { year, month } : {}),
        items: state.items.map(line => line.kind === correction.kind ? { ...line, amount: correction.amount } : line),
      }, true);
    } catch {
      return respond(outputText(context.language, 'Correction refusée. Vérifiez les soldes et modifiez la carte initiale.',
        'Correction rejected. Check the balances and edit the original card.', 'تعذّر التصحيح. راجع الأرصدة وعدّل البطاقة الأصلية.'));
    }
  }
  if (reply.kind === 'cancel') {
    if (state.intent !== 'payment' || (state.proposalId && !proposal)) return respond('Aucune proposition active à annuler.');
    const cancelled = await transitionContinuation(conversationId, context, state, async () => ({
      state: { intent: 'payment', phase: 'cancelled' }, value: true,
    }), Boolean(proposal));
    return respond(cancelled ? 'Proposition annulée.' : 'La proposition a changé. Actualisez la discussion.');
  }
  if (reply.kind === 'review') {
    if (!proposal) return respond('Aucune proposition active à confirmer. Reprenez votre demande si nécessaire.');
    const content = 'Vérifiez les détails et utilisez le bouton Confirmer sur la carte.';
    const card = buildActionCardMetadata(proposal.id, proposal.toolName, proposal.arguments as Record<string, unknown>, content,
      (proposal.result as { proposalDisplay?: Parameters<typeof buildActionCardMetadata>[4] } | null)?.proposalDisplay);
    return { ...await respond(content), pendingConfirmation: card, widget: { type: 'action_card' as const, data: card } };
  }
  if (state.phase === 'awaiting_entity' && ['amount', 'month', 'method'].includes(reply.kind)) {
    const [year, month] = (state.period || '').split('-').map(Number);
    if (reply.kind === 'amount' && reply.amount <= 0) return respond('Indiquez un montant strictement positif.');
    const period = reply.kind === 'month' && year && month
      ? `${year - Number(month < 9) + Number(reply.month < 9)}-${String(reply.month).padStart(2, '0')}` : state.period;
    const saved = await transitionContinuation(conversationId, context, state, async () => ({
      state: { ...state, period, amount: reply.kind === 'amount' ? reply.amount : state.amount,
        paymentMethod: reply.kind === 'method' ? reply.paymentMethod : state.paymentMethod }, value: true,
    }));
    return respond(saved ? (state.targetRole === 'parent' ? 'Détails mis à jour. Précisez le parent.' : 'Détails mis à jour. Sélectionnez l’élève dans la liste.') : 'La discussion a changé. Réessayez.');
  }
  if (state.intent !== 'payment' || (state.proposalId && !proposal) || (state.phase === 'paused' && reply.kind !== 'resume')) {
    return respond('Précisez votre demande ou dites « reprends » pour reprendre un paiement interrompu.');
  }
  const action = reply.kind === 'guardian' ? 'record_parent_payment'
    : reply.kind === 'student' ? 'record_payment' : state.action;
  const id = action === 'record_parent_payment' ? state.parentId : state.studentId;
  if (!action || !id) return respond('Précisez le bénéficiaire du paiement.');
  const original = proposal ? proposal.arguments as Record<string, unknown> : {};
  if (reply.kind !== 'resume' && state.items?.some(item => item.kind !== 'TUITION')) {
    return respond('Utilisez Modifier sur la carte pour ajuster un paiement qui comprend des services.');
  }
  const [year, month] = (state.period ?? '').split('-').map(Number);
  const period = year && month ? { year, month } : schoolMonth();
  const amount = action !== state.action ? undefined : reply.kind === 'amount' ? reply.amount : typeof original.amount === 'number' ? original.amount : state.amount;
  if (amount !== undefined && amount <= 0) return respond('Indiquez un montant strictement positif.');
  if (reply.kind === 'month') {
    period.year = period.year - Number(period.month < 9) + Number(reply.month < 9);
    period.month = reply.month;
  }
  const args = {
    ...period, ...(amount !== undefined ? { amount } : {}),
    ...(action === state.action && state.paidOn ? { paidOn: state.paidOn } : {}),
    ...(action === state.action && ['resume', 'method', 'student', 'guardian'].includes(reply.kind) && state.items?.length
      ? { items: state.items } : {}),
    paymentMethod: reply.kind === 'method' ? reply.paymentMethod : action === state.action ? original.paymentMethod ?? state.paymentMethod : undefined,
    [action === 'record_payment' ? 'studentNameOrId' : 'parentNameOrId']: id,
  };
  try {
    return await prepareContinuationPayment(conversationId, context, state, action, args, Boolean(proposal));
  } catch {
    if (proposal) {
      const revoked = await transitionContinuation(conversationId, context, state, async () => ({
        state: { ...state, proposalId: undefined, phase: 'paused', amount: undefined, items: undefined, required: ['amount', 'confirmation'] }, value: true,
      }), true);
      if (!revoked) return respond('La proposition a changé. Actualisez la discussion.');
    }
    return respond('Impossible de préparer ce paiement. Vérifiez le bénéficiaire, le mois et le montant.');
  }
}
