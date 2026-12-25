import { continuationReply } from "./continuation";
import { calendarDay } from "./schoolCalendar";
import { schoolDate } from "./dataAccuracy";
import { normalizeSpokenText } from "./semanticIntent";

export type WebRead = { name: string; args: Record<string, unknown>; pickTimetable?: { day?: string } };

const clean = (message: string) => normalizeSpokenText(message.trim()).replace(/’/g, "'")
  .replace(/\s+/g, " ").replace(/[\s.?!؟]+$/u, "").replace(/^(?:et |w |and |و )/u, "");

// A month without a year belongs to the school year of the reference period.
export function tuitionPeriod(text: string, reference = schoolDate().slice(0, 7)) {
  const value = clean(text).replace(/^(?:en |pour |de |du mois de |in |for |في )/u, "");
  if (/^(?:19|20)\d{2}-(?:0[1-9]|1[0-2])$/.test(value)) return value;
  if (/^(?:ce mois(?:-ci)?|this month|هالشهر)$/.test(value)) return schoolDate().slice(0, 7);
  if (/^(?:le mois dernier|mois dernier|last month)$/.test(value)) {
    const [y, m] = schoolDate().split("-").map(Number);
    return new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 7);
  }
  const parts = value.match(/^(\p{L}+)(?: ((?:19|20)\d{2}))?$/u);
  if (!parts) return;
  const request = continuationReply("pour " + parts[1]);
  if (request.kind !== "month") return;
  const [year, month] = reference.split("-").map(Number);
  const target = parts[2] || year - Number(month < 9) + Number(request.month < 9);
  return target + "-" + String(request.month).padStart(2, "0");
}

export function splitTuitionPeriod(text: string) {
  const suffix = text.match(/\s+(?:(?:en|pour|de|in|for|في) )?(?:\p{L}+(?: (?:19|20)\d{2})?|(?:19|20)\d{2}-\d{2}|ce mois(?:-ci)?|(?:le )?mois dernier|this month|last month)$/iu);
  const period = suffix && tuitionPeriod(suffix[0]);
  return period ? { text: text.slice(0, suffix!.index), period } : { text, period: undefined };
}

const statusWords = [
  ["UNPAID", /^(?:impayes(?: du mois)?|qui (?:n'a|n a|a) pas paye(?: ce mois)?|(?:chkoun|chkon|chkoune) ma (?:kh|5)a?l+[ae]?s(?:ch|h)|شكون ما خلصش|who hasn't paid)$/u],
  ["PAID", /^(?:qui a paye(?: ce mois)?|eleves payes|(?:chkoun|chkon|chkoune) (?:kh|5)a?l+[ae]?s|شكون خلص|who (?:has )?paid)$/u],
  ["PARTIAL", /^(?:paiements? partiels?|qui a paye partiellement|eleves partiels)$/u],
] as const;

function classFilter(text: string) {
  const code = text.match(/(?:^| )(?:(?:de|en|pour|dans|du|in|of|for|fi|في) )?(?:(?:la )?(?:classe|class|قسم) )?(\d{1,2} ?[a-z])$/u);
  if (code) return { text: text.slice(0, code.index), className: code[1].replace(" ", "").toUpperCase() };
  return { text, className: undefined };
}

export function refinementClass(message: string) {
  const group = classFilter(clean(message));
  return !group.text ? group.className : undefined;
}

const schedule = /^(?:(?:montre|affiche|donne)(?:-moi)? )?(?:emploi du temps|l'emploi du temps|planning|timetable|جدول الاوقات)$/u;
const attendance = /^(?:(?:fam{1,2}a )?(?:(?:les|des) )?abs[ae]n(?:ces?|ts)|qui (?:est|etait) absent|chkoun ghayeb|شكون غايب|غيابات|absences du jour|attendance)$/u;
const week = /^(?:toute la semaine|la semaine|semaine complete|full week|الاسبوع كامل)$/u;

function calendarRead(message: string, current: string, previous?: WebRead): WebRead | undefined {
  // Keep quoted class names intact, even when the name contains a weekday or spaces.
  const quoted = message.trim().match(/^(.+?) de la classe «([^«»\r\n]{1,100})»[.?!؟]*$/iu);
  const outer = quoted ? { text: clean(quoted[1]), className: quoted[2] } : classFilter(current);
  const priorClass = typeof previous?.args.className === "string" ? previous.args.className : undefined;
  const timetable = previous?.name === "get_class_timetable" || !!previous?.pickTimetable;
  // Try the longest time phrase first. Only accept a complete request or a short
  // follow-up to a verified calendar read, never part of a write or a person's name.
  const tokens = outer.text.split(" ");
  for (const n of [2, 1, 0]) {
    if (n > tokens.length) continue;
    const time = n ? calendarDay(tokens.slice(-n).join(" ")) : undefined;
    if (n && !time) continue;
    const base = tokens.slice(0, tokens.length - n).join(" ");
    const words = time ? base.replace(/(?:^| )(?:de|du|le|pour|pour le|on|for|نهار|nhar)$/u, "") : base;
    const inner = outer.className ? { text: words, className: outer.className } : classFilter(words);
    const className = inner.className || priorClass;
    const follow = !inner.text && !!time;
    const fullWeek = !time && week.test(inner.text);
    const pick = previous?.pickTimetable && !inner.text && inner.className;
    if (schedule.test(inner.text) || (timetable && (follow || fullWeek || pick))) {
      const day = time?.day || (pick ? previous?.pickTimetable?.day : undefined);
      const filter = day ? { day } : {};
      return className ? { name: "get_class_timetable", args: { className, ...filter } }
        : { name: "get_classes", args: {}, pickTimetable: filter };
    }
    if (attendance.test(inner.text) || (follow && previous?.name === "get_attendance")) {
      // Pin the school day so a subsequent class code refines this exact report.
      return { name: "get_attendance", args: { ...(className && { className }), date: time?.date ?? schoolDate() } };
    }
  }
}

// Do not look up a weekday as a student or let an invalid calendar date default to today.
export function calendarClarification(message: string) {
  const text = clean(message);
  const iso = text.match(/(?:^| )(\d{4}-\d{2}-\d{2})(?: |$)/u)?.[1];
  if (iso && !calendarDay(iso) && (text === iso || /^(?:absences?|planning|emploi du temps|attendance|timetable|غيابات|جدول الاوقات) /u.test(text))) {
    return { invalid: true as const };
  }
  const time = calendarDay(text);
  if (time) return { invalid: false as const, suggestions: ["Emploi du temps " + time.day, "Absences du " + time.date] };
}

// Only reuse a verified read's class and period, never a generated name or action.
export function schoolFollowup(message: string, previous?: WebRead): WebRead | undefined {
  const current = clean(message);
  if (/^(?:effectifs?(?: de l'ecole)?|احصائيات المدرسة|statistiques de l'ecole|combien d'eleves(?: dans l'ecole)?|combien d'enseignants|combien de classes)$/u.test(current)) {
    return { name: "get_school_stats", args: {} };
  }
  if (/^(?:impayes du mois|absences du jour|غيابات اليوم|شكون غايب)$/u.test(current)) return;
  const calendar = calendarRead(message, current, previous);
  if (calendar) return calendar;
  const prior = previous?.args;
  const lastClass = typeof prior?.className === "string" ? prior.className : undefined;
  const lastPayments = previous?.name === "get_payments" && !prior?.studentName && !prior?.parentName;
  const lastPeriod = lastPayments && typeof prior?.month === "number" && typeof prior.year === "number"
    ? prior.year + "-" + String(prior.month).padStart(2, "0") : undefined;
  const period = tuitionPeriod(message, lastPeriod);
  if (period && lastPayments) {
    const [year, month] = period.split("-").map(Number);
    return { name: "get_payments", args: { ...prior, year, month } };
  }
  const outer = classFilter(current);
  const time = splitTuitionPeriod(outer.text);
  const inner = outer.className ? { text: time.text, className: outer.className } : classFilter(time.text);
  const explicit = inner.className;
  const words = inner.text;
  const className = explicit || lastClass;
  if (!words && explicit && !time.period && !/^classe /.test(current)) {
    if (lastPayments || previous?.name === "get_class_timetable" || previous?.name === "get_attendance") {
      return { name: previous!.name, args: { ...prior, className: explicit } };
    }
    if (previous?.name === "get_students" || previous?.name === "get_classes") {
      return { name: "get_students", args: { className: explicit, limit: 100, offset: 0 } };
    }
  }
  if (!time.period && explicit && /^(?:combien d'eleves|combien des eleves|effectifs?|how many students|9adeh (?:men )?eleve|قداش من تلميذ)$/u.test(words)) {
    return { name: "get_students", args: { className: explicit, limit: 100, offset: 0 } };
  }
  const status = statusWords.find(([, pattern]) => pattern.test(words))?.[0];
  if (!status) return;
  const [year, month] = (time.period || lastPeriod || schoolDate().slice(0, 7)).split("-").map(Number);
  return { name: "get_payments", args: { status, year, month, ...(className && { className }) } };
}
