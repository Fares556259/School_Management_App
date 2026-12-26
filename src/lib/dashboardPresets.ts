import { addDays, differenceInCalendarDays, endOfMonth, endOfWeek, format, isSameDay, parseISO, startOfMonth, startOfWeek, subMonths } from "date-fns";
import type { InputRange } from "react-date-range";
import { schoolDate } from "@/lib/agent/dataAccuracy";
import type { Locale } from "@/lib/translations";

// The picker uses local Date objects for calendar cells. Never serialize a cell as an instant.
export const pickerDay = (day: Date) => format(day, "yyyy-MM-dd");

const labels = {
  fr: ["Aujourd’hui", "Hier", "Cette semaine", "Semaine dernière", "Ce mois", "Mois dernier", "jours jusqu’à aujourd’hui", "jours à partir d’aujourd’hui"],
  ar: ["اليوم", "أمس", "هذا الأسبوع", "الأسبوع الماضي", "هذا الشهر", "الشهر الماضي", "أيام حتى اليوم", "أيام بدءًا من اليوم"],
  en: ["Today", "Yesterday", "This week", "Last week", "This month", "Last month", "days up to today", "days starting today"],
};

export function dashboardPresets(locale: Locale, now = new Date()) {
  const today = parseISO(schoolDate(now));
  const yesterday = addDays(today, -1);
  const lastWeek = addDays(today, -7);
  const lastMonth = subMonths(today, 1);
  const text = labels[locale];
  const week = { weekStartsOn: locale === "en" ? 0 as const : 1 as const };
  const presets = [
    [today, today], [yesterday, yesterday],
    [startOfWeek(today, week), endOfWeek(today, week)],
    [startOfWeek(lastWeek, week), endOfWeek(lastWeek, week)],
    [startOfMonth(today), endOfMonth(today)], [startOfMonth(lastMonth), endOfMonth(lastMonth)],
  ].map(([startDate, endDate], ix) => ({
    label: text[ix],
    range: () => ({ startDate, endDate }),
  }));
  const inputs: InputRange[] = [
    {
      label: text[6],
      range: n => ({ startDate: addDays(today, 1 - Math.max(n, 1)), endDate: today }),
      getCurrentValue: ({startDate, endDate}) => startDate && endDate && isSameDay(endDate, today)
        ? differenceInCalendarDays(today, startDate) + 1 : "-",
    },
    {
      label: text[7],
      range: n => ({ startDate: today, endDate: addDays(today, Math.max(n, 1) - 1) }),
      getCurrentValue: ({startDate, endDate}) => startDate && endDate && isSameDay(startDate, today)
        ? differenceInCalendarDays(endDate, today) + 1 : "-",
    },
  ];
  return { today, presets, inputs };
}
