import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { test, after } from 'node:test';
import prisma from '../lib/prisma';
import { loadContinuation } from '../lib/agent/continuation';
import { runHniaAgent } from '../lib/agent/mobileAgent';
import { confirmMobileAction } from '../lib/agent/mobileConfirmation';
import { schoolDate } from '../lib/agent/dataAccuracy';
import { getDailyCaisseTool } from '../lib/telegram/tools/financeTools';

const url = new URL(process.env.DATABASE_URL ?? 'postgresql://invalid/invalid');
assert(['localhost', '127.0.0.1'].includes(url.hostname) && url.pathname.endsWith('_test'),
  'Only run this integration against a disposable localhost database ending in _test.');
after(() => prisma.$disconnect());

async function isolatedSchool() {
  const id = randomUUID();
  const schoolId = 'school-' + id, adminId = 'admin-' + id;
  const [year, month] = schoolDate().split('-').map(Number);
  const start = year - Number(month < 9);
  await prisma.school.create({ data: { id: schoolId, subdomain: id, name: 'Synthetic School', updatedAt: new Date() } });
  await prisma.admin.create({ data: { id: adminId, schoolId, username: adminId, status: 'active' } });
  await prisma.institution.create({ data: { schoolId, academicYear: start + '-' + (start + 1),
    yearStart: new Date(Date.UTC(start, 8, 1)), yearEnd: new Date(Date.UTC(start + 1, 5, 30)),
    registrationFeeEnabled: true, registrationFee: 135, halfBoundaryMonths: true } });
  const level = await prisma.level.create({ data: { schoolId, level: 1, tuitionFee: 182 } });
  const group = await prisma.class.create({ data: { schoolId, name: '1A', levelId: level.id, capacity: 25 } });
  return { schoolId, adminId, group };
}

function card(result: Awaited<ReturnType<typeof runHniaAgent>>) {
  const draft = result.pendingConfirmation;
  assert(draft && !Array.isArray(draft), result.message);
  return draft;
}

test('Hnia operator actions are scoped, editable and idempotent in an isolated school', async () => {
  const { schoolId, adminId, group } = await isolatedSchool();
  const other = await isolatedSchool();
  const context = { schoolId, adminId, adminName: 'Synthetic Admin', source: 'web' as const, language: 'fr' };
  const ask = (userMessage: string, conversationId?: string) =>
    runHniaAgent({ ...context, userMessage, conversationId, newConversation: !conversationId });
  const decide = (c: ReturnType<typeof card>, updatedArgs?: Record<string, any>) =>
    confirmMobileAction({ ...context, toolCallId: c.toolCallId, action: 'confirm', reviewFingerprint: c.reviewFingerprint, updatedArgs });
  const phone = '0' + String(parseInt(randomUUID().slice(0, 6), 16) % 10000000).padStart(7, '0');

  // Collection, review-only requests and cancellation are local to one thread.
  const opening = await ask('Je veux ajouter un parent de test synthétique. Quelles informations te faut-il ? Ne crée rien pour le moment.');
  assert.match(opening.message, /prénom.*nom.*téléphone/);
  assert(!opening.pendingConfirmation);
  for (let i = 0; i < 2; i++) {
    const info = await ask('Quelles informations te faut-il ? Ne crée rien pour le moment', opening.conversationId);
    assert(info.success && !info.pendingConfirmation);
    assert.match(info.message, /téléphone/);
  }
  assert.equal(await prisma.parent.count({ where: { schoolId } }), 0);
  await ask('annule', opening.conversationId);
  assert.equal((await loadContinuation(opening.conversationId, context))?.phase, 'cancelled');
  for (const question of ['Ajoute un parent de test synthétique', 'Je veux inscrire un élève de test synthétique']) {
    const pending = await ask(question);
    const directory = await ask('Donne-moi la liste des enseignants', pending.conversationId);
    assert.equal(directory.executedTool, 'get_teachers', directory.message);
    assert(!directory.pendingConfirmation);
    assert.equal((await loadContinuation(pending.conversationId, context))?.operation?.args.name, undefined);
  }
  const create = await ask('Ajoute un parent de test synthétique');
  const parentCard = card(await ask('prénom QA, nom HniaTest, téléphone ' + phone, create.conversationId));
  assert.equal(parentCard.arguments?.address, '');
  assert.equal(parentCard.fields.find(f => f.label === 'Adresse')?.value, 'Non renseignée');
  assert.equal((await confirmMobileAction({ ...context, action: 'confirm', adminId: other.adminId,
    toolCallId: parentCard.toolCallId, reviewFingerprint: parentCard.reviewFingerprint })).success, false);
  assert.equal(await prisma.parent.count({ where: { schoolId } }), 0);
  const saved = await decide(parentCard);
  assert.equal(saved.actionStatus, 'EXECUTED', saved.message);
  const parent = await prisma.parent.findFirstOrThrow({ where: { schoolId, phone } });
  assert.equal(parent.address, '');
  assert.equal(parent.img, null);
  assert.equal('sex' in parent, false);
  assert.equal(parentCard.arguments?.sex, undefined);
  assert.deepEqual(parentCard.fields.slice(0,3).map(f => f.value), ['QA','HniaTest',phone]);
  assert.equal('result' in saved && saved.result.data.parentId, parent.id);
  assert.equal((await decide(parentCard)).actionStatus, 'EXECUTED');
  assert.equal(await prisma.parent.count({ where: { schoolId } }), 1);

  const duplicate = card(await ask('Ajoute un parent : prénom QA, nom Clone, téléphone ' + phone));
  assert.equal((await decide(duplicate)).actionStatus, 'FAILED');
  assert.equal((await decide(duplicate)).actionStatus, 'FAILED');
  assert.equal(await prisma.parent.count({ where: { schoolId } }), 1);

  const preview = 'Pour le parent de test QA HniaTest, remplace l’adresse par Adresse test Hnia. Ne contacte personne. Montre l’aperçu sans modifier pour l’instant.';
  const update = 'Modifie l’adresse du parent de test QA HniaTest : Adresse test Hnia. Ne contacte personne.';
  const address = () => prisma.parent.findFirstOrThrow({ where: { schoolId, id: parent.id } }).then(row => row.address);
  const first = await ask(preview);
  assert.equal(card(first).arguments?.parentNameOrId, parent.id);
  assert.equal(await address(), '');
  await ask('non', first.conversationId);
  assert.equal((await decide(card(first))).actionStatus, 'REJECTED');
  const second = card(await ask(update));
  // A transient target lookup must keep both the draft and the current review valid.
  const previousLookup = prisma.parent.findFirst;
  try {
    prisma.parent.findFirst = (() => { throw new Error('synthetic outage'); }) as typeof previousLookup;
    const interrupted = await decide(second);
    assert.equal(interrupted.actionStatus, 'PENDING');
    assert.equal(interrupted.success, false);
    assert.match(interrupted.message, /indisponible/);
  } finally { prisma.parent.findFirst = previousLookup; }
  assert.equal(await address(), '');
  const edited = await decide(second, { address: 'Adresse corrigée' });
  assert('proposal' in edited && edited.proposal);
  assert.equal(await address(), '');
  assert.equal((await decide(second)).actionStatus, 'PENDING');
  assert.equal((await decide(edited.proposal)).actionStatus, 'EXECUTED');
  assert.equal(await address(), 'Adresse corrigée');

  const openingStudent = 'Ajoute un élève de test synthétique : prénom QAÉlève, nom HniaTest, sexe garçon, né le 01/01/2018, classe 1A, parent QA HniaTest. Ne contacte personne. Montre le récapitulatif avant toute création.';
  const incomplete = await ask(openingStudent.replace('Ajoute', 'Je veux inscrire').replace('sexe garçon, ', ''));
  assert.equal(card(incomplete).arguments?.sex, undefined);
  assert.match(incomplete.message, /sexe/);
  const complete = card(await ask('sexe garçon, classe 1A, né le 01/01/2018, parent QA HniaTest. Montre le récapitulatif complet sans créer encore', incomplete.conversationId));
  assert.equal((await decide(card(incomplete))).actionStatus, 'REJECTED');
  assert.equal(complete.arguments?.sex, 'MALE');
  await ask('annule', incomplete.conversationId);
  const invalidGroup = await ask(openingStudent.replace('classe 1A', 'classe 9Z'));
  assert(!invalidGroup.pendingConfirmation);
  assert.match(invalidGroup.message, /Classe introuvable/);
  const fixedGroup = card(await ask('1A', invalidGroup.conversationId));
  assert.equal(fixedGroup.arguments?.parentNameOrPhone, parent.id);
  await ask('annule', invalidGroup.conversationId);
  const shorthand = openingStudent.replace('sexe garçon, né le 01/01/2018', 'né le 01/01/2018, garçon');
  const invalidDate = await ask(shorthand.replace('01/01/2018', '31/02/2018'));
  assert(!invalidDate.pendingConfirmation);
  assert.match(invalidDate.message, /date de naissance/i);
  const correctedDate = card(await ask('01/01/2018', invalidDate.conversationId));
  assert.deepEqual(correctedDate.arguments, complete.arguments);
  await ask('annule', invalidDate.conversationId);
  const initial = card(await ask(shorthand));
  assert.deepEqual(initial.arguments, complete.arguments);
  const fields = Object.fromEntries(initial.fields.map(f => [f.label, f.value]));
  assert.deepEqual([fields['Prénom'], fields['Nom de famille'], fields.Sexe, fields.Classe, fields.Parent, fields['Date de naissance']],
    ['QAÉlève', 'HniaTest', 'Garçon', '1A', 'QA HniaTest', '2018-01-01']);
  assert.match(fields['Inscription annuelle'], /135 DT/);
  assert.match(fields['Frais mensuels'], /182 DT/);
  assert.equal(await prisma.student.count({ where: { schoolId } }), 0);
  assert.equal((await decide(initial, { className: '9Z' })).success, false);
  assert.equal((await decide(initial, { parentNameOrPhone: 'foreign' })).success, false);
  // An institution edit invalidates even an otherwise identical proposal.
  await prisma.institution.update({ where: { schoolId }, data: { registrationFee: 137 } });
  const repriced = await decide(initial);
  assert('proposal' in repriced && repriced.proposal);
  assert.equal(repriced.proposal.arguments?.enrollmentTerms.registration.amount, 137);
  assert.equal(await prisma.student.count({ where: { schoolId } }), 0);
  const accepted = await decide(repriced.proposal);
  assert.equal(accepted.actionStatus, 'EXECUTED', accepted.message);
  const student = await prisma.student.findFirstOrThrow({ where: { schoolId } });
  assert.deepEqual([student.name, student.surname, student.classId, student.parentId, student.sex, student.birthday?.toISOString().slice(0,10)],
    ['QAÉlève', 'HniaTest', group.id, parent.id, 'MALE', '2018-01-01']);
  const charges = await prisma.studentCharge.findMany({ where: { studentId: student.id, schoolId } });
  assert.deepEqual(charges.map(c => [c.kind, c.amount]), repriced.proposal.arguments?.enrollmentTerms.registration.dueNow ? [['REGISTRATION', 137]] : []);
  assert.equal((await decide(repriced.proposal)).actionStatus, 'EXECUTED');
  assert.equal(await prisma.student.count({ where: { schoolId } }), 1);

  for (const tenant of [other.schoolId, schoolId]) {
    const id = randomUUID();
    await prisma.parent.create({ data: { id, username: id, name: 'QA', surname: 'HniaTest', phone: id, address: '', schoolId: tenant } });
    const result = await ask(preview);
    if (tenant !== schoolId) assert.equal(card(result).arguments?.parentNameOrId, parent.id);
    else {
      assert(!result.pendingConfirmation);
      assert.match(result.message, /Plusieurs parents/);
      assert.equal(card(await ask('parent ' + phone, result.conversationId)).arguments?.parentNameOrId, parent.id);
      const studentConflict = await ask(openingStudent);
      assert(!studentConflict.pendingConfirmation);
      assert.match(studentConflict.message, /Plusieurs parents/);
      assert.equal(card(await ask('parent ' + phone, studentConflict.conversationId)).arguments?.parentNameOrPhone, parent.id);
    }
  }
  assert.equal(await address(), 'Adresse corrigée');
  const expense = await ask('Ajoute une dépense de test synthétique intitulée TEST HNIA - incomplet. Demande-moi le montant manquant ; ne crée rien pour l’instant.');
  assert.match(expense.message, /montant/);
  assert.match((await ask('2,345 DT', expense.conversationId)).message, /catégorie/);
  const quote = card(await ask('Autre, le 26/12/2026', expense.conversationId));
  assert.deepEqual(quote.arguments, { title: 'TEST HNIA - incomplet', amount: 2.345, category: 'Autre', date: '2026-12-26' });
  await ask('non', expense.conversationId);
  assert.equal((await decide(quote)).actionStatus, 'REJECTED');
  assert.equal(await prisma.expense.count({ where: { schoolId } }), 0);

  const edit = await ask('Ajoute une dépense de test synthétique intitulée TEST HNIA - correction, pour 3,111 DT, catégorie Autre, le 26/12/2026.');
  const revised = card(await ask('Correction : le montant est 4,222 DT, pas 3,111 DT. Ne crée rien ; montre le nouvel aperçu.', edit.conversationId));
  assert.deepEqual(revised.arguments, { ...card(edit).arguments, amount: 4.222 });
  assert.equal((await decide(card(edit))).actionStatus, 'REJECTED');
  assert.equal(await prisma.expense.count({ where: { schoolId } }), 0);
  assert.equal((await decide(revised, { amount: -1 })).success, false);
  assert.equal((await decide(revised, { amount: 1.1234 })).success, false);
  await ask('annule', edit.conversationId);

  const good = card(await ask('Ajoute une dépense intitulée TEST HNIA - dépense synthétique, 1,234 DT, catégorie Autre, le 26/12/2026.'));
  assert.equal((await runHniaAgent({ ...context, adminId: 'non-admin', newConversation: true,
    userMessage: 'Ajoute une dépense de 10 DT pour PC' })).success, false);
  await prisma.admin.update({ where: { id: adminId }, data: { status: 'inactive' } });
  assert.equal((await decide(good)).success, false);
  await prisma.admin.update({ where: { id: adminId }, data: { status: 'active' } });
  const double = await Promise.all([decide(good), decide(good)]);
  assert(double.some(d => d.actionStatus === 'EXECUTED'));
  const retry = await decide(good);
  assert.equal(retry.actionStatus, 'EXECUTED');
  assert.doesNotMatch(retry.message, /Nouvelle catégorie/);
  const all = await prisma.expense.findMany({ where: { schoolId } });
  assert.equal(all.length, 1);
  assert.deepEqual([all[0].amount, all[0].title, all[0].category, schoolDate(all[0].date)], [1.234, 'TEST HNIA - dépense synthétique', 'Autre', '2026-12-26']);
  await prisma.income.create({ data: { schoolId, title: 'Synthetic', category: 'OTHER',
    date: new Date('2026-12-26T09:00:00Z'), amount: 190 } });
  const cash = await getDailyCaisseTool({ date: '2026-12-26' }, context);
  assert.equal(cash.summary.totalExpenses, '1.234 DT');
  assert.equal(parseFloat(cash.summary.totalIncomes), 190);
  assert.equal(cash.summary.netCashBalance, '188.766 DT');
  assert.equal(await prisma.auditLog.count({ where: { schoolId, entityType: 'Expense', entityId: String(all[0].id) } }), 1);
  for (const [entityType, entityId, reviewed] of [
    ['Parent', parent.id, parentCard], ['Parent', parent.id, edited.proposal],
    ['Student', student.id, repriced.proposal], ['Expense', String(all[0].id), good],
  ] as const) {
    assert.equal(await prisma.auditLog.count({ where: { schoolId, entityId, entityType,
      performedBy: 'Hnia ACT-' + reviewed.toolCallId } }), 1);
  }
  assert.equal(await prisma.auditLog.count({ where: { schoolId: other.schoolId } }), 0);
});
