"use client";

import { useState } from "react";
import HniaTimetable from "./HniaTimetable";
import { CalendarDays, Info, ArrowRight, ChevronDown, ChevronRight, ChevronUp, Clock3, ReceiptText, UserMinus, Wallet } from "lucide-react";
import HniaPrint from "./HniaPrint";
import { refreshHniaCashDay } from "../actions/hniaActions";
import { schoolDate } from "@/lib/agent/dataAccuracy";
import { cashReportDay, type WebReport } from "@/lib/agent/webReports";
import { useLanguage } from "@/lib/translations/LanguageContext";

export type RowTask = "profile" | "payment" | "absence" | "attendanceHistory" | "collect" | "billing";

export default function HniaReport({ report: initial, active, busy, send, select }: {
  report: WebReport;
  active: boolean;
  busy: boolean;
  send: (prompt: string) => void;
  select: (readId: string, studentId: string | undefined, task: RowTask) => void;
}) {
  const { locale } = useLanguage();
  const tr = (fr: string, en: string, ar: string) => locale === "fr" ? fr : locale === "ar" ? ar : en;
  const [expanded, setExpanded] = useState(false);
  const [update, setUpdate] = useState<{ original: WebReport; report?: WebReport; failed?: boolean }>();
  const current = update?.original === initial ? update : undefined;
  const report = current?.report ?? initial;
  const { title, subtitle, highlight, rows, metrics, readId, kind, forAttendance } = report;
  const day = cashReportDay(report);
  const refreshing = current && !current.failed && !current.report;
  async function refresh(date: string) {
    setUpdate({ original: initial });
    const fresh = await refreshHniaCashDay(date).catch(() => undefined);
    setUpdate({ original: initial, report: fresh, failed: !fresh });
  }
  if (report.timetable) return <HniaTimetable timetable={report.timetable} rows={rows} active={active} busy={busy} send={send} />;
  const roll = report.attendance;
  const location = roll?.className ? " de la classe «" + roll.className + "»" : "";
  const tuitionTone = report.tuitionState && {
    paid: "bg-emerald-50 text-emerald-800", partial: "bg-amber-50 text-amber-900",
    unpaid: "bg-rose-50 text-rose-800", unknown: "bg-ink-100 text-ink-700",
  }[report.tuitionState];
  const limit = 6;
  const actionable = active && !!readId;
  const group = actionable && !report.forBilling && !forAttendance && report.rosterClass;
  const canCollect = actionable && (kind === "profile" || (kind === "billing" && !report.settled));
  const view = tr("Vérifier la scolarité", "Check tuition", "التحقق من الدفع");
  const collect = tr("Préparer un paiement", "Prepare payment", "إعداد دفعة");
  const count = report.total ?? rows.length;
  const rowButton = "inline-flex min-h-11 min-w-0 items-center justify-center gap-1.5 rounded-lg px-2.5 text-[13px] font-semibold text-brand-700 transition-colors hover:bg-brand-100 focus-visible:ring-2 focus-visible:ring-brand-500 disabled:opacity-50";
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
      {day && day <= schoolDate() && <div className="flex flex-wrap items-center justify-between gap-2 px-4 pb-3 sm:px-5">
        <HniaPrint key={day} day={day} />
        {!report.cashDate && <button type="button" disabled={refreshing} className={rowButton} onClick={() => refresh(day)}>
          <ReceiptText size={16}/>{refreshing ? tr("Actualisation…", "Refreshing…", "جارٍ التحديث…") :
            tr("Actualiser pour voir les reçus", "Refresh to see receipts", "تحديث لعرض الوصولات")}
        </button>}
        {current?.failed && <span role="alert" className="text-sm text-red-700">{tr("Actualisation impossible.", "Refresh failed.", "تعذّر التحديث.")}</span>}
        {current?.report && <span role="status" className="text-xs text-ink-500">{tr("Caisse actualisée", "Register refreshed", "تم تحديث الصندوق")}</span>}
      </div>}
      {!!metrics?.length && <dl className={"grid gap-x-3 gap-y-3 border-t border-ink-100 bg-ink-50/70 px-4 py-3 sm:px-5 " +
        (metrics.length === 4 ? "grid-cols-2 sm:grid-cols-4" : metrics.length === 1 ? "grid-cols-1" : "grid-cols-2 sm:grid-cols-3")}>
        {metrics.map((metric, i) => {
          const badge = i === 0 && tuitionTone;
          return <div key={metric.label} className={i === 0 && metrics.length === 3 ? "col-span-2 sm:col-span-1" : ""}>
            <dt className="text-xs font-medium text-ink-600">{metric.label}</dt>
            <dd className={"mt-0.5 w-fit max-w-full font-semibold tabular-nums " + (badge ? "rounded-md px-2 py-0.5 text-sm " + badge : "text-base")} dir="auto">{metric.value}</dd>
          </div>;
        })}
      </dl>}
      {roll && roll.missing > 0 && <p className="flex items-start gap-2 border-t border-ink-100 px-4 py-3 text-sm text-ink-700 sm:px-5">
        <Info size={16} className="mt-0.5 shrink-0 text-amber-700"/>
        {roll.missing === roll.enrolled
          ? tr("Aucun appel enregistré pour cette date. La présence des élèves reste à vérifier.", "No roll call recorded for this date. Attendance is unverified.", "لم يتم تسجيل الحضور لهذا التاريخ. لا يمكن تأكيد حضور التلاميذ.")
          : tr("Appel incomplet. Les totaux portent sur les élèves dont la présence a été relevée.", "Roll call is incomplete. Totals only cover recorded attendance.", "سجل الحضور غير مكتمل. تشمل الأعداد التلاميذ المسجّلين فقط.")}
      </p>}
      {!rows.length && (!metrics?.length || report.empty) && <p className="border-t border-ink-100 px-4 py-3 text-sm text-ink-600">
        {report.empty || tr("Aucun résultat pour cette recherche.", "No results for this search.", "لا توجد نتائج لهذا البحث.")}
      </p>}
      <div role="group" aria-label={tr("Suggestions de Hnia", "Hnia suggestions", "اقتراحات هنية")}>
        {rows.slice(0, expanded ? rows.length : limit).map((row, index) => {
          const student = actionable && !!row.studentId;
          const link = student && kind === "students" && !forAttendance && !report.forBilling;
          const name = <span className="block min-w-0 flex-1 basis-32 text-start">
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
            {kind === "cash" && row.receiptId && <HniaPrint key={row.receiptId} receiptId={row.receiptId} label={row.label} />}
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
      {roll && !!report.total && report.total > rows.length &&
        <p className="px-4 py-2 text-sm text-ink-600">{rows.length} / {report.total} {tr("séances affichées", "sessions shown", "حصص معروضة")}</p>}
      {active && roll?.previous && <footer className="flex flex-wrap justify-center gap-1 border-t border-ink-100 px-2 py-1">
        <button type="button" className={rowButton} disabled={busy} onClick={() => send("Absences du " + roll.previous + location)}>
          <CalendarDays size={15}/>{tr("Jour précédent", "Previous day", "اليوم السابق")}
        </button>
        <button type="button" className={rowButton} disabled={busy} onClick={() => send("Absences aujourd’hui" + location)}>
          {tr("Aujourd’hui", "Today", "اليوم")}
        </button>
      </footer>}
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
