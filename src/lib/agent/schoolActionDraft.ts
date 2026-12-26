import { parseExpenseAmount } from '../expenseAmount';
import { schoolDate, schoolDayRange } from './dataAccuracy';
import { birthdayIssue } from './enrollmentValidation';
import { looksLikePersonReply, startEnrollment } from './enrollmentDraft';

export type DraftName = 'create_parent' | 'update_parent' | 'create_student' | 'add_expense';
export type SchoolDraft = { name: DraftName; args: Record<string, any> };
export const managedActions = new Set<string>(['create_parent', 'update_parent', 'create_student', 'add_expense']);

const person = /^[\p{L}\p{M}][\p{L}\p{M}’'-]*(?: +[\p{L}\p{M}][\p{L}\p{M}’'-]*){0,5}$/u;
const profileStart = /^(?:ajout(?:e|er)|cr[ée](?:e|er)|inscri(?:s|re)|enregistre(?:r)?|pr[ée]pare(?:r)?(?:-moi)?|zid(?:li)?|n[9q]ayed|n[7h]ad[dh]?er|زيد|سجل)\s+(?:(?:une?|la|le)\s+|l['’])?(?:(?:inscription|cr[ée]ation|fiche|brouillon)\s+(?:pour\s+|de\s+|d['’]|du\s+)?)?(?:une?\s+|l['’])?(?:nouve(?:au|lle|l)\s+)?(parent|weli|ولي|[ée]l[èe]ve|talmi[dt]|تلميذ|تلميذة)(?=$|[\s:;,.])/iu;

// Preview instructions may precede the fields. Normalize these only for
// opening or continuing a profile draft.
function profileRequest(message: string) {
  return message
    .replace(/(?:^|[\s,;:.])(?:en\s+)?(?:aper[çc]u (?:uniquement|seulement)|(?:uniquement|seulement) (?:un |en )?aper[çc]u)(?=\s*[,;:.!]|$)/giu, ' ')
    .replace(/(?:^|[\s,;:.])(?:sans (?:rien |l['’])?(?:enregistrement|enregistrer|sauvegarder|cr[ée]er|contacter|contact)(?: (?:ni|et sans) (?:rien )?(?:enregistrer|sauvegarder|contacter|contact))?(?: personne| qui que ce soit)?|ne (?:sauvegarde|contacte|cr[ée]e|enregistre) (?:rien|personne))(?=\s*[,;:.!]|$)/giu, ' ')
    .replace(/[.;,]\s*pr[ée]pare(?:-moi)? (?:seulement |uniquement )?(?:un |l['’])aper[çc]u[.! ]*$/iu, '')
    .replace(/^[\s,;:.]+/u, '').replace(/\s+([,;:.])/gu, '$1')
    .replace(/^(pr[ée]pare(?:r)?(?:-moi)?)[,;]+\s*/iu, '$1 ')
    .replace(/^(?:montre(?:-moi)?|affiche|pr[ée]pare(?:r)?(?:-moi)?)\s+(?:(?:seulement|uniquement) )?(?:un |l['’])aper[çc]u\s+(?:de |du |d['’]|pour )/iu, 'prépare ')
    .trim();
}

// Only a parent draft can accept this as a review request. Linking children
// is a separate operation. Do not treat the word “élève” as a query here.
export function declinesParentLink(message: string) {
  const [answer, ...rest] = profileRequest(message).split(/[.;,]+/u).map(part => part.trim()).filter(Boolean);
  return !!answer && /^(?:(?:aucun(?:e)? |sans |pas d['’])(?:[ée]l[èe]ve|enfant)(?: (?:associ[ée]e?|li[ée]e?|rattach[ée]e?))?|ma 3and(?:ou|ha)ch (?:sghar|wled))$/iu.test(answer)
    && rest.every(part => /^(?:(?:c['’]est )?(?:seulement |juste )?(?:un )?parent(?: fictif)?|pr[ée]pare(?: le brouillon)?|montre l['’]aper[çc]u)$/iu.test(part));
}

const expenseStart = /^(?:(?:ajout(?:e|er)|cr[ée](?:e|er)|enregistre(?:r)?|pr[ée]pare|zid(?:li)?|n[9q]ayed|سجل|زيد)\s+(?:une\s+)?)?(?:d[ée]pense|masrouf|مصروف)(?=$|[\s:,])/iu;
const role = /^(?:parent|weli|ولي)$/iu;
const clean = (value: string) => value.trim().replace(/^(?:de\s+)?test(?:\s+synth[ée]tique)?(?=$|[\s:,])/iu, '')
  .replace(/^[\s:;,]+|[\s;,.!]+$/gu, '').trim();
const instructions = /(?:[.!?;,]\s*|\s+)(?:(?:ne\s+(?:contacte|cr[ée]e|modifie|fais|enregistre)|quelles? (?:informations?|infos?|donn[ée]es?)|montre(?:-moi)?|affiche|demande-moi|sans\s+(?:cr[ée]er|modifier|enregistrer)|avant\s+(?:de|toute))\b)/iu;
const correction = /^(?:correction|rectification|corrige|finalement|salla[7h]|صلح)\s*[:,-]?\s*/iu;

function parseDate(value: string) {
  const date = value.replace(/^(\d{2})\/(\d{2})\/(\d{4})$/, '$3-$2-$1');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  try { schoolDayRange(date); return date; } catch { return null; }
}

export function validParentPhone(input: string) {
  const phone = input.replace(/[\s.-]/gu, '');
  return /^(?:\+?216)?\d{8}$/.test(phone) ? phone.slice(-8) : null;
}

function parentAddress(text: string) {
  const first = /^(?:pour\s+)?(?:le\s+)?parent\s+(.+?),?\s+(?:remplace|change|modifie)\s+(?:l['’])?adresse\s+(?:par|avec|:)\s*(.+)$/iu.exec(text);
  const second = /^(?:modifie|change|remplace)\s+(?:l['’])?adresse\s+(?:du\s+)?parent\s+(.+?)\s*(?::|\bpar\b)\s*(.+)$/iu.exec(text);
  const derja = /^(?:badd?el(?:li)?|بدل)\s+(?:adresse|عنوان)\s+(?:mta3\s+|متاع\s+)?(?:parent|weli|الولي)\s+(.+?)\s*[:،]\s*(.+)$/iu.exec(text);
  const match = first || second || derja;
  if (!match) return null;
  return { name: 'update_parent' as const, args: { guardianQuery: clean(match[1]), address: match[2].trim() } };
}

// Only standalone values in a student field list are sex markers. "née" alone,
// a surname like "Garçon", or the text of a parent address is not a marker.
function studentFields(text: string) {
  return text
    .replace(/(?:^|\s+)(?:en|fi)\s+(\d{1,2}\s*[a-z])(?=$|[\s,;])/giu, ' classe $1')
    .replace(/([,;،]\s*)(\d{1,2}\s*[a-z])(?=$|[,;،])/giu, '$1classe $2')
    .replace(/([,;،]\s*)(\d{2}\/\d{2}\/\d{4})(?=$|[,;،])/gu, '$1date de naissance $2')
    .replace(/(^|[,;،\n]\s*|\d{2}\/\d{2}\/\d{4}\s+)(gar[çc]on|fille|masculin|f[ée]minin|male|female|weld|bent|ولد|بنت|ذكر|أنثى)(?=\s*(?:[,;،\n]|$))/giu,
      (_, separator, sex) => separator + 'sexe ' + sex);
}

const profileLabel = /(?:^|[,;،\n]\s*|\s+(?:et\s+)?)(pr[ée]nom|nom(?: de famille)?|esm(?:ou|ha)?|laqab|الاسم|اللقب|t[ée]l(?:[ée]phone)?|هاتف|adresse|عنوان|sexe|جنس|date de naissance|n[ée]e?(?: le)?|classe?|قسم|parent|weli|ولي|identifiant(?: unique)?|frais mensuels?)\s*(?:[:=]\s*|\s+)(?=\S)/giu;
function profile(name: DraftName, args: SchoolDraft['args'], details: string, opening: boolean): SchoolDraft | null {
  if (name === 'create_student') {
    details = studentFields(details);
    if (/^(?:\d{2}\/\d{2}\/\d{4}|\d{4}-\d{2}-\d{2})(?:$|[,;،\s])/u.test(details)) details = 'date de naissance ' + details;
  }
  if (name === 'create_parent') {
    // An unlabelled phone may be a standalone answer or follow a name.
    // Do not extract digits embedded in another field such as an address.
    const phone = /^(?:([\p{L}\p{M} ’'-]{1,100}?)[,\s]+)?(\+?\d[\d .-]+)$/u.exec(details);
    if (phone && (!phone[1] || (validParentPhone(phone[2]) && looksLikePersonReply(phone[1]) && !details.match(profileLabel)))) {
      details = (phone[1] ? phone[1] + ', ' : '') + 'téléphone ' + phone[2];
    }
  }
  const matches = Array.from(details.matchAll(profileLabel));
  const sexLabels = matches.filter(match => /^(?:sexe|جنس)$/iu.test(match[1]));
  const prefix = details.slice(0, matches[0]?.index ?? details.length).trim().replace(/[,;]+$/u, '').trim();
  const identity = looksLikePersonReply(prefix) &&
    !/^(?:aucun|pas|de|un|une|test|synth[ée]tique|avec|pour|sans|et|qui|nomm[ée]|pr[ée]pare|ne|aper[çc]u|ficti(?:f|ve))\b/iu.test(prefix);
  if (!opening) {
    if (!prefix && !matches.length) return null;
    if (prefix && (!identity || args.name || !prefix.includes(' '))) return null;
    // Keep plain names and stand-alone fee edits on the enrollment path.
    // Its fee validator preserves the last valid proposal on invalid input.
    if (name === 'create_student' && (!matches.length ||
        (!prefix && matches.length === 1 && /^frais/iu.test(matches[0][1])))) return null;
    if (name === 'create_parent' && matches.some(m => !/^(?:pr|nom|esm|laqab|الاسم|اللقب|t|هاتف|adresse|عنوان)/iu.test(m[1]))) return null;
  }
  if (identity) {
    const [first, ...family] = prefix.split(/\s+/);
    args.name = first;
    if (family.length) args.surname = family.join(' ');
  }
  for (const [index, match] of matches.entries()) {
    const label = match[1].toLowerCase();
    const value = details.slice(match.index! + match[0].length, matches[index + 1]?.index ?? details.length).trim();
    if (/^(?:pr|esm|الاسم)/u.test(label)) args.name = person.test(value) ? value : '';
    else if (/^(?:nom|laqab|اللقب)/u.test(label)) args.surname = person.test(value) ? value : '';
    else if (/^(?:t|هاتف)/u.test(label)) args.phone = value;
    else if (/^(?:adresse|عنوان)/u.test(label)) args.address = value;
    else if (name !== 'create_student') continue;
    else if (/^(?:classe?|قسم)/u.test(label)) args.className = value;
    else if (/^(?:parent|weli|ولي)/u.test(label)) {
      delete args.parentNameOrPhone;
      delete args.parentName;
      args.guardianQuery = value;
    } else if (/^(?:sexe|جنس)/u.test(label)) {
      args.sex = sexLabels.length > 1 ? undefined : /^(?:gar[çc]on|masculin|male|weld|ولد|ذكر)$/iu.test(value) ? 'MALE' :
        /^(?:fille|f[ée]minin|female|bent|بنت|أنثى)$/iu.test(value) ? 'FEMALE' : undefined;
    } else if (/^(?:date|n[ée])/u.test(label)) args.birthday = parseDate(value) || value;
    else if (/^identifiant/u.test(label)) args.nationalId = value;
    else if (/^frais/u.test(label)) {
      const amount = value.replace(/\s*(?:dt|tnd)$/iu, '');
      args.customTuition = /^\d+(?:[.,]\d{1,3})?$/.test(amount) ? Number(amount.replace(',', '.')) : null;
    }
  }
  return { name, args };
}

const money = /(?:^|\s|[:,،])((?:[-+−]\s*)?(?:\d{1,3}(?:[ \u00a0\u202f]\d{3})+|\d+)(?:[.,]\d+)?)\s*(DT|TND|dinars?|دينار|EUR|USD|€|\$)(?!\p{L})/giu;
const badAmount = 'Indiquez un montant positif en DT, avec trois décimales maximum.';
function expense(args: SchoolDraft['args'], details: string, opening: boolean): SchoolDraft | null {
  const explicitTitle = details.match(/(?:^|[,\s])(?:intitul[ée]e?|titre|description)\s*[:=]?\s*(.+?)(?=,\s*(?:pour|cat[ée]gorie|montant|le |date|\d)|$)/iu)?.[1];
  const category = details.match(/(?:^|[,\s])(?:cat[ée]gorie|cat[ée]gory|صنف)\s*[:=]?\s*([^,;،]+)/iu)?.[1]?.trim();
  const date = details.match(/(?:^|\s|,|،)(\d{1,4}[\/-]\d{1,2}[\/-]\d{1,4})(?=$|\s|,)/u)?.[1];
  const amounts = Array.from(details.matchAll(money)).filter(item => !/\bpas\s*$/iu.test(details.slice(0, item.index)));
  const bare = details.match(/^(?:(?:le )?montant\s*(?:est|:)?\s*)?([-+]?\d+(?:[.,]\d+)?)$/iu)?.[1];
  const amount = amounts[0]?.[1] ?? bare;
  const simpleCategory = !opening && !args.category && /^(?:autre|transport|factures?|fournitures|maintenance|loyer|restauration|g[ée]n[ée]ral|أخرى)(?=,|$)/iu.exec(details)?.[0];
  if (!opening && !explicitTitle && !category && !date && !amount && !simpleCategory) return null;
  if (amount) {
    const parsed = parseExpenseAmount(amount.replace(/\s+/gu, ''));
    if (parsed === null || amounts.length > 1 || (amounts[0] && !/^(?:DT|TND|dinars?|دينار)$/iu.test(amounts[0][2]))) {
      delete args.amount;
      args.amountIssue = badAmount;
    } else {
      delete args.amountIssue;
      args.amount = parsed;
    }
  }
  if (date) args.date = parseDate(date) || date;
  if (category || simpleCategory) args.category = category || simpleCategory;
  if (explicitTitle) args.title = explicitTitle.trim();
  else if (opening) {
    const title = details.replace(money, ' ').replace(/\b\d{1,4}[-/]\d{1,2}[-/]\d{1,4}\b/u, '')
      .replace(/(?:^|[,\s])(?:cat[ée]gorie|category|صنف)\s*[:=]?\s*[^,;،]+/iu, ' ')
      .replace(/\b(?:hier|lbere7|elbere7|yesterday|aujourd['’]hui|lyoum)\b|البارح|اليوم/giu, '')
      .replace(/^(?:de|pour|b)\s+/iu, '').trim().replace(/^pour\s+/iu, '')
      .replace(/(?:[,، ]+(?:pour|de|le|b|à|ب))?[\s,،]*$/iu, '').trim();
    if (title && !/^(?:de|test|synth[ée]tique|montant|de test synth[ée]tique)$/iu.test(title)) args.title = title;
  }
  // Retain the quick "dépense de 10 DT pour PC" convention. A multi-turn
  // collection asks for the category explicitly.
  if (opening && amount && args.title && !args.category && !explicitTitle) args.category = 'Général';
  if (!date && /\b(hier|lbere7|elbere7|yesterday)\b|البارح/iu.test(details)) args.date = schoolDate(new Date(Date.now() - 86400000));
  else if (!date && /\b(?:demain|tomorrow|janvier|f[ée]vrier|mars|avril|mai|juin|juillet|ao[uû]t|septembre|octobre|novembre|d[ée]cembre)\b|\d+[.-]\d+[.-]\d+/iu.test(details))
    args.date = 'à préciser';
  if (!args.date) args.date = schoolDate();
  return { name: 'add_expense', args };
}

/** This parser only collects explicit facts. Unresolved names remain queries,
 * never IDs. Nothing emitted by the model is passed to this function. */
export function parseSchoolDraft(message: string, current?: SchoolDraft): SchoolDraft | null {
  const request = message.trim().replace(/^(?:bonjour|aslema|salut)[,\s]+/iu, '')
    .replace(/^(?:je (?:veux|souhaite|voudrais)|j['’]aimerais|nheb)\s+(?=ajouter|inscrire|cr[ée]er|enregistrer|pr[ée]parer|zid|n[9q]ayed|n[7h]ad)/iu, '');
  const preview = profileRequest(request);
  const profileTurn = profileStart.test(preview) || current?.name === 'create_student' || current?.name === 'create_parent';
  const text = (profileTurn ? preview : request).split(instructions, 1)[0].replace(/[.!;,]+$/u, '').trim();
  const update = parentAddress(text);
  if (update) return update;
  const start = text.match(profileStart);
  if (start) {
    const name = role.test(start[1]) ? 'create_parent' : 'create_student';
    const details = clean(text.slice(start[0].length).trim()
      .replace(/^(?:ficti(?:f|ve)|synth[ée]tique|jdid[ae]?)(?=$|[\s:,;])/iu, ''));
    if (name === 'create_student' && !details.match(profileLabel) && !/de test|synth[ée]tique|ficti(?:f|ve)|\ben\s+\d|[,;]/iu.test(text)) {
      const simple = /^(?:avec|sans|pour|nomm[ée]|qui|de |dont|ayant|et )/iu.test(details) ? {} : startEnrollment(text);
      if (simple) return { name, args: simple };
    }
    return profile(name, {}, details, true);
  }
  const purchase = text.match(expenseStart);
  if (purchase && (/\s/u.test(purchase[0]) || /intitul[ée]|cat[ée]gorie/iu.test(text))) {
    return expense({}, clean(text.slice(purchase[0].length)), true);
  }
  if (!current || !text || /[?؟]$/u.test(text)) return null;
  const details = text.replace(correction, '');
  if (current.name === 'add_expense') {
    if (!correction.test(text) && !/^(?:[-+\d]|le montant|montant|cat[ée]gorie|date|intitul[ée]|autre|transport|factures?|fournitures|maintenance|loyer|restauration|g[ée]n[ée]ral|صنف|أخرى)/iu.test(details)) return null;
    return expense({ ...current.args }, details, false);
  }
  if (current.name === 'update_parent') {
    const address = details.match(/^(?:adresse|nouvelle adresse|عنوان)\s*[:=]?\s*(.+)$/iu)?.[1];
    const query = details.match(/^parent\s+(.+)$/iu)?.[1];
    return address || query ? { name: current.name, args: { ...current.args, ...(address && { address }), ...(query && { guardianQuery: query }) } } : null;
  }
  return profile(current.name, { ...current.args }, details, false);
}

export function missingField({ name, args }: SchoolDraft) {
  if (name === 'create_parent') {
    const missing = [!args.name && 'prénom', !args.surname && 'nom de famille', !args.phone && 'téléphone'].filter(Boolean);
    if (missing.length) return 'Indiquez les champs manquants du parent (' + missing.join(', ') + ').';
    if (!validParentPhone(args.phone)) return 'Indiquez un numéro de téléphone tunisien à huit chiffres.';
  }
  if (name === 'create_student' && birthdayIssue(args.birthday)) return 'Indiquez une date de naissance valide, au format JJ/MM/AAAA.';
  if (name === 'create_student' && args.customTuition === null) return 'Indiquez un tarif mensuel valide en DT.';
  if (name === 'add_expense') {
    if (!args.amount) return args.amountIssue || 'Quel est le montant de la dépense en DT ?';
    if (!args.title || args.title.length > 250) return 'Précisez l’intitulé de la dépense.';
    if (!args.category?.trim() || args.category.length > 100) return 'Quelle est la catégorie de cette dépense ?';
    if (!parseDate(args.date)) return 'Indiquez la date de la dépense au format JJ/MM/AAAA.';
  }
  return null;
}
