import { durationLabel } from "./schoolInsights";
import { calendarDay } from "./schoolCalendar";

/** Whitelist the display values we keep in a web thread. Never render a raw tool object. */
export type WebReport = {
  kind: "teachers" | "students" | "classes" | "payments" | "billing" | "cash" | "attendance" | "history" | "ledger" | "profile" | "timetable" | "stats";
  title: string;
  subtitle?: string;
  empty?: string;
  cashDate?: string;
  total?: number;
  highlight?: string;
  metrics?: { label: string; value: string }[];
  rows: { receiptId?: string; day?: string; label: string; detail?: string; value?: string; studentId?: string; prompt?: string }[];
  readId?: string;
  more?: boolean;
  forAttendance?: boolean;
  forBilling?: boolean;
  settled?: boolean;
  rosterClass?: string;
  timetable?: { className: string; day?: string; draft: boolean };
  attendance?: { previous?: string; className?: string; missing: number; enrolled: number };
  tuitionState?: "paid" | "partial" | "unpaid" | "unknown";
};

type RecordData = Record<string, any>;
const dt = (amount: unknown) => {
  const n = Number(String(amount ?? "").replace(/\s*(DT|TND)$/i, "").trim());
  if (amount == null || amount === "" || !Number.isFinite(n)) return "—";
  return new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 3 }).format(n) + " DT";
};
const metrics = (...pairs: [string, unknown][]) => pairs.filter(([, value]) => value != null)
  .map(([label, value]) => ({ label, value: String(value) }));
const label = (value: unknown) => typeof value === 'string' ? value : '';
const status = (key: string) => ({ ABSENT: "Absent", LATE: "Retard", PRESENT: "Présent" } as Record<string,string>)[key] || "—";

// Older web threads kept only this exact French date. Never substitute today or
// match a historical transaction by student name, amount or row position.
export function cashReportDay(report: WebReport) {
  if (report.kind !== "cash" || report.title !== "Caisse du jour") return;
  if (report.cashDate) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(report.cashDate)) return;
    const date = new Date(report.cashDate + "T12:00:00Z");
    if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== report.cashDate) return;
    return report.cashDate;
  }
  const subtitle = report.subtitle ?? "";
  const match = /^\p{L}+ (\d{1,2}) (\p{L}+) (\d{4})$/u.exec(subtitle);
  if (!match) return;
  const months = "janvier février mars avril mai juin juillet août septembre octobre novembre décembre".split(" ");
  const month = months.indexOf(match[2]) + 1;
  if (!month) return;
  const day = match[3] + "-" + String(month).padStart(2, "0") + "-" + match[1].padStart(2, "0");
  const date = new Date(day + "T12:00:00Z");
  if (date.toLocaleDateString("fr-FR", { timeZone: "Africa/Tunis", weekday: "long", day: "numeric", month: "long", year: "numeric" }) === subtitle) return day;
}

export function buildWebReport(tool: string, args: RecordData, data: RecordData, readId: string, pickTimetable?: { day?: string }): WebReport | undefined {
  if (!data || data.error || data.success === false || data.found === false) return;
  const summary = data.summary || {};
  const records: RecordData[] = Array.isArray(data.records) ? data.records : [];
  const group = args.className || data.filters?.className;
  if (tool === "get_teacher_payroll" && Array.isArray(data.teachers)) {
    return { kind: "teachers", title: "Paie des enseignants", subtitle: data.targetMonth,
      rows: data.teachers.map((row: RecordData) => ({ label: label(row.name),
        detail: row.status + " · Versé " + dt(row.amountPaid), value: "Reste " + dt(row.remaining) })),
      empty: "Aucun enseignant trouvé." };
  }
  if (tool === "get_teachers" && Array.isArray(data.teachers)) {
    return { kind: "teachers", title: "Enseignants", highlight: String(data.total),
      rows: data.teachers.map((row: RecordData) => ({ label: label(row.name) })),
      empty: "Aucun enseignant trouvé." };
  }
  if (tool === "get_school_stats") {
    return { kind: "stats", title: "Effectifs de l’école", metrics: metrics(["Élèves", data.students],
      ["Classes", data.classes], ["Parents", data.parents]),
      rows: [{ label: "Enseignants", value: String(data.teachers) }, { label: "Personnel", value: String(data.staff) }] };
  }
  if (tool === 'get_daily_caisse' && data.summary) {
    return { kind: "cash", title: args.date === "yesterday" ? "Caisse d’hier" : "Caisse du jour", subtitle: data.date, cashDate: data.cashDate,
      highlight: dt(summary.netCashBalance),
      metrics: metrics(["Recettes", dt(summary.totalIncomes)], ["Dépenses", dt(summary.totalExpenses)], ["Paiements", summary.paymentsCount]),
      rows: [...(data.incomesDetail || []).map((r: RecordData) => ({
        label: r.title, detail: r.category, value: "+ " + dt(r.amount),
        ...(typeof r.receiptId === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(r.receiptId) && { receiptId: r.receiptId }),
      })),
        ...(data.expensesDetail || []).map((r: RecordData) => ({ label: r.title, detail: r.category, value: "− " + dt(r.amount) }))] };
  }
  if (tool === 'get_financial_summary') {
    return { kind: "cash", title: "Bilan financier", subtitle: data.periodFrench || data.period,
      highlight: dt(data.netProfit), metrics: metrics(["Recettes",dt(data.totalIncome)], ["Dépenses",dt(data.totalExpense)], ["Impayés",dt(data.unpaidTuition)]), rows: [] };
  }
  if (tool === 'get_payments' && Array.isArray(data.records)) {
    const paid = args.status === "PAID";
    const overview = data.overview || {};
    return { kind: "payments", readId, title: paid ? "Scolarités payées" : args.status === "PARTIAL" ? "Paiements partiels" : "Impayés du mois",
      subtitle: [data.feePeriodFrench, group ? "Classe " + group : args.studentName || args.parentName || "Toute l’école"].filter(Boolean).join(" · "),
      highlight: dt(paid ? records.reduce((sum, row) => sum + Number(row.paidAmount), 0) : args.status === "PARTIAL" ? overview.partialRemainingAmount : data.totalOutstanding),
      metrics: metrics(["À jour",overview.paidCount], ["Partiels",overview.partialCount], ["Impayés",overview.unpaidCount]),
      empty: paid ? "Aucune scolarité réglée pour ce filtre." : args.status === "PARTIAL"
        ? "Aucun paiement partiel pour ce filtre." : "Aucun solde dû pour ce filtre.",
      rows: records.map(r => ({ label: r.studentName,
        detail: [r.class, !paid && r.paidAmount > 0 ? "Partiel · Versé " + dt(r.paidAmount) : !paid ? "Impayé" : ""].filter(Boolean).join(" · "),
        value: (!paid && r.paidAmount > 0 ? "Reste " : "") + dt(paid ? r.paidAmount : r.dueAmount), studentId: !paid && r.dueAmount > 0 ? r.studentId : undefined })) };
  }
  if (tool === 'get_student_billing' && Array.isArray(data.rows)) {
    if (args.kind === "TUITION" && /^\d{4}-\d{2}$/.test(args.period)) {
      const period = new Intl.DateTimeFormat("fr-FR", { month: "long", year: "numeric", timeZone: "UTC" })
        .format(new Date(args.period + "-01T00:00:00Z"));
      const row = data.rows.find((item: RecordData) => item.kind === "TUITION" && item.period === args.period);
      const valid = row && Number.isFinite(row.paid) && Number.isFinite(row.due);
      const status = !valid ? "Aucune échéance trouvée" : row.due > 0
        ? (row.paid > 0 ? "Partiellement payée" : "Non payée") : row.paid > 0 ? "Payée" : "Aucun solde dû";
      return { kind: "billing", title: data.beneficiary, subtitle: "Scolarité · " + period, readId,
        tuitionState: !valid ? "unknown" : row.due <= 0 ? "paid" : row.paid > 0 ? "partial" : "unpaid",
        settled: !valid || row.due <= 0, rows: [], metrics: valid
          ? metrics(["Statut", status], ["Payé", dt(row.paid)], ["Reste à payer", dt(row.due)])
          : metrics(["Statut", status]) };
    }
    return { kind: "billing", title: data.beneficiary, subtitle: "Scolarité et services", readId,
      rows: data.rows.map((r: RecordData) => ({ label: r.label, detail: [r.period, "Payé " + dt(r.paid)].join(" · "), value: "Reste " + dt(r.due) })) };
  }
  if (tool === 'get_attendance' && data.summary) {
    const names = (students: RecordData[], value: string) => (students || []).map(r => ({
      label: r.name, detail: [r.class, r.lesson].filter(Boolean).join(" · "), value,
    }));
    return { kind: "attendance", title: "Présences et absences", subtitle: [data.className, data.date].filter(Boolean).join(" · "),
      attendance: { previous: data.date && calendarDay("hier", data.date)?.date, className: args.className, missing: summary.unrecordedCount, enrolled: summary.totalInscrits },
      metrics: metrics(["Présents",summary.presentCount],["Absents",summary.absentCount],["Retards",summary.lateCount],["Sans appel",summary.unrecordedCount]),
      empty: summary.totalInscrits === 0 ? "Aucun élève inscrit dans ce périmètre." : undefined,
      total: data.groups?.length ?? data.totalRecords, rows: Array.isArray(data.groups)
        ? data.groups.map((row: RecordData) => ({ label: row.name, detail: row.enrolled + " inscrits · " + row.missing + " sans appel",
            value: row.enrolled === row.missing ? "Appel non effectué" : row.absent + " absents · " + row.late + " retards" }))
        : [...names(data.absentStudents,"Absent"), ...names(data.lateStudents,"Retard")] };
  }
  if (tool === "get_student_attendance_history") {
    return { kind: "history", title: data.student, subtitle: [data.className, data.period].filter(Boolean).join(" · "),
      metrics: metrics(["Absences",data.totalAbsences],["Retards",data.totalLates],["Séances",data.totalTrackedSessions]),
      rows: (data.recentHistory || []).map((r: RecordData) => ({ label: r.subject, detail: r.date, value: status(r.status) })) };
  }
  if (tool === "get_classes" && Array.isArray(data.classes)) {
    const prompt = pickTimetable ? "Emploi du temps" + (pickTimetable.day ? " " + pickTimetable.day : "") : "Élèves";
    return { kind: "classes", title: pickTimetable ? "Pour quelle classe ?" :
        data.largest ? "Effectif le plus élevé" : "Classes",
      subtitle: pickTimetable ? prompt : data.enrolled != null ? "Effectifs de l’école" : undefined,
      metrics: !pickTimetable && data.enrolled != null ? metrics(["Inscrits", data.enrolled], ["Affectés", data.assigned], ["Sans classe", data.unassigned]) : undefined,
      total: data.classes.length, empty: "Aucune classe trouvée.", rows: data.classes.map((r: RecordData) => ({
      label: r.name, detail: r.supervisor && r.supervisor !== "Non assigné" ? "Titulaire · " + label(r.supervisor) : label(r.level), value: String(r.studentCount) + (r.studentCount === 1 ? " élève" : " élèves"), prompt: prompt + " de la classe «" + r.name + "»",
    })) };
  }
  if (tool === "get_students" || (tool === "query_school_records" && data.entity === "students")) {
    const students: RecordData[] = tool === "get_students" ? data.students : records;
    if (!Array.isArray(students)) return;
    return { kind: "students", readId, title: args.withoutParent ? "Élèves sans parent lié" : group ? "Classe " + group : "Élèves",
      subtitle: [args.withoutParent && group, args.query].filter(Boolean).join(" · "),
      empty: args.query ? "Aucun élève trouvé pour ce nom." : "Aucun élève pour ce filtre.",
      rosterClass: tool === "get_students" && !args.query && !args.paymentStatus && !args.withoutParent && /^\d{1,2} ?[a-z]$/i.test(group) ? group : undefined,
      more: data.hasMore && typeof data.nextOffset === "number", total: data.total, rows: students.map(r => ({
        label: r.fullName || [label(r.name),label(r.surname)].filter(Boolean).join(" "),
        detail: label(r.class?.name) || label(r.class), studentId: tool === "get_students" ? r.id : undefined,
      })) };
  }
  if (tool === "get_student_profile" && data.student) {
    const s = data.student;
    return { kind: "profile", title: s.fullName, subtitle: [s.class, s.level].filter(Boolean).join(" · "), readId,
      metrics: metrics(["Payé sur l’année",s.tuitionSummary?.totalPaid],["Reste sur l’année",s.tuitionSummary?.totalRemainingDue],["Absences sur 30 j",s.attendance30Days?.absences]),
      rows: [s.parent?.name && { label: "Parent", value: s.parent.name }, ...(s.recentGrades || []).map((r: RecordData) => ({
        label: r.subject, detail: r.term, value: String(r.score),
      }))].filter(Boolean) };
  }
  if (tool === "get_expenses" || tool === "get_incomes") {
    return { kind: "ledger", title: tool === "get_expenses" ? "Dépenses" : "Recettes", subtitle: data.period, more: data.hasMore,
      total: summary.selectedCount ?? summary.filteredPeriodCount, highlight: dt(summary.selectedTotal ?? summary.filteredPeriodTotal),
      rows: records.map(r => ({ label: r.title, detail: [r.category, r.date].filter(Boolean).join(" · "), value: dt(r.amount) })) };
  }
  if (tool === "get_class_timetable" && Array.isArray(data.schedule)) {
    const draft = data.isDraft === true || data.schedule.some((r: RecordData) => r.isDraft);
    const day = data.selectedDay || args.day;
    return {
      kind: "timetable", title: args.includeDuration ? "Durée des cours" : args.subjectName ? "Enseignants par matière" : "Emploi du temps",
      subtitle: [data.class, day || "Semaine", args.subjectName, args.teacherName, draft && "Brouillon non publié"].filter(Boolean).join(" · "),
      highlight: args.includeDuration && data.schedule.length ? durationLabel(data.minutes) : undefined,
      metrics: args.includeEnrollment || args.includeDuration ? metrics(["Élèves inscrits", data.enrolled], ["Séances", data.totalSessions]) : undefined,
      empty: data.hasTimetable === false ? "Aucun planning enregistré pour cette classe." : "Aucune séance pour cette sélection.",
      timetable: !args.includeEnrollment && !args.includeDuration && !args.subjectName && !args.teacherName && data.hasTimetable !== false
        ? { className: data.class, day, draft } : undefined,
      rows: data.schedule.map((r: RecordData) => ({ label: r.subject, day: r.day, value: r.time,
        detail: [!day && (args.includeEnrollment || args.includeDuration || args.subjectName || args.teacherName) && r.day, r.teacher === "Non assigné" ? "Enseignant non assigné" : r.teacher,
          r.room, r.group != null && "Groupe " + r.group].filter(Boolean).join(" · ") })),
    };
  }
}
