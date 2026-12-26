import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { schoolDate } from "../lib/agent/dataAccuracy";
import { amountHint, parseExpenseAmount } from "../lib/expenseAmount";
import { auditAmount } from "../lib/auditAmount";
import { after, test } from "node:test";
import { randomUUID } from "node:crypto";
import { dashboardRange, dashboardPoints, type FinanceBucket } from "../lib/dashboardFinance";
import { dashboardLedger, dashboardTrendQuery } from "../lib/dashboardTrendQuery";
import React from "react";
import prisma from "../lib/prisma";

const url = new URL(process.env.DATABASE_URL ?? "postgresql://invalid/invalid");
assert(["localhost", "127.0.0.1"].includes(url.hostname) && url.pathname.endsWith("_test"),
  "Only run against a disposable localhost database ending in _test.");
after(() => prisma.$disconnect());

test("PostgreSQL daily and monthly chart matches scoped cash register with adjacent school-day boundaries", async () => {
  // Next injects React.cache for server components. Plain Node + React 18 lacks it.
  if (!("cache" in React)) Object.assign(React, { cache: (fn: unknown) => fn });
  const { readCashRegister } = await import("../lib/cashRegister");
  const ids = [randomUUID(), randomUUID()];
  const schoolId = ids[0];
  await prisma.school.createMany({ data: ids.map(id => ({ id, subdomain: id, name: "Synthetic", updatedAt: new Date() })) });
  const row = (time: string, amount: number) => ({ schoolId, title: "Synthetic", category: "OTHER", date: new Date(time), amount });
  try {
    await prisma.income.createMany({ data: [
      row("2028-12-30T22:59:59.999Z", 71),
      row("2028-12-30T23:00:00.000Z", 31),
      row("2028-12-31T22:59:59.999Z", 0.137),
      row("2028-12-31T23:00:00.000Z", 4.542),
      { ...row("2028-12-31T08:00:00Z", 91), schoolId: ids[1] },
    ] });
    await prisma.expense.createMany({ data: [
      row("2028-12-31T08:00:00Z", 8.011),
      row("2028-12-31T23:00:00Z", 1.234),
      row("2029-01-01T14:00:00Z", 0.111),
      { ...row("2028-12-31T08:00:00Z", 10), category: "Deferred Revenue Gap" },
      { ...row("2028-12-31T08:00:00Z", 17), schoolId: ids[1] },
    ] });
    for (const [day, income, expense] of [["2028-12-31", 31.137, 8.011], ["2029-01-01", 4.542, 1.345]] as const) {
      const { startDate, endDate } = dashboardRange(day, day);
      const ledger = dashboardLedger(schoolId, startDate, endDate);
      const cash = await readCashRegister(schoolId, day);
      for (const timezone of ["UTC", "Africa/Tunis", "America/Chicago"]) {
        const { rows, totals } = await prisma.$transaction(async tx => {
          await tx.$queryRaw`SELECT set_config('TimeZone', ${timezone}, true)`;
          const rows = await tx.$queryRaw<FinanceBucket[]>(dashboardTrendQuery(schoolId, startDate, endDate));
          const [totals] = await tx.$queryRaw<Array<{income:number; expense:number}>>`
            SELECT (SELECT COALESCE(SUM(amount), 0) ${ledger.income})::float AS income,
                   (SELECT COALESCE(SUM(amount), 0) ${ledger.expense})::float AS expense`;
          return { rows, totals };
        });
        assert.deepEqual(rows, [{ key: day, income, expense }]);
        assert.deepEqual(totals, { income, expense });
        const points = dashboardPoints(startDate, endDate, rows, "fr");
        assert.equal(points.length, 1);
        assert.equal(points[0].income, cash.totalIncome);
        assert.equal(points[0].expense, cash.totalExpenses);
        assert.equal(Number((points[0].income - points[0].expense).toFixed(3)), cash.net);
      }
    }
    const twoDays = dashboardRange("2028-12-31", "2029-01-01");
    const daily = await prisma.$queryRaw<FinanceBucket[]>(dashboardTrendQuery(schoolId, twoDays.startDate, twoDays.endDate));
    const points = dashboardPoints(twoDays.startDate, twoDays.endDate, daily, "fr");
    assert.deepEqual(points.map(p => [p.income,p.expense]), [[31.137,8.011],[4.542,1.345]]);
    assert.match(points[0].month, /31 déc/);
    assert.match(points[1].month, /1 janv/);
    const total = (field: 'income'|'expense') => points.reduce((sum,p) => sum + Math.round(p[field]*1000),0);
    assert.deepEqual([total('income'),total('expense'),total('income')-total('expense')], [35679,9356,26323]);
    const range = dashboardRange("2028-12-31", "2029-03-01");
    const months = await prisma.$queryRaw<FinanceBucket[]>(dashboardTrendQuery(schoolId, range.startDate, range.endDate));
    assert.deepEqual(months.sort((a,b) => a.key.localeCompare(b.key)), [
      { key: "2028-12", income: 31.137, expense: 8.011 },
      { key: "2029-01", income: 4.542, expense: 1.345 },
    ]);
  } finally {
    const where = { schoolId: { in: ids } };
    await prisma.income.deleteMany({ where });
    await prisma.expense.deleteMany({ where });
    await prisma.school.deleteMany({ where: { id: { in: ids } } });
  }
});

function loadActions(file: string, modules: Record<string, unknown>) {
  const actions: Record<string, (...args: unknown[]) => Promise<{ success: boolean }>> = {};
  const source = readFileSync(file, "utf8");
  const js = ts.transpileModule(source, { compilerOptions: {
    target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, esModuleInterop: true,
  } }).outputText;
  vm.runInNewContext(js, { exports: actions, require: (name: string) => modules[name] ?? {}, Date });
  return actions;
}

// Exercise the actual web action body and database. Replace only the authenticated
// principal and non-database services so the test cannot contact any external system.
test("manual income and expense actions persist exact values, scope changes and audit deleted amounts", async () => {
  const schoolId = randomUUID();
  const audit: Array<{ action: string; type: string; amount: number; description: string }> = [];
  const modules: Record<string, unknown> = {
    "@/lib/prisma": { __esModule: true, default: prisma },
    "./studentProfile": { getStudentAdminSchool: async () => schoolId },
    "@/lib/agent/dataAccuracy": { schoolDate },
    "@/lib/expenseAmount": { amountHint, parseExpenseAmount },
    "@/lib/audit": { createAuditLog: async (entry: typeof audit[number]) => audit.push(entry) },
    "next/cache": { revalidatePath: () => {} },
    "@/lib/cache": { invalidateTenantTags: () => {} },
  };
  const actions = loadActions("src/lib/crudActions.ts", modules);
  await prisma.school.create({ data: { id: schoolId, subdomain: schoolId, name: "Synthetic CRUD", updatedAt: new Date() } });
  try {
    const where = { schoolId };
    for (const kind of ["Income", "Expense"]) {
      const find = () => kind === "Income" ? prisma.income.findFirst({ where }) : prisma.expense.findFirst({ where });
      const data = { title: "Synthetic entry", amount: "6,123", category: "OTHER", date: "2029-02-28", schoolId: "forged" };
      assert.equal((await actions["create" + kind]({ ...data, amount: "0" })).success, false);
      assert.equal(await find(), null);
      assert.equal((await actions["create" + kind](data)).success, true);
      const first = await find();
      assert.equal(first?.amount, 6.123);
      assert.equal(first?.schoolId, schoolId);
      assert.equal((await actions["update" + kind](first!.id, { amount: "-1" })).success, false);
      assert.equal((await find())?.amount, 6.123);
      assert.equal((await actions["update" + kind](first!.id, { amount: 1.05, schoolId: "forged" })).success, true);
      assert.equal((await find())?.amount, 1.05);
      assert.equal((await actions["delete" + kind](first!.id)).success, true);
      assert.equal(await find(), null);
      const deletion = audit.at(-1)!;
      assert.equal(deletion.action, "DELETE_" + kind.toUpperCase());
      assert.equal(deletion.amount, 1.05);
      assert.equal(auditAmount(deletion, "fr").title, "Synthetic entry");
    }
  } finally {
    await prisma.income.deleteMany({ where: { schoolId } });
    await prisma.expense.deleteMany({ where: { schoolId } });
    await prisma.school.delete({ where: { id: schoolId } });
  }
});

test("finance modal checks active admin access and writes one matching audit row", async () => {
  const schoolId = randomUUID();
  let allowed = false;
  const actions = loadActions("src/app/(dashboard)/admin/finance/actions.ts", {
    "@/lib/prisma": { __esModule: true, default: prisma },
    "@/utils/supabase/server": { getAuthenticatedUser: async () => ({ id: "synthetic-operator" }) },
    "@/lib/studentProfile": { getStudentAdminSchool: async () => {
      if (!allowed) throw new Error("Denied");
      return schoolId;
    } },
    "@/lib/expenseAmount": { amountHint, parseExpenseAmount },
    "next/cache": { revalidatePath: () => {} },
    "@/lib/cache": { invalidateTenantTags: () => {} },
  });
  const params = new FormData();
  for (const [key, value] of Object.entries({
    schoolId: "forged", type: "expense", amount: "0,001", date: "2029-02-03", category: "OTHER", title: "Synthetic",
  })) params.set(key, value);
  await prisma.school.create({ data: { id: schoolId, subdomain: schoolId, name: "Synthetic", updatedAt: new Date() } });
  const where = { schoolId };
  try {
    assert.equal((await actions.addFinanceEntry(params)).success, false);
    allowed = true;
    for (const invalid of ["-1", "0", "0.0009", "3.3.7", "1e3"]) {
      params.set("amount", invalid);
      assert.equal((await actions.addFinanceEntry(params)).success, false);
    }
    assert.equal(await prisma.expense.count({ where }), 0);
    assert.equal(await prisma.auditLog.count({ where }), 0);
    params.set("amount", "0,001");
    assert.equal((await actions.addFinanceEntry(params)).success, true);
    const expense = await prisma.expense.findFirstOrThrow({ where });
    const log = await prisma.auditLog.findFirstOrThrow({ where });
    assert.equal(await prisma.auditLog.count({ where }), 1);
    assert.equal(expense.amount, 0.001);
    assert.equal(log.action, "ADD_EXPENSE");
    assert.equal(log.amount, expense.amount);
    assert.equal(log.entityId, String(expense.id));
    assert.equal(log.performedBy, "synthetic-operator");
  } finally {
    await prisma.auditLog.deleteMany({ where });
    await prisma.expense.deleteMany({ where });
    await prisma.school.delete({ where: { id: schoolId } });
  }
});
