// Shared by the server's exact read and the history view. Only match a whole
// class-list request so qualifiers like "impayés" are never silently discarded.
export function rosterClassName(message: string) {
  const text = message.trim().replace(/[\s?!.؟]+$/u, "").replace(/^(?:bonjour|salut|aslema|ahla|hi|hello)[, !]+/iu, "").trim();
  const quoted = text.match(/^(?:[ée]l[èe]ves de la classe|Students in class|تلاميذ القسم) «([^«»\r\n]{1,100})»$/iu);
  if (quoted) return quoted[1];
  const words = text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()
    .replace(/\s+/g, " ").replace(/(?:,? (?:svp|stp|s['’]il (?:te|vous) plait|please))$/, "")
    .replace(/^(?:montre(?:z)?(?:[ -]moi)?|affiche(?:z)?|donne(?:z)?(?:[ -]moi)?|je veux(?: voir)?|show(?: me)?|liste-moi) /, "");
  const code = words.match(/^(.*?)(\d{1,2} ?[a-z])$/);
  if (!code) return;
  const prefix = code[1].trim();
  if (/^(?:classe|class|قسم|(?:chkoun|chkoune|chkon) ya[9q]raw?(?: fi)?|(?:les |(?:la )?liste (?:des |de )?|qui sont les )?(?:eleves|etudiants)(?: (?:de|en|dans|du))?(?: la)?(?: classe)?|(?:list |the )?students(?: (?:in|of|from))?(?: class)?|(?:تلاميذ|طلاب)(?: (?:القسم|قسم))?)$/u.test(prefix)) {
    return code[2].replace(" ", "").toUpperCase();
  }
}

// A list of school records in a free-text response requires a school read
// even if the original question was short, misspelled or a follow-up.
export function looksLikeRoster(text: string) {
  const records = /(?:[ée]l[èée]ves|[ée]tudiants|students|pupils|classe|تلاميذ|طلاب|\b\d{1,2}[A-Z]\b)/iu.test(text);
  if (!records) return false;
  return /^[ \t]*(?:[-*•] +|\d+[.)] +|\| *)\S/mu.test(text)
    || /(?:voici (?:la liste|les [ée]l[èée]ves)|[ée]l[èée]ves inscrits|students in class|قائمة التلاميذ).{0,100}[:：]/iu.test(text);
}
