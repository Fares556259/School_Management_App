"use client";
import { useState, useEffect } from "react";
import Pagination from "@/components/Pagination";
import Table from "@/components/Table";
import TableSearch from "@/components/TableSearch";
import { Income } from "@prisma/client";
import Link from "next/link";
import CrudFormModal from "@/components/CrudFormModal";
import CashRegisterLink from "@/components/CashRegisterLink";
import FinanceExportButton from "@/components/FinanceExportButton";
import { Receipt, Calendar, Info } from "lucide-react";
import { ProofViewerButton } from "@/components/ProofViewerModal";
import FinanceDetailsModal from "@/components/FinanceDetailsModal";
import { useLanguage } from "@/lib/translations/LanguageContext";
import { incomeCategoryKey, incomeCategoryLabel, incomeTabs } from "@/lib/incomeCategories";
import { ledgerMonth } from "@/lib/dashboardFinance";
import { MONTHS, getSchoolYearMonths } from "@/lib/dateUtils";

interface IncomesListClientProps {
  data: Income[];
  count: number;
  allData: Income[];
  relatedData: Record<string, { value: string; label: string }[]>;
  role?: string;
  p: number;
  category?: string;
  receiptId?: string;
}

export default function IncomesListClient({
  data,
  count,
  allData,
  relatedData,
  role,
  p,
  category,
  receiptId,
}: IncomesListClientProps) {
  const { t, locale } = useLanguage();
  const [clientSearch, setClientSearch] = useState("");
  const [selectedCategory, setClientCategory] = useState(!receiptId && typeof category === "string" ? category : "");
  const [clientMonthKey, setClientMonthKey] = useState("");

  // Use the same refreshed ledger for tabs, counters and rows. A removed
  // category immediately falls back to All and cannot reactivate on a later add.
  const { options, active: clientCategory } = incomeTabs(data.map(row => row.category), selectedCategory);
  useEffect(() => {
    if (selectedCategory && !clientCategory) setClientCategory("");
  }, [selectedCategory, clientCategory]);

  const columns = [
    {
      header: t.incomesPage.table.description,
      accessor: "title",
    },
    {
      header: t.incomesPage.table.amount,
      accessor: "amount",
      className: "text-right",
    },
    {
      header: t.incomesPage.table.category,
      accessor: "category",
      className: "hidden md:table-cell",
    },
    {
      header: t.incomesPage.table.date,
      accessor: "date",
      className: "hidden md:table-cell",
    },
    {
      header: t.incomesPage.table.proof,
      accessor: "img",
    },
    {
      header: t.incomesPage.table.actions,
      accessor: "action",
    },
  ];

  const getCategoryColor = (cat: string) => {
    const c = cat.toLowerCase();
    if (c.includes("tuition"))
      return "text-emerald-700 bg-emerald-50 border-emerald-200";
    if (c.includes("recovery") || c.includes("recouvrement"))
      return "text-blue-700 bg-blue-50 border-blue-200";
    if (c.includes("partial") || c.includes("partiel"))
      return "text-orange-700 bg-orange-50 border-orange-200";
    if (c.includes("donation"))
      return "text-indigo-700 bg-indigo-50 border-indigo-200";
    if (c.includes("event"))
      return "text-fuchsia-700 bg-fuchsia-50 border-fuchsia-200";
    if (c.includes("grant"))
      return "text-amber-700 bg-amber-50 border-amber-200";
    return "text-slate-700 bg-slate-50 border-slate-200";
  };

  const translateTitle = (title: string) => {
    let tTitle = title;
    if (locale === "ar") {
      tTitle = tTitle.replace(/^Tuition:/i, "رسوم دراسية:");
      tTitle = tTitle.replace(/^Salary:/i, "الراتب:");
      tTitle = tTitle.replace(/Recovery/i, "استرداد");
      tTitle = tTitle.replace(/ - Combined/i, " - دفعة مجمعة");
      tTitle = tTitle.replace(/ - Multi/i, " - دفعة مجمعة");
      tTitle = tTitle.replace(/ - Partial/i, " - جزئي");
      tTitle = tTitle.replace(/Recovery/i, "استرداد");
      tTitle = tTitle.replace(/January/i, "يناير");
      tTitle = tTitle.replace(/February/i, "فبراير");
      tTitle = tTitle.replace(/March/i, "مارس");
      tTitle = tTitle.replace(/April/i, "أبريل");
      tTitle = tTitle.replace(/May/i, "مايو");
      tTitle = tTitle.replace(/June/i, "يونيو");
      tTitle = tTitle.replace(/July/i, "يوليو");
      tTitle = tTitle.replace(/August/i, "أغسطس");
      tTitle = tTitle.replace(/September/i, "سبتمبر");
      tTitle = tTitle.replace(/October/i, "أكتوبر");
      tTitle = tTitle.replace(/November/i, "نوفمبر");
      tTitle = tTitle.replace(/December/i, "ديسمبر");
    } else if (locale === "fr") {
      tTitle = tTitle.replace(/^Tuition:/i, "Frais Scolaires:");
      tTitle = tTitle.replace(/^Salary:/i, "Salaire:");
      tTitle = tTitle.replace(/Recovery/i, "Recouvrement");
      tTitle = tTitle.replace(/ - Combined/i, " - Paiement groupé");
      tTitle = tTitle.replace(/ - Multi/i, " - Paiement groupé");
      tTitle = tTitle.replace(/ - Partial/i, " - Partiel");
      tTitle = tTitle.replace(/Recovery/i, "Recouvrement");
      tTitle = tTitle.replace(/January/i, "Janvier");
      tTitle = tTitle.replace(/February/i, "Février");
      tTitle = tTitle.replace(/March/i, "Mars");
      tTitle = tTitle.replace(/April/i, "Avril");
      tTitle = tTitle.replace(/May/i, "Mai");
      tTitle = tTitle.replace(/June/i, "Juin");
      tTitle = tTitle.replace(/July/i, "Juillet");
      tTitle = tTitle.replace(/August/i, "Août");
      tTitle = tTitle.replace(/September/i, "Septembre");
      tTitle = tTitle.replace(/October/i, "Octobre");
      tTitle = tTitle.replace(/November/i, "Novembre");
      tTitle = tTitle.replace(/December/i, "Décembre");
    }
    return tTitle;
  };

  const renderRow = (item: Income) => (
    <tr
      key={item.id}
      className="border-b border-slate-100 last:border-none transition-all duration-300 hover:bg-slate-50/80 group"
    >
      <td className="p-4">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center text-slate-500 group-hover:bg-white group-hover:shadow-sm transition-all duration-300">
            <Receipt className="w-4 h-4" />
          </div>
          <span className="font-semibold text-slate-700 group-hover:text-slate-900 transition-colors">
            {translateTitle(item.title)}
          </span>
        </div>
      </td>
      <td className="p-4 text-right">
        <div className="flex items-center justify-end font-bold text-slate-700">
          {item.amount.toLocaleString("en-US").replace(/,/g, " ")}
          <span className="text-slate-400 font-medium ml-1">DT</span>
        </div>
      </td>
      <td className="p-4 hidden md:table-cell">
        <span
          className={`inline-block whitespace-nowrap px-2.5 py-1 rounded-md text-[10px] font-bold border uppercase tracking-wider ${getCategoryColor(incomeCategoryKey(item.category))}`}
        >
          {incomeCategoryLabel(item.category, t, locale)}
        </span>
      </td>
      <td className="p-4 hidden md:table-cell whitespace-nowrap">
        <div className="flex items-center gap-2 text-slate-500 text-sm font-medium">
          <Calendar className="w-3.5 h-3.5 opacity-70 shrink-0" />
          {new Date(item.date).toLocaleDateString(
            locale === "ar"
              ? "ar-EG-u-nu-latn"
              : locale === "fr"
                ? "fr-FR"
                : "en-US",
            { year: "numeric", month: "short", day: "numeric", timeZone: "Africa/Tunis" },
          )}
        </div>
      </td>
      <td className="p-4">
        <ProofViewerButton
          proofUrl={item.img}
          viewText={t.incomesPage.viewProof}
          missingText={t.incomesPage.missingProof}
        />
      </td>
      <td className="p-4">
        <div className="flex items-center gap-2">
          <FinanceDetailsModal type="income" item={item} />
          {role === "admin" && (
            <>
              <CrudFormModal
                entity="income"
                mode="update"
                data={item}
                id={item.id}
                relatedData={relatedData}
              />
              <CrudFormModal
                entity="income"
                mode="delete"
                id={item.id}
              />
            </>
          )}
        </div>
      </td>
    </tr>
  );

  // Compute stats

  // 1. Base filter (Search + Category) - used for computing stats
  const baseFilteredData = data.filter(item => {
    if (
      clientCategory &&
      incomeCategoryKey(item.category) !== clientCategory
    )
      return false;
    if (clientSearch) {
      const s = clientSearch.toLowerCase();
      const matchesTitle = item.title?.toLowerCase().includes(s);
      const matchesCat = item.category.toLowerCase().includes(s) || incomeCategoryLabel(item.category, t, locale).toLowerCase().includes(s);
      if (!matchesTitle && !matchesCat) return false;
    }
    return true;
  });

  // 2. Compute stats from baseFilteredData
  let { monthIndex: targetMonth, year: targetYear } = ledgerMonth();
  if (clientMonthKey) {
    const [mName, yStr] = clientMonthKey.split(" ");
    targetMonth = MONTHS.indexOf(mName);
    targetYear = parseInt(yStr);
  }

  let thisMonthTotal = 0;
  let lastMonthTotal = 0;
  let ytdTotal = 0;

  baseFilteredData.forEach((income: any) => {
    const { monthIndex: m, year: y } = ledgerMonth(income.date);

    if (y === targetYear) {
      ytdTotal += income.amount;
      if (m === targetMonth) {
        thisMonthTotal += income.amount;
      } else if (
        m === targetMonth - 1 ||
        (targetMonth === 0 && m === 11 && y === targetYear - 1)
      ) {
        lastMonthTotal += income.amount;
      }
    } else if (targetMonth === 0 && m === 11 && y === targetYear - 1) {
      lastMonthTotal += income.amount;
    }
  });

  // 3. Table data filter (additionally filter by Month)
  const tableData = baseFilteredData.filter((item: any) => {
    if (!clientMonthKey) return true;
    const { monthIndex, year } = ledgerMonth(item.date);
    return monthIndex === targetMonth && year === targetYear;
  });

  const ITEM_PER_PAGE = 10;
  const totalPages = Math.max(1, Math.ceil(tableData.length / ITEM_PER_PAGE));
  const safePage = Math.min(p && !isNaN(p) && p > 0 ? p : 1, totalPages);
  const paginatedData = tableData.slice(
    (safePage - 1) * ITEM_PER_PAGE,
    safePage * ITEM_PER_PAGE,
  );
  const displayCount = tableData.length;

  const percentChange =
    lastMonthTotal === 0
      ? 100
      : Math.round(((thisMonthTotal - lastMonthTotal) / lastMonthTotal) * 100);

  return (
    <div className="relative min-w-0 flex-1 overflow-hidden rounded-2xl border border-slate-100 bg-white p-4 shadow-sm sm:p-6 lg:mx-4">
      {/* BACKGROUND DECORATION */}
      <div className="absolute top-0 right-0 w-64 h-64 bg-gradient-to-bl from-lamaPurpleLight/30 to-transparent rounded-full blur-3xl -z-10 pointer-events-none" />

      {/* TOP */}
      <div className="mb-8 flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-5">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold text-slate-800 flex items-center gap-2">
            {t.incomesPage.pageTitle}
            <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-500">
              {displayCount}
            </span>
          </h1>
          <p className="text-sm text-slate-500 mt-1 flex items-center gap-1.5">
            <Info className="h-4 w-4 shrink-0 opacity-70" />
            {t.incomesPage.pageDesc}
          </p>
        </div>
        {!receiptId && (
          <div className="flex min-w-0 max-w-full flex-[1_1_36rem] flex-wrap items-center gap-3">
            <div className="min-w-0 flex-[1_1_14rem] [&>label]:w-full">
              <TableSearch
                clientSideOnly
                onChangeImmediate={(val) => setClientSearch(val)}
              />
            </div>
            <select
              aria-label={
                locale === "ar" ? "تصفية حسب الشهر" : locale === "fr" ? "Filtrer par mois" : "Filter by month"
              }
              className="ss-field min-w-0 max-w-full flex-[1_1_8rem] text-slate-700"
              value={clientMonthKey}
              onChange={(e) => setClientMonthKey(e.target.value)}
            >
              <option value="">
                {locale === "ar"
                  ? "كل الأشهر"
                  : locale === "fr"
                    ? "Tous les mois"
                    : "All months"}
              </option>
              {getSchoolYearMonths().map((m) => {
                const [mName, yStr] = m.split(" ");
                const mIdx = MONTHS.indexOf(mName);
                const translatedMonth = t.months?.[mIdx] || mName;
                return (
                  <option key={m} value={m}>
                    {translatedMonth} {yStr}
                  </option>
                );
              })}
            </select>

            <div className="flex max-w-full flex-wrap items-center gap-3">
              <FinanceExportButton data={allData} filename="Incomes" />
              {role === "admin" && (
                <CrudFormModal
                  entity="income"
                  mode="create"
                  relatedData={relatedData}
                />
              )}
            </div>
          </div>
        )}
      </div>

      {role === "admin" && !receiptId && <div className="-mt-4 mb-5"><CashRegisterLink /></div>}

      {receiptId && (
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4">
          <div>
            <p className="font-semibold text-emerald-900">
              {locale === "ar"
                ? "مداخيل هذه الدفعة"
                : locale === "fr"
                  ? "Revenus de ce paiement"
                  : "Income from this payment"}
            </p>
            <p className="mt-1 text-sm text-emerald-800">
              {count}{" "}
              {locale === "ar"
                ? "بنود"
                : locale === "fr"
                  ? "lignes"
                  : "entries"}{" "}
              ·{" "}
              {data
                .reduce((sum, item) => sum + item.amount, 0)
                .toLocaleString("en-US")}{" "}
              TND
            </p>
          </div>
          <Link
            href="/list/incomes"
            className="rounded-lg border border-emerald-300 bg-white px-4 py-2 text-sm font-semibold text-emerald-800 hover:bg-emerald-100"
          >
            {locale === "ar"
              ? "جميع المداخيل"
              : locale === "fr"
                ? "Tous les revenus"
                : "All income"}
          </Link>
        </div>
      )}

      {/* SUMMARY CARDS */}
      {!receiptId && (
        <>
          <div className="mb-8 grid grid-cols-[repeat(auto-fit,minmax(min(100%,13rem),1fr))] gap-4 sm:gap-6">
            <div className="bg-white border border-slate-100 p-5 rounded-xl shadow-sm flex flex-col relative overflow-hidden group hover:border-emerald-200 transition-colors">
              <div className="absolute right-0 top-0 w-16 h-16 bg-emerald-50 rounded-bl-full -z-10 group-hover:scale-110 transition-transform" />
              <span className="text-sm font-semibold text-slate-500 mb-2">
                {t.incomesPage.totalThisMonth}
              </span>
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <span className="text-3xl font-bold text-slate-800">
                  {thisMonthTotal.toLocaleString("en-US").replace(/,/g, " ")}{" "}
                  <span className="text-xl font-medium text-slate-400">DT</span>
                </span>
                <span
                  className={`text-sm font-semibold mb-1 flex items-center gap-0.5 ${percentChange >= 0 ? "text-emerald-600" : "text-rose-600"}`}
                >
                  {percentChange >= 0 ? "+" : ""}
                  {percentChange}%
                </span>
              </div>
            </div>
            <div className="bg-white border border-slate-100 p-5 rounded-xl shadow-sm flex flex-col relative overflow-hidden group hover:border-blue-200 transition-colors">
              <div className="absolute right-0 top-0 w-16 h-16 bg-blue-50 rounded-bl-full -z-10 group-hover:scale-110 transition-transform" />
              <span className="text-sm font-semibold text-slate-500 mb-2">
                {t.incomesPage.totalLastMonth}
              </span>
              <div className="flex items-end gap-3">
                <span className="text-3xl font-bold text-slate-800">
                  {lastMonthTotal.toLocaleString("en-US").replace(/,/g, " ")}{" "}
                  <span className="text-xl font-medium text-slate-400">DT</span>
                </span>
              </div>
            </div>
            <div className="bg-white border border-slate-100 p-5 rounded-xl shadow-sm flex flex-col relative overflow-hidden group hover:border-fuchsia-200 transition-colors">
              <div className="absolute right-0 top-0 w-16 h-16 bg-fuchsia-50 rounded-bl-full -z-10 group-hover:scale-110 transition-transform" />
              <span className="text-sm font-semibold text-slate-500 mb-2">
                {t.incomesPage.totalYTD}
              </span>
              <div className="flex items-end gap-3">
                <span className="text-3xl font-bold text-slate-800">
                  {ytdTotal.toLocaleString("en-US").replace(/,/g, " ")}{" "}
                  <span className="text-xl font-medium text-slate-400">DT</span>
                </span>
              </div>
            </div>
          </div>

          {/* QUICK CATEGORY TABS */}
          <div className="flex items-center gap-2 mb-6 overflow-x-auto pb-2 scrollbar-hide">
            <button
              type="button"
              aria-pressed={!clientCategory}
              onClick={() => setClientCategory("")}
              className={`px-4 py-2 rounded-lg text-sm font-semibold whitespace-nowrap transition-all ${!clientCategory ? "bg-slate-800 text-white shadow-md" : "bg-white text-slate-600 border border-slate-200 hover:bg-slate-50"}`}
            >
              {t.incomesPage.allIncomes}
            </button>
            {Array.from(options, ([val, raw]) => {
              const label = incomeCategoryLabel(raw, t, locale);
              const activeClass = "bg-slate-800 text-white shadow-md";

              return (
                <button
                  key={val}
                  type="button"
                  aria-pressed={clientCategory === val}
                  onClick={() => setClientCategory(val)}
                  className={`px-4 py-2 rounded-lg text-sm font-semibold whitespace-nowrap transition-all ${clientCategory === val ? activeClass : "bg-white text-slate-600 border border-slate-200 hover:bg-slate-50"}`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </>
      )}

      {/* LIST */}
      <div className="bg-white rounded-xl border border-slate-100 overflow-hidden shadow-[0_2px_10px_-3px_rgba(6,81,237,0.05)]">
        <Table columns={columns} renderRow={renderRow} data={paginatedData} />
      </div>
      {/* PAGINATION */}
      <div className="mt-6">
        <Pagination page={p} count={displayCount} />
      </div>
    </div>
  );
}
