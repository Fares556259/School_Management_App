import type { Prisma } from '@prisma/client';
import prisma from '../prisma';
import { annualRegistrationPreview } from '../studentCharges';
import { normalizeClassName } from '../telegram/tools/classResolver';
import { parseExpenseAmount } from '../expenseAmount';
import { schoolDayRange } from './dataAccuracy';
import { validParentPhone } from './schoolActionDraft';

export class DraftIssue extends Error {
  constructor(public readonly field: string, message: string) { super(message); }
}

export async function schoolClass(schoolId: string, query: string, db: Prisma.TransactionClient = prisma) {
  const groups = await db.class.findMany({ where: { schoolId, level: { schoolId } },
    select: { id: true, name: true, levelId: true } });
  const matches = groups.filter(g => normalizeClassName(g.name) === normalizeClassName(query));
  if (matches.length !== 1) throw new DraftIssue('className', 'Classe introuvable ou ambiguë. Précisez la classe exacte.');
  return matches[0];
}

export async function schoolParent(schoolId: string, query: string) {
  const words = query.trim().split(/\s+/);
  const OR: Prisma.ParentWhereInput[] = [{ id: query }];
  const phone = validParentPhone(query);
  if (phone) OR.push({ phone: { in: [phone, '216' + phone, '+216' + phone] } });
  for (let split = 1; split < words.length; split++) {
    const name = { equals: words.slice(0, split).join(' '), mode: 'insensitive' as const };
    const surname = { equals: words.slice(split).join(' '), mode: 'insensitive' as const };
    OR.push({ name, surname }, { name: surname, surname: name });
  }
  const matches = await prisma.parent.findMany({ where: { schoolId, OR },
    select: { id: true, name: true, surname: true }, take: 2 });
  if (matches.length !== 1) throw new DraftIssue('parentNameOrPhone', matches.length
    ? 'Plusieurs parents portent ce nom. Précisez « parent » suivi du téléphone.'
    : 'Parent introuvable dans cette école. Précisez « parent » suivi du nom complet ou du téléphone.');
  return matches[0];
}

// Bound into the card fingerprint. Recompute at review, at confirmation, and
// in the write transaction so a different class, level or rate cannot slip in.
export async function enrollmentTerms(schoolId: string, args: Record<string, any>,
  db: Prisma.TransactionClient = prisma, now = new Date()) {
  const group = args.className ? await schoolClass(schoolId, args.className, db) : null;
  const [config, level, parent] = await Promise.all([
    db.institution.findUnique({ where: { schoolId }, select: { registrationFeeEnabled: true, registrationFee: true,
      halfBoundaryMonths: true, academicYear: true, yearStart: true } }),
    db.level.findFirst({ where: { schoolId, ...(group ? { id: group.levelId } :
      args.levelNumber != null ? { level: args.levelNumber } : {}) }, orderBy: { level: 'asc' },
      select: { id: true, level: true, tuitionFee: true } }),
    args.parentNameOrPhone ? db.parent.findFirst({ where: { id: args.parentNameOrPhone, schoolId },
      select: { id: true, name: true, surname: true, phone: true } }) : null,
  ]);
  if (!level || (args.levelNumber != null && level.level !== args.levelNumber))
    throw new DraftIssue('className', 'Vérifiez le niveau et la classe de cette école.');
  if ((args.parentNameOrPhone && !parent) || args.parentPhone || (!parent && args.parentName))
    throw new DraftIssue('parentNameOrPhone', 'Sélectionnez un parent existant dans cette école.');
  const registration = annualRegistrationPreview(config, now);
  return {
    classId: group?.id ?? null, levelId: level.id, level: level.level,
    guardian: parent ? [parent.name, parent.surname].join(' ').trim() : null,
    ...(parent?.phone && { guardianPhoneSuffix: parent.phone.slice(-4) }),
    tuition: args.customTuition ?? level.tuitionFee, halfMonths: Boolean(config?.halfBoundaryMonths),
    registration: registration ? { amount: registration.amount, academicYear: registration.academicYear,
      dueNow: registration.dueNow, start: registration.start.toISOString() } : null,
  };
}

export function validateExpense(source: Record<string, any>) {
  if (parseExpenseAmount(source.amount) === null) throw new DraftIssue('amount', 'Montant positif en DT requis, avec trois décimales maximum.');
  if (!source.title?.trim() || source.title.length > 250) throw new DraftIssue('title', 'Vérifiez la description de la dépense.');
  if (!source.category?.trim() || source.category.length > 100) throw new DraftIssue('category', 'Précisez la catégorie de cette dépense.');
  try {
    if (!source.date || !/^\d{4}-\d{2}-\d{2}$/.test(source.date)) throw new Error();
    schoolDayRange(source.date);
  } catch { throw new DraftIssue('date', 'Date de dépense invalide.'); }
}

export async function reviewSchoolArguments(schoolId: string, name: string, source: Record<string, any>) {
  const args = { ...source };
  if (name === 'create_student') {
    args.enrollmentTerms = await enrollmentTerms(schoolId, args);
    if (args.enrollmentTerms.guardian) args.parentName = args.enrollmentTerms.guardian;
  }
  if (name === 'add_expense') {
    validateExpense(args);
    args.category = args.category.trim();
    args.title = args.title.trim();
  }
  if (name === 'create_parent') {
    if (!args.name?.trim() || !args.surname?.trim()) throw new DraftIssue('name', 'Prénom et nom du parent requis.');
    args.name = args.name.trim();
    args.surname = args.surname.trim();
    args.phone = validParentPhone(args.phone || '');
    if (!args.phone) throw new DraftIssue('phone', 'Précisez un téléphone tunisien à huit chiffres.');
    args.address = args.address?.trim() || '';
    if (args.studentNameOrId) throw new DraftIssue('studentNameOrId', 'Préparez le rattachement séparément.');
  }
  if (name === 'update_parent') {
    if (!args.address?.trim() || args.address.length > 250 || args.name || args.surname || args.phone || args.img !== undefined)
      throw new DraftIssue('address', 'Indiquez uniquement la nouvelle adresse du parent.');
    const parent = await prisma.parent.findFirst({ where: { schoolId, id: args.parentNameOrId },
      select: { name: true, surname: true, address: true, phone: true } });
    if (!parent) throw new DraftIssue('parentNameOrId', 'Parent introuvable dans cette école.');
    args.targetName = [parent.name, parent.surname].join(' ').trim();
    args.targetPhoneSuffix = parent.phone?.slice(-4) ?? null;
    args.previousAddress = parent.address;
    args.address = args.address.trim();
    if (args.address === parent.address) throw new DraftIssue('address', 'Cette adresse est déjà enregistrée. Précisez une autre adresse.');
  }
  return args;
}
