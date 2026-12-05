"use client";

import { useLanguage } from "@/lib/translations/LanguageContext";
import {
  ComposedChart,
  Bar,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  ReferenceLine,
} from "recharts";

interface GrowthData {
  month: string;
  income: number;
  expense: number;
}

interface GrowthAnalyticsChartProps {
  data: GrowthData[];
  currentIncome?: number;
  currentExpense?: number;
  is12Months?: boolean;
}

const GrowthAnalyticsChart = ({
  data,
  currentIncome,
  currentExpense,
  is12Months = true,
}: GrowthAnalyticsChartProps) => {
  const { t, locale } = useLanguage();
  const axisNumber = new Intl.NumberFormat(locale, { notation: "compact", maximumFractionDigits: 1 });

  const chartData = data.map((d) => ({
    ...d,
    historicalIncome: d.income,
    historicalExpense: d.expense,
    historicalProfit: d.income - d.expense,
    actualProfit: d.income - d.expense,
  }));

  const CustomTooltip = ({ active, payload, label }: any) => {
    if (active && payload && payload.length) {
      const match = data.find((d) => d.month === label);
      const income = payload.find((p: any) => p.dataKey === "historicalIncome")?.value ?? match?.income ?? 0;
      const expense = payload.find((p: any) => p.dataKey === "historicalExpense")?.value ?? match?.expense ?? 0;
      const profit = income - expense;

      return (
        <div dir="auto" className="ss-panel min-w-44 p-3 shadow-overlay">
          <p className="text-xs font-bold text-slate-700 uppercase tracking-wider mb-2.5 pb-1.5 border-b border-slate-100">
            {label}
          </p>
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-6">
              <div className="flex items-center gap-2">
                <div className="h-2.5 w-2.5 rounded-sm bg-[var(--ss-chart-revenue)]" />
                <span className="text-xs font-semibold text-slate-600">{t.analyticsChart.revenue}</span>
              </div>
              <span className="text-xs font-bold text-slate-900">
                {`${Math.round(income).toLocaleString()} DT`}
              </span>
            </div>
            <div className="flex items-center justify-between gap-6">
              <div className="flex items-center gap-2">
                <div className="h-2.5 w-2.5 rounded-sm bg-[var(--ss-chart-expense)]" />
                <span className="text-xs font-semibold text-slate-600">{t.analyticsChart.expenses}</span>
              </div>
              <span className="text-xs font-bold text-slate-900">
                {`${Math.round(expense).toLocaleString()} DT`}
              </span>
            </div>
            <div className="flex items-center justify-between gap-6 pt-1.5 border-t border-slate-100">
              <div className="flex items-center gap-2">
                <div className="h-2.5 w-2.5 rounded-full bg-[var(--ss-chart-net)]" />
                <span className="text-xs font-bold text-slate-700">{t.analyticsChart.netProfit}</span>
              </div>
              <span className={`text-xs font-extrabold ${profit >= 0 ? "text-emerald-600" : "text-rose-600"}`}>
                {`\u202A${profit < 0 ? "-" : ""}${Math.abs(Math.round(profit)).toLocaleString()} DT\u202C`}
              </span>
            </div>
          </div>
        </div>
      );
    }
    return null;
  };

  return (
    <div className="w-full flex flex-col">
      <div className="flex flex-col gap-3 border-b border-ink-100 pb-3">
        <h2 className="text-base font-bold tracking-tight text-ink-900 sm:text-lg">
          {is12Months ? (t.analyticsChart.title12Months || "Revenue VS Dépenses – 12 derniers mois") : (t.analyticsChart.titleGeneral || "Revenue VS Dépenses")}
        </h2>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs font-semibold text-ink-600">
          <div className="flex items-center gap-2">
            <span className="h-2 w-3 rounded-sm bg-[var(--ss-chart-revenue)]" />
            <span>{t.analyticsChart.revenue}</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="h-2 w-3 rounded-sm bg-[var(--ss-chart-expense)]" />
            <span>{t.analyticsChart.expenses}</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="relative flex h-0.5 w-4 items-center justify-center bg-[var(--ss-chart-net)]">
              <span className="h-1.5 w-1.5 rounded-full bg-[var(--ss-chart-net)]" />
            </span>
            <span>{t.analyticsChart.netProfit}</span>
          </div>
        </div>
      </div>

      {/* Main Chart Container */}
      <div dir="ltr" className="mt-3 h-[230px] min-w-0 sm:h-[290px]">
        {chartData.length > 0 ? (
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart
              data={chartData}
              margin={{ top: 10, right: 8, left: 0, bottom: 4 }}
              barGap={4}
              barCategoryGap="22%"
            >
              <CartesianGrid
                strokeDasharray="3 3"
                vertical={false}
                stroke="var(--ss-chart-grid)"
                strokeOpacity={0.7}
              />
              <XAxis
                dataKey="month"
                axisLine={{ stroke: "var(--ss-chart-grid)", strokeWidth: 1 }}
                tickLine={false}
                tick={{ fill: "var(--ss-chart-label)", fontSize: 11, fontWeight: 500 }}
                minTickGap={24}
                dy={8}
              />
              <YAxis
                domain={[(dataMin: number) => (dataMin < 0 ? Math.floor(dataMin / 5000) * 5000 : 0), 'auto']}
                allowDataOverflow={false}
                axisLine={false}
                tickLine={false}
                tick={{ fill: "var(--ss-chart-label)", fontSize: 11, fontWeight: 500 }}
                tickFormatter={(value) => axisNumber.format(value)}
                width={48}
                dx={-2}
              />
              <ReferenceLine y={0} stroke="var(--ss-chart-label)" strokeWidth={1} />

              <Tooltip
                content={<CustomTooltip />}
                cursor={{ fill: "var(--ss-workspace-surface)" }}
              />

              <Bar
                dataKey="historicalExpense"
                name={t.analyticsChart.expenses}
                fill="var(--ss-chart-expense)"
                stroke="var(--ss-chart-expense-ink)"
                strokeWidth={1}
                radius={[4, 4, 0, 0]}
                maxBarSize={30}
                isAnimationActive={false}
              />

              <Bar
                dataKey="historicalIncome"
                name={t.analyticsChart.revenue}
                fill="var(--ss-chart-revenue)"
                radius={[4, 4, 0, 0]}
                maxBarSize={30}
                isAnimationActive={false}
              />

              {/* Bénéfices net: Vibrant emerald green line with circular markers overlaid */}
              <Line
                type="linear"
                dataKey="historicalProfit"
                name={t.analyticsChart.netProfit}
                stroke="var(--ss-chart-net)"
                strokeWidth={2}
                dot={(props: any) => {
                  const { cx, cy, payload, key } = props;
                  if (cx === undefined || cy === undefined) return <g key={key} />;
                  const isNeg = (payload?.historicalProfit ?? 0) < 0;
                  return (
                    <circle
                      key={key}
                      cx={cx}
                      cy={cy}
                      r={3}
                      fill={isNeg ? "var(--ss-chart-negative)" : "var(--ss-chart-net)"}
                      stroke="white"
                      strokeWidth={1.5}
                    />
                  );
                }}
                activeDot={{ r: 5, fill: "var(--ss-chart-net)", stroke: "white", strokeWidth: 2 }}
                isAnimationActive={false}
              />
            </ComposedChart>
          </ResponsiveContainer>
        ) : (
          <div className="w-full h-full flex items-center justify-center text-slate-400 font-medium text-sm">
            {locale === "fr" ? "Aucune donnée disponible" : locale === "ar" ? "لا توجد بيانات" : "No data available"}
          </div>
        )}
      </div>
    </div>
  );
};

export default GrowthAnalyticsChart;
