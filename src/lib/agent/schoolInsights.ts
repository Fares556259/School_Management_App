import { normalizeSpokenText } from "./semanticIntent";

export function payrollRequest(message: string) {
  const text = normalizeSpokenText(message);
  // An exclusion ("sans les salaires") must never expand the tools available to the model.
  if (/\b(?:sans|sauf|pas (?:les|de|la)|n['’]affiche pas|without|except|no|exclude|bla)\b|بدون|من غير/u.test(text)) return false;
  return /(?:\b(?:paie|payroll|salaires?|remunerations?|payslips?|salar(?:y|ies)|khalsat|chahriyet (?:les )?(?:profs?|enseignants?))\b|رواتب|اجور|شهرية (?:المعلمين|الاساتذة))/u.test(text);
}

export function classCounts<T extends { studentCount: number }>(classes: T[], unassigned: number, largest: boolean) {
  const assigned = classes.reduce((n, c) => n + c.studentCount, 0);
  const maximum = classes.reduce((max, c) => Math.max(max, c.studentCount), 0);
  return {
    classes: largest ? classes.filter(c => c.studentCount === maximum) : classes,
    totalClasses: classes.length, assigned, unassigned, enrolled: assigned + unassigned, largest,
  };
}

export { durationLabel, scheduleMinutes } from "../timetableDuration";

export function subjectMatches(name: string | undefined, requested: string) {
  const value = normalizeSpokenText(name || "").trim();
  const query = normalizeSpokenText(requested).trim();
  const same = (s: string) => /^(?:maths?|mathematiques?|رياضيات)$/.test(s) ? "maths"
    : /^(?:francais|francais langue|francais langue etrangere|francais langue seconde|فرنسية)$/.test(s) ? "francais" : s;
  return !!query && (same(value) === same(query) || same(value.split(/\s+[—–-]\s+/)[0]) === same(query));
}
