import prisma from "@/lib/prisma";
import type { ToolContext } from "@/lib/telegram/tools/readTools";
import { transitionContinuation, type Continuation } from "./continuation";
import { normalizeEntityName } from "./entityResolution";
import { schoolDate } from "./dataAccuracy";
import { outputText } from "./outputLanguage";
import { executeFreshSchoolRead } from "./schoolRead";
import { buildWebReport, type WebReport } from "./webReports";

// A statement like “Amine a payé 50 DT” still goes through the proposal flow.
export function paymentQuestion(message: string) {
  const text = message.trim().replace(/\s+/g, " ");
  const question = /[?؟]\s*$|^est[- ]ce que | a-t-(?:il|elle) | (?:ou pas|walla|wala)(?: non| le)?[.!]*$/iu.test(text);
  if (!question || text.length > 180) return;
  const clean = text.replace(/[?؟!.]+$/u, "").trim().replace(/^est[- ]ce que /iu, "")
    .replace(/ (?:ou pas|walla|wala)(?: non| le)?$/iu, "");
  const match = clean.match(/^(.+?) (?:a(?:-t-(?:il|elle))? (?:pay[ée]|r[ée]gl[ée])|(?:kh|5)[ae]?l+[ae]?s|خلّ?ص|دفع|paid)(?: (?:la |sa )?scolarit[ée])?(?: (?:ce mois(?:-ci)?|this month|هالشهر))?$/iu)
    ?? clean.match(/^(?:has|did) (.+?) (?:paid|pay)(?: this month)?$/iu);
  if (!match) return;
  const name = match[1].replace(/^(?:(?:l['’])?[ée]l[èe]ve|student|تلميذ) /iu, "").trim();
  if (!/^[\p{L}\p{M}\p{N} ’'-]{1,100}$/u.test(name) || /^(?:qui|quel|quels|quelle|combien|who|which|chkoun|chkon|شكون|من)(?: |$)/iu.test(name)) return;
  return name;
}

const monthArgs = (studentNameOrId: string) => ({ studentNameOrId, kind: "TUITION", period: schoolDate().slice(0, 7) });

export async function readWebTuition(studentId: string, conversationId: string, context: ToolContext, state: Continuation | null) {
  const args = monthArgs(studentId);
  const fresh = await executeFreshSchoolRead("get_student_billing", args, context, conversationId);
  const report = fresh.success && fresh.output.studentId === studentId
    ? buildWebReport("get_student_billing", args, fresh.output, fresh.toolCallId) : undefined;
  if (!report) return { success: false as const, conversationId, message: outputText(context.language,
    "Scolarité indisponible. Je ne peux pas vérifier le paiement pour ce mois.",
    "I can’t verify this month’s tuition right now.", "تعذّر التحقق من دفع معلوم هذا الشهر.") };
  const saved = await transitionContinuation(conversationId, context, state, async tx => {
    await tx.aIMessage.create({ data: { conversationId, role: "assistant", content: fresh.message, toolCallId: fresh.toolCallId } });
    return { state: { intent: "read", phase: "ready", readId: fresh.toolCallId, studentId, period: args.period }, value: true };
  });
  return saved ? { success: true as const, conversationId, message: fresh.message, webReport: report }
    : { success: false as const, conversationId, message: "La discussion a changé. Relancez la consultation." };
}

export async function webBillingTurn(message: string, conversationId: string, context: ToolContext, state: Continuation | null) {
  const query = paymentQuestion(message);
  if (!query) return;
  const current = state && state.phase === "ready" && state.expiresAt > Date.now() ? state : null;
  const pronoun = /^(?:il|elle|lui|he|she|howa|houwa|hiya|هو|هي)$/iu.test(query);
  if (pronoun && current?.studentId) return readWebTuition(current.studentId, conversationId, context, state);

  // Only a previous server-verified class read may narrow this search.
  const previous = current?.readId && await prisma.aIToolCall.findFirst({
    where: { id: current.readId, conversationId, status: "EXECUTED", toolName: "get_students", requiresConfirm: false,
      conversation: { adminId: context.adminId, admin: { schoolId: context.schoolId, status: "active" } } },
    select: { result: true },
  });
  const roster = previous && previous.result as { scopeSchoolId?: string; filters?: { className?: string } };
  const className = roster && roster.scopeSchoolId === context.schoolId ? roster.filters?.className : undefined;
  const args = { ...(className && { className }), ...(!pronoun && { query }), limit: 100, offset: 0 };
  const fresh = await executeFreshSchoolRead("get_students", args, context, conversationId);
  const list = fresh.success ? buildWebReport("get_students", args, fresh.output, fresh.toolCallId) : undefined;
  if (!list) return { success: false, conversationId, message: "Recherche indisponible. Réessayez avec le nom et la classe." };
  const exact = list.rows.filter(row => normalizeEntityName(row.label) === normalizeEntityName(query));
  if (!pronoun && !fresh.output.hasMore && exact.length === 1 && exact[0].studentId) {
    return readWebTuition(exact[0].studentId, conversationId, context, state);
  }

  const location = className ? " · " + className : "";
  const choices = list.rows.length > 0;
  const reply = choices ? outputText(context.language, "Quel élève souhaitez-vous vérifier ?", "Which student should I check?", "أي تلميذ تقصد؟")
    : outputText(context.language, "Aucun élève trouvé pour « " + query + " »" + location + ". Vérifiez le nom dans la liste de classe.",
      "No student found for “" + query + "”" + location + ". Check the class list.", "لا يوجد تلميذ بهذا الاسم. تحقق من قائمة القسم.");
  const webReport: WebReport | undefined = choices ? { ...list, title: reply, subtitle: className, forBilling: true } : undefined;
  const saved = await transitionContinuation(conversationId, context, state, async tx => {
    await tx.aIMessage.create({ data: { conversationId, role: "assistant", content: reply, toolCallId: fresh.toolCallId } });
    return { state: { intent: "read", phase: "ready", readId: fresh.toolCallId }, value: true };
  });
  if (!saved) return { success: false, conversationId, message: "La discussion a changé. Relancez la recherche." };
  return { success: true, conversationId, message: reply, webReport,
    followUpSuggestions: choices ? [] : [className ? "Élèves de la classe «" + className + "»" : "Liste des classes"] };
}
