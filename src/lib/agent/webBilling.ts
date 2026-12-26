import prisma from "@/lib/prisma";
import type { ToolContext } from "@/lib/telegram/tools/readTools";
import { transitionContinuation, type Continuation } from "./continuation";
import { normalizeEntityName } from "./entityResolution";
import { paymentQuestionBody } from "./paymentDraft";
import { schoolDate } from "./dataAccuracy";
import { normalizeSpokenText } from "./semanticIntent";
import { outputText } from "./outputLanguage";
import { executeFreshSchoolRead } from "./schoolRead";
import { buildWebReport, type WebReport } from "./webReports";
import { refinementClass, splitTuitionPeriod, tuitionPeriod, type WebRead } from "./webReadQueries";

// A statement like “Amine a payé 50 DT” still goes through the proposal flow.
export function tuitionQuestion(message: string) {
  if (message.length > 180) return;
  const clean = paymentQuestionBody(message);
  if (!clean) return;
  const { text: base, period } = splitTuitionPeriod(clean);
  const match = base.match(/^(.+?) (?:a(?:-t-(?:il|elle))? (?:pay[ée]|r[ée]gl[ée])|(?:kh|5)[ae]?l+[ae]?s(?:ni|na)?|خلّ?ص|دفع|paid)(?: (?:la |sa )?scolarit[ée])?$/iu)
    ?? base.match(/^(?:has|did) (.+?) (?:paid|pay)$/iu);
  if (!match) return;
  const name = match[1].replace(/^(?:(?:l['’])?[ée]l[èe]ve|student|تلميذ) /iu, "").trim();
  if (!/^[\p{L}\p{M}\p{N} ’'-]{1,100}$/u.test(name) || /^(?:qui|quel|quels|quelle|combien|who|which|chkoun|chkon|شكون|من)(?: |$)/iu.test(name)) return;
  return { name, period };
}

export function isStudentPronoun(query: string) {
  return /^(?:il|elle|lui|he|she|howa|houwa|hiya|هو|هي)$/iu.test(query);
}

export function verifiedBillingSubject(state: Continuation | null) {
  if (!state || state.expiresAt <= Date.now()) return;
  if (state.intent === "read" && state.phase === "ready" && state.readId) return state.studentId;
  // A rejected student card identifies the subject, never the payment outcome.
  if (state.intent === "payment" && state.action === "record_payment" && state.proposalId &&
      (state.phase === "cancelled" || state.phase === "completed")) return state.studentId;
}

export function paymentQuestion(message: string) {
  return tuitionQuestion(message)?.name;
}

export async function previousWebRead(conversationId: string, context: ToolContext, state: Continuation | null): Promise<WebRead | undefined> {
  if (state?.intent !== "read" || state.phase !== "ready" || !state.readId || state.expiresAt <= Date.now()) return;
  const row = await prisma.aIToolCall.findFirst({
    where: { id: state.readId, conversationId, status: "EXECUTED", requiresConfirm: false,
      toolName: { in: ["get_classes", "get_students", "get_student_billing", "get_attendance", "get_payments", "get_class_timetable"] },
      conversation: { status: "ACTIVE", adminId: context.adminId, admin: { schoolId: context.schoolId, status: "active" } } },
    select: { toolName: true, arguments: true, result: true },
  });
  const result = row?.result as { scopeSchoolId?: string; studentId?: string; month?: number; year?: number; date?: string; hasMore?: boolean; records?: {studentId?: string}[] } | null;
  if (!row || result?.scopeSchoolId !== context.schoolId) return;
  const args = row.arguments as Record<string, unknown>;
  if (row.toolName === "get_classes" && state.operation?.name === "timetable_lookup") {
    const day = state.operation.args.day;
    return { name: row.toolName, args, pickTimetable: typeof day === "string" ? { day } : {} };
  }
  if (row.toolName === "get_student_billing" && result.studentId !== state.studentId) return;
  if (row.toolName === "get_payments") {
    const only = result.hasMore === false && result.records?.length === 1 ? result.records[0].studentId : undefined;
    return { name: row.toolName, args: { ...args, month: result.month, year: result.year },
      ...(only && only === state.studentId && { singleStudentId: only }) };
  }
  if (row.toolName === "get_attendance") return { name: row.toolName, args: { ...args, date: result.date } };
  return { name: row.toolName, args };
}

export async function readWebTuition(studentId: string, conversationId: string, context: ToolContext, state: Continuation | null, period = schoolDate().slice(0, 7)) {
  const args = { studentNameOrId: studentId, kind: "TUITION", period };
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

export async function webBillingTurn(message: string, conversationId: string, context: ToolContext, state: Continuation | null, previous?: WebRead) {
  // "This family" refers to the outstanding line in the verified list. Verify
  // that student's tuition for that period again, never infer a household total.
  const follow = normalizeSpokenText(message).trim().replace(/[.?!؟\s]+$/u, "");
  if (/^(?:et |w )?(?:combien (?:reste(?:-t-il)?|il reste)(?: a payer)? (?:pour|a) (?:cette famille|cet eleve)|(?:9adeh|kadeh) (?:b9a|mazel) (?:3lihom|3lih|lel famille)|قداش (?:بقى|مازال) عليهم)$/u.test(follow)) {
    if (previous?.name === "get_payments" && previous.singleStudentId && state?.period &&
        state.period === previous.args.year + "-" + String(previous.args.month).padStart(2, "0")) {
      return readWebTuition(previous.singleStudentId, conversationId, context, state, state.period);
    }
    const reply = "De quel élève s’agit-il ? Précisez son nom complet pour vérifier le solde de scolarité.";
    await prisma.aIMessage.create({ data: { conversationId, role: "assistant", content: reply } });
    return { success: true as const, conversationId, message: reply, followUpSuggestions: [] };
  }

  // A typed class reply to the name picker must narrow the original search,
  // never open an unfiltered roster or silently reset the requested month.
  const lookup = previous?.name === "get_students" && state?.operation?.name === "tuition_lookup"
    && typeof previous.args.query === "string" ? previous.args.query : undefined;
  const chosenClass = lookup && refinementClass(message);
  const chosenPeriod = lookup && tuitionPeriod(message, state?.period);
  const question = lookup && (chosenClass || chosenPeriod)
    ? { name: lookup, period: chosenPeriod || state?.period } : tuitionQuestion(message);
  if (!question) {
    if (previous?.name === "get_student_billing" && previous.args.kind === "TUITION" && state?.studentId) {
      const period = tuitionPeriod(message, typeof previous.args.period === "string" ? previous.args.period : undefined);
      if (period) return readWebTuition(state.studentId, conversationId, context, state, period);
    }
    return;
  }
  const { name: query, period } = question;
  const pronoun = isStudentPronoun(query);
  if (pronoun) {
    const studentId = verifiedBillingSubject(state);
    if (studentId) return readWebTuition(studentId, conversationId, context, state, period);
    // Keep a previous list of candidates available, never search the whole
    // school for a pronoun or select a student from generated chat text.
    const message = outputText(context.language,
      "Quel élève souhaitez-vous vérifier ? Indiquez son nom complet dans la question.",
      "Which student should I check? Include their full name in the question.",
      "أي تلميذ تقصد؟ اذكر اسمه الكامل في السؤال.");
    await prisma.aIMessage.create({ data: { conversationId, role: "assistant", content: message } });
    return { success: true, conversationId, message };
  }

  // A student named after a timetable or attendance request can be in any class.
  // Keep the filter for a verified roster or a refinement of the current picker.
  const roster = previous?.name === "get_students" && (!previous.args.query || (lookup && chosenPeriod));
  const className = chosenClass || (roster && typeof previous?.args.className === "string" ? previous.args.className : undefined);
  const args = { ...(className && { className }), query, limit: 100, offset: 0 };
  const fresh = await executeFreshSchoolRead("get_students", args, context, conversationId);
  const list = fresh.success ? buildWebReport("get_students", args, fresh.output, fresh.toolCallId) : undefined;
  if (!list) return { success: false, conversationId, message: "Recherche indisponible. Réessayez avec le nom et la classe." };
  const exact = list.rows.filter(row => normalizeEntityName(row.label) === normalizeEntityName(query));
  if (!fresh.output.hasMore && exact.length === 1 && exact[0].studentId) {
    return readWebTuition(exact[0].studentId, conversationId, context, state, period);
  }

  const location = className ? " · " + className : "";
  const choices = list.rows.length > 0;
  const reply = choices ? outputText(context.language, "Quel élève souhaitez-vous vérifier ?", "Which student should I check?", "أي تلميذ تقصد؟")
    : outputText(context.language, "Aucun élève trouvé pour « " + query + " »" + location + ". Vérifiez le nom dans la liste de classe.",
      "No student found for “" + query + "”" + location + ". Check the class list.", "لا يوجد تلميذ بهذا الاسم. تحقق من قائمة القسم.");
  const selectedMonth = period ?? schoolDate().slice(0, 7);
  const month = new Intl.DateTimeFormat("fr-FR", { month: "long", year: "numeric", timeZone: "UTC" })
    .format(new Date(selectedMonth + "-01T00:00:00Z"));
  const webReport: WebReport | undefined = choices ? { ...list, title: reply,
    subtitle: [className, month].filter(Boolean).join(" · "), forBilling: true } : undefined;
  const saved = await transitionContinuation(conversationId, context, state, async tx => {
    await tx.aIMessage.create({ data: { conversationId, role: "assistant", content: reply, toolCallId: fresh.toolCallId } });
    return { state: { intent: "read", phase: "ready", readId: fresh.toolCallId,
      ...(choices && { operation: { name: "tuition_lookup", args: {} }, period: selectedMonth }) }, value: true };
  });
  if (!saved) return { success: false, conversationId, message: "La discussion a changé. Relancez la recherche." };
  return { success: true, conversationId, message: reply, webReport,
    followUpSuggestions: choices ? [] : [className ? "Élèves de la classe «" + className + "»" : "Liste des classes"] };
}
