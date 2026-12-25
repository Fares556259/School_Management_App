import { getSchoolYearMonths, MONTHS } from './dateUtils';

export type TuitionOverride = { period: string; amount: number };

// Use the regular enrollment calendar, including its July rollover, in every timezone.
export function enrollmentPeriods(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Tunis', year: 'numeric', month: 'numeric' }).formatToParts(now);
  const year = Number(parts.find(p => p.type === 'year')!.value);
  const month = Number(parts.find(p => p.type === 'month')!.value);
  return getSchoolYearMonths(new Date(year, month - 1, 1)).map(label => {
    const [name, y] = label.split(' ');
    return y + '-' + String(MONTHS.indexOf(name) + 1).padStart(2, '0');
  });
}

export function tuitionMonthLabel(period: string, locale = 'fr') {
  const date = new Date(period + '-01T00:00:00Z');
  if (!Number.isFinite(date.getTime())) return period;
  return date.toLocaleDateString(locale === 'ar' ? 'ar-TN' : locale === 'en' ? 'en-US' : 'fr-FR',
    { month: 'long', year: 'numeric', timeZone: 'UTC' });
}

export function validTuition(amount: number) {
  return Number.isFinite(amount) && amount >= 0 && amount <= 1_000_000 &&
    Math.abs(amount * 1000 - Math.round(amount * 1000)) < 0.00001;
}

export function parseTuition(raw: string) {
  const text = raw.trim().replace(',', '.');
  const amount = Number(text);
  return /^(?:\d+|\d*\.\d{1,3})$/.test(text) && validTuition(amount) ? amount : null;
}

export function validEnrollmentSchedule(rows: TuitionOverride[]) {
  if (!Array.isArray(rows) || rows.length > 10) return false;
  const allowed = new Set(enrollmentPeriods());
  return rows.every(row => row && allowed.delete(row.period) && validTuition(row.amount));
}
