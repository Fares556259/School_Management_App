import { Prisma } from "@prisma/client";
import { dailyTrend } from "./dashboardFinance";

// Prisma's DateTime columns are timestamp without time zone, containing UTC.
// Convert for grouping only so the school/date indexes still serve the bounds.
// Prisma binds JS Date parameters to raw SQL as timestamptz. Implicit casts
// otherwise shift both bounds with the connection's TimeZone setting.
function ledgerTimestamp(date: Date) {
  return Prisma.sql`(${date}::timestamptz AT TIME ZONE 'UTC')`;
}

// These scoped sources are shared by the KPI and chart so their predicates stay identical.
export function dashboardLedger(schoolId: string, from: Date, until: Date) {
  const where = Prisma.sql`WHERE "schoolId" = ${schoolId}
    AND date >= ${ledgerTimestamp(from)} AND date < ${ledgerTimestamp(until)}`;
  return {
    income: Prisma.sql`FROM "Income" ${where}`,
    expense: Prisma.sql`FROM "Expense" ${where} AND category <> 'Deferred Revenue Gap'`,
  };
}

export function dashboardTrendQuery(schoolId: string, from: Date, until: Date) {
  const ledger = dashboardLedger(schoolId, from, until);
  const format = dailyTrend(from, until) ? "YYYY-MM-DD" : "YYYY-MM";
  return Prisma.sql`
    SELECT to_char(date AT TIME ZONE 'UTC' AT TIME ZONE 'Africa/Tunis', ${format}) AS "key",
           SUM(income)::float AS income, SUM(expense)::float AS expense
    FROM (
      SELECT date, amount AS income, 0 AS expense ${ledger.income}
      UNION ALL
      SELECT date, 0 AS income, amount AS expense ${ledger.expense}
    ) AS movements
    GROUP BY 1
  `;
}
