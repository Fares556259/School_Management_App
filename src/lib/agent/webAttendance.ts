import { refinementClass } from "./webReadQueries";
import { readWebTuition } from "./webBilling";
import prisma from "@/lib/prisma";
import type { ToolContext } from "@/lib/telegram/tools/readTools";
import { loadContinuation, transitionContinuation, type Continuation } from "./continuation";
import { prepareReviewedAction } from "./actionContinuation";
import { prepareContinuationPayment } from "./paymentContinuation";
import { executeFreshSchoolRead } from "./schoolRead";
import { schoolDate } from "./dataAccuracy";
import { buildWebReport } from "./webReports";

export function attendanceLookup(message: string, previous?: string) {
  const text = message.trim().replace(/[.!?؟]+$/u, "").trim();
  const className = previous && refinementClass(text);
  if (previous && className) return { query: previous, className };
  const match = text.match(/^abs[ae]nce(?:s)?\s+(?:de\s+)?([\p{L}\p{M}’'-]+(?: +[\p{L}\p{M}’'-]+){0,4}?)(?:\s+(?:classe\s+)?(\d+[a-z]))?$/iu);
  if (!match || /^(du|de|la|pour|classe|ce|aujourd|hier|demain|par|en|semaine|mois)\b|\b(?:hier|aujourd|demain|semaine|mois)\b/iu.test(match[1])) return;
  return { query: match[1], className: match[2]?.toUpperCase() };
}

export async function webAttendanceTurn(message: string, conversationId: string, context: ToolContext, state: Continuation | null) {
  const previous = state && state.expiresAt > Date.now() && state.operation?.name === "absence_lookup"
    ? state.operation.args.query : undefined;
  const lookup = attendanceLookup(message, typeof previous === "string" ? previous : undefined);
  if (!lookup) return;
  const { query, className } = lookup;
  const args = { query, ...(className && { className }), limit: 50 };
  const fresh = await executeFreshSchoolRead("get_students", args, context, conversationId);
  const report = fresh.success ? buildWebReport("get_students", args, fresh.output, fresh.toolCallId) : undefined;
  if (!report) return { success: false, conversationId, message: "Classe ou recherche indisponible. Vérifiez le nom de la classe." };
  const possible = report.rows.length;
  const reply = possible
    ? "Pour « " + query + " », choisissez l’élève et l’action souhaitée."
    : "Je n’ai trouvé aucun élève pour « " + query + " »" + (className ? " en " + className : "") + ". " +
      (className ? "Vérifiez le nom ou consultez la liste de la classe." : "Dans quelle classe dois-je chercher ?");
  const choices = possible ? [] : className ? ["Élèves de la classe «" + className + "»"] :
    (await prisma.class.findMany({ where: { schoolId: context.schoolId }, select: { name: true }, orderBy: { name: 'asc' } }))
      .filter(c => /^\d+\s*[a-z]$/i.test(c.name)).slice(0,8).map(c => "Classe " + c.name);
  const saved = await transitionContinuation(conversationId, context, state, async tx => {
    await tx.aIMessage.create({ data: { conversationId, role: "assistant", content: reply, toolCallId: fresh.toolCallId } });
    return { state: { intent: "read", phase: "ready", readId: fresh.toolCallId, operation: { name: "absence_lookup", args } }, value: true };
  });
  if (!saved) return { success: false, conversationId, message: "La discussion a changé. Relancez la recherche." };
  return { success: true, conversationId, message: reply, executedTool: "absence_lookup",
    webReport: possible ? { ...report, title: "Absences", subtitle: [query, className].filter(Boolean).join(" · "), forAttendance: true } : undefined, followUpSuggestions: choices };
}

// A row may only act on a verified result from the same active, unexpired turn.
export async function selectWebReportRow(selection: {
  readId: string; studentId?: string; task: "absence" | "attendanceHistory" | "collect" | "billing";
}, context: ToolContext) {
  const unavailable = { success: false as const, message: "Actualisez ce résultat avant de continuer." };
  const read = await prisma.aIToolCall.findFirst({ where: {
    id: selection.readId, status: "EXECUTED", requiresConfirm: false,
    conversation: { status: "ACTIVE", adminId: context.adminId, admin: { schoolId: context.schoolId, status: "active" } },
  }, select: { conversationId: true, toolName: true, arguments: true, result: true } });
  if (!read) return unavailable;
  const { conversationId, toolName } = read;
  const data = read.result as { scopeSchoolId?: string; students?: {id: string}[]; records?: {studentId: string; dueAmount: number}[];
    month?: number; year?: number; studentId?: string; student?: { id?: string };
    rows?: { kind: string; period: string; due: number }[] };
  const state = await loadContinuation(conversationId, context);
  if (!state || state.phase !== "ready" || state.expiresAt <= Date.now() || state.readId !== selection.readId ||
    state.proposalId || data?.scopeSchoolId !== context.schoolId) return unavailable;
  if (selection.task === "collect") {
    const balance = toolName === "get_payments" ? data.records?.find(row =>
      row.studentId === selection.studentId && row.dueAmount > 0) : undefined;
    const studentNameOrId = toolName === "get_student_billing" ? data.studentId :
      toolName === "get_student_profile" ? data.student?.id :
      balance?.studentId;
    if (!studentNameOrId || (balance && (!data.month || !data.year))) return unavailable;
    // Only a verified, outstanding monthly line may prefill a draft.
    const args = read.arguments as { kind?: string; period?: string };
    const monthly = toolName === "get_student_billing" && args.kind === "TUITION" && args.period;
    const line = monthly && data.rows?.find(row => row.kind === "TUITION" && row.period === monthly);
    if (monthly && (!line || !Number.isFinite(line.due) || line.due <= 0 || !/^\d{4}-(0[1-9]|1[0-2])$/.test(monthly))) return unavailable;
    const period = monthly || (balance ? String(data.year) + "-" + String(data.month).padStart(2, "0") : undefined);
    const amount = line ? line.due : balance?.dueAmount;
    return prepareContinuationPayment(conversationId, context, state, 'record_payment', {
      studentNameOrId, ...(period && {
        month: Number(period.slice(5)), year: Number(period.slice(0, 4)), items: [{ kind: "TUITION", period, amount }],
      }),
    }).catch(() => ({ success: false as const, message: "Paiement indisponible. Vérifiez le solde et l’année scolaire." }));
  }
  if (toolName !== "get_students" || !selection.studentId ||
    !data.students?.some(s => s.id === selection.studentId)) return unavailable;
  if (selection.task === "billing") return readWebTuition(selection.studentId, conversationId, context, state,
    state.operation?.name === "tuition_lookup" ? state.period : undefined);
  if (state.operation?.name !== "absence_lookup") return unavailable;
  const args = { studentNameOrId: selection.studentId };
  if (selection.task === "absence") {
    const student = await prisma.student.findFirst({ where: { id: selection.studentId, schoolId: context.schoolId },
      select: { class: { select: { name: true } } } });
    if (!student) return unavailable;
    return prepareReviewedAction(conversationId, context, state, "mark_attendance", {
      ...args, status: "ABSENT", date: schoolDate(), ...(student.class && { className: student.class.name }),
    });
  }
  const fresh = await executeFreshSchoolRead("get_student_attendance_history", args, context, conversationId);
  if (!fresh.success) return unavailable;
  const report = buildWebReport("get_student_attendance_history", args, fresh.output, fresh.toolCallId);
  const reply = "Historique des présences";
  const saved = await transitionContinuation(conversationId, context, state, async tx => {
    await tx.aIMessage.create({data: { conversationId, role: "assistant", content: reply, toolCallId: fresh.toolCallId }});
    return { state: { intent: "read", phase: "ready", readId: fresh.toolCallId, studentId: selection.studentId }, value: true };
  });
  return saved ? { success: true as const, conversationId, message: reply, webReport: report } : unavailable;
}
