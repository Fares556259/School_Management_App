"use client";

import type { Dispatch, SetStateAction } from "react";
import { useLanguage } from "@/lib/translations/LanguageContext";
import { enrollmentPeriods, tuitionMonthLabel } from "@/lib/studentTuitionSchedule";

type Amounts = Record<string, string>;

export default function StudentTuitionMonths({ values, onChange }: {
  values: Amounts;
  onChange: Dispatch<SetStateAction<Amounts>>;
}) {
  const { locale } = useLanguage();
  const tr = (fr: string, en: string, ar: string) => locale === "fr" ? fr : locale === "ar" ? ar : en;
  const title = tr("Tarifs par mois", "Monthly tuition", "معلوم كل شهر");
  const periods = enrollmentPeriods();
  // Show an old draft's out-of-year values so the administrator can explicitly remove them.
  const expired = Object.keys(values).filter(period => !periods.includes(period));
  return <section className="mt-5 border-t border-ink-100 pt-5" aria-label={title}>
    <h3 className="text-sm font-semibold text-ink-900">{title}</h3>
    <p className="mt-1 text-xs leading-5 text-ink-500">{tr(
      "Modifiez uniquement les mois à facturer autrement, y compris 0 DT. Les autres conservent le tarif habituel.",
      "Change only the months that need a different fee, including 0 DT. All other months keep the usual rate.",
      "غيّر فقط الأشهر ذات المبلغ المختلف، بما في ذلك 0 د.ت. يبقى المعلوم المعتاد لباقي الأشهر.")}</p>
    <div className="mt-4 grid gap-2 sm:grid-cols-2">
      {[...periods, ...expired].map(period => {
        const label = tuitionMonthLabel(period, locale);
        const custom = Object.hasOwn(values, period);
        return <div key={period} className={"flex min-w-0 flex-wrap items-center gap-2 rounded-lg border px-3 py-2 " +
          (custom ? "border-brand-200 bg-brand-50/50" : "border-ink-200 bg-white")}>
          <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-sm text-ink-800">
            <input type="checkbox" className="accent-brand-600" checked={custom} onChange={event => {
              const checked = event.currentTarget.checked;
              onChange(current => {
                const next = { ...current };
                if (checked) next[period] = "";
                else delete next[period];
                return next;
              });
            }} />
            <span>{label}</span>
          </label>
          {custom ? <div className="flex items-center gap-1">
            <input required aria-label={label + " (DT)"} type="text" name={"fee-" + period} inputMode="decimal" dir="ltr"
              value={values[period]} onChange={event => {
                const amount = event.currentTarget.value;
                onChange(current => ({ ...current, [period]: amount }));
              }} className="w-20 rounded-md border border-ink-200 px-2 py-1 text-end text-sm tabular-nums focus:border-brand-500" />
            <span className="text-xs text-ink-500">DT</span>
          </div> : <span className="text-xs text-ink-500">{tr("Normal", "Standard", "عادي")}</span>}
          {expired.includes(period) && <p className="w-full text-xs text-red-700">{tr("Hors année scolaire. Décochez ce mois.", "Outside the school year. Uncheck this month.", "خارج السنة الدراسية. أزل تحديد الشهر.")}</p>}
        </div>;
      })}
    </div>
  </section>;
}
