"use client";

import { useState } from "react";
import { CalendarDays, ChevronDown } from "lucide-react";
import { useLanguage } from "@/lib/translations/LanguageContext";
import type { WebReport } from "@/lib/agent/webReports";

export default function HniaTimetable({ timetable, rows, active, busy, send }: {
  timetable: NonNullable<WebReport["timetable"]>;
  rows: WebReport["rows"];
  active: boolean;
  busy: boolean;
  send: (prompt: string) => void;
}) {
  const { locale } = useLanguage();
  const tr = (fr: string, en: string, ar: string) => locale === "fr" ? fr : locale === "ar" ? ar : en;
  const { className, day, draft } = timetable;
  const days = [...new Set(rows.map(row => row.day || "—"))];
  const [open, setOpen] = useState(() => days.slice(0, 1));
  const all = open.length === days.length;
  const count = (n: number) => n + " " + tr(n === 1 ? "séance" : "séances", n === 1 ? "lesson" : "lessons", "حصص");
  const title = tr("Emploi du temps", "Timetable", "جدول الأوقات");
  const action = "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg px-3 text-sm font-semibold text-brand-700 transition-colors hover:bg-brand-50 focus-visible:ring-2 focus-visible:ring-brand-500 disabled:opacity-50";
  return (
    <section aria-label={title} className="overflow-hidden rounded-2xl border border-ink-200 bg-white text-ink-900 shadow-sm">
      <header className="flex flex-wrap items-center gap-3 px-4 py-4 sm:px-5">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-700"><CalendarDays size={21} /></span>
        <div className="min-w-0 flex-1">
          <h3 className="text-base font-bold tracking-tight">{title}</h3>
          <p className="text-sm text-ink-600"><bdi>{className}</bdi>{day && <> · <bdi>{day}</bdi></>} · {count(rows.length)}</p>
        </div>
        {draft && <span className="rounded-md bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-900">
          {tr("Brouillon non publié", "Unpublished draft", "مسودة غير منشورة")}
        </span>}
      </header>
      {!rows.length && <p className="border-t border-ink-100 bg-ink-50/50 px-4 py-4 text-sm text-ink-600 sm:px-5">
        {day ? tr("Aucune séance enregistrée ce jour.", "No lessons scheduled for this day.", "لا توجد حصص مسجلة في هذا اليوم.")
          : tr("Aucune séance enregistrée pour cette classe.", "No lessons scheduled for this class.", "لا توجد حصص مسجلة لهذا القسم.")}
      </p>}
      {days.map(name => {
        const sessions = rows.filter(row => (row.day || "—") === name);
        const visible = days.length === 1 || open.includes(name);
        return <div key={name} className="border-t border-ink-100">
          {days.length > 1 && <button type="button" aria-expanded={visible}
            onClick={() => setOpen(visible ? open.filter(value => value !== name) : [...open, name])}
            className={"flex min-h-12 w-full items-center gap-2 px-4 text-start text-sm transition-colors hover:bg-brand-50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-500 sm:px-5 " + (visible ? "bg-ink-50 text-brand-700" : "text-ink-800")}>
            <strong className="me-auto font-semibold">{name}</strong>
            <span className="text-[13px] text-ink-500">{count(sessions.length)}</span>
            <ChevronDown size={16} className={visible ? "rotate-180" : ""} />
          </button>}
          {days.length === 1 && !day && <h4 className="bg-ink-50 px-4 py-2 text-sm font-semibold sm:px-5">{name}</h4>}
          {visible && <ol aria-label={name} className="divide-y divide-ink-100 px-4 sm:px-5">
            {sessions.map((row, index) => {
              const [start, end] = row.value?.split(/\s*[-–]\s*/) ?? [];
              return <li key={index} className="flex items-center gap-3 py-3">
                <span dir="ltr" className="w-12 shrink-0 text-start text-sm font-semibold leading-5 tabular-nums">
                  {start}<span className="block text-[13px] font-normal text-ink-500">{end}</span>
                </span>
                <span className="min-w-0 border-s-2 border-brand-200 ps-3">
                  <bdi className="block font-semibold leading-snug">{row.label}</bdi>
                  {row.detail && <bdi className="mt-0.5 block text-[13px] leading-snug text-ink-600">{row.detail}</bdi>}
                </span>
              </li>;
            })}
          </ol>}
        </div>;
      })}
      {days.length > 1 && <footer className="flex justify-center border-t border-ink-100 py-1">
        <button type="button" className={action} onClick={() => setOpen(all ? [] : days)}>
          {all ? tr("Tout replier", "Collapse all", "طي الكل") : tr("Tout afficher", "Expand all", "عرض الكل")}
        </button>
      </footer>}
      {day && active && <footer className="flex justify-center border-t border-ink-100 py-1">
        <button type="button" disabled={busy} className={action} onClick={() => send("Emploi du temps de la classe «" + className + "»")}>
          <CalendarDays size={16} />{tr("Voir toute la semaine", "View full week", "عرض الأسبوع كاملاً")}
        </button>
      </footer>}
    </section>
  );
}
