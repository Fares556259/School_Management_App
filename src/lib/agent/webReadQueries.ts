import { continuationReply } from "./continuation";
import { calendarDay } from "./schoolCalendar";
import { schoolDate } from "./dataAccuracy";
import { normalizeSpokenText } from "./semanticIntent";

export type WebRead = { singleStudentId?: string; name: string; args: Record<string, unknown>; pickTimetable?: { day?: string } };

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
  ["UNPAID", /^(?:qui (?:n'a|n a|a) pas (?:regle|paye)(?: les frais(?: de scolarite)?| la scolarite| ce mois)?|(?:chkoun|chkon|chkoune) ma (?:kh|5)[ae]?l+[ae]?s{1,2}(?:ch|h)?(?: (?:chahriyet|chahriya|chahriyet el|(?:les |el )?frais(?: de scolarite)?))?|شكون ما خلصش الشهرية|(?:les )?impayes(?: du mois)?|شكون ما خلصش|who hasn't paid)$/u],
  ["PAID", /^(?:qui a paye(?: ce mois)?|eleves payes|(?:chkoun|chkon|chkoune) (?:kh|5)a?l+[ae]?s|شكون خلص|who (?:has )?paid)$/u],
  ["PARTIAL", /^(?:(?:liste des |les )?paiements? partiels?(?: du mois)?|qui a paye partiellement|eleves partiels|qui a fait un paiement partiel|(?:chkoun|chkon) (?:khalles|khallas|5alles) (?:partiel|bel taksit))$/u],
] as const;

function classFilter(text: string) {
  text = text.replace(/^(?:seulement|uniquement|juste|ken|kan|only|فقط) /u, "").replace(/ (?:bark|barka|seulement|uniquement|only|برك|فقط)$/u, "");
  const code = text.match(/(?:^| )(?:(?:de|en|pour|dans|du|in|of|for|fi|في) )?(?:(?:la )?(?:classe|class|قسم) )?(\d{1,2} ?[a-z])$/u);
  if (code) return { text: text.slice(0, code.index), className: code[1].replace(" ", "").toUpperCase() };
  return { text, className: undefined };
}

export function refinementClass(message: string) {
  const group = classFilter(clean(message));
  return !group.text ? group.className : undefined;
}

const schedule = /^(?:(?:montre|affiche|donne)(?:-moi)? )?(?:emploi du temps|l'emploi du temps|planning|timetable|جدول الاوقات|شنو[ةه] يقراو|شنيا يقراو|شنو يقراو|chn(?:oua|owa|wa) ya(?:9|q)raw|chniya ya9raw)$/u;
const attendance = /^(?:(?:fam{1,2}a )?(?:(?:les|des) )?abs[ae]n(?:ces?|ts)|qui (?:est|etait) absent|chkoun ghayeb|شكون غايب|غيابات|absences du jour|combien d'absents|combien d'absences|quelles sont les absences(?: enregistrees)?|attendance)$/u;
const week = /^(?:toute la semaine|la semaine|semaine complete|full week|الاسبوع كامل)$/u;

function calendarRead(message: string, current: string, previous?: WebRead): WebRead | undefined {
  // Keep quoted class names intact, even when the name contains a weekday or spaces.
  const byClass = /,? par classe$/.test(current);
  if (byClass) current = current.replace(/,? par classe$/, "");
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
    const named = words.match(/^a quelle heure (.+?) enseigne(?:-t-(?:elle|il))? (?:a |en )?(?:la )?(?:classe )?(\d{1,2} ?[a-z])$/u);
    if (named) return { name: "get_class_timetable", args: { className: named[2].replace(" ", "").toUpperCase(), teacherName: named[1], ...(time && { day: time.day }) } };
    const className = inner.className || (byClass ? undefined : priorClass);
    const follow = !inner.text && !!time;
    const fullWeek = !time && week.test(inner.text);
    const pick = previous?.pickTimetable && !inner.text && inner.className;
    if (schedule.test(inner.text) || (timetable && (follow || fullWeek || pick))) {
      const day = time?.day || (pick ? previous?.pickTimetable?.day : undefined);
      const { day: _day, ...priorFilters } = previous?.args ?? {};
      const filter = { ...(timetable && !previous?.pickTimetable && (follow || fullWeek) ? priorFilters : {}), ...(day && { day }) };
      return className ? { name: "get_class_timetable", args: { className, ...filter } }
        : { name: "get_classes", args: {}, pickTimetable: filter };
    }
    if (attendance.test(inner.text) || (follow && previous?.name === "get_attendance")) {
      // Pin the school day so a subsequent class code refines this exact report.
      return { name: "get_attendance", args: { ...(className && { className }), date: time?.date ?? schoolDate(),
        ...((byClass || (follow && previous?.args.byClass === true)) && { byClass: true }) } };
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

function scopedQuestion(current: string, previous?: WebRead): WebRead | undefined {
  const question = current.replace(/^(?:montre|donne|affiche|liste)(?:-moi| moi)? (?:la |les )?(?=liste |enseignants|professeurs|eleves|classes|salaires|paie)/, "");
  if (/^(?:(?:la )?liste des |les |annuaire des )?(?:enseignants|professeurs|profs)(?: de (?:l'|notre )?ecole)?$|^(?:liste (?:el )?mou3almin|قائمة المعلمين|list teachers)$/u.test(question)) {
    return { name: "get_teachers", args: {} };
  }
  const payroll = question.match(/^(?:(?:la |les )?(?:paie|salaires?|remunerations?) des (?:profs?|enseignants|professeurs)|teacher payroll)(?: (.+))?$/);
  if (payroll) {
    const period = payroll[1] ? tuitionPeriod(payroll[1]) : schoolDate().slice(0, 7);
    if (!period) return;
    const [year, month] = period.split("-").map(Number);
    return { name: "get_teacher_payroll", args: { month, year } };
  }
  const cash = current.match(/^caisse (?:du |le )?(\d{1,2}) (\p{L}+(?: \d{4})?)$/u);
  if (cash) {
    const month = tuitionPeriod(cash[2]);
    const date = month && calendarDay(month + "-" + cash[1].padStart(2, "0"));
    if (date) return { name: "get_daily_caisse", args: { date: date.date } };
  }
  if (/^(?:combien d'eleves (?:sont )?(?:inscrits )?(?:dans |pour )?(?:chaque|par) classe|effectifs? (?:des classes|par classe)|nombre d'eleves par classe)$/.test(current)) {
    return { name: "get_classes", args: {} };
  }
  if (/^quelle(?:s)? classe(?:s)? (?:a|ont|compte|comptent) le plus d'eleves$/.test(current)) {
    return { name: "get_classes", args: { largest: true } };
  }
  const outer = classFilter(question);
  if (/^(?:(?:la )?liste des |les |quels )?(?:eleves|etudiants) (?:(?:qui )?n'ont (?:pas de|aucun) |sans )(?:parents?|tuteurs?)(?: (?:associe|lie|rattache)s?)?$/.test(outer.text)) {
    return { name: "get_students", args: { withoutParent: true, ...(outer.className && { className: outer.className }), limit: 100, offset: 0 } };
  }
  const duration = current.match(/^combien d'heures (?:de cours )?(?:(?:a |pour )?(?:la )?(?:classe )?)?(\d{1,2} ?[a-z])(?: a-t-elle)? (?:dans la semaine|par semaine|cette semaine|hebdomadaires)$/);
  if (duration) return { name: "get_class_timetable", args: { className: duration[1].replace(" ", "").toUpperCase(), includeDuration: true } };
  const combined = current.match(/^(?:combien d'eleves|effectifs?|nombre d'eleves)(?: (?:sont(?: inscrits)?|inscrits))?(?: (?:en|dans|de|pour) (?:la )?(?:classe )?(\d{1,2}[a-z]))?[, ]+et (?:quel est |donne(?:-moi)? |montre(?:-moi)? )?(?:son |leur |le |l')?(?:emploi du temps|planning)(?: (?:en |de |pour )?(?:la )?(?:classe )?(\d{1,2}[a-z]))?(?: (?:du |le )?(\p{L}+))?$/u);
  if (combined && (combined[1] || combined[2]) && (!combined[1] || !combined[2] || combined[1] === combined[2])) {
    const day = combined[3] && calendarDay(combined[3])?.day;
    if (!combined[3] || day) return { name: "get_class_timetable", args: {
      className: (combined[1] || combined[2]).toUpperCase(), includeEnrollment: true, ...(day && { day }) } };
  }
  const subject = outer.text.match(/^(?:qui enseigne|qui donne (?:le )?cours de|quel est le prof(?:esseur)? de|chkoun y9arri|شكون يقري) (?:les |le |la |l')?([\p{L} '-]{2,45})$/u);
  if (subject && outer.className) return { name: "get_class_timetable", args: { className: outer.className, subjectName: subject[1] } };
  if (previous?.name === "get_class_timetable" && previous.args.subjectName && previous.args.className) {
    const next = outer.text.match(/^(?:le |la |les |l'|el )?(francais|anglais|arabe|maths?|mathematiques?|sciences?|physique|sport|الفرنسية|فرنسية|رياضيات)$/u);
    if (next) return { name: "get_class_timetable", args: { ...previous.args, subjectName: next[1], ...(outer.className && { className: outer.className }) } };
  }
}

export function ambiguousRead(message: string) {
  const text = clean(message);
  if (/\b\d{1,2} ?[a-z]\b(?:,? (?:ou|et|w|walla|و) |[ /,]+)(?:(?:la )?classe )?\d{1,2} ?[a-z]\b/u.test(text)) {
    return "Quelle classe souhaitez-vous vérifier ? Choisissez une seule classe.";
  }
  if (refinementClass(message) && /^(?:et |w |and |و )|(?:seulement|ken |kan |bark|برك|uniquement)/iu.test(message.trim())) {
    return "Que voulez-vous vérifier pour cette classe ? Précisez les impayés, les élèves, les absences ou le planning.";
  }
  if (/^(?:le |la |les )?(?:francais|maths?|mathematiques?)$/u.test(text) && /^(?:et|w) /i.test(message.trim()))
    return "Pour quelle classe souhaitez-vous connaître l’enseignant de cette matière ?";
}

function paymentStatus(words: string) {
  return statusWords.find(([, pattern]) => pattern.test(words.replace(/^(?:la )?liste des /, "")))?.[0];
}

function paymentRead(status: typeof statusWords[number][0], period?: string, className?: string): WebRead {
  const [year, month] = (period || schoolDate().slice(0, 7)).split("-").map(Number);
  return { name: "get_payments", args: { status, year, month, ...(className && { className }) } };
}

// Only reuse a verified read's class and period, never a generated name or action.
export function schoolFollowup(message: string, previous?: WebRead): WebRead | undefined {
  const current = clean(message);
  const scoped = scopedQuestion(current, previous);
  if (scoped) return scoped;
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
  // A class-first clarification stands on its own even after a failed read.
  // Only accept a complete payment question, not a substring of a roster or write.
  const paymentText = current.replace(/ (?:mta3|mtaa|mte3|mt3) /u, " de ");
  const classFirst = paymentText.match(/^(?:(?:pour|en|fi|dans) )?(?:(?:la )?classe? )?(\d{1,2} ?[a-z])(?:\s*[,;:]\s*| +)(?:pour )?(.+)$/);
  if (classFirst) {
    const details = splitTuitionPeriod(classFirst[2]);
    const status = paymentStatus(details.text);
    if (status) return paymentRead(status, details.period || lastPeriod, classFirst[1].replace(" ", "").toUpperCase());
  }
  const outer = classFilter(paymentText);
  const time = splitTuitionPeriod(outer.text);
  const inner = outer.className ? { text: time.text, className: outer.className } : classFilter(time.text);
  const explicit = inner.className;
  const words = inner.text;
  const className = explicit || lastClass;
  if (!words && explicit && (!time.period || lastPayments) && !/^classe /.test(current)) {
    if (time.period && lastPayments) {
      const [year, month] = time.period.split("-").map(Number);
      return { name: "get_payments", args: { ...prior, className: explicit, month, year } };
    }
    if (lastPayments || previous?.name === "get_class_timetable" || previous?.name === "get_attendance") {
      return { name: previous!.name, args: { ...prior, ...(previous?.name === "get_attendance" && prior?.byClass === true && { byClass: false }), className: explicit } };
    }
    if (previous?.name === "get_students" || previous?.name === "get_classes") {
      return { name: "get_students", args: { ...(previous.name === "get_students" && prior), className: explicit, limit: 100, offset: 0 } };
    }
  }
  if (!time.period && explicit && /^(?:combien d'eleves|combien des eleves|effectifs?|how many students|9adeh (?:men )?eleve|قداش من تلميذ)$/u.test(words)) {
    return { name: "get_students", args: { className: explicit, limit: 100, offset: 0 } };
  }
  const status = paymentStatus(words);
  if (status) return paymentRead(status, time.period || lastPeriod, className);
}
