import { schoolDate } from "./dataAccuracy";
import { z } from 'zod';
import { TOOLS } from '@/lib/telegram/tools';
import type { ToolContext } from '@/lib/telegram/tools/readTools';
import { prepareConfirmedArguments, requiresActionConfirmation } from './actionPolicy';
import { traceStage } from './tracing';

const outputSchema = z.object({
  success: z.boolean().optional(),
  found: z.boolean().optional(),
  message: z.string().optional(),
  formattedText: z.string().optional(),
  scopeSchoolId: z.string().optional(),
}).passthrough();

const count = z.number().int().nonnegative();
const money = z.union([z.number().finite(), z.string().regex(/^[+-]?\d+(?:[.,]\d+)?\s*(?:DT|TND)$/i)]);
const ledgerRow = z.object({ id: z.number().int(), title: z.string(), amount: money, category: z.string(), date: z.string() });
const schedule = z.array(z.object({ day: z.string(), time: z.string(), subject: z.string() }));
const resultList = z.array(z.object({}).passthrough());

const resultObject = z.object({}).passthrough();
const artifact = z.object({ success: z.literal(true), message: z.string(), summary: z.string(), data: resultObject.optional() });

export const readResultSchemas = {
  query_school_records: z.object({ entity: z.string(), total: count, records: resultList }),
  get_student_profile: z.object({ student: z.object({ id: z.string(), fullName: z.string() }) }),
  list_unassigned_students: z.object({ totalCount: count, students: resultList }),
  get_teachers: z.object({ total: count, teachers: z.array(z.object({ name: z.string() }).strict()) }),
  get_teacher_payroll: z.object({ total: count, teachers: resultList }),
  get_staff: z.object({ total: count, staff: resultList }),
  get_salary_details: z.object({ id: z.string(), fullName: z.string(), remainingToPay: money, academicMonthsSchedule: resultList }),
  get_attendance: z.object({ date: z.string(), summary: resultObject, absentStudents: resultList, lateStudents: resultList }),
  get_exams: z.object({ total: count, exams: resultList }),
  get_partial_payments: z.object({ count, totalOutstanding: money, items: resultList }),
  get_financial_anomalies: z.object({ totalAnomaliesDetected: count, chronicUnpaidStudents: z.object({ count, students: resultList }), largeExpenses: z.object({ count, expenses: resultList }) }),
  find_available_teachers: z.object({ availableCount: count, availableTeachers: resultList }),
  get_timetable_conflicts: z.object({ clean: z.boolean(), totalConflicts: count, conflicts: resultList }),
  suggest_best_timetable_slot: z.object({ className: z.string(), topSuggestions: resultList, readyToApplyAction: resultObject }),
  get_announcements: z.object({ totalCount: count, announcements: resultList }),
  get_assignments: z.object({ totalCount: count, assignments: resultList }),
  get_assignment_details: z.object({ title: z.string(), totalStudents: count, submittedList: resultList, missingStudents: resultList }),
  get_resources: z.object({ totalCount: count, resources: resultList }),
  get_morning_briefing: z.object({ date: z.string(), totalEnrolled: count, sessionsCountToday: count, schedulePreview: resultList }),
  get_audit_log: z.object({ totalMatching: count, logs: resultList }),
  get_hnia_teachings: z.object({ count, teachings: resultList }),
  get_reminders: z.object({ count, reminders: resultList }),
  get_payment_receipt: artifact,
  get_salary_payslip: artifact,
  get_daily_cash_pdf: artifact,
  search_external_student: z.object({ count, students: resultList }),
  get_external_student: z.object({ student: resultObject }),
  list_external_documents: z.object({ count, documents: resultList }),
  get_admin_profile: z.union([z.object({ profile: resultObject }), z.object({ message: z.string() })]),
  get_school_settings: z.object({ settings: resultObject }),
  get_students: z.object({ students: z.array(z.object({ id: z.string().optional(), fullName: z.string().optional() }).passthrough()) }),
  get_parents: z.object({ parents: z.array(z.object({ id: z.string(), fullName: z.string() }).passthrough()) }),
  get_classes: z.object({ classes: z.array(z.object({ name: z.string() }).passthrough()) }),
  get_school_stats: z.object({ students: count, teachers: count, parents: count, staff: count, classes: count }),
  get_student_billing: z.object({ studentId: z.string(), rows: z.array(z.object({ kind: z.string(), period: z.string(), paid: money, due: money })) }),
  get_student_attendance_history: z.object({ totalAbsences: count, totalTrackedSessions: count, totalLates: count, recentHistory: resultList }),
  get_class_grade_sheet: z.union([z.object({ roster: resultList }), z.object({ grades: resultList })]),
  get_class_timetable: z.object({ schedule }),
  get_teacher_timetable: z.object({ schedule }),
  get_incomes: z.object({ records: z.array(ledgerRow), summary: z.object({ selectedCount: count, selectedTotal: money }) }),
  get_expenses: z.object({ records: z.array(ledgerRow), summary: z.object({ filteredPeriodCount: count, filteredPeriodTotal: money }) }),
  get_daily_caisse: z.object({ date: z.string(), summary: z.object({ totalIncomes: money, totalExpenses: money, netCashBalance: money, paymentsCount: count, expensesCount: count }) }),
  get_financial_summary: z.object({ period: z.string(), totalIncome: money, totalExpense: money, netProfit: money, unpaidTuition: money, trend: resultList }),
  get_payments: z.object({ records: resultList, totalOutstanding: money, unpaidCount: count }),
  search_school_knowledge: z.object({ sources: resultList, count }),
  get_student_grades: z.object({ grades: z.array(z.object({ subject: z.string(), score: z.string() }).passthrough()) }),
} satisfies Record<string, z.ZodTypeAny>;

export class ToolFailure extends Error {
  constructor(public readonly code: 'UNKNOWN_TOOL' | 'CONFIRMATION_REQUIRED' | 'INVALID_ARGUMENTS' | 'UNVERIFIED_RESULT') {
    super(code);
  }
}

export function registeredTool(name: string) {
  const definition = Object.prototype.hasOwnProperty.call(TOOLS, name) ? TOOLS[name] : undefined;
  if (!definition) throw new ToolFailure('UNKNOWN_TOOL');
  return { definition, policy: requiresActionConfirmation(name, definition) ? 'confirmed_mutation' : 'read' } as const;
}

export function validateToolArguments(name: string, args: unknown, edits?: unknown) {
  const { definition } = registeredTool(name);
  try {
    return prepareConfirmedArguments(definition, args, edits);
  } catch {
    throw new ToolFailure('INVALID_ARGUMENTS');
  }
}

export async function runRegisteredTool(
  name: string, args: Record<string, unknown>, context: ToolContext, mode: 'read' | 'confirmed_mutation',
) {
  const { definition, policy } = registeredTool(name);
  if (mode !== policy || (mode === 'confirmed_mutation' && !context.actionId)) throw new ToolFailure('CONFIRMATION_REQUIRED');
  const validated = validateToolArguments(name, args);
  if (name === "get_attendance" && validated.date > schoolDate() && /^\d{4}-\d{2}-\d{2}$/.test(validated.date)) {
    return { found: false, message: "Cette date est à venir. Les absences ne sont pas encore vérifiables." };
  }
  if (["get_salary_details", "get_salary_payslip", "get_teacher_payroll"].includes(name) && !context.payrollRequested) {
    return { found: false, message: "Précisez si vous souhaitez consulter la paie." };
  }
  return traceStage('tool', async () => {
    const output = outputSchema.safeParse(await definition.execute(validated, context));
    if (!output.success || (!Object.keys(output.data).length) || (output.data.scopeSchoolId && output.data.scopeSchoolId !== context.schoolId)) {
      throw new ToolFailure('UNVERIFIED_RESULT');
    }
    const businessFailure = output.data.success === false || output.data.found === false || Boolean(output.data.error);
    const domainSchema = readResultSchemas[name as keyof typeof readResultSchemas];
    if (!businessFailure && mode === 'confirmed_mutation' && output.data.success !== true) {
      throw new ToolFailure('UNVERIFIED_RESULT');
    }
    if (!businessFailure && mode === 'read' && (!domainSchema || !domainSchema.safeParse(output.data).success)) {
      throw new ToolFailure('UNVERIFIED_RESULT');
    }
    return output.data;
  }, definition.name);
}
