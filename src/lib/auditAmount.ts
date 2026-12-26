import type { Locale } from "./translations";

const auditLabels = {
  fr: {
    DELETE_INCOME: "Revenu supprimé", DELETE_EXPENSE: "Dépense supprimée",
    original: "Montant de la ligne supprimée", edited: "Montant après modification",
    recorded: "Montant indiqué", income: "Revenu", expense: "Dépense",
  },
  en: {
    DELETE_INCOME: "Income deleted", DELETE_EXPENSE: "Expense deleted",
    original: "Deleted entry amount", edited: "Amount after edit",
    recorded: "Recorded amount", income: "Income", expense: "Expense",
  },
  ar: {
    DELETE_INCOME: "تم حذف الإيراد", DELETE_EXPENSE: "تم حذف المصروف",
    original: "مبلغ القيد المحذوف", edited: "المبلغ بعد التعديل",
    recorded: "المبلغ المسجّل", income: "إيراد", expense: "مصروف",
  },
};

type Entry = { action: string; type: string | null; description: string };

/** Audit amounts describe the affected record. The amount alone is not a cash flow. */
export function auditAmount(entry: Entry, locale: Locale) {
  const labels = auditLabels[locale];
  const { action, type } = entry;
  if (action === "DELETE_INCOME" || action === "DELETE_EXPENSE") {
    // The original description contains the title and amount. Display the latter separately.
    const title = entry.description.match(/^Deleted (?:income|expense): (.*) \(\$[\d.-]+\)$/i)?.[1];
    return { label: labels.original, action: labels[action], title };
  }
  if (/^(?:EDIT|UPDATE)_(?:INCOME|EXPENSE)$/.test(action)) return { label: labels.edited };
  if (/^(?:GENERAL|ADD|CREATE)_(?:INCOME|EXPENSE)$/.test(action) && (type === "income" || type === "expense")) {
    return { label: labels[type] };
  }
  return { label: labels.recorded };
}
