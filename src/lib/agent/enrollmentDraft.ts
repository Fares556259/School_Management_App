import { outputText } from './outputLanguage';
import { enrollmentPeriods, parseTuition, tuitionMonthLabel, validEnrollmentSchedule, type TuitionOverride } from '../studentTuitionSchedule';
import { normalizeSpokenText } from './semanticIntent';

export type EnrollmentDraft = {
  name?: string; surname?: string; className?: string; sex?: 'MALE' | 'FEMALE';
  customTuition?: number; tuitionOverrides?: TuitionOverride[];
};

const personName = /^[\p{L}\p{M}][\p{L}\p{M}’'-]*(?: +[\p{L}\p{M}][\p{L}\p{M}’'-]*){0,4}$/u;
// Incomplete forms cannot turn an ordinary school request into a name.
export function looksLikePersonReply(text: string) {
  return text.length <= 100 && personName.test(text) &&
    !/^(?:donne|dis|montre|affiche|liste|cherche|recherche|qui|que|combien|quel(?:le)?s?|comment|quand|je|pour|les?|la|classes?|parents?|profs?|enseignants?|[ée]l[èe]ves?|planning|effectifs?|caisse|enseignes?|abs[ae]nces?|impay[ée]s|paiements?|salaires?|inscris|ajoute|annule|continue|oui|non|ok|bonjour|salut|merci|yes|no|ey|chnoua|chouf|chkoun|nheb)(?:$|[\s'-])|^(?:شنوة|شكون|اعطيني|وريني|قائمة|نحب)/iu.test(text);
}
const classAnswer = /^(?:(?:classe?|القسم)\s+)?(\d+\s*[a-z])$/iu;

// Strip a pasted list marker only when separated from the answer. Keep
// hyphenated names, negative amounts and the original chat transcript intact.
export function enrollmentReplyText(message: string) {
  return message.trim().replace(/^(?:[-–—•*▪]|\d{1,2}[.)])\s+/u, '').replace(/[^\S\r\n]+/gu, ' ');
}

export function startEnrollment(message: string): EnrollmentDraft | null {
  if (/[?؟]\s*$/u.test(message)) return null;
  const text = enrollmentReplyText(message).replace(/[.!]$/, '').replace(/^(?:aslema|ahla|salut|bonjour)[,\s]+/iu, '');
  const french = text.match(/^(?:inscris|inscrire|ajoute|ajouter)\s+(?:un|une)\s+(?:nouvelle?\s+|nouvel\s+)?[ée]l[èe]ve(?:\s+(.*))?$/iu);
  const derja = text.match(/^(?:(?:b(?:e)?ch|nheb)\s+n[9q]ay(?:y)?ed\s+(?:un\s+|une\s+)?(?:[ée]l[eè]ve|t[ae]?lmid(?:ha)?)\s+jdid(?:a)?|(?:famma\s+)?(?:[ée]l[eè]ve|t[ae]?lmid(?:ha)?)\s+jdid(?:a)?\s+nheb\s+n[9q]aydou)(?:\s+esm(?:ou|ha)\s+(.+))?$/iu);
  const short = text.match(/^(?:b(?:e)?ch|nheb)\s+n[9q]ay(?:y)?ed(?:\s+(.*))?$/iu);
  // Tunisian administrators also start with “there's a new student”, without a name.
  const informal = text.match(/^(?:fa?mma\s+)?(?:[ée]l[èe]ve|t[ae]?lmid(?:ha)?)\s+jdid(?:a)?\s+(?:b(?:e)?ch|nheb)\s+n[9q]ay(?:y)?[ei]?d(?:ou|o|ha)?(?:\s+esm(?:ou|ha)\s+(.+))?$/iu);
  const match = french ?? derja ?? informal ?? short;
  if (!match) return null;
  const details = match[1] ?? '';
  if (!french && !derja && /^(?:paiement|payement|d[ée]pense|recette|absence|retard|note|versement|inscription|kh[aâ]l[aâ]s)\b/iu.test(details)) return null;
  if (!details) return {};
  const requestedClass = details.match(/\s+(?:(?:(?:en\s+)?classe|(?:ta|ya)[9q]ra(?:\s+fi)?)\s+)?(\d+\s*[a-z])$/iu);
  const identity = (requestedClass ? details.slice(0, requestedClass.index) : details).trim();
  if (!personName.test(identity) || identity.length > 100) return {};
  const [name, ...surname] = identity.split(/ +/);
  return { name, ...(surname.length && { surname: surname.join(' ') }),
    ...(requestedClass && { className: requestedClass[1].replace(/\s/g, '').toUpperCase() }) };
}

export function enrollmentQuestion(draft: EnrollmentDraft, language?: string) {
  if (!draft.name) return outputText(language, 'Quels sont le prénom et le nom de famille de l’élève ?', 'What are the student’s first and last names?', 'ما اسم التلميذ ولقبه؟');
  if (!draft.className && !draft.sex) return outputText(language, 'Dans quelle classe souhaitez-vous inscrire cet élève ?', 'Which class should the student join?', 'في أي قسم تريد تسجيل التلميذ؟');
  if (!draft.surname) return outputText(language, 'Quel est son nom de famille ?', 'What is the student’s last name?', 'ما لقب التلميذ؟');
  if (!draft.sex) return outputText(language, 'Quel sexe faut-il renseigner dans sa fiche ? Répondez « garçon » ou « fille ».',
    'Which sex should I enter on the form? Choose boy or girl.', 'ما الجنس المطلوب في الملف؟ اختر ولدًا أو بنتًا.');
  return null;
}

export function updateEnrollment(draft: EnrollmentDraft, message: string): EnrollmentDraft | null {
  const text = enrollmentReplyText(message).replace(/[.!]$/, '');
  const surname = text.match(/^(?:nom(?: de famille)?\s*[:=]\s*)(.+)$/iu)?.[1];
  const group = text.match(classAnswer);
  if (group) return { ...draft, className: group[1].replace(/\s/g, '').toUpperCase() };
  // An explicit answer about sex is never a first name or a surname.
  if (/^(?:gar[çc]on|masculin|male|boy|ولد|ذكر)$/iu.test(text)) return { ...draft, sex: 'MALE' };
  if (/^(?:fille|f[ée]minin|female|girl|بنت|أنثى)$/iu.test(text)) return { ...draft, sex: 'FEMALE' };
  if (!draft.name && looksLikePersonReply(text)) {
    const [name, ...family] = text.split(/ +/);
    return { ...draft, name, ...(family.length ? { surname: family.join(' ') } : {}) };
  }
  if (!draft.name || (!draft.className && !draft.sex && !surname)) return null;
  if (!draft.surname) {
    const value = surname ?? text;
    if (!personName.test(value) || value.length > 80 || /^(?:oui|non|continue|merci|bonjour|ok|annule|ey|yes)$/iu.test(text)) return null;
    // A bare surname is accepted. A multi-word response needs an explicit field label.
    return surname || (!text.includes(' ') && looksLikePersonReply(text)) ? { ...draft, surname: value } : null;
  }
  return null;
}

// The enrollment editor and the conversation must offer the same billing
// periods and precision. Only parse explicit rates on an active enrollment.
export function enrollmentFeeUpdate(draft: EnrollmentDraft, message: string) {
  const text = normalizeSpokenText(enrollmentReplyText(message)).replace(/[.!]$/, '');
  const monthly = text.match(/^(?:frais (?:de scolarite )?mensuels?|tarif mensuel|mensualite|monthly tuition)\b\s*[:=]?\s*(.*)$/u);
  const amountOf = (value: string) => /^(?:gratuit[e]?|offert[e]?|free|مجانا|مجاني)$/u.test(value)
    ? 0 : parseTuition(value.replace(/\s*(?:dt|tnd|dinars?|دينار)$/u, ''));
  if (monthly) {
    const customTuition = amountOf(monthly[1]);
    return customTuition === null ? { invalid: true as const } : { changes: { customTuition } };
  }

  const oneMonth = text.match(/^(\p{L}+)(?: (\d{4}))?\s*[:=]?\s+(gratuit[e]?|offert[e]?|free|مجانا|مجاني|0|[-+\d.,]+\s*(?:dt|tnd|dinars?|دينار))$/u);
  if (!oneMonth) return null;
  const [, month, year, value] = oneMonth;
  const periods = enrollmentPeriods();
  const period = periods.find(p => ['fr', 'en', 'ar'].some(locale =>
    normalizeSpokenText(tuitionMonthLabel(p, locale)).split(' ')[0] === month));
  if (!period && !/^(?:juillet|aout|july|august|جويلية|اوت)$/u.test(month)) return null;
  const amount = amountOf(value);
  if (!period || (year && !period.startsWith(year + '-')) || amount === null) return { invalid: true as const };
  const tuitionOverrides = [...(draft.tuitionOverrides ?? []).filter(row => row.period !== period), { period, amount }]
    .sort((a, b) => a.period.localeCompare(b.period));
  return validEnrollmentSchedule(tuitionOverrides) ? { changes: { tuitionOverrides } } : { invalid: true as const };
}

export function enrollmentNeedsDetails(args: EnrollmentDraft) {
  return !args.name?.trim() || !args.surname?.trim() || !args.sex;
}

export function enrollmentContactReply(message: string) {
  if (/[?؟]\s*$/u.test(message)) return null;
  const text = enrollmentReplyText(message).replace(/[.!]+$/u, '');
  const photo = /(?:^|\s+(?:et|w)\s+)(?:(?:sa|ça|ca|voici sa|hedhi)\s+photo|photo de profil)$/iu.exec(text);
  const parentText = photo ? text.slice(0, photo.index) : text;
  const parent = /^(?:son p[èe]re|sa m[èe]re|son parent|bouha|bouh|omha)\s+(?:(?:est|esmou|esmha|s[’']appelle)\s+)?(.+)$/iu.exec(parentText.trim())?.[1];
  if (parent && (!personName.test(parent) || parent.length > 100)) return null;
  return parent || photo ? { parent, photo: Boolean(photo) } : null;
}
