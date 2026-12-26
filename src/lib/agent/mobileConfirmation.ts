import { managedActions } from './schoolActionDraft';
import { DraftIssue, reviewSchoolArguments } from './schoolActionReview';
import { resolveClassByName } from '@/lib/telegram/tools/classResolver';
import { runRegisteredTool, ToolFailure } from "./toolRegistry";
import { traceStage, traceTurn } from "./tracing";
import { PAYMENT_ACTIONS, preparePaymentAction } from "./paymentActions";
import { StudentFieldConflict } from '@/lib/studentIdentifier';
import prisma from "@/lib/prisma";
import type { Prisma } from '@prisma/client';
import { TOOLS } from "@/lib/telegram/tools";
import { ToolContext } from "@/lib/telegram/tools/readTools";
import { cleanTelegramFormattingForMobile } from "./mobileFormatting";
import { prepareConfirmedArguments, isActionExpired, requiresActionConfirmation } from "./actionPolicy";
import { actionReviewFingerprint, sameActionArguments } from './actionReview';
import { buildActionCardMetadata } from './actionCards';
import { validEnrollmentSchedule } from '../studentTuitionSchedule';
import { birthdayIssue, birthdayMessage, validTuition } from './enrollmentValidation';
import { outputText } from './outputLanguage';
import { prepareExpenseReversal } from './expenseReversal';

type ActionStatus = "PENDING" | "EXECUTING" | "EXECUTED" | "REJECTED" | "FAILED" | "EXPIRED";

function invalid(message: string, field: string) {
  return { success: false, message, field, actionStatus: 'PENDING' as const, proposal: undefined, reviewRequired: false };
}

function enrollmentConflict(field: StudentFieldConflict['field'], language: string) {
  return invalid(field === 'nationalId' ? outputText(language,
    'Cet identifiant est déjà utilisé dans cette école. Vérifiez la fiche existante ou corrigez l’identifiant.',
    'This student ID is already in use at this school. Check the existing record or correct the ID.',
    'هذا المعرّف مستخدم في هذه المدرسة. راجع ملف التلميذ أو صحّح المعرّف.') : outputText(language,
    'Ce numéro ne peut pas être utilisé. Vérifiez le téléphone de l’élève ou laissez le champ vide.',
    'This number cannot be used. Check the student phone or leave it blank.',
    'لا يمكن استخدام هذا الرقم. راجع هاتف التلميذ أو اترك الحقل فارغًا.'), field);
}

/** The only mobile entry point allowed to execute a proposed change. */
async function confirmAction(params: {
  toolCallId: string;
  action: "confirm" | "cancel";
  adminId: string;
  schoolId: string;
  updatedArgs?: Record<string, any>;
  reviewFingerprint?: string;
  language?: string;
}) {
  const { toolCallId, action, adminId, schoolId, updatedArgs, reviewFingerprint, language = 'fr' } = params;
  if (action !== "confirm" && action !== "cancel") return { success: false, message: "Décision invalide." };
  const toolCall = await prisma.aIToolCall.findUnique({
    where: { id: toolCallId },
    include: { conversation: { include: { admin: true } } },
  });
  if (!toolCall || toolCall.conversation.adminId !== adminId ||
      toolCall.conversation.admin?.schoolId !== schoolId || toolCall.conversation.status === "DELETED") {
    return { success: false, message: "Action introuvable ou non autorisée pour votre compte." };
  }
  if (managedActions.has(toolCall.toolName) && !await prisma.admin.findFirst({
    where: { id: adminId, schoolId, status: 'active', School: { status: 'ACTIVE' } }, select: { id: true },
  })) return { success: false, message: 'Votre compte n’est plus autorisé à effectuer cette action.' };
  const resultFor = (status: ActionStatus, message: string, result?: any) => ({
    success: status === "EXECUTED" ? action === "confirm" : status === "REJECTED" && action === "cancel",
    message: outputText(language, message,
      status === 'EXECUTED' ? 'The action was recorded successfully.' : status === 'REJECTED' ? 'Action cancelled. No data was changed.' : status === 'EXECUTING' ? 'Check the action status before trying again.' : 'The action could not be recorded. Review its status and details.',
      status === 'EXECUTED' ? 'تم تسجيل العملية بنجاح.' : status === 'REJECTED' ? 'أُلغيت العملية. لم تُعدَّل أي بيانات.' : status === 'EXECUTING' ? 'يرجى التحقق من حالة العملية قبل إعادة المحاولة.' : 'تعذّر تسجيل العملية. يرجى مراجعة حالتها وتفاصيلها.'),
    actionStatus: status,
    result,
    undoExpenseId: status === 'EXECUTED' && toolCall.toolName === 'add_expense' && Number.isInteger(result?.data?.expenseId) ? result.data.expenseId : undefined,
    actionResult: {
      reference: `ACT-${toolCall.id}`,
      receiptId: status === "EXECUTED" && toolCall.toolName === "record_payment" ? result?.data?.receiptId : undefined,
      summary: message,
      timestamp: (toolCall.executedAt || new Date()).toISOString(),
      status,
    },
  });
  if (toolCall.status !== "PENDING") {
    const messages: Record<string, string> = {
      EXECUTED: "Cette action a déjà été exécutée avec succès.",
      REJECTED: "Cette action a été annulée. Aucune nouvelle exécution n'est autorisée.",
      EXECUTING: "Cette action est en cours. Vérifiez son résultat avant de réessayer.",
      FAILED: "Cette action a échoué. Vérifiez les données puis préparez une nouvelle demande.",
      EXPIRED: "Cette proposition a expiré. Préparez une nouvelle demande pour vérifier les détails.",
    };
    return resultFor((toolCall.status in messages ? toolCall.status : "FAILED") as ActionStatus, messages[toolCall.status] || "Action indisponible.", toolCall.result);
  }
  const tool = TOOLS[toolCall.toolName];
  if (!toolCall.requiresConfirm || !tool || !requiresActionConfirmation(toolCall.toolName, tool)) {
    return { success: false, message: "Cette action ne possède pas de demande de confirmation valide." };
  }
  const ownership = { conversation: { adminId, admin: { schoolId, status: 'active', School: { status: 'ACTIVE' } }, status: { not: "DELETED" } } };
  if (action === "cancel") {
    const cancelled = await prisma.aIToolCall.updateMany({
      where: { id: toolCallId, status: "PENDING", ...ownership }, data: { status: "REJECTED" },
    });
    if (!cancelled.count) return { success: false, message: "La décision a changé. Actualisez la discussion." };
    await prisma.aIMessage.create({ data: { conversationId: toolCall.conversationId, role: "assistant", content: outputText(language, 'Action annulée. Aucune modification effectuée.', 'Action cancelled. No data was changed.', 'أُلغيت العملية. لم تُعدَّل أي بيانات.') } }).catch(() => null);
    return resultFor("REJECTED", "Action annulée. Aucune modification effectuée.");
  }
  if (isActionExpired(toolCall.createdAt) || ((toolCall.result as { continuation?: boolean } | null)?.continuation && Date.now() - toolCall.createdAt.getTime() >= 30 * 60_000)) {
    await prisma.aIToolCall.updateMany({ where: { id: toolCallId, status: "PENDING", ...ownership }, data: { status: "EXPIRED" } });
    return resultFor("EXPIRED", "Cette proposition a expiré. Préparez une nouvelle demande pour vérifier les détails.");
  }
  let args: Record<string, any>;
  try { args = prepareConfirmedArguments(tool, toolCall.arguments, updatedArgs); }
  catch (error: any) { return { success: false, message: error.message, actionStatus: "PENDING" as ActionStatus }; }

  if (managedActions.has(toolCall.toolName)) {
    if (updatedArgs) {
      const allowed: Record<string, string[]> = {
        create_parent: ['name', 'surname', 'phone', 'address'],
        update_parent: ['address'],
        create_student: ['name', 'surname', 'sex', 'nationalId', 'birthday', 'phone', 'address', 'parentNameOrPhone',
          'className', 'img', 'customTuition', 'tuitionOverrides'],
        add_expense: ['title', 'amount', 'category', 'date'],
      };
      if (Object.keys(updatedArgs).some(field => !allowed[toolCall.toolName]?.includes(field))) {
        return invalid('Champ non modifiable dans cette proposition.', 'action');
      }
    }
  }

  const attendanceId = (toolCall.result as { proposalDisplay?: { attendanceStudentId?: string } } | null)?.proposalDisplay?.attendanceStudentId;
  if (toolCall.toolName === 'mark_attendance' && attendanceId) {
    const student = await prisma.student.findFirst({ where: { id: attendanceId, schoolId }, select: { class: { select: { name: true } } } });
    if (!student || args.studentNameOrId !== attendanceId || student.class?.name !== args.className) {
      return { success: false, actionStatus: 'PENDING' as ActionStatus, message: 'Élève ou classe modifié. Relancez la recherche.' };
    }
  }

  if (toolCall.toolName === 'create_student') {
    if (!args.name.trim() || !args.surname.trim()) return invalid(outputText(language, 'Indiquez le prénom et le nom de famille.',
      'Enter the first and last name.', 'أدخل الاسم واللقب.'), !args.name.trim() ? 'name' : 'surname');
    // Check before saving a review AND before claiming it. A bad field is still editable.
    const issue = birthdayIssue(args.birthday);
    if (issue) return invalid(birthdayMessage(issue, language), 'birthday');
    if (args.customTuition !== undefined && !validTuition(args.customTuition)) return invalid(outputText(language,
      'Indiquez un tarif entre 0 et 1 000 000 DT avec trois décimales au maximum.',
      'Enter tuition from 0 to 1,000,000 DT with up to three decimal places.',
      'أدخل معلومًا بين 0 و1,000,000 دينار بثلاث منازل عشرية على الأكثر.'), 'customTuition');
    if (args.tuitionOverrides !== undefined && !validEnrollmentSchedule(args.tuitionOverrides)) return invalid(outputText(language,
      'Vérifiez les mois et leurs tarifs. Chaque mois de l’année scolaire ne peut apparaître qu’une fois.',
      'Check the amounts and select each month of this school year only once.',
      'راجع المبالغ واختر كل شهر من السنة الدراسية مرة واحدة فقط.'), 'tuitionOverrides');
    if (args.nationalId?.trim() && await prisma.student.findFirst({
      where: { schoolId, nationalId: args.nationalId.trim() }, select: { id: true },
    })) return enrollmentConflict('nationalId', language);
    if (args.phone?.trim() && await prisma.student.findFirst({
      where: { schoolId, phone: args.phone.trim() }, select: { id: true },
    })) return enrollmentConflict('phone', language);
    if (args.className && !await resolveClassByName(schoolId, args.className))
      return invalid(outputText(language, 'Choisissez une classe de votre établissement.', 'Select a class at this school.', 'اختر قسمًا من هذه المدرسة.'), 'className');
    if (updatedArgs && Object.hasOwn(updatedArgs, 'parentNameOrPhone')) {
      // Replacing or removing a guardian must never create one from an obsolete phone.
      delete args.parentPhone;
      delete args.parentName;
    }
    if (args.parentNameOrPhone) {
      const parent = await prisma.parent.findFirst({
        where: { id: args.parentNameOrPhone, schoolId }, select: { name: true, surname: true },
      });
      if (!parent) return invalid(outputText(language, 'Choisissez un parent de votre établissement.', 'Select a parent at this school.', 'اختر وليًّا من هذه المدرسة.'), 'parentNameOrPhone');
      args.parentName = [parent.name, parent.surname].join(' ').trim();
    }
    if (updatedArgs?.img) {
      const origin = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, '');
      const prefix = `${origin}/storage/v1/object/public/uploads/mobile/${schoolId}/admin/${adminId}/enrollment-photo/`;
      const objectName = origin && args.img.startsWith(prefix) ? args.img.slice(prefix.length) : '';
      if (!/^[a-z0-9._-]+$/i.test(objectName)) return invalid(outputText(language, 'Ajoutez la photo depuis la fiche.', 'Add the photo from the profile.', 'أضف الصورة من الملف.'), 'img');
    }
  }

  if (toolCall.toolName === 'record_parent_payment' && (!Number.isFinite(args.amount) || args.amount <= 0)) {
    return { success: false, actionStatus: 'PENDING' as ActionStatus, message: outputText(language, 'Indiquez le montant reçu avec Modifier avant de confirmer.', 'Enter the amount received using Edit before confirming.', 'أدخل المبلغ المستلم باستخدام «تعديل» قبل التأكيد.') };
  }

  if (managedActions.has(toolCall.toolName)) {
    try { args = await reviewSchoolArguments(schoolId, toolCall.toolName, args); }
    catch (error) {
      if (error instanceof DraftIssue) return invalid(error.message, error.field);
      return invalid('Vérification momentanément indisponible. Réessayez sur cette carte.', 'action');
    }
  }

  const review = (message: string, reviewedArgs = toolCall.arguments as Record<string, any>, display: any = (toolCall.result as any)?.proposalDisplay) => ({
    success: false, actionStatus: 'PENDING' as ActionStatus, reviewRequired: true,
    message: toolCall.toolName === 'create_student' ? outputText(language,
      'Vérifiez la fiche. L’élève sera inscrit après confirmation.',
      'Check the details. The student will be enrolled when you press Confirm.',
      'راجع الملف. سيتم تسجيل التلميذ عند الضغط على تأكيد.') : outputText(language, message, 'Review the updated details, then press Confirm again. No action has been executed.', 'يرجى مراجعة التفاصيل المحدّثة ثم الضغط على «تأكيد» مجدداً. لم تُنفَّذ أي عملية بعد.'),
    proposal: buildActionCardMetadata(toolCall.id, toolCall.toolName, reviewedArgs, outputText(language, message, 'Review the updated details before confirming.', 'يرجى مراجعة التفاصيل المحدّثة قبل التأكيد.'), display || undefined),
  });
  if (toolCall.toolName === 'void_expense') {
    const prepared = await prepareExpenseReversal(args, { schoolId, adminId, adminName: 'Admin', language });
    if (!prepared) {
      await prisma.aIToolCall.updateMany({ where: { id: toolCallId, status: 'PENDING', ...ownership }, data: { status: 'FAILED' } });
      return resultFor('FAILED', 'Cette dépense est introuvable ou a déjà été annulée. Aucune nouvelle annulation effectuée.');
    }
    if (!sameActionArguments(args, prepared.args) || !sameActionArguments((toolCall.result as any)?.proposalDisplay?.expense, prepared.display.expense)) {
      const revised = await prisma.aIToolCall.updateMany({ where: { id: toolCallId, status: 'PENDING', arguments: { equals: toolCall.arguments as Prisma.InputJsonValue }, ...ownership }, data: { arguments: prepared.args, result: { ...((toolCall.result as { continuation?: boolean } | null)?.continuation ? { continuation: true } : {}), proposalDisplay: JSON.parse(JSON.stringify(prepared.display)) } } });
      if (!revised.count) return { success: false, actionStatus: 'PENDING' as ActionStatus, message: 'La proposition a changé. Actualisez la discussion.' };
      return review('Vérifiez les détails actuels de la dépense, puis confirmez son annulation. Aucune modification effectuée.', prepared.args, prepared.display);
    }
  }
  if (PAYMENT_ACTIONS.has(toolCall.toolName)) {
    try {
      const prepared = await preparePaymentAction(toolCall.toolName, args, { schoolId, adminId, adminName: 'Admin', language });
      if (prepared && (!sameActionArguments(prepared.args, toolCall.arguments) || !sameActionArguments(prepared.display, (toolCall.result as any)?.proposalDisplay))) {
        const revised = await prisma.aIToolCall.updateMany({ where: { id: toolCallId, status: 'PENDING', arguments: { equals: toolCall.arguments as Prisma.InputJsonValue }, ...ownership }, data: { arguments: prepared.args, result: { ...((toolCall.result as { continuation?: boolean } | null)?.continuation ? { continuation: true } : {}), proposalDisplay: JSON.parse(JSON.stringify(prepared.display)) } } });
        if (!revised.count) return review('La proposition a changé. Actualisez la discussion.');
        return review('Vérifiez les montants et les soldes mis à jour, puis confirmez. Aucun paiement effectué.', prepared.args, prepared.display);
      }
      if (toolCall.toolName === 'record_payment' && !prepared?.args.items?.length) return { success: false, actionStatus: 'PENDING' as ActionStatus, message: 'Choisissez au moins une ligne et son montant avec Modifier.' };
    } catch (error: any) { return { success: false, actionStatus: 'PENDING' as ActionStatus, message: error.message }; }
  }
  if (reviewFingerprint !== actionReviewFingerprint(toolCall.id, toolCall.toolName, toolCall.arguments)) {
    return review('Vérifiez cette version de la proposition puis confirmez à nouveau. Si nécessaire, mettez votre application à jour.');
  }
  // Editing and executing are distinct decisions. The next card reflects saved, validated edits.
  if (!sameActionArguments(args, toolCall.arguments)) {
    const previousArgs = toolCall.arguments as Record<string, any>;
    const targetChanged = args.studentNameOrId !== previousArgs.studentNameOrId || args.parentNameOrId !== previousArgs.parentNameOrId;
    const revised = await prisma.aIToolCall.updateMany({
      where: { id: toolCallId, status: 'PENDING', arguments: { equals: toolCall.arguments as Prisma.InputJsonValue }, ...ownership },
      data: { arguments: args, ...(targetChanged ? { result: {} } : {}) },
    });
    if (!revised.count) return { success: false, actionStatus: 'PENDING' as ActionStatus, message: 'Cette proposition a changé sur un autre appareil. Actualisez la discussion.' };
    return review('Modifications préparées. Vérifiez les nouveaux détails puis appuyez sur Confirmer. Aucune action exécutée.', args, targetChanged ? null : (toolCall.result as any)?.proposalDisplay);
  }

  // An editor submission is never permission to execute, including unchanged edits.
  if (updatedArgs !== undefined) return review('Vérifiez cette proposition puis confirmez avec le bouton de la carte. Aucune action exécutée.');

  // Only one explicit button request can claim the proposal, even across concurrent taps/devices.
  const claimed = await prisma.aIToolCall.updateMany({
    where: { id: toolCallId, status: "PENDING", requiresConfirm: true, arguments: { equals: toolCall.arguments as Prisma.InputJsonValue }, ...ownership },
    data: { status: "EXECUTING", confirmedAt: new Date(), arguments: args },
  });
  if (!claimed.count) {
    const latest = await prisma.aIToolCall.findUnique({ where: { id: toolCallId }, include: { conversation: { include: { admin: true } } } });
    if (!latest || latest.conversation.adminId !== adminId || latest.conversation.admin?.schoolId !== schoolId || latest.conversation.status === 'DELETED') return { success: false, message: 'Cette action n’est plus accessible à votre compte.' };
    if (latest?.status === 'PENDING') return review('La proposition a changé. Vérifiez ces détails avant de confirmer.', latest.arguments as Record<string, any>);
    return resultFor((latest?.status || 'EXECUTING') as ActionStatus, 'La décision a changé. Actualisez la discussion pour vérifier son résultat.', latest?.result);
  }

  const admin = toolCall.conversation.admin!;
  const context: ToolContext = { schoolId, adminId, language, actionId: toolCall.id, adminName: [admin.name, admin.surname].filter(Boolean).join(" ") || admin.username || "Admin" };
  let executionFinished = false;
  try {
    const result = await runRegisteredTool(tool.name, args, context, "confirmed_mutation") as any;
    const failed = !result || result.success === false || Boolean(result.error);
    executionFinished = !failed;
    const message = outputText(language, cleanTelegramFormattingForMobile(result?.message || result?.formattedText || (failed ? "L'action n'a pas pu être enregistrée." : 'Action enregistrée avec succès.')), failed ? 'The action could not be recorded. Check its status before trying again.' : 'The action was recorded successfully.', failed ? 'تعذّر تسجيل العملية. يرجى التحقق من حالتها قبل إعادة المحاولة.' : 'تم تسجيل العملية بنجاح.');
    await prisma.aIToolCall.update({ where: { id: toolCallId }, data: {
      status: failed ? "FAILED" : "EXECUTED", result: { ...result, ...((toolCall.result as any)?.proposalDisplay ? { proposalDisplay: (toolCall.result as any).proposalDisplay } : {}) },
      ...(failed ? {} : { executedAt: new Date() }),
    } });
    // A history failure must never turn a completed write into a retryable failed write.
    await prisma.aIMessage.create({ data: { conversationId: toolCall.conversationId, role: "assistant", content: message } }).catch(error => console.warn("[MobileAgent] Action history unavailable", error));
    return resultFor(failed ? "FAILED" : "EXECUTED", message, result);
  } catch (error: any) {
    // Only a known student transaction rollback can reopen a claimed proposal.
    if (!executionFinished && toolCall.toolName === 'create_student' && error instanceof StudentFieldConflict) {
      const reopened = await prisma.aIToolCall.updateMany({
        where: { id: toolCallId, status: 'EXECUTING', executedAt: null, arguments: { equals: args }, ...ownership },
        data: { status: 'PENDING', confirmedAt: null },
      });
      if (reopened.count) return enrollmentConflict(error.field, language);
      return resultFor('EXECUTING', 'Vérifiez le statut de cette fiche avant de continuer.');
    }
    console.warn("[Hnia] Confirmation could not be verified", { type: error?.name, code: error instanceof ToolFailure ? error.code : undefined });
    if (executionFinished || (error instanceof ToolFailure && error.code === 'UNVERIFIED_RESULT')) return resultFor("EXECUTING", "L'action a été traitée mais sa vérification est indisponible. Vérifiez les données avant toute nouvelle demande.");
    await prisma.aIToolCall.update({ where: { id: toolCallId }, data: { status: "FAILED", result: { error: "EXECUTION_FAILED" } } }).catch(() => null);
    return resultFor("FAILED", "L'action n'a pas pu être confirmée. Vérifiez son résultat avant de préparer une nouvelle demande.");
  }
}

export function confirmMobileAction(params: Parameters<typeof confirmAction>[0]) {
  return traceTurn(() => traceStage("confirmation", () => confirmAction(params)));
}
