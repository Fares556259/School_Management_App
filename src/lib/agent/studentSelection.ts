import { buildWebReport } from './webReports';
import prisma from '@/lib/prisma';
import { loadContinuation, studentContext, transitionContinuation } from './continuation';
import { prepareContinuationPayment } from './paymentContinuation';
import { buildReadPresentation } from './readPresentation';
import { executeFreshSchoolRead } from './schoolRead';

export type StudentSelection = {
  readId: string;
  studentId: string;
  task: 'profile' | 'payment';
};

export function parseStudentSelection(value: unknown): StudentSelection | null {
  if (!value || typeof value !== 'object') return null;
  const { readId, studentId, task } = value as Partial<StudentSelection>;
  const isId = (id: unknown): id is string => typeof id === 'string' && /^[a-z\d_-]{1,128}$/i.test(id);
  return isId(readId) && isId(studentId) && (task === 'profile' || task === 'payment') ? { readId, studentId, task } : null;
}

export async function selectStudent(selection: StudentSelection, context: {
  adminId: string; schoolId: string; adminName: string; language: string; web?: boolean;
}) {
  const started = performance.now();
  let outcome = 'error';
  try {
    const read = await prisma.aIToolCall.findFirst({
      where: {
        id: selection.readId, toolName: 'get_students', status: 'EXECUTED', requiresConfirm: false,
        conversation: {
          adminId: context.adminId, status: 'ACTIVE',
          admin: { schoolId: context.schoolId, status: 'active' },
        },
      },
      select: { conversationId: true, result: true },
    });
    const result = read?.result as { scopeSchoolId?: string; students?: { id?: string }[] } | null;
    if (!read || result?.scopeSchoolId !== context.schoolId || !Array.isArray(result.students) ||
        !result.students.some(row => row.id === selection.studentId)) {
      outcome = 'selection_unavailable';
      return { success: false as const, error: 'SELECTION_UNAVAILABLE', message: 'Actualisez la liste et sélectionnez de nouveau l’élève.' };
    }

    const { conversationId } = read;
    const state = await loadContinuation(conversationId, context);
    if (!state || (state.phase === 'awaiting_entity' ? state.selectionReadId : state.readId) !== selection.readId || state.expiresAt <= Date.now() || state.proposalId) {
      return { success: false as const, error: 'STALE_SELECTION', message: 'Actualisez la liste avant de sélectionner un élève.' };
    }
    const args = { studentNameOrId: selection.studentId };
    if (selection.task === 'profile' && state.phase !== 'awaiting_entity') {
      const fresh = await executeFreshSchoolRead('get_student_profile', { ...args, exactId: true }, context, conversationId);
      const presentation = buildReadPresentation('get_student_profile', args, fresh.output, context, fresh.toolCallId);
      if (fresh.success) {
        const entities = await studentContext(selection.studentId, context.schoolId);
        const saved = await transitionContinuation(conversationId, context, state, async () => ({
          state: { ...entities, readId: fresh.toolCallId, intent: 'read', phase: 'ready' }, value: true,
        }));
        if (!saved) return { success: false as const, error: 'STALE_SELECTION', message: 'La discussion a changé. Actualisez la liste.' };
      }
      await prisma.aIMessage.create({ data: { conversationId, role: 'assistant', content: fresh.message, toolCallId: fresh.toolCallId } });
      outcome = fresh.success ? 'profile_read' : 'profile_unavailable';
      return { success: fresh.success, conversationId, message: fresh.message, ...presentation,
        ...(context.web && { webReport: buildWebReport('get_student_profile', args, fresh.output, fresh.toolCallId) }) };
    }

    const pending = state.phase === 'awaiting_entity' && state.action === 'record_payment';
    const [year, month] = (state.period ?? '').split('-').map(Number);
    try {
      const response = await prepareContinuationPayment(conversationId, context, state, 'record_payment', {
        ...args, ...(pending && year && month ? { year, month } : {}),
        ...(pending && state.amount !== undefined ? { amount: state.amount } : {}),
        ...(pending && state.paymentMethod ? { paymentMethod: state.paymentMethod } : {}),
      });
      outcome = response.success ? 'payment_prepared' : 'stale_selection';
      return response;
    } catch {
      return { success: false as const, error: 'PAYMENT_UNAVAILABLE', message: 'Impossible de préparer le paiement de cet élève.' };
    }
  } finally {
    console.info(JSON.stringify({ event: 'hnia.student_selection', task: selection.task, outcome, latencyMs: Math.round(performance.now() - started) }));
  }
}
