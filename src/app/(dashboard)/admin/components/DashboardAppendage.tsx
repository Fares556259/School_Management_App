"use server";

import React from 'react';
import prisma from "@/lib/prisma";
import { tuitionFactorSql } from '@/lib/serverTuition';
import { computeTeacherRowStatus } from '@/lib/payrollUtils';
import { incomeCategoryLabel } from "@/lib/incomeCategories";
import { dashboardPoints, type FinanceBucket } from "@/lib/dashboardFinance";
import { dashboardTrendQuery } from "@/lib/dashboardTrendQuery";
import { MONTHS } from "@/lib/dateUtils";
import FiscalDistribution from "./FiscalDistribution";
import GrowthAnalyticsChart from "./GrowthAnalyticsChart";
import ActionCenter from "./ActionCenter";
import { translations, Locale } from "@/lib/translations";
import { getCachedTenantData } from "@/lib/cache";

interface DashboardAppendageProps {
  startDate: Date;
  endDate: Date;
  trendStartDate: Date;
  is12Months: boolean;
  locale: Locale;
  currentIncome: number;
  currentExpense: number;
  prevIncome: number;
  schoolId: string;
  pendingMonth: number;
  pendingYear: number;
}

export default async function DashboardAppendage({
  startDate,
  endDate,
  trendStartDate,
  is12Months,
  locale,
  currentIncome,
  currentExpense,
  prevIncome,
  schoolId,
  pendingMonth,
  pendingYear,
}: DashboardAppendageProps) {
  const t = translations[locale];
  // The action center has its own month filter so administrators can review
  // outstanding balances without changing the dashboard reporting period.
  const activeMonth = pendingMonth;
  const activeYear = pendingYear;

  // HEAVY DATA FETCHING CONSOLIDATION (Phase 6 Restoration)
  const safeFetch = async <T extends unknown>(promise: Promise<T>, fallback: T): Promise<T> => {
    return Promise.race([
      promise,
      new Promise<T>((_, reject) => setTimeout(() => reject(new Error("TIMEOUT")), 15000))
    ]).catch((err) => {
      console.warn(`⏱️ [APPENDAGE_TIMEOUT] ${err.message === "TIMEOUT" ? "Query timed out" : "Query failed"}. Returning fallback.`);
      return fallback;
    });
  };

  // 1. MEGA-CONSOLIDATED TRENDS & BREAKDOWNS
  const getSecondaryStats = async () => {
    const [incCats, expCats, trend] = await Promise.all([
      prisma.income.groupBy({
        by: ['category'],
        _sum: { amount: true },
        where: { schoolId, date: { gte: startDate, lt: endDate } }
      }),
      prisma.expense.groupBy({
        by: ['category'],
        _sum: { amount: true },
        where: { schoolId, category: { not: "Deferred Revenue Gap" }, date: { gte: startDate, lt: endDate } }
      }),
      prisma.$queryRaw<FinanceBucket[]>(dashboardTrendQuery(schoolId, trendStartDate, endDate))
    ]);

    return {
      income_categories: incCats.map(c => ({ category: c.category, total: c._sum.amount || 0 })),
      expense_categories: expCats.map(c => ({ category: c.category, total: c._sum.amount || 0 })),
      trend
    };
  };

  const getUncollectedData = async () => {
    const [unpaidStudents, unpaidTeachers, unpaidStaff] = await Promise.all([
      prisma.$queryRaw`
        SELECT 
          s.id, s.name, s.surname, p.phone as "parentPhone",
          ROUND((COALESCE(s."customTuition", l."tuitionFee", 450) * ${tuitionFactorSql(schoolId, activeMonth)})::numeric, 3)::float as "tuitionFee",
          c.name as "className",
          pay.status as "paymentStatus", pay.amount as "paymentAmount", pay."deferredAmount"
        FROM "Student" s
        LEFT JOIN "Level" l ON s."levelId" = l.id AND l."schoolId" = s."schoolId"
        LEFT JOIN "Class" c ON s."classId" = c.id AND c."schoolId" = s."schoolId"
        LEFT JOIN "Parent" p ON s."parentId" = p.id AND p."schoolId" = s."schoolId"
        LEFT JOIN "Payment" pay ON s.id = pay."studentId" AND pay."schoolId" = s."schoolId"
          AND pay.month = ${activeMonth} 
          AND pay.year = ${activeYear}
        WHERE s."schoolId" = ${schoolId}
          AND (pay.status IS NULL OR pay.status != 'PAID')
        ORDER BY 
          CASE WHEN pay.status = 'PARTIAL' THEN 1 WHEN pay.status = 'PENDING' THEN 2 ELSE 3 END,
          s.surname ASC
      `,
      prisma.$queryRaw`
        SELECT 
          t.id, t.name, t.surname, t.phone, t.salary, t."hourlyRate", t."hoursPerMonth",
          pay.status as "paymentStatus", pay.amount as "paymentAmount", pay."deferredAmount", pay."missedHours", pay."overtimeHours", pay."overtimeRate", pay."overtimeFixedAmount", pay.img as "paymentMeta"
        FROM "Teacher" t
        LEFT JOIN "Payment" pay ON t.id = pay."teacherId" AND pay."schoolId" = t."schoolId"
          AND pay.month = ${activeMonth} 
          AND pay.year = ${activeYear}
        WHERE t."schoolId" = ${schoolId} 
          AND (pay.status IS NULL OR pay.status != 'PAID')
        ORDER BY 
          CASE WHEN pay.status = 'PARTIAL' THEN 1 WHEN (pay."missedHours" IS NOT NULL AND pay."missedHours" > 0) THEN 2 ELSE 3 END,
          t.surname ASC
      `,
      prisma.$queryRaw`
        SELECT 
          s.id, s.name, s.surname, s.phone, s.salary, s.role,
          pay.status as "paymentStatus", pay.amount as "paymentAmount", pay."deferredAmount", pay."missedHours"
        FROM "Staff" s
        LEFT JOIN "Payment" pay ON s.id = pay."staffId" AND pay."schoolId" = s."schoolId"
          AND pay.month = ${activeMonth} 
          AND pay.year = ${activeYear}
        WHERE s."schoolId" = ${schoolId} 
          AND (pay.status IS NULL OR pay.status != 'PAID')
        ORDER BY 
          CASE WHEN pay.status = 'PARTIAL' THEN 1 WHEN (pay."missedHours" IS NOT NULL AND pay."missedHours" > 0) THEN 2 ELSE 3 END,
          s.surname ASC
      `
    ]) as [any[], any[], any[]];

    return { unpaidStudents, unpaidTeachers, unpaidStaff };
  };

  const [secondaryStats, uncollectedData] = await Promise.all([
    getCachedTenantData(schoolId, 'dashboard', ['secondaryStats-v2', startDate.toISOString(), endDate.toISOString(), trendStartDate.toISOString()],
      getSecondaryStats, 120
    ).catch(() => null),
    getCachedTenantData(schoolId, 'dashboard', ['uncollectedData-v3-all', String(activeMonth), String(activeYear)], () =>
      safeFetch(getUncollectedData(), { unpaidStudents: [], unpaidTeachers: [], unpaidStaff: [] }),
      120
    ),
  ]);

  // --- DATA PROCESSING ---

  const unpaidFees = uncollectedData.unpaidStudents.map((s: any) => {
    const totalFee = Number(s.tuitionFee) || 450;
    const isPartial = s.paymentStatus === "PARTIAL";
    const paidAmount = Number(s.paymentAmount) || 0;

    let dueAmount = totalFee;
    if (isPartial) {
      const deferred = Number(s.deferredAmount);
      dueAmount = deferred > 0 ? deferred : Math.max(0, totalFee - paidAmount);
    } else if (s.paymentStatus === "PENDING") {
      dueAmount = Number(s.paymentAmount) || totalFee;
    }

    return {
      id: s.id,
      name: `${s.name} ${s.surname}`,
      amount: dueAmount,
      type: 'student' as const,
      phone: s.parentPhone,
      className: s.className || undefined,
      paymentStatus: s.paymentStatus || null,
      paidAmount: isPartial && paidAmount > 0 ? paidAmount : undefined,
      totalFee,
    };
  });

  const unpaidTeachersMapped = uncollectedData.unpaidTeachers.map((t: any) => {
    const rate = Number(t.hourlyRate) || 0;
    const monthlyHours = Number(t.hoursPerMonth) || 0;
    const baseSalary = (rate > 0 && monthlyHours > 0) ? (rate * monthlyHours) : (Number(t.salary) || 3000);
    const missedHours = Number(t.missedHours) || 0;
    const payroll = computeTeacherRowStatus(t,activeMonth,activeYear);
    const deduction = payroll.deduction;
    const isAdvance = t.paymentStatus === "PARTIAL";
    const advanceAmount = isAdvance ? (Number(t.paymentAmount) || 0) : 0;

    const dueAmount = payroll.remaining;

    return {
      id: t.id,
      name: `${t.name} ${t.surname}`,
      amount: dueAmount,
      type: 'teacher' as const,
      phone: t.phone,
      role: "Teacher",
      paymentStatus: t.paymentStatus || null,
      advanceAmount: advanceAmount > 0 ? advanceAmount : undefined,
      missedHours: missedHours > 0 ? missedHours : undefined,
      deduction: deduction > 0 ? deduction : undefined,
      baseSalary,
    };
  });

  const unpaidStaffMapped = uncollectedData.unpaidStaff.map((s: any) => {
    const baseSalary = Number(s.salary) || 1500;
    const missedHours = Number(s.missedHours) || 0;
    const isAdvance = s.paymentStatus === "PARTIAL";
    const advanceAmount = isAdvance ? (Number(s.paymentAmount) || 0) : 0;

    let dueAmount = Math.max(0, baseSalary - advanceAmount);
    if (s.deferredAmount && Number(s.deferredAmount) > 0) {
      dueAmount = Number(s.deferredAmount);
    } else if (s.paymentStatus === "PENDING" && s.paymentAmount && Number(s.paymentAmount) > 0) {
      dueAmount = Number(s.paymentAmount);
    }

    return {
      id: s.id,
      name: `${s.name} ${s.surname}`,
      amount: dueAmount,
      type: 'staff' as const,
      phone: s.phone,
      role: s.role || "Staff",
      paymentStatus: s.paymentStatus || null,
      advanceAmount: advanceAmount > 0 ? advanceAmount : undefined,
      missedHours: missedHours > 0 ? missedHours : undefined,
      baseSalary,
    };
  });

  const unpaidEmployees = [...unpaidTeachersMapped, ...unpaidStaffMapped];

  const trendData = secondaryStats
    ? dashboardPoints(trendStartDate, endDate, secondaryStats.trend, locale)
    : [];

  const normalize = (name: string) => {
    const n = name.trim().toLowerCase();
    if (n === 'salary' || n === 'salaries') return 'Salaries';
    if (n === 'fees' || n === 'tuition') return 'Tuition';
    return name.charAt(0).toUpperCase() + name.slice(1).toLowerCase();
  };

  const incomeBreakdown = (secondaryStats?.income_categories || []).map((cat: any) => ({ name: incomeCategoryLabel(cat.category.toLowerCase() === "fees" ? "TUITION" : cat.category, t, locale), value: cat.total || 0, type: 'income' as const }));
  const expenseBreakdown = (secondaryStats?.expense_categories || []).map((cat: any) => ({ name: t.categories[cat.category.toUpperCase() as keyof typeof t.categories] ?? normalize(cat.category), value: cat.total || 0, type: 'expense' as const }));

  return (
    <>
      <div className="ss-finance-grid">
        <section className="ss-panel min-w-0 p-3 sm:p-5">
          <GrowthAnalyticsChart 
            data={trendData} 
            currentIncome={currentIncome} 
            currentExpense={currentExpense} 
            is12Months={is12Months}
          />
        </section>
        <FiscalDistribution incomeData={incomeBreakdown} expenseData={expenseBreakdown} />
      </div>

      <section id="pending-finance" className="min-w-0 scroll-mt-20">
        <ActionCenter 
          unpaidFees={unpaidFees}
          unpaidEmployees={unpaidEmployees}
          monthLabel={`${t.months[activeMonth - 1]} ${activeYear}`}
          englishMonthYear={`${MONTHS[activeMonth - 1]} ${activeYear}`}
          activeMonth={activeMonth}
          activeYear={activeYear}
        />
      </section>
    </>
  );
}
