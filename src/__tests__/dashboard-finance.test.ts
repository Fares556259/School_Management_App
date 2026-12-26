import assert from "node:assert/strict";
import { test } from "node:test";
import { dashboardRange, dashboardPoints, dailyTrend, ledgerMonth } from "../lib/dashboardFinance";
import { dashboardPresets, pickerDay } from "../lib/dashboardPresets";
import { schoolDate } from "../lib/agent/dataAccuracy";
import { parseExpenseAmount } from "../lib/expenseAmount";
import { auditAmount } from "../lib/auditAmount";
import { incomeTabs, incomeCategoryKey, incomeCategoryLabel } from "../lib/incomeCategories";
import { translations } from "../lib/translations";

const now = new Date("2032-02-28T23:05:00Z");

test("user-selected calendar cells survive different host zones, leap dates and DST", () => {
  const original = process.env.TZ;
  try {
    for (const zone of ["UTC", "Africa/Tunis", "Pacific/Auckland", "America/New_York", "Europe/Paris"]) {
      process.env.TZ = zone;
      const { presets, inputs } = dashboardPresets("fr", now);
      assert.equal(presets[0].label, "Aujourd’hui");
      assert.equal(pickerDay(presets[0].range().startDate), "2032-02-29");
      assert.equal(pickerDay(presets[1].range().startDate), "2032-02-28");
      assert.equal(pickerDay(inputs[0].range(3).startDate!), "2032-02-27");
      assert.equal(pickerDay(inputs[1].range(2).endDate!), "2032-03-01");
      assert.equal(inputs[1].getCurrentValue(inputs[1].range(2)), 2);
      for (const day of ["2024-02-29", "2026-03-29", "2026-11-01", "2026-12-25", "2026-12-26", "2026-12-31"]) {
        const cell = new Date(day + "T00:00:00");
        const selected = pickerDay(cell);
        assert.equal(day, selected);
        const { startDate, endDate, prevStartDate, prevEndDate } = dashboardRange(selected, selected, now);
        assert.equal(startDate.getTime(), Date.parse(day + "T00:00:00+01:00"));
        assert.equal(endDate.getTime() - startDate.getTime(), 86400000);
        assert.equal(schoolDate(new Date(endDate.getTime() - 1)), day);
        assert.equal(prevEndDate.getTime(), startDate.getTime());
        assert.equal(startDate.getTime() - prevStartDate.getTime(), 86400000);
        const points = dashboardPoints(startDate, endDate, [{ key: day, income: 32.137, expense: 5.22 }], "fr");
        assert.equal(points.length, 1);
        assert.equal(points[0].income, 32.137);
        assert.equal(points[0].expense, 5.22);
        assert.match(points[0].month, new RegExp(String(cell.getDate())));
      }
    }
  } finally {
    if (original === undefined) delete process.env.TZ;
    else process.env.TZ = original;
  }
});

test("inclusive legacy links, multi-day ranges, school-month rollovers and reporting period", () => {
  const old = dashboardRange("2026-12-24T23:00:00.000Z", "2026-12-25T22:59:59.999Z", now);
  assert.deepEqual(old.selection, { start: "2026-12-25", end: "2026-12-25" });
  assert.equal(dashboardRange("2026-02-30", "2026-03-01", now).selection, undefined);
  assert.equal(dashboardRange("2026-03-01", "2026-02-28", now).selection, undefined);
  const days = dashboardRange("2028-12-31", "2029-01-02", now);
  assert.ok(dailyTrend(days.startDate, days.endDate));
  const points = dashboardPoints(days.startDate, days.endDate, [{ key: "2029-01-01", income: 3, expense: 8 }], "fr");
  assert.deepEqual(points.map(row => row.income), [0, 3, 0]);
  const multi = dashboardRange("2024-12-30", "2026-02-01", now);
  assert.equal(multi.trendStartDate.getTime(), multi.startDate.getTime());
  const months = dashboardPoints(multi.trendStartDate, multi.endDate, [{ key: "2026-02", income: 2, expense: 3 }], "fr");
  assert.equal(months.length, 15);
  assert.equal(months.at(-1)?.income, 2);
  const defaults = dashboardRange(undefined, undefined, now);
  assert.equal(dashboardPoints(defaults.trendStartDate, defaults.endDate, [], "ar").length, 12);
  assert.equal(schoolDate(defaults.trendStartDate), "2031-03-01");
  assert.deepEqual(ledgerMonth("2028-12-31T23:00:00Z"), { year: 2029, monthIndex: 0 });
  assert.equal(dashboardPresets("ar", now).presets[1].label, "أمس");
  assert.equal(dashboardPresets("en", now).presets[1].label, "Yesterday");
});

test("manual amounts reject signs, zero, extra precision and invalid data, with no lossy coercion", () => {
  for (const amount of [-1, -0, 0, null, "", " ", "0,000", "−1", "-1", "1..5", "1,2,3", "1e2", "3dt", "1.0001",
    NaN, Infinity, 0.0001, false, ["1"], {}, 2 ** 43, Number.MAX_SAFE_INTEGER]) {
    assert.equal(parseExpenseAmount(amount), null);
  }
  assert.equal(parseExpenseAmount("1,234"), 1.234);
  assert.equal(parseExpenseAmount(" 0002,01 "), 2.01);
  assert.equal(parseExpenseAmount(0.001), 0.001);
  assert.equal(parseExpenseAmount("6.71"), 6.71);
  assert.equal(parseExpenseAmount(2 ** 43 - 1), 2 ** 43 - 1);
});

test("one tab per income category with an immediate reset when the last matching row disappears", () => {
  const initial = ["Tuition", "TUITION", "Frais de scolarité", "frais scolaires", "OTHER", "Autre", "Custom"];
  const { options, active } = incomeTabs(initial, "autre");
  assert.equal(options.size, 3);
  assert.equal(active, "OTHER");
  assert.equal(initial.filter(c => incomeCategoryKey(c) === active).length, 2);
  assert.equal(incomeTabs(["TUITION", "Autre"], active).active, "OTHER");
  const afterDeletion = incomeTabs(["TUITION"], active);
  assert.equal(afterDeletion.active, "");
  assert.equal(incomeTabs(initial, afterDeletion.active).active, "");
  assert.equal(incomeCategoryLabel("OTHER", translations.fr, "fr"), "Autre");
  assert.equal(incomeCategoryLabel("Tuition", translations.fr, "fr"), "Frais de scolarité");
  assert.equal(incomeCategoryLabel("Autre", translations.ar, "ar"), "أخرى");
  assert.equal(incomeCategoryLabel("Custom", translations.en, "en"), "Custom");
});

test("audit identifies original record amounts for deletions and edits without suggesting cash flows", () => {
  const row = { action: "DELETE_INCOME", type: "income", description: "Deleted income: Synthetic ($12.123)" };
  assert.deepEqual(auditAmount(row, "fr"), { label: "Montant de la ligne supprimée", action: "Revenu supprimé", title: "Synthetic" });
  assert.equal(auditAmount({ ...row, action: "DELETE_EXPENSE", type: "expense" }, "fr").action, "Dépense supprimée");
  assert.equal(auditAmount({ ...row, action: "EDIT_INCOME" }, "en").label, "Amount after edit");
  assert.equal(auditAmount({ ...row, action: "OTHER_ACTION", type: null }, "fr").label, "Montant indiqué");
});
