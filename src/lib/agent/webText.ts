import { looksLikeRoster, rosterClassName } from "./rosterQuery";

export function unverifiedRoster(prompt: string, answer: string) {
  if (!looksLikeRoster(answer)) return;
  return rosterClassName(prompt);
}

// History saved before structured web reports may contain Telegram text and DB field names.
// Keep the stored conversation intact. Only improve its presentation in the chat.
export function webText(text: string) {
  return text
    .replace(/(?:\s*[·—]\s*)?(?:createdAt|updatedAt)\s*:\s*\d{4}-\d{2}-\d{2}T[\d:.]+Z/g, "")
    .replace(/\s*[·—]\s*address:\s*[^·\n]+(?=·|\n|$)/gi, " ")
    .replace(/\bclass(?:Name)?\s*:/g, "Classe ·")
    .replace(/\bparent\s*:/g, "Parent ·")
    .replace(/\b(unexcused Absences Count|absences Count|payments Count|expenses Count|incomes Detail|expenses Detail|recent Payments|unexcused Absents)\s*:/g,
      (_, key: string) => (({
        "payments Count": "Paiements", "expenses Count": "Dépenses", "absences Count": "Absences",
        "unexcused Absences Count": "Absences injustifiées", "incomes Detail": "Recettes", "expenses Detail": "Détail des dépenses",
        "recent Payments": "Derniers paiements", "unexcused Absents": "Absents sans justificatif",
      } as Record<string, string>)[key] + " ·"))
    .replace(/(?:^|\s)•\s+/gu, "\n\n")
    .replace(/(?:🔴|🟡|🟢|🏛️?|📅|👤|📞|💰|💡)\s*/gu, "")
    .replace(/\*\*[ \t]*([^*\n]+?)[ \t]*\*\*/g, "**$1**")
    .trim();
}
