"use client";

import { useState } from "react";
import { ArrowRight, ChevronDown, ChevronRight, ChevronUp, Clock3, ReceiptText, UserMinus, Wallet } from "lucide-react";
import type { WebReport } from "@/lib/agent/webReports";
import { useLanguage } from "@/lib/translations/LanguageContext";

export type RowTask = "profile" | "payment" | "absence" | "attendanceHistory" | "collect" | "billing";

export default function HniaReport({ report, active, busy, send, select }: {
  report: WebReport;
  active: boolean;
  busy: boolean;
  send: (prompt: string) => void;
  select: (readId: string, studentId: string | undefined, task: RowTask) => void;
}) {
  const { locale } = useLanguage();
  const tr = (fr: string, en: string, ar: string) => locale === "fr" ? fr : locale === "ar" ? ar : en;
  const [expanded, setExpanded] = useState(false);
  const { title, subtitle, highlight, rows, metrics, readId, kind, forAttendance } = report;
  const limit = 6;
  const actionable = active && !!readId;
  const group = actionable && !report.forBilling && !forAttendance && report.rosterClass;
  const canCollect = actionable && (kind === "profile" || (kind === "billing" && !report.settled));
  const view = tr("Vérifier la scolarité", "Check tuition", "التحقق من الدفع");
  const collect = tr("Préparer un paiement", "Prepare payment", "إعداد دفعة");
  const count = report.total ?? rows.length;
  const rowButton = "inline-flex min-h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg px-2.5 text-[13px] font-semibold text-brand-700 hover:bg-brand-100 disabled:opacity-50";
  const next = tr("Page suivante", "Next page", "الصفحة التالية");
  return (
    <section aria-label={title} className="overflow-hidden rounded-2xl border border-ink-200 bg-white text-ink-900 shadow-sm">
      <header className="flex flex-wrap items-center justify-between gap-2 px-4 py-3.5 sm:px-5">
        <div className="min-w-0">
          <h3 className="text-base font-bold tracking-tight"><bdi>{title}</bdi></h3>
          {subtitle && <p className="text-[13px] text-ink-500"><bdi>{subtitle}</bdi></p>}
        </div>
        {highlight ? <strong className="text-xl font-bold tabular-nums tracking-tight" dir="ltr">{highlight}</strong> :
          (kind === "classes" || kind === "students") && <span className="text-sm font-medium tabular-nums text-ink-600">
            {count} {kind === "classes" ? tr(count === 1 ? "classe" : "classes", count === 1 ? "class" : "classes", "أقسام")
              : tr(count === 1 ? "élève" : "élèves", count === 1 ? "student" : "students", "تلاميذ")}
          </span>}
      </header>
      {!!metrics?.length && <dl className="flex flex-wrap gap-x-4 gap-y-2 border-t border-ink-100 bg-ink-50/70 px-4 py-3 sm:px-5">
        {metrics.map(metric => <div key={metric.label} className="flex-1">
          <dt className="text-xs font-medium text-ink-500">{metric.label}</dt>
          <dd className="mt-0.5 w-fit text-base font-semibold tabular-nums" dir="auto">{metric.value}</dd>
        </div>)}
      </dl>}
      {!rows.length && !metrics?.length && <p className="border-t border-ink-100 px-4 py-3 text-sm text-ink-600">
        {tr("Aucun résultat pour cette recherche.", "No results for this search.", "لا توجد نتائج لهذا البحث.")}
      </p>}
      <div role="group" aria-label={tr("Suggestions de Hnia", "Hnia suggestions", "اقتراحات هنية")}>
        {rows.slice(0, expanded ? rows.length : limit).map((row, index) => {
          const student = actionable && !!row.studentId;
          const link = student && kind === "students" && !forAttendance && !report.forBilling;
          const name = <span className="block min-w-[7.5rem] flex-1 text-start">
            <span className="block text-[15px] font-semibold leading-snug"><bdi>{row.label}</bdi></span>
            {row.detail && title !== "Classe " + row.detail && <span className="mt-0.5 block text-[13px] leading-snug text-ink-500"><bdi>{row.detail}</bdi></span>}
          </span>;
          const value = row.value && <span className="max-w-[50%] text-end text-sm font-semibold tabular-nums"><bdi>{row.value}</bdi></span>;
          const line = "flex w-full items-center gap-x-3 gap-y-1 border-t border-ink-100 px-4 py-2.5 sm:px-5";
          if (row.prompt && active) return <button key={index} type="button" className={line + " min-h-14 transition hover:bg-brand-50"} disabled={busy}
            aria-label={row.prompt} onClick={() => send(row.prompt!)}>
            {name}{value}<ChevronRight size={17} className="shrink-0 text-ink-400 rtl:rotate-180" />
          </button>;
          return <div className={line + " min-h-14 flex-wrap"} key={index}>
            {link ? <button type="button" disabled={busy} className="flex min-h-10 min-w-24 flex-1 items-center text-start hover:text-brand-700 hover:underline"
              title={tr("Ouvrir la fiche", "Open profile", "فتح الملف")} onClick={() => select(readId!, row.studentId, "profile")}>
              {name}<ChevronRight size={15} className="shrink-0 text-ink-400 rtl:rotate-180" />
            </button> : name}
            {value}
            {student && (forAttendance ?
              <div className="ms-auto flex flex-wrap gap-1">
                <button type="button" disabled={busy} className={rowButton} onClick={() => select(readId!, row.studentId, "attendanceHistory")}>
                  <Clock3 size={15}/>{tr("Voir les absences", "View absences", "عرض الغيابات")}
                </button>
                <button type="button" disabled={busy} className={rowButton + " bg-brand-50"} onClick={() => select(readId!, row.studentId, "absence")}>
                  <UserMinus size={15}/>{tr("Noter l’absence", "Mark absent", "تسجيل غياب")}
                </button>
              </div> :
              <div className="ms-auto flex flex-wrap items-center gap-1">
                {kind === "students" && <button type="button" disabled={busy} aria-label={view + " · " + row.label}
                  className={rowButton + (report.forBilling ? " bg-brand-50" : "")} onClick={() => select(readId!, row.studentId, "billing")}>
                  <ReceiptText size={15}/>{tr("Scolarité", "Tuition", "المعلوم")}
                </button>}
                {!report.forBilling && <button type="button" disabled={busy} aria-label={collect + " · " + row.label} className={rowButton + " bg-brand-50"}
                onClick={() => select(readId!, row.studentId, kind === "payments" ? "collect" : "payment")}>
                <Wallet size={15}/>{tr("Encaisser", "Collect", "استخلاص")}
                </button>}
              </div>)}
          </div>;
        })}
      </div>
      {group && <footer className="flex flex-wrap gap-1 border-t border-ink-100 bg-ink-50/60 px-3 py-2">
        {[
          [tr("Impayés", "Unpaid tuition", "المستحقات"), "Impayés de la classe "],
          [tr("Absences", "Absences", "الغيابات"), "Absences de la classe "],
          [tr("Emploi du temps", "Timetable", "جدول الأوقات"), "Emploi du temps de la classe "],
        ].map(([label, prefix]) => <button type="button" key={prefix} className={rowButton}
          disabled={busy} aria-label={label + " · " + group} onClick={() => send(prefix + group)}>
          {label}<ArrowRight size={14} className="rtl:rotate-180" />
        </button>)}
      </footer>}
      {(rows.length > limit || (active && report.more) || canCollect) &&
        <footer className="flex flex-wrap justify-center gap-1 border-t border-ink-100 px-3 py-2">
          {rows.length > limit && <button className={rowButton} type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
            {expanded ? <ChevronUp size={15}/> : <ChevronDown size={15}/>}
            {expanded ? tr("Réduire", "Show less", "عرض أقل") : tr("Voir la suite", "Show more", "عرض المزيد") + " (" + (rows.length - limit) + ")"}
          </button>}
          {active && report.more && (expanded || rows.length <= limit) && <button disabled={busy} type="button" className={rowButton} onClick={() => send("Page suivante")}>{next}<ArrowRight size={15}/></button>}
          {canCollect &&
            <button type="button" disabled={busy} className={rowButton} onClick={() => select(readId!, undefined, "collect")}><Wallet size={16}/>{collect}</button>}
        </footer>}
    </section>
  );
}
