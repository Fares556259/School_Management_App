/** Manual ledger entries are positive amounts, with the same millime precision as the cash register. */
export function parseExpenseAmount(raw: unknown): number | null {
  if (typeof raw !== "number" && typeof raw !== "string") return null;
  const input = String(raw).trim();
  const match = /^(\d+)(?:[.,](\d{1,3}))?$/.exec(input);
  if (!match) return null;
  const millimes = Number(match[1] + (match[2] ?? "").padEnd(3, "0"));
  // Prisma stores Float. At 2^43 DT adjacent millimes are no longer distinguishable.
  if (!Number.isSafeInteger(millimes) || millimes < 1 || millimes >= 2 ** 43 * 1000) return null;
  return millimes / 1000;
}

export const amountHint = {
  fr: "Saisissez un montant positif en DT avec trois décimales maximum, par exemple 1,234.",
  ar: "أدخل مبلغًا موجبًا بالدينار بثلاث منازل عشرية على الأكثر، مثل 1,234.",
  en: "Enter a positive amount in DT with up to three decimal places, for example 1.234.",
};
