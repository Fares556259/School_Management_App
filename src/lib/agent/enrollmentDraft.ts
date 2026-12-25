import { outputText } from './outputLanguage';

type EnrollmentDraft = { name?: string; surname?: string; className?: string; sex?: 'MALE' | 'FEMALE' };

const personName = /^[\p{L}\p{M}][\p{L}\p{M}’'-]*(?: +[\p{L}\p{M}][\p{L}\p{M}’'-]*){0,4}$/u;
const classAnswer = /^(?:(?:classe?|القسم)\s+)?(\d+\s*[a-z])$/iu;

export function startEnrollment(message: string): EnrollmentDraft | null {
  if (/[?؟]\s*$/u.test(message)) return null;
  const text = message.trim().replace(/[.!]$/, '').replace(/^(?:aslema|ahla|salut|bonjour)[,\s]+/iu, '');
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
  if (!draft.name) return outputText(language, 'Quel est le prénom de l’élève ?', 'What is the student’s first name?', 'ما اسم التلميذ؟');
  if (!draft.className && !draft.sex) return outputText(language, 'Dans quelle classe souhaitez-vous inscrire cet élève ?', 'Which class should the student join?', 'في أي قسم تريد تسجيل التلميذ؟');
  if (!draft.surname) return outputText(language, 'Quel est son nom de famille ?', 'What is the student’s last name?', 'ما لقب التلميذ؟');
  if (!draft.sex) return outputText(language, 'Quel sexe faut-il renseigner dans sa fiche ? Répondez « garçon » ou « fille ».',
    'Which sex should I enter on the form? Choose boy or girl.', 'ما الجنس المطلوب في الملف؟ اختر ولدًا أو بنتًا.');
  return null;
}

export function updateEnrollment(draft: EnrollmentDraft, message: string): EnrollmentDraft | null {
  const text = message.trim().replace(/[.!]$/, '');
  const surname = text.match(/^(?:nom(?: de famille)?\s*[:=]\s*)(.+)$/iu)?.[1];
  const group = text.match(classAnswer);
  if (group) return { ...draft, className: group[1].replace(/\s/g, '').toUpperCase() };
  if (!draft.name && personName.test(text) && !/^(?:oui|non|ok|bonjour|salut|merci|annule|continue|yes|no|abs[ae]nces?|classe|caisse|liste|impayés|cho[uf]|montre|affiche|paiement|inscris|ajoute)\b/iu.test(text)) {
    const [name, ...family] = text.split(/ +/);
    return { ...draft, name, ...(family.length ? { surname: family.join(' ') } : {}) };
  }
  if (!draft.className) return null;
  if (!draft.surname) {
    const value = surname ?? text;
    if (!personName.test(value) || value.length > 80 || /^(?:oui|non|continue|merci|bonjour|ok|annule|ey|yes)$/iu.test(text)) return null;
    // A bare surname is accepted. A multi-word response needs an explicit field label.
    return surname || !text.includes(' ') ? { ...draft, surname: value } : null;
  }
  if (/^(?:gar[çc]on|masculin|male|boy|ولد|ذكر)$/iu.test(text)) return { ...draft, sex: 'MALE' };
  if (/^(?:fille|f[ée]minin|female|girl|بنت|أنثى)$/iu.test(text)) return { ...draft, sex: 'FEMALE' };
  return null;
}

export function enrollmentNeedsDetails(args: EnrollmentDraft) {
  return !args.name?.trim() || !args.surname?.trim() || !args.sex;
}

export function enrollmentContactReply(message: string) {
  if (/[?؟]\s*$/u.test(message)) return null;
  const text = message.trim().replace(/[.!]+$/u, '');
  const photo = /(?:^|\s+(?:et|w)\s+)(?:(?:sa|ça|ca|voici sa|hedhi)\s+photo|photo de profil)$/iu.exec(text);
  const parentText = photo ? text.slice(0, photo.index) : text;
  const parent = /^(?:son p[èe]re|sa m[èe]re|son parent|bouha|bouh|omha)\s+(?:(?:est|esmou|esmha|s[’']appelle)\s+)?(.+)$/iu.exec(parentText.trim())?.[1];
  if (parent && (!personName.test(parent) || parent.length > 100)) return null;
  return parent || photo ? { parent, photo: Boolean(photo) } : null;
}
