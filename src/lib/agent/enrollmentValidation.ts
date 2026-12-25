import { schoolDate } from './dataAccuracy';
import { outputText } from './outputLanguage';

// A birthday is a calendar day. Only the "today" boundary uses the school's timezone.
export function birthdayIssue(value?: string | null, today = schoolDate()) {
  if (!value) return null;
  const date = new Date(value + 'T00:00:00Z');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(date.getTime()) ||
      date.toISOString().slice(0, 10) !== value || value.startsWith('0000')) return 'invalid';
  return value > today ? 'future' : null;
}

export function birthdayMessage(issue: 'future' | 'invalid', language?: string) {
  return issue === 'future'
    ? outputText(language, 'La date de naissance est dans le futur. Corrigez-la ou laissez le champ vide.',
      'The birth date is in the future. Correct it or leave it blank.', 'تاريخ الميلاد في المستقبل. صحّحه أو اترك الحقل فارغًا.')
    : outputText(language, 'Indiquez une date de naissance valide ou laissez le champ vide.',
      'Enter a valid birth date or leave it blank.', 'أدخل تاريخ ميلاد صحيحًا أو اترك الحقل فارغًا.');
}

export function validTuition(amount: number) {
  return Number.isFinite(amount) && amount >= 0 && amount <= 1_000_000 &&
    Math.abs(amount * 1000 - Math.round(amount * 1000)) < 0.00001;
}
