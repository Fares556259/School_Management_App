import { managedActions } from './schoolActionDraft';
import { reviewSchoolArguments } from './schoolActionReview';
import { outputText } from './outputLanguage';
import { enrollmentNeedsDetails, enrollmentQuestion } from './enrollmentDraft';
import prisma from '@/lib/prisma';
import { buildActionCardMetadata } from './actionCards';
import { freezeMobileActionArguments } from './actionPolicy';
import { transitionContinuation, type Continuation } from './continuation';
import { prepareExpenseReversal } from './expenseReversal';
import { preparePaymentAction } from './paymentActions';
import type { ToolContext } from '@/lib/telegram/tools/readTools';
import { registeredTool, validateToolArguments, ToolFailure } from './toolRegistry';

async function prepareOperation(context: ToolContext, name: string, source: Record<string, any>) {
  const { definition, policy } = registeredTool(name);
  if (policy !== 'confirmed_mutation') throw new ToolFailure('CONFIRMATION_REQUIRED');
  const validated = validateToolArguments(name, freezeMobileActionArguments(name, source));
  if (name === 'create_parent' || name === 'update_parent') return { name, args: validated,
    message: 'Vérifiez la fiche du parent. Aucune modification effectuée.', display: undefined };
  if (name === 'create_student') return { name, args: validated, message: outputText(context.language,
    'Vérifiez la fiche puis confirmez l’inscription.', 'Review the details and confirm enrollment.', 'راجع الملف ثم أكّد التسجيل.'), display: undefined };
  if (name === "mark_attendance" && validated.studentNameOrId) {
    const student = await prisma.student.findFirst({ where: { id: validated.studentNameOrId, schoolId: context.schoolId },
      select: { name: true, surname: true } });
    if (student) return { name, args: validated, message: "Vérifiez le pointage. Confirmer peut prévenir le parent.",
      display: { beneficiary: student.name + " " + student.surname, attendanceStudentId: validated.studentNameOrId } };
  }
  const prepared = name === 'void_expense'
    ? await prepareExpenseReversal(validated, context) : await preparePaymentAction(name, validated, context);
  if (name === 'void_expense' && !prepared) throw new ToolFailure('INVALID_ARGUMENTS');
  const args = prepared?.args ?? validated;
  const message = name === 'add_expense'
    ? 'Dépense proposée. Vérifiez les détails puis confirmez. Aucune dépense enregistrée.'
    : definition.formatConfirmationMessage && !prepared
    ? await definition.formatConfirmationMessage(args, context)
    : 'Vérifiez les détails puis confirmez.';
  return { name, args, message, display: prepared?.display };
}

export async function prepareReviewedAction(
  conversationId: string, context: ToolContext, state: Continuation | null,
  name: string, source: Record<string, any>, enrollmentNote?: string,
) {
  const incompleteEnrollment = name === 'create_student' && enrollmentNeedsDetails(source);
  if (managedActions.has(name)) source = await reviewSchoolArguments(context.schoolId, name, freezeMobileActionArguments(name, source));
  const { args, message: defaultMessage, display } = incompleteEnrollment
    ? { args: source, message: enrollmentQuestion(source, context.language) ?? 'Complétez la fiche d’inscription ci-dessous.', display: undefined }
    : await prepareOperation(context, name, source);
  const message = enrollmentNote ? `${enrollmentNote} ${defaultMessage}` : defaultMessage;
  const card = await transitionContinuation(conversationId, context, state, async tx => {
    const record = await tx.aIToolCall.create({ data: {
      conversationId, toolName: name, arguments: JSON.parse(JSON.stringify(args)),
      status: 'PENDING', requiresConfirm: true,
      result: JSON.parse(JSON.stringify({ continuation: true, proposalDisplay: display })),
    } });
    await tx.aIMessage.create({ data: { conversationId, role: 'assistant', content: message, toolCallId: record.id } });
    return {
      state: { intent: 'action', phase: incompleteEnrollment ? 'awaiting_enrollment' : 'awaiting_confirmation', operation: { name, args }, proposalId: record.id,
        readId: state?.readId, studentId: state?.studentId, parentId: state?.parentId, classId: state?.classId,
        period: state?.period, required: ['confirmation'] },
      value: buildActionCardMetadata(record.id, name, args, message, display),
    };
  });
  return card
    ? { success: true, conversationId, message, pendingConfirmation: card, widget: { type: 'action_card' as const, data: card } }
    : { success: false, conversationId, error: 'STALE_CONTINUATION', message: 'La discussion a changé. Réessayez.' };
}

export async function reviewPendingAction(conversationId: string, state: Continuation) {
  const row = await prisma.aIToolCall.findFirst({
    where: { id: state.proposalId, conversationId, status: 'PENDING', requiresConfirm: true },
  });
  if (!row || !state.proposalId) return null;
  const args = row.arguments as Record<string, unknown>;
  const message = row.toolName === 'create_student' && enrollmentNeedsDetails(args)
    ? 'Complétez la fiche avant de confirmer.' : 'Vérifiez les détails et confirmez sur la carte.';
  const display = (row.result as { proposalDisplay?: Parameters<typeof buildActionCardMetadata>[4] } | null)?.proposalDisplay;
  const card = buildActionCardMetadata(row.id, row.toolName, args, message, display);
  return { success: true, conversationId, message, pendingConfirmation: card, widget: { type: 'action_card' as const, data: card } };
}


export async function prepareReviewedBatch(
  conversationId: string, context: ToolContext, state: Continuation | null,
  calls: { name: string; args: Record<string, any> }[],
) {
  if (calls.length > 10 || calls.some(call => ['record_payment', 'record_parent_payment'].includes(call.name))) {
    return { success: false, conversationId, message: 'Préparez ces paiements séparément.' };
  }
  const operations = await Promise.all(calls.map(call => prepareOperation(context, call.name, call.args)));
  const cards = await transitionContinuation(conversationId, context, state, async tx => {
    const pending = [];
    for (const operation of operations) {
      const row = await tx.aIToolCall.create({ data: {
        conversationId, toolName: operation.name, status: 'PENDING', requiresConfirm: true,
        arguments: JSON.parse(JSON.stringify(operation.args)),
        result: JSON.parse(JSON.stringify({ continuation: true, proposalDisplay: operation.display })),
      } });
      await tx.aIMessage.create({ data: { conversationId, role: 'assistant', content: operation.message, toolCallId: row.id } });
      pending.push(buildActionCardMetadata(row.id, operation.name, operation.args, operation.message, operation.display));
    }
    return { state: { intent: 'action', phase: 'awaiting_confirmation', required: ['confirmation'],
      proposalIds: pending.map(card => card.toolCallId) }, value: pending };
  });
  return cards
    ? { success: true, conversationId, message: 'Vérifiez et confirmez chaque proposition.', pendingConfirmation: cards,
      widget: { type: 'action_card' as const, data: cards } }
    : { success: false, conversationId, error: 'STALE_CONTINUATION', message: 'La discussion a changé. Réessayez.' };
}
