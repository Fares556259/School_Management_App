import { z } from 'zod';
import { explicitCurrencyAmounts } from './purchaseDraft';

export const semanticIntents = [
  'family_payment', 'student_payment', 'timetable', 'billing_status', 'attendance', 'grades', 'expenses', 'revenue',
] as const;
export const semanticIntentSchema = z.enum(semanticIntents);
export type SemanticIntent = z.infer<typeof semanticIntentSchema>;

type VerifiedContext = { studentId?: string; parentId?: string; className?: string; period?: string };
type Plan = { tool: string; mode: 'read' | 'proposal'; args: Record<string, string | number> };

export function normalizeSpokenText(text: string) {
  return text.normalize('NFKD').replace(/[\p{M}\u0640]/gu, '').toLowerCase()
    .replace(/[٠-٩۰-۹]/g, digit => String(digit.charCodeAt(0) % 16))
    .replace(/٫/g, '.').replace(/[أإآ]/g, 'ا');
}

function matching<Value>(text: string, entries: readonly (readonly [RegExp, Value])[]) {
  const matches = entries.filter(([pattern]) => pattern.test(text));
  return matches.length === 1 ? matches[0][1] : undefined;
}

const weekdays = [
  [/\b(?:lundi|monday|ethnine|thnin|ithnin)\b|الاثنين/u, 'lundi'],
  [/\b(?:mardi|tuesday|thleth|ethleth|tlet)\b|الثلاثاء|نهار الثلاث/u, 'mardi'],
  [/\b(?:mercredi|wednesday|arba3|larba3)\b|الاربعاء|نهار الاربعا/u, 'mercredi'],
  [/\b(?:jeudi|thursday|khmis|elkhmis)\b|الخميس/u, 'jeudi'],
  [/\b(?:vendredi|friday|jom3a|jomiaa)\b|الجمعة/u, 'vendredi'],
  [/\b(?:samedi|saturday|sebt|sabt)\b|السبت/u, 'samedi'],
] as const;
const billingKinds = [
  [/\b(?:transport|bus|car)\b|النقل|الحافلة|الكار/u, 'TRANSPORT'],
  [/\b(?:inscription|registration|tars[mmi]+)\b|التسجيل|الترسيم/u, 'REGISTRATION'],
  [/\b(?:garde|garderie)\b|الحضانة/u, 'GARDE'],
  [/\b(?:scolarite|tuition)\b|الدراسة|التمدرس/u, 'TUITION'],
] as const;
const terms = [
  [/\b(?:premier|first|awel)\b|(?:trimestre|trimester)\s*1\b|الاول/u, 1],
  [/\b(?:deuxieme|second|theni)\b|(?:trimestre|trimester)\s*2\b|الثاني/u, 2],
  [/\b(?:troisieme|third|theleth)\b|(?:trimestre|trimester)\s*3\b|الثالث/u, 3],
] as const;

export function explicitReceivedAmount(message: string): number | undefined {
  const normalized = normalizeSpokenText(message).replace(/(?<=\d)\s*د\s*ت(?!\p{L})/gu, ' DT');
  const amounts = explicitCurrencyAmounts(normalized);
  return amounts.length === 1 && Number.isFinite(amounts[0]) && amounts[0] > 0 ? amounts[0] : undefined;
}

/** Resolve a classified contextual request using only current evidence and verified state. */
export function resolveSemanticIntent(intent: SemanticIntent, message: string, context: VerifiedContext): Plan | null {
  const normalized = normalizeSpokenText(message);
  const read = (tool: string, args: Plan['args']): Plan => ({ tool, mode: 'read', args });
  switch (intent) {
    case 'family_payment':
    case 'student_payment': {
      const family = intent === 'family_payment';
      if (!(family ? context.parentId : context.studentId)) return null;
      const amount = explicitReceivedAmount(message);
      return { tool: family ? 'record_parent_payment' : 'record_payment', mode: 'proposal', args: {
        [family ? 'parentNameOrId' : 'studentNameOrId']: family ? '$parent' : '$student',
        ...(amount !== undefined ? { amount } : {}),
      } };
    }
    case 'timetable': {
      const day = matching(normalized, weekdays);
      return context.className ? read('get_class_timetable', { className: '$class', ...(day ? { day } : {}) }) : null;
    }
    case 'billing_status': {
      const kind = matching(normalized, billingKinds);
      return context.studentId ? read('get_student_billing', { studentNameOrId: '$student', ...(kind ? { kind } : {}) }) : null;
    }
    case 'grades': {
      const term = matching(normalized, terms);
      return context.studentId ? read('get_student_grades', { studentNameOrId: '$student', ...(term ? { term } : {}) }) : null;
    }
    case 'attendance':
      return context.studentId ? read('get_student_attendance_history', { studentNameOrId: '$student' }) : null;
    case 'expenses':
    case 'revenue':
      return context.period ? read(intent === 'expenses' ? 'get_expenses' : 'get_incomes', { period: '$period' }) : null;
  }
}
