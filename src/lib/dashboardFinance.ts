import { roundMoney, schoolDate, schoolDayRange, schoolMonth } from "@/lib/agent/dataAccuracy";
import type { Locale } from "@/lib/translations";

const DAY = 86_400_000;

// New links carry calendar days. Also honor older, inclusive ISO timestamps.
function queryDay(value: string) {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  if (!/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d\d:\d\d)$/.test(value)) throw new Error("Invalid date");
  return schoolDate(new Date(value));
}

export function dashboardRange(start?: string, end?: string, now = new Date()) {
  const { year, month, range } = schoolMonth(undefined, undefined, now);
  let startDate = schoolDayRange("2023-01-01").gte;
  let endDate = range.lt;
  let selection: { start: string; end: string } | undefined;
  if (start && end) {
    try {
      const first = queryDay(start);
      const last = queryDay(end);
      const from = schoolDayRange(first).gte;
      const until = schoolDayRange(last).lt;
      if (from < until) {
        selection = { start: first, end: last };
        startDate = from;
        endDate = until;
      }
    } catch {
      // Ignore malformed query parameters just like a cleared filter.
    }
  }
  const prevStartDate = new Date(2 * startDate.getTime() - endDate.getTime());
  const trendStartDate = selection ? startDate :
    schoolMonth(month === 12 ? 1 : month + 1, month === 12 ? year : year - 1).range.gte;
  return { startDate, endDate, prevStartDate, prevEndDate: startDate, trendStartDate, selection };
}

// Reuse a single formatter across all rows, including during client-side searches.
const monthFormat = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Africa/Tunis", month: "2-digit", year: "numeric", day: "2-digit",
});

/** Calendar month for ledger rows even when the operator works outside Tunisia. */
export function ledgerMonth(date: string | Date = new Date()) {
  const [year, month] = monthFormat.format(new Date(date)).split("-").map(Number);
  return { year, monthIndex: month - 1 };
}

export function dailyTrend(from: Date, until: Date) {
  return until.getTime() - from.getTime() <= 60 * DAY;
}

export type FinanceBucket = { key: string; income: number; expense: number };

export function dashboardPoints(from: Date, until: Date, rows: FinanceBucket[], locale: Locale) {
  const daily = dailyTrend(from, until);
  const totals = new Map(rows.map(row => [row.key, row]));
  // Walk UTC calendar labels representing school days, independently of the host TZ.
  const cursor = new Date(schoolDate(from));
  const last = new Date(schoolDate(new Date(until.getTime() - 1)));
  if (!daily) cursor.setUTCDate(1);
  const format = new Intl.DateTimeFormat(locale === "ar" ? "ar-TN" : locale, {
    timeZone: "UTC", month: "short", ...(daily ? { day: "numeric" } : { year: "numeric" }),
  });
  const points = [];
  while (cursor <= last) {
    const key = cursor.toISOString().slice(0, daily ? 10 : 7);
    const row = totals.get(key);
    points.push({
      month: format.format(cursor),
      income: roundMoney(row?.income ?? 0),
      expense: roundMoney(row?.expense ?? 0),
    });
    if (daily) cursor.setUTCDate(cursor.getUTCDate() + 1);
    else cursor.setUTCMonth(cursor.getUTCMonth() + 1);
  }
  return points;
}
