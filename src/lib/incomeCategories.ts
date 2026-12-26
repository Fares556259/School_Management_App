import type { Locale, TranslationType } from "./translations";

// Historical imports, quick collection and manual entry can use different spellings.
// Canonicalize only known labels for display/filtering. Never rewrite the stored category.
const aliases = new Map<string, string>();
for (const [key, labels] of Object.entries({
  TUITION: ["Tuition fees", "Frais scolaires", "Frais de scolarité", "Frais scolarité", "رسوم دراسية"],
  DONATION: ["Don", "Dons", "Donations", "تبرعات"],
  EVENT: ["Événement", "Événements", "Evenements", "Events", "فعاليات"],
  GRANT: ["Subvention", "Subventions", "Grants", "منح"],
  OTHER: ["Autre", "أخرى"],
  PARTIAL: ["Partiel", "جزئي"],
  RECOVERY: ["Recouvrement", "استرداد"],
})) {
  for (const label of labels) aliases.set(label.toUpperCase(), key);
}

export function incomeCategoryKey(value: string) {
  const normalized = value.trim().replace(/\s+/g, " ").toUpperCase();
  return aliases.get(normalized) ?? normalized;
}

export function incomeCategoryLabel(value: string, t: TranslationType, locale: Locale) {
  const key = incomeCategoryKey(value);
  if (key === "TUITION") return t.incomesPage.tuition;
  if (key === "RECOVERY") return { fr: "Recouvrement", ar: "استرداد", en: "Recovery" }[locale];
  if (key === "PARTIAL") return { fr: "Partiel", ar: "جزئي", en: "Partial" }[locale];
  return t.categories[key as keyof typeof t.categories] ?? value.trim();
}

export function incomeCategories(values: string[], selected = "") {
  const options = new Map<string, string>();
  if (selected) options.set(incomeCategoryKey(selected), selected);
  for (const value of values) {
    const key = incomeCategoryKey(value);
    if (key && !options.has(key)) options.set(key, value);
  }
  return options;
}

export function incomeTabs(values: string[], selected: string) {
  const options = incomeCategories(values);
  const key = incomeCategoryKey(selected);
  return { options, active: options.has(key) ? key : "" };
}
