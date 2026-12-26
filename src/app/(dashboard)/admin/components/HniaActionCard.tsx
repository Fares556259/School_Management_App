"use client";

import { useEffect, useRef, useState } from "react";
import { Check, CircleCheck, ClipboardList, Pencil } from "lucide-react";
import { amountHint, parseExpenseAmount } from "@/lib/expenseAmount";
import { schoolDate } from "@/lib/agent/dataAccuracy";
import { birthdayIssue, birthdayMessage } from "@/lib/agent/enrollmentValidation";
import { enrollmentFields } from "@/lib/agent/enrollmentFields";
import HniaEnrollmentEditor, { type EnrollmentEdits, type EnrollmentIssue } from "./HniaEnrollmentEditor";
export type { EnrollmentIssue } from "./HniaEnrollmentEditor";
import type { ActionCardData } from "@/lib/agent/actionCards";
import HniaPrint from "./HniaPrint";
import { useLanguage } from "@/lib/translations/LanguageContext";

type Line = { kind: string; period: string; amount: number };
const METHODS = ["Espèces", "Chèque", "Virement", "Carte"] as const;
export type HniaEdits = { amount: number; title?: string; category?: string; date?: string }
  | { date: string; status: "ABSENT" | "LATE" | "PRESENT"; note: string }
  | { name: string; capacity: number }
  | { name: string; surname: string; phone: string; address: string }
  | { address: string }
  | EnrollmentEdits
  | { items: Line[]; paymentMethod: typeof METHODS[number]; paidOn: string };


export default function HniaActionCard({ card, busy, decide, recover, startEditing }: {
  recover?: () => void;
  startEditing?: boolean;
  card: ActionCardData;
  busy: boolean;
  decide: (action: "confirm" | "cancel", edits?: HniaEdits, validation?: (issue: EnrollmentIssue) => void) => void;
}) {
  const { locale } = useLanguage();
  const tr = (fr: string, en: string, ar: string) => locale === "fr" ? fr : locale === "ar" ? ar : en;
  const [editing, setEditing] = useState(Boolean(startEditing));
  const [issue, setIssue] = useState<EnrollmentIssue>();
  const editButton = useRef<HTMLButtonElement>(null);
  // An accepted review replaces the card even when the values haven't changed.
  useEffect(() => {
    setIssue(undefined);
    setEditing(Boolean(startEditing));
  }, [card, startEditing]);
  const container = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (editing) container.current?.scrollIntoView({ block: "nearest" });
  }, [editing]);
  const focusPeriod = card.arguments?.year + "-" + String(card.arguments?.month).padStart(2, "0");
  const choices = card.paymentReview?.type === "student" ? card.paymentReview.choices?.slice().sort((a, b) => {
    const priority = (line: typeof a) => card.arguments?.items?.some((item: Line) =>
      line.period === item.period && line.kind === item.kind) ? 2 : line.period === focusPeriod ? 1 : 0;
    return priority(b) - priority(a);
  }) : undefined;
  const ledger = ["add_income", "add_expense"].includes(card.toolName);
  const enrollment = card.toolName === "create_student";
  const fields = enrollment && card.arguments ? enrollmentFields(card.arguments, locale) : card.fields;
  const invalidDate = enrollment && birthdayIssue(card.arguments?.birthday, schoolDate());
  const newClass = card.toolName === "create_class";
  const incomplete = enrollment && (!card.arguments?.name || !card.arguments?.surname || !card.arguments?.sex);
  const attendance = card.toolName === "mark_attendance";
  const parent = ["create_parent", "update_parent"].includes(card.toolName);
  const editable = parent || attendance || enrollment || newClass || Boolean(choices?.length) || ledger || card.toolName === "record_parent_payment";
  const needsAmount = (card.toolName === "record_payment" && !card.arguments?.items?.length)
    || (card.toolName === "record_parent_payment" && !card.arguments?.amount);
  const pending = card.status === "PENDING";
  const labels = {
    PENDING: tr("À vérifier", "Review", "للمراجعة"),
    EXECUTED: tr("Confirmée", "Confirmed", "تم التأكيد"),
    FAILED: tr("Échec", "Failed", "فشلت"),
    REJECTED: tr("Annulée", "Cancelled", "ملغاة"),
    EXECUTING: tr("En cours", "Processing", "قيد التنفيذ"),
    EXPIRED: tr("Expirée", "Expired", "انتهت الصلاحية"),
  };

  return (
    <div ref={container} className="mt-2.5 scroll-my-4 overflow-hidden rounded-2xl border border-ink-200 bg-white text-sm shadow-sm">
      <div className="flex items-center gap-2 border-b border-ink-100 bg-brand-50/60 px-4 py-3.5">
        {card.status === "EXECUTED" ? <CircleCheck size={18} className="text-emerald-600" /> : <ClipboardList size={18} className="text-brand-600" />}
        <strong className="min-w-0 flex-1 text-[15px] font-semibold">{enrollment ? tr("Inscrire un nouvel élève", "Add new student", "تسجيل تلميذ جديد") : card.actionTitle}</strong>
        <span className="text-xs text-ink-600">{labels[card.status]}</span>
      </div>
      {pending && editing && enrollment ? (
        <HniaEnrollmentEditor card={card} busy={busy} issue={issue} setIssue={setIssue}
          close={() => { setEditing(false); setIssue(undefined); }}
          restoreFocus={() => editButton.current?.focus({ preventScroll: true })}
          review={edits => decide("confirm", edits, setIssue)} />
      ) : pending && editing ? (
        <form className="space-y-3 p-4" onSubmit={event => {
          event.preventDefault();
          if (busy) return;
          const form = new FormData(event.currentTarget);
          if (parent) {
            const value = (key: string) => String(form.get(key) ?? "").trim();
            decide("confirm", card.toolName === "create_parent"
              ? { name: value("name"), surname: value("surname"), phone: value("phone"), address: value("address") }
              : { address: value("address") }, setIssue);
            return;
          }
          if (attendance) {
            decide("confirm", { date: String(form.get("date")), status: form.get("status") as "ABSENT" | "LATE" | "PRESENT", note: String(form.get("note")).trim() });
          } else if (newClass) {
            decide("confirm", { name: String(form.get("name")).trim(), capacity: Number(form.get("capacity")) });
          } else if (choices?.length) {
            const items = choices.flatMap(({ kind, period }, index) => {
              const amount = Number(form.get(String(index)));
              return amount > 0 ? [{ kind, period, amount }] : [];
            });
            if (!items.length) {
              const first = event.currentTarget.querySelector("input");
              first?.setCustomValidity(tr("Indiquez au moins un montant.", "Enter at least one amount.", "أدخل مبلغًا واحدًا على الأقل."));
              first?.reportValidity();
              return;
            }
            decide("confirm", {
              items, paymentMethod: form.get("paymentMethod") as typeof METHODS[number], paidOn: String(form.get("paidOn")),
            });
          } else {
            const amount = card.toolName === "add_expense" ? parseExpenseAmount(form.get("amount")) : Number(form.get("amount"));
            if (amount == null) {
              setIssue({ field: 'amount', message: tr(amountHint.fr, amountHint.en, amountHint.ar) });
              return;
            }
            decide("confirm", ledger ? { amount, title: String(form.get("title")).trim(),
              category: String(form.get("category")).trim(), date: String(form.get("date")) } : { amount });
          }
          setEditing(false);
        }} onInput={event => event.currentTarget.querySelector("input")?.setCustomValidity("")}>
          {issue && <p role="alert" className="text-sm text-red-700">{issue.message}</p>}
          {card.paymentReview?.beneficiary && <p className="font-semibold"><bdi>{card.paymentReview.beneficiary}</bdi></p>}
          {!!choices?.length && <p className="text-[13px] text-ink-600">
            {tr("Touchez un solde pour le reprendre ou saisissez le montant reçu.", "Tap a balance to fill it in or enter the amount received.", "اختر الرصيد أو اكتب المبلغ المستلم.")}
          </p>}
          {ledger && <label className="block">{tr("Description", "Description", "الوصف")}
            <input required name="title" pattern=".*\S.*" maxLength={250} defaultValue={card.arguments?.title || card.arguments?.description} className="ss-field mt-1" />
          </label>}
          {parent ? <div className="grid gap-3 sm:grid-cols-2">
            {card.toolName === 'create_parent' ? <>
              <label>{tr("Prénom", "First name", "الاسم")}
                <input required name="name" maxLength={100} className="ss-field mt-1" defaultValue={card.arguments?.name} />
              </label>
              <label>{tr("Nom de famille", "Last name", "اللقب")}
                <input required name="surname" maxLength={100} className="ss-field mt-1" defaultValue={card.arguments?.surname} />
              </label>
              <label>{tr("Téléphone", "Phone", "الهاتف")}
                <input required type="tel" name="phone" maxLength={40} className="ss-field mt-1" defaultValue={card.arguments?.phone} />
              </label>
            </> : <p className="font-semibold sm:col-span-2"><bdi>{card.arguments?.targetName}</bdi></p>}
            <label>{tr("Adresse", "Address", "العنوان")}
              <input required={card.toolName === 'update_parent'} name="address" maxLength={250} className="ss-field mt-1" defaultValue={card.arguments?.address} />
            </label>
          </div> : attendance ? <div className="grid gap-3 sm:grid-cols-2">
            <label>{tr("Statut", "Status", "الحالة")}
              <select className="ss-field mt-1" name="status" defaultValue={card.arguments?.status}>
                <option value="ABSENT">{tr("Absent", "Absent", "غائب")}</option>
                <option value="LATE">{tr("En retard", "Late", "متأخر")}</option>
                <option value="PRESENT">{tr("Présent", "Present", "حاضر")}</option>
              </select>
            </label>
            <label>{tr("Date", "Date", "التاريخ")}<input className="ss-field mt-1" type="date" name="date" required defaultValue={card.arguments?.date} /></label>
            <label className="sm:col-span-2">{tr("Motif", "Reason", "السبب")}<input className="ss-field mt-1" name="note" maxLength={200} defaultValue={card.arguments?.note} /></label>
          </div> : newClass ? <div className="grid gap-3 sm:grid-cols-2">
            <label>{tr("Classe", "Class", "القسم")}
              <input name="name" required pattern=".*\S.*" maxLength={100} defaultValue={card.arguments?.name} className="ss-field mt-1" />
            </label>
            <label>{tr("Capacité", "Capacity", "الطاقة الاستيعابية")}
              <input type="number" name="capacity" min={1} step={1} required defaultValue={card.arguments?.capacity ?? 25} className="ss-field mt-1" />
            </label>
          </div> : <div className="max-h-56 space-y-3 overflow-auto">
            {choices?.length ? choices.map((choice, index) => {
              const selected = card.arguments?.items?.find((item: Line) => item.kind === choice.kind && item.period === choice.period);
              const period = /^\d{4}-\d{2}$/.test(choice.period)
                ? new Intl.DateTimeFormat(locale, { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(choice.period + "-01T00:00:00Z"))
                : choice.period;
              const label = choice.label + " · " + period;
              return <div className="flex flex-wrap items-center justify-between gap-2" key={choice.key}>
                <span className="min-w-28 flex-1">{label}</span>
                <button type="button" className="min-h-9 rounded-lg bg-brand-50 px-2 text-[13px] font-semibold text-brand-700 hover:bg-brand-100"
                  aria-label={tr("Solder", "Fill balance", "تسديد") + " " + label + " · " + choice.due + " DT"}
                  onClick={event => {
                    const form = event.currentTarget.form;
                    const amount = form?.elements.namedItem(String(index));
                    if (amount instanceof HTMLInputElement) {
                      amount.value = String(choice.due);
                      form?.querySelector("input")?.setCustomValidity("");
                      amount.focus();
                    }
                  }}>{choice.due} DT</button>
                <input type="number" aria-label={label} placeholder="0" name={String(index)} min="0" max={choice.due}
                  step="0.001" defaultValue={selected?.amount} className="ss-field max-w-24 text-end tabular-nums" />
              </div>;
            }) : <label className="block">{tr("Montant", "Amount", "المبلغ")} (DT)
              <input required name="amount" type={card.toolName === "add_expense" ? "text" : "number"} inputMode="decimal" step="0.001" min="0.001" defaultValue={card.arguments?.amount || ""} className="ss-field mt-1" />
            </label>}
          </div>}
          {ledger && <div className="grid gap-3 sm:grid-cols-2">
            <label className="min-w-0">{tr("Catégorie", "Category", "الصنف")}
              <input required name="category" pattern=".*\S.*" maxLength={100} defaultValue={card.arguments?.category || (card.toolName === "add_expense" ? "Général" : "Frais scolarité")} className="ss-field mt-1" />
            </label>
            <label className="min-w-0">{tr("Date", "Date", "التاريخ")}
              <input required name="date" type="date" defaultValue={card.arguments?.date} className="ss-field mt-1" />
            </label>
          </div>}
          {Boolean(choices?.length) && <div className="grid gap-3 sm:grid-cols-2">
            <label className="min-w-0">{tr("Mode de règlement", "Payment method", "طريقة الدفع")}
              <select name="paymentMethod" defaultValue={card.arguments?.paymentMethod} className="ss-field mt-1">
                {METHODS.map((method, i) => <option value={method} key={method}>{tr(method, ["Cash", "Cheque", "Bank transfer", "Card"][i], ["نقدًا", "شيك", "تحويل بنكي", "بطاقة"][i])}</option>)}
              </select>
            </label>
            <label className="min-w-0">{tr("Date", "Date", "التاريخ")}
              <input required type="date" name="paidOn" defaultValue={card.arguments?.paidOn} className="ss-field mt-1" />
            </label>
          </div>}
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={busy} className="ss-button-primary">{tr("Vérifier", "Review changes", "مراجعة")}</button>
            <button type="button" disabled={busy} className="ss-button-secondary" onClick={() => setEditing(false)}>{tr("Retour", "Back", "رجوع")}</button>
          </div>
        </form>
      ) : <>
        <dl className="divide-y divide-ink-100 px-4">
          {fields?.map((field, i) => <div key={i} className="flex justify-between gap-3 py-2.5">
            <dt className="max-w-[45%] shrink-0 text-ink-500">{attendance && field.label === "Bénéficiaire" ? tr("Élève", "Student", "التلميذ") : field.label}</dt><dd className="min-w-0 text-end font-semibold tabular-nums"><bdi>{field.value}</bdi></dd>
          </div>)}
        </dl>
        {card.status === "EXECUTED" && (enrollment || parent || card.toolName === "add_expense") &&
          <p className="border-t border-ink-100 px-4 py-2 text-xs text-ink-600">
            {tr("Référence", "Reference", "المرجع")} <bdi className="break-all">{card.reference || 'ACT-' + card.toolCallId}</bdi>
          </p>}
        {card.status === "EXECUTED" && card.toolName === "record_payment" &&
          <div className="flex justify-end border-t border-ink-100 px-4 py-3">
            <HniaPrint actionId={card.toolCallId} />
          </div>}
        {invalidDate && (pending || recover) && <p className="px-4 pb-3 text-sm text-red-700">{birthdayMessage(invalidDate, locale)}</p>}
        {recover && <div className="border-t border-ink-100 p-3">
          <button type="button" disabled={busy} className="ss-button-primary gap-1.5" onClick={recover}>
            <Pencil size={14} />{tr("Corriger la fiche", "Correct details", "تصحيح الملف")}
          </button>
        </div>}
        {pending && <div className="flex flex-wrap items-center gap-2 border-t border-ink-100 p-3">
          {!needsAmount && !incomplete && !invalidDate && <button type="button" disabled={busy || !card.reviewFingerprint} className="ss-button-primary gap-1.5" onClick={() => decide("confirm", undefined, problem => { setIssue(problem); setEditing(true); })}><Check size={15} />{tr("Confirmer", "Confirm", "تأكيد")}</button>}
          {editable && <button ref={editButton} type="button" disabled={busy} className={needsAmount || incomplete || invalidDate ? "ss-button-primary gap-1.5" : "ss-button-secondary gap-1.5"} onClick={() => setEditing(true)}><Pencil size={14} />{incomplete ? tr("Compléter la fiche", "Complete details", "إكمال الملف") : needsAmount ? tr("Préciser le montant", "Set amount", "تحديد المبلغ") : tr("Modifier", "Edit", "تعديل")}</button>}
          {needsAmount && !editable && <span className="text-xs text-ink-600">{tr("Aucun solde disponible", "No outstanding balance", "لا يوجد رصيد مستحق")}</span>}
          <button type="button" disabled={busy} className="ms-auto min-h-10 px-2 text-ink-600 hover:text-red-600" onClick={() => decide("cancel")}>{tr("Annuler", "Cancel", "إلغاء")}</button>
        </div>}
      </>}
    </div>
  );
}
