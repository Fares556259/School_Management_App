import { schoolDate } from "./dataAccuracy";

// The recurring timetable has six school days. Sunday must never wrap to Monday.
const weekdays = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];
const aliases = [
  ["sunday", "الاحد", "ahad", "la7ad"],
  ["monday", "الاثنين", "tnin", "thnin", "ethnine", "ithnin"],
  ["tuesday", "الثلاثاء", "الثلاث", "tlat", "thleth", "ethleth", "tlet"],
  ["wednesday", "الاربعاء", "الاربعا", "erbaa", "arba3", "larba3"],
  ["thursday", "الخميس", "khmis", "elkhmis"],
  ["friday", "الجمعة", "jom3a", "jomiaa"],
  ["saturday", "السبت", "sebt", "sabt"],
];
const relative = new Map<string, number>([
  ["avant-hier", -2], ["avant hier", -2], ["hier", -1], ["yesterday", -1], ["امس", -1], ["البارح", -1], ["el bareh", -1], ["lbare7", -1],
  ["aujourd'hui", 0], ["aujourdhui", 0], ["today", 0], ["اليوم", 0], ["lyoum", 0], ["leyloum", 0],
  ["demain", 1], ["tomorrow", 1], ["غدوة", 1], ["ghodwa", 1], ["ghodwaa", 1],
  ["après-demain", 2], ["apres-demain", 2], ["apres demain", 2],
]);

// A weekday in an attendance question refers to the latest occurrence, including today.
// Work with calendar dates in Tunis, even when the server is still on the previous UTC day.
export function calendarDay(input: string, today = schoolDate()) {
  const token = input.toLowerCase().replace(/’/g, "'").replace(/[أإآ]/g, "ا").trim();
  const iso = /^(?:19|20)\d{2}-\d{2}-\d{2}$/.test(token);
  const day = weekdays.findIndex((name, i) => token === name || aliases[i].includes(token));
  const offset = relative.get(token);
  if (!iso && day < 0 && offset === undefined) return;
  const date = new Date((iso ? token : today) + "T12:00:00Z");
  if (!Number.isFinite(date.getTime()) || (iso && date.toISOString().slice(0, 10) !== token)) return;
  if (!iso) date.setUTCDate(date.getUTCDate() + (offset ?? -((date.getUTCDay() - day + 7) % 7)));
  return { date: date.toISOString().slice(0, 10), day: weekdays[date.getUTCDay()] };
}
