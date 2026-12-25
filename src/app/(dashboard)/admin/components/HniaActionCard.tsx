"use client";

import { useState } from "react";
import { Check, CircleCheck, ClipboardList, Pencil } from "lucide-react";
import type { ActionCardData } from "@/lib/agent/actionCards";
import { useLanguage } from "@/lib/translations/LanguageContext";

type Line = { kind: string; period: string; amount: number };
export type HniaEdits = { amount: number } | { items: Line[] };

export default function HniaActionCard({ card, busy, decide }: {
  card: ActionCardData;
  busy: boolean;
  decide: (action: "confirm" | "cancel", edits?: HniaEdits) => void;
}) {
  const { locale } = useLanguage();
  const tr = (fr: string, en: string, ar: string) => locale === "fr" ? fr : locale === "ar" ? ar : en;
  const [editing, setEditing] = useState(false);
  const choices = card.paymentReview?.type === "student" ? card.paymentReview.choices : undefined;
  const editable = Boolean(choices?.length) || ["add_income", "add_expense", "record_parent_payment"].includes(card.toolName);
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
    <div className="mt-3 overflow-hidden rounded-panel border border-ink-200 bg-white text-sm shadow-panel">
      <div className="flex items-center gap-2 border-b border-ink-100 bg-ink-50 px-4 py-3">
        {card.status === "EXECUTED" ? <CircleCheck size={18} className="text-emerald-600" /> : <ClipboardList size={18} className="text-brand-600" />}
        <strong className="min-w-0 flex-1 font-semibold">{card.actionTitle}</strong>
        <span className="text-xs text-ink-600">{labels[card.status]}</span>
      </div>
      {pending && editing ? (
        <form className="space-y-3 p-4" onSubmit={event => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          if (choices?.length) {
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
            decide("confirm", { items });
          } else {
            decide("confirm", { amount: Number(form.get("amount")) });
          }
          setEditing(false);
        }} onInput={event => event.currentTarget.querySelector("input")?.setCustomValidity("")}>
          <div className="max-h-64 space-y-3 overflow-auto">
            {choices?.length ? choices.map((choice, index) => {
              const selected = card.arguments?.items?.find((item: Line) => item.kind === choice.kind && item.period === choice.period);
              return <label className="flex items-center justify-between gap-2" key={choice.key}>
                <span>{choice.label} · {choice.period}<small className="block text-ink-500">{choice.due} DT</small></span>
                <input type="number" name={String(index)} min="0.001" max={choice.due} step="0.001" defaultValue={selected?.amount} className="ss-field max-w-28" />
              </label>;
            }) : <label className="block">{tr("Montant", "Amount", "المبلغ")} (DT)
              <input required name="amount" type="number" step="0.001" min="0.001" defaultValue={card.arguments?.amount} className="ss-field mt-1" />
            </label>}
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={busy} className="ss-button-primary">{tr("Vérifier", "Review changes", "مراجعة")}</button>
            <button type="button" disabled={busy} className="ss-button-secondary" onClick={() => setEditing(false)}>{tr("Retour", "Back", "رجوع")}</button>
          </div>
        </form>
      ) : <>
        <dl className="divide-y divide-ink-100 px-4">
          {card.fields?.map((field, i) => <div key={i} className="flex justify-between gap-3 py-2.5">
            <dt className="text-ink-500">{field.label}</dt><dd className="text-end font-medium">{field.value}</dd>
          </div>)}
        </dl>
        {pending && <div className="flex flex-wrap items-center gap-2 border-t border-ink-100 p-3">
          <button type="button" disabled={busy || !card.reviewFingerprint} className="ss-button-primary gap-1.5" onClick={() => decide("confirm")}><Check size={15} />{tr("Confirmer", "Confirm", "تأكيد")}</button>
          {editable && <button type="button" disabled={busy} className="ss-button-secondary gap-1.5" onClick={() => setEditing(true)}><Pencil size={14} />{tr("Modifier", "Edit", "تعديل")}</button>}
          <button type="button" disabled={busy} className="ms-auto min-h-10 px-2 text-ink-600 hover:text-red-600" onClick={() => decide("cancel")}>{tr("Annuler", "Cancel", "إلغاء")}</button>
        </div>}
      </>}
    </div>
  );
}
