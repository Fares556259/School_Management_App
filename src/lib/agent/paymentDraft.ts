import { parseTuitionTransport } from './paymentSplit';
import prisma from '@/lib/prisma';
import type { ToolContext } from '@/lib/telegram/tools/readTools';
import { normalizeSpokenText } from './semanticIntent';
import { explicitCurrencyAmounts } from './purchaseDraft';
import { schoolMonth } from './dataAccuracy';
import { outputText } from './outputLanguage';

const DERJA_PAYMENT_VERB = '(?:(?:kh[aâe]?|5a|xa)l+[ae]?s(?:etna|etni|itna|itni|ni|na)?|خلّ?ص(?:تنا|نا|ني))';
export const PAYMENT_WORDS = new RegExp(DERJA_PAYMENT_VERB, 'iu');
const NAMED_PAYMENT = new RegExp(
  `^(.+?)\\s+(${DERJA_PAYMENT_VERB}|a\\s+(?:pay[ée]|r[ée]gl[ée])|paid(?:\\s+me)?)(?=\\s|$)([\\s\\S]*)$`,
  'iu',
);

const PAYMENT_COMMAND = /^(?:(?:enregistre(?:z|r)?|prépare(?:z|r)?|encaisse(?:z|r)?)\s+(?:un\s+)?(?:paiement|encaissement|versement)|(?:record|prepare)\s+(?:a\s+)?payment)(?:\s+(?:de\s+|of\s+)?(-?\d+(?:[.,]\d+)?\s*(?:TND|DT)))?\s+(?:pour|for)\s+(.+)$/iu;
const COMMAND_PERIOD = /\s+(?:pour\s+la\s+scolarit[ée]\s+de|pour|for)\s+([\p{L}]+)(?:\s+((?:19|20)\d{2}))?$/iu;
const COMMAND_METHOD = /\s+(en espèces|par chèque|par virement|par carte|in cash|by cheque|by check|by bank transfer|by card)$/iu;
const paymentMethods: Record<string, string> = {
  'en espèces': 'Espèces', 'in cash': 'Espèces',
  'par chèque': 'Chèque', 'by cheque': 'Chèque', 'by check': 'Chèque',
  'par virement': 'Virement', 'by bank transfer': 'Virement',
  'par carte': 'Carte', 'by card': 'Carte',
};

function monthNumber(name: string) {
  for (const locale of ['en', 'fr']) {
    const formatter = new Intl.DateTimeFormat(locale, { month: 'long', timeZone: 'UTC' });
    for (let month = 1; month <= 12; month++) {
      if (formatter.format(new Date(Date.UTC(2026, month - 1))).toLowerCase() === name.toLowerCase()) return month;
    }
  }
  return null;
}

const paymentVerb = new RegExp(`(?:^| )(?:pay[ée]|r[ée]gl[ée]|paid|${DERJA_PAYMENT_VERB}|دفع)(?= |,|$)`, 'iu');
const questionTag = /,? (?:ou (?:pas?|non)|wal{1,2}[ae](?: (?:l[eéa]|non))?|ولا(?: لا)?)(?= |$)/iu;

// Match question cues before interpreting a past-tense payment as a request
// to collect money. Transcripts often lose punctuation and the final "s".
export function paymentQuestionBody(message: string) {
  const text = message.trim().replace(/\s+/g, " ").replace(/^(?:et|behi|bahi|باهي)[,، ]+/iu, "");
  const body = text.replace(/[?؟!.]+$/u, "").trim();
  const clean = body
    .replace(/^est[- ]ce (?:que |qu(?:['’] *| )(?=(?:il|elle) ))/iu, "")
    .replace(/^a-t-(il|elle) /iu, "$1 a ");
  // A name can itself contain "Wala". Only remove a tag after a payment verb.
  const verb = paymentVerb.exec(clean);
  if (verb) {
    const end = verb.index + verb[0].length;
    const tail = clean.slice(end);
    if (questionTag.test(tail)) return clean.slice(0, end) + tail.replace(questionTag, "");
  }
  if (clean !== body || /[?؟]/u.test(text) || / a-t-(?:il|elle) /iu.test(body)) return clean;
}

export function getPronounPayment(message: string): string | null {
  const text = message.trim();
  if (paymentQuestionBody(text) !== undefined) return null;
  return text.match(/^(?:elle|ella|il|she|he)\s+(a\s+(?:pay[ée]|regl[ée]|régl[ée])|paid(?:\s+me)?)(?:\s.*)?$/iu)
    ? text.replace(/^\S+\s+/, '') : null;
}

export function billingStatusFollowup(message: string): { kind?: string; currentMonth?: boolean } | null {
  const text = message.trim();
  if (/^(?:chn(?:w|ou)a|chnou|chneya)\s+(?:il\s+)?kh[aâe]?l+[ae]?s\b/iu.test(text) ||
      /^(?:what has (?:he|she) paid|qu[’']a-t-il payé|qu[’']a-t-elle payé)/iu.test(text)) return {};
  if (/^(?:khalsa\s+l[’' ]*inscription\b|(?:est-ce que\s+)?l[’']inscription\s+est\s+payée\b|is (?:his |her |the )?registration paid\b)/iu.test(text))
    return { kind: "REGISTRATION" };
  if (/^transport\s+(?:zeda\s+)?(?:pour\s+)?ce mois[ .!?]*$/iu.test(text))
    return { kind: "TRANSPORT", currentMonth: true };
  return null;
}

export function namedBillingStatus(message: string): string | null {
  const text = message.trim().replace(/^(?:behi|bahi|beh[iy]|باهي|d[’']accord)[,،\s]+/iu, '');
  const match = text.match(new RegExp(`^(.+?)\\s+${DERJA_PAYMENT_VERB}\\s+(?:wall[ae]|wala|walla|ou\\s+pas|ولا)(?:\\s+(?:le|la|non|لا))?[?؟.!]*$`, 'iu'));
  return match?.[1].trim() ?? null;
}

/** A named payment statement becomes a real proposal, never a narrative claim or an inferred price. */
export async function getNamedPaymentDraft(message: string, context: ToolContext): Promise<{
  toolName?: 'record_payment' | 'record_parent_payment'; args?: Record<string, any>; beneficiary?: string; clarification?: string;
  suggestions?: string[];
  pending?: { query: string; className?: string; role?: 'student' | 'parent'; month: number; year: number; amount?: number; paymentMethod?: string };
} | null> {
  if (namedBillingStatus(message) || billingStatusFollowup(message) || paymentQuestionBody(message) !== undefined || /^\s*(?:who|which|how|has |did |combien|qui |quels|quelles|montre|liste|affiche|هل|من |شكون)/i.test(message)) return null;
  // Mixed Arabic/Latin names can end in a family number directly against the verb.
  message = message.trim().replace(new RegExp(`(\\p{N})(${DERJA_PAYMENT_VERB})(?=\\s|$)`, 'iu'), '$1 $2');
  const verbFirst = message.match(new RegExp(`^(${DERJA_PAYMENT_VERB})\\s+(.+?)(\\s+\\d+(?:[.,]\\d+)?\\s*(?:dt|tnd|دينار))?$`, 'iu'));
  if (verbFirst && /\p{L}/u.test(verbFirst[2])) message = [verbFirst[2], verbFirst[1], verbFirst[3]].filter(Boolean).join(' ');
  const command = message.trim().replace(/[.!]\s*$/, '').match(PAYMENT_COMMAND);
  let commandTarget = command?.[2] ?? '';
  const method = (command ? commandTarget : message.replace(/[.!]$/, '')).match(COMMAND_METHOD);
  if (method) commandTarget = commandTarget.slice(0, method.index);
  const requestedPeriod = commandTarget.match(COMMAND_PERIOD);
  const requestedMonth = requestedPeriod && monthNumber(requestedPeriod[1]);
  if (requestedMonth) commandTarget = commandTarget.slice(0, requestedPeriod.index);
  const match = command
    ? [command[0], commandTarget, 'a payé', command[1] ? ` ${command[1]}` : '']
    : message.match(NAMED_PAYMENT);
  if (!match) return null;
  const split = parseTuitionTransport(method ? match[3].replace(/[.!]$/, '').replace(COMMAND_METHOD, '') : match[3]);
  if (split?.invalid) return { clarification: outputText(context.language,
    'Vérifiez le total et les deux montants, par exemple « 200 DT, 150 scolarité et 50 transport ». Aucun paiement enregistré.',
    'Check the total and both amounts, for example “200 TND, 150 tuition and 50 transport”. No payment recorded.',
    'تحقّق من المجموع والمبلغين، مثلا «200 دينار، 150 دراسة و50 نقل». لم يتم تسجيل أي دفعة.') };
  if (!split && /(?:bus|transport|garde|inscription|registration|service|حضانة|نقل|تسجيل)/i.test(match[3])) return null;
  let query = match[1].trim();
  const paidByGuardian = /\s+son\s+(?:parent|parznt)$/iu.test(query);
  if (paidByGuardian) query = query.replace(/\s+son\s+(?:parent|parznt)$/iu, "");
  const requestedRole = paidByGuardian ? 'student' : /^(?:parent|weli|ولي)\s+/i.test(query) ? 'parent' : /^(?:élève|eleve|student|تلميذ)\s+/i.test(query) ? 'student' : undefined;
  query = query.replace(/^(?:parent|weli|ولي|élève|eleve|student|تلميذ)\s+/i, '');
  const classSuffix = query.match(/\s+(?:classe|class)\s+([\p{L}\p{N}-]+)$/iu);
  const className = classSuffix?.[1];
  if (classSuffix) query = query.slice(0, classSuffix.index).trim();
  const amounts = split ? [split.total] : explicitCurrencyAmounts(normalizeSpokenText(match[3]));
  const remainder = normalizeSpokenText(match[3]).replace(/\b(?:lyouma|lyoum|youma|today|aujourd'hui)\b|اليوم/gi, '').trim();
  if (!amounts.length && /^(?:b\s*)?-?\d+(?:[.,]\d+)?$/.test(remainder)) amounts.push(Number(remainder.replace(/^b\s*/, '').replace(',', '.')));
  if (amounts.length > 1 || (amounts.length === 1 && (!Number.isFinite(amounts[0]) || amounts[0] <= 0))) return { clarification: outputText(context.language, 'Précisez un seul montant reçu, strictement positif, en DT.', 'Specify one positive amount received in TND.', 'يرجى تحديد مبلغ مستلم واحد موجب بالدينار.') };
  const parts = query.split(/\s+/);
  const conditions: any[] = [{ id: query }, { username: { equals: query, mode: 'insensitive' } }];
  if (parts.length === 1) conditions.push({ name: { equals: query, mode: 'insensitive' } });
  for (let i = 1; i < parts.length; i++) {
    const first = parts.slice(0, i).join(' '), last = parts.slice(i).join(' ');
    conditions.push({ name: { equals: first, mode: 'insensitive' }, surname: { equals: last, mode: 'insensitive' } }, { name: { equals: last, mode: 'insensitive' }, surname: { equals: first, mode: 'insensitive' } });
  }
  const select = { id: true, name: true, surname: true };
  const [students, parents] = await Promise.all([
    requestedRole === 'parent' ? [] : prisma.student.findMany({
      where: {
        schoolId: context.schoolId,
        OR: [...conditions, { nationalId: query }],
        ...(className ? { class: { schoolId: context.schoolId, name: { equals: className, mode: 'insensitive' } } } : {}),
      },
      select: { ...select, class: { select: { name: true } } },
      take: 3,
    }),
    requestedRole === 'student' || className ? [] : prisma.parent.findMany({ where: { schoolId: context.schoolId, OR: conditions }, select, take: 3 }),
  ]);
  const candidates = [...students.map(student => ({ ...student, role: 'student' })), ...parents.map(parent => ({ ...parent, role: 'parent' }))];
  const choices = candidates.map(person => {
    const name = `${person.name} ${person.surname}`.trim().replace(/\s+/g, ' ');
    const group = 'class' in person ? (person.class as { name: string } | null)?.name : undefined;
    const label = person.role === 'parent' ? `${name} · Parent` : group ? `${name} · ${group}` : name;
    const target = person.role === 'parent' ? `Parent ${name}` : `Élève ${name}${group ? ` classe ${group}` : ''}`;
    return { label, target };
  });
  const period = schoolMonth(requestedMonth || undefined, requestedMonth && requestedPeriod?.[2] ? Number(requestedPeriod[2]) : undefined);
  if (candidates.length !== 1) return {
    pending: split ? undefined : { query, className, role: requestedRole ?? (candidates.every(person => person.role === 'student') ? 'student' : undefined),
      month: period.month, year: period.year, amount: amounts[0], paymentMethod: method ? paymentMethods[method[1].toLowerCase()] : undefined },
    suggestions: choices
    .filter(choice => choices.filter(other => other.target.toLowerCase() === choice.target.toLowerCase()).length === 1)
    .map(({ label, target }) => `payment-choice:${JSON.stringify([label, command ? command[0].slice(0, -command[2].length) + target + command[2].slice(commandTarget.length) : `${target} ${match[2]}${match[3]}`])}`),
    clarification: candidates.length
    ? outputText(context.language, 'Plusieurs personnes correspondent. Reformulez par exemple : « Élève Prénom Nom classe 1A a payé 50 DT » ou « Parent Prénom Nom a payé 50 DT ». Si le nom reste ambigu, utilisez l’identifiant exact.', 'Several people match. Try “Student First Last class 1A paid 50 TND” or “Parent First Last paid 50 TND”. If the name is still ambiguous, use the exact identifier.', 'توجد عدة نتائج مطابقة. أعد كتابة الطلب مع تحديد «تلميذ» أو «ولي» قبل الاسم الكامل، وأضف معرّف الشخص عند الحاجة.')
    : outputText(context.language, 'Aucun élève ou parent ne correspond à ce nom exact dans votre école. Précisez son nom complet ou son identifiant.', 'No student or parent matches that exact name in your school. Provide the full name or identifier.', 'لم يُعثر على تلميذ أو ولي مطابق لهذا الاسم في مدرستكم. يرجى ذكر الاسم الكامل أو المعرّف.') };
  const person = candidates[0];
  if (split && person.role !== 'student') return { clarification: outputText(context.language,
    'Pour répartir le paiement, précisez le nom complet de l’élève.',
    'To split this payment, specify the student’s full name.', 'لتوزيع المبلغ، حدّد الاسم الكامل للتلميذ.') };
  const label = String(period.year) + '-' + String(period.month).padStart(2, '0');
  return { toolName: person.role === 'student' ? 'record_payment' : 'record_parent_payment',
    args: { ...(split ? { items: split.lines.map(line => ({ ...line, period: label })) } : {}), [person.role === 'student' ? 'studentNameOrId' : 'parentNameOrId']: person.id, ...(amounts.length ? { amount: amounts[0] } : {}), month: period.month, year: period.year, ...(method ? { paymentMethod: paymentMethods[method[1].toLowerCase()] } : {}) },
    beneficiary: `${person.name} ${person.surname}`.trim() + ('class' in person && (person as any).class?.name ? ` · ${(person as any).class.name}` : ''),
  };
}
