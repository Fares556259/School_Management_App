import { webActions } from './hniaWebHarness';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { test, after } from 'node:test';
import prisma from '../lib/prisma';
import { runMobileAgent } from '../lib/agent/mobileAgent';
import { querySchoolRecords } from '../lib/telegram/tools/schoolRecords';
import { getTeacherPayrollTool } from '../lib/telegram/tools/readTools';
import { schoolDate } from '../lib/agent/dataAccuracy';
import { calendarDay } from '../lib/agent/schoolCalendar';

const db = new URL(process.env.DATABASE_URL || 'postgresql://invalid/invalid');
assert(['localhost','127.0.0.1'].includes(db.hostname) && db.pathname.endsWith('_test'));
after(() => prisma.$disconnect());

test('Hnia web reads use verified per-conversation school data without a model or writes to school records', async () => {
  const id = randomUUID();
  const schoolId = 'reads-' + id;
  const other = 'other-' + id;
  const adminId = 'operator-' + id;
  const web = { source: 'web' as const, schoolId, adminId, language: 'fr', adminName: 'Synthetic' };
  const fresh = (userMessage: string) => runMobileAgent({ ...web, newConversation: true, userMessage });
  const reply = (conversationId: string, userMessage: string) => runMobileAgent({ ...web, conversationId, userMessage });
  for (const tenant of [schoolId,other]) {
    await prisma.school.create({ data: { id: tenant, subdomain: tenant, name: 'Read fixture', updatedAt: new Date() } });
  }
  await prisma.admin.create({ data: { id: adminId, username: adminId, schoolId, status: 'active' } });
  const [year, month] = schoolDate().split('-').map(Number);
  const y = year - Number(month < 9);
  await prisma.institution.create({ data: { schoolId, academicYear: y + '-' + (y+1),
    yearStart: new Date(Date.UTC(y,8,1)), yearEnd: new Date(Date.UTC(y+1,5,30)) } });
  const level = await prisma.level.create({ data: { schoolId, level: 1, tuitionFee: 100 } });
  const teacher = async (name: string, tenant = schoolId) => {
    const key = randomUUID();
    return prisma.teacher.create({ data: { id: key, username: key, name, surname: 'Fixture',
      schoolId: tenant, bloodType: '', address: 'hidden', salary: 123.456 } });
  };
  const t1 = await teacher('Mina');
  const t2 = await teacher('Taha');
  await teacher('Mina', other);
  const classRow = (name: string, capacity: number, supervisorId: string) =>
    prisma.class.create({ data: { name, capacity, supervisorId, levelId: level.id, schoolId } });
  const group = await classRow('1A', 7, t1.id);
  const second = await classRow('2A', 18, t2.id);
  const third = await classRow('3B', 88, t2.id);
  const parentId = 'guardian-' + id;
  await prisma.parent.create({ data: { id: parentId, username: parentId, name: 'Parent', surname: 'Fixture',
    phone: id, address: 'hidden', schoolId } });
  const pupils: string[] = [];
  for (let i = 0; i < 9; i++) {
    const key = randomUUID();
    await prisma.student.create({ data: { schoolId, id: key, username: key, levelId: level.id, name: 'Synthetic',
      surname: 'Student' + i, sex: 'FEMALE', bloodType: '', address: 'hidden', parentId: i % 2 ? parentId : null,
      classId: i < 4 ? second.id : i < 8 ? group.id : null } });
    pupils.push(key);
  }
  for (const i of [0,1]) await prisma.payment.create({ data: { schoolId, studentId: pupils[i], year: y, month: 12,
    amount: i ? 37.25 : 100, status: i ? 'PARTIAL' : 'PAID', userType: 'STUDENT', paidAt: new Date(Date.UTC(y,11,10)) } });
  const { send } = webActions(web);
  const chat = (message: string, conversationId?: string) => send({ message, conversationId, language: 'fr' });
  const december = 'Chkoun ma khallessch les frais mta3 décembre ' + y + ' ?';
  const school = await chat(december);
  assert.equal(school.webReport?.kind, 'payments', school.message);
  assert.equal(school.webReport.rows.length, 8);
  const narrowedBill = await chat('W ken 2A ?', school.conversationId);
  assert.equal(narrowedBill.executedTool, 'get_payments', narrowedBill.message);
  assert.equal(narrowedBill.webReport?.highlight, '262,75 DT');
  assert.equal(narrowedBill.webReport?.rows.length, 3);
  const ambiguous = await chat('W ken 2A ou 1A ?', school.conversationId);
  assert.ok(!ambiguous.webReport && !ambiguous.executedTool && !ambiguous.pendingConfirmation);
  assert.match(ambiguous.message, /classe/);
  const frenchFilter = await chat('Et seulement en 2A ?', school.conversationId);
  assert.deepEqual(frenchFilter.webReport?.rows, narrowedBill.webReport.rows);
  const unknown = await chat('W ken 9Z ?', school.conversationId);
  assert.ok(!unknown.webReport && !unknown.pendingConfirmation);
  assert.match(unknown.message, /classe.*9Z/i);
  const explicit = 'La classe 2A, pour les impayés de décembre ' + y;
  for (const result of [await chat(explicit, school.conversationId), await chat(explicit)]) {
    assert.equal(result.webReport?.kind, 'payments', result.message);
    assert.equal(result.webReport?.highlight, '262,75 DT');
    assert.deepEqual(result.webReport?.rows, narrowedBill.webReport.rows);
    assert.deepEqual(result.webReport?.metrics?.map(metric => metric.value), ['1','1','2']);
  }
  const partials = await chat('Paiements partiels de décembre ' + y);
  const onlyPartial = await chat('W ken fi 2A bark ?', partials.conversationId);
  assert.equal(onlyPartial.webReport?.rows.length, 1, onlyPartial.message);
  assert.equal(onlyPartial.webReport?.highlight, '62,75 DT');
  const noContext = await chat('W ken 2A ?');
  assert.ok(!noContext.webReport && !noContext.executedTool);
  assert.match(noContext.message, /classe/);
  const students = await chat('Les élèves de 1A', school.conversationId);
  assert.equal(students.executedTool, 'get_students');
  const switched = await chat('W ken 2A ?', school.conversationId);
  assert.equal(switched.executedTool, 'get_students');
  assert.equal(switched.webReport?.rows.length, 4);
  assert.equal((await chat(explicit, school.conversationId)).webReport?.highlight, '262,75 DT');
  for (const [start, follow, direct] of [
    ['Chkoun ma khalles chahriyet décembre ?', 'W fi classe 2A bark ?', 'Chkoun ma khalles chahriyet décembre fi 2A ?'],
    ['Qui n’a pas réglé les frais de décembre ?', 'Et seulement en 2A ?', 'Qui n’a pas réglé les frais de décembre en 2A ?'],
  ]) {
    const initial = await fresh(start);
    assert.equal(initial.webReport?.rows.length, 8, initial.message);
    const result = await reply(initial.conversationId, follow);
    const card = result.webReport!;
    assert.equal(card.kind, 'payments');
    assert.deepEqual(card.rows, (await fresh(direct)).webReport?.rows);
    assert.deepEqual(card.metrics?.map(metric => metric.value), ['1','1','2']);
    assert.equal(card.rows.length, 3);
    assert.equal(card.highlight, '262,75 DT');
    assert.ok(!card.rows.some(r => r.label.includes('Student0')));
    assert.equal(card.rows.find(r => r.studentId === pupils[1])?.value, 'Reste 62,75 DT');
    assert.match(card.rows.find(r => r.studentId === pupils[1])?.detail ?? '', /Versé 37,25 DT/);
    assert.match((await reply(initial.conversationId,'Combien reste-t-il à payer pour cette famille ?')).message, /quel élève/i);
    assert.equal((await reply(initial.conversationId,'Les élèves de 1A')).webReport?.rows.length, 4);
    assert.equal((await fresh(follow)).webReport, undefined);
  }
  const partial = await fresh('Paiements partiels de décembre');
  const family = await reply(partial.conversationId,'Combien reste-t-il à payer pour cette famille ?');
  assert.equal(family.webReport?.tuitionState, 'partial', family.message);
  assert.match(family.webReport!.title, /Student1/);
  assert.equal(family.webReport?.metrics?.at(-1)?.value, '62,75 DT');
  assert.match((await fresh('Combien reste-t-il à payer pour cette famille ?')).message, /quel élève/i);
  const orphan = await fresh("Quels élèves n'ont aucun parent associé ?");
  const narrowed = await reply(orphan.conversationId,'W fi 2A bark ?');
  assert.deepEqual(narrowed.webReport?.rows.map(r => r.studentId).sort(), [pupils[0], pupils[2]].sort());
  assert.doesNotMatch(JSON.stringify(narrowed), /hidden|phone|nationalId/);
  assert.equal((await fresh('Recherche l’élève Qzxw Inexistant')).webReport?.rows.length, 0);
  assert.match((await fresh('Planning 8Z lundi')).message, /classe unique/);
  const whole = await fresh('Combien d’élèves sont inscrits dans chaque classe ?');
  assert.deepEqual(whole.webReport?.metrics?.map(m => m.value), ['9','8','1']);
  assert.equal(whole.webReport?.rows[1].detail, 'Titulaire · Taha Fixture');
  assert.deepEqual((await fresh("Quelle classe a le plus d'élèves ?")).webReport?.rows.map(row => row.label), ['1A','2A']);
  const directory = await chat("Donne-moi la liste des enseignants de l'école");
  assert.deepEqual(directory.webReport?.rows.map(row => row.label), ['Mina Fixture', 'Taha Fixture']);
  const logged = await prisma.aIToolCall.findFirstOrThrow({ where: { conversationId: directory.conversationId, toolName: 'get_teachers' } });
  assert.doesNotMatch(JSON.stringify(logged.result), /123\.456|salary|phone|address|payroll|payments/i);
  const pay = await fresh('Salaires des enseignants de décembre');
  assert.equal(pay.executedTool, 'get_teacher_payroll', pay.message);
  assert.equal(pay.webReport?.rows.length, 2);
  assert.doesNotMatch(JSON.stringify(pay.webReport), /phone|address|hourlyRate|payments|img/i);
  const hidden = await querySchoolRecords({entity: 'payments', userType: 'TEACHER'}, { ...web, web: true });
  assert.equal(hidden.success, false);
  assert.equal((await getTeacherPayrollTool({}, { ...web, payrollRequested: true, schoolId: other })).found, false);
  assert.equal((await getTeacherPayrollTool({}, { ...web, payrollRequested: true, adminId: t1.id })).found, false);
  assert.equal((await getTeacherPayrollTool({}, web)).found, false);
  assert.equal((await runMobileAgent({ ...web, adminId: t1.id, newConversation: true, userMessage: 'Paie des enseignants' })).success, false);
  assert.equal((await runMobileAgent({ ...web, schoolId: other, conversationId: partial.conversationId, userMessage: 'Et en 2A ?' })).success, false);

  for (const [index,name] of ['Mathématiques — Exemple', 'Français — Exemple'].entries()) {
    const subject = await prisma.subject.create({ data: { schoolId, name } });
    await prisma.timetableSlot.create({ data: { schoolId, classId: group.id, day: 'MONDAY',
      subjectId: subject.id, teacherId: index ? t2.id : t1.id, slotNumber: index + 1,
      startTime: index ? '09:30' : '08:00', endTime: index ? '10:45' : '08:50' } });
  }
  const math = await chat('Qui enseigne les mathématiques en 1A ?');
  const french = await chat('Et le français ?', math.conversationId);
  assert.equal(math.webReport?.rows.length, 1);
  assert.match(math.webReport!.rows[0].detail!, /Mina/);
  assert.match(french.webReport!.rows[0].detail!, /Taha/);
  assert.doesNotMatch(french.message, /startTime|endTime|teacherId/);
  const time = 'À quelle heure Mina Fixture enseigne-t-elle à la 1A le lundi ?';
  assert.equal((await fresh(time)).webReport?.rows[0].value, '08:00 - 08:50');
  assert.match((await fresh(time.replace('Mina Fixture','Qxz Fixture'))).message, /Aucun enseignant/);
  await teacher('Mina');
  assert.match((await fresh(time)).message, /Plusieurs enseignants/);
  const hours = await chat("Combien d'heures de cours la 1A a-t-elle dans la semaine ?");
  assert.equal(hours.webReport?.highlight, '2 h 05 min');
  const series = await prisma.subject.create({ data: { schoolId, name: 'Arts' } });
  for (const day of ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY'] as const) {
    for (let i = 0; i < 3; i++) await prisma.timetableSlot.create({ data: {
      schoolId, classId: third.id, day, subjectId: series.id, teacherId: t2.id, slotNumber: i + 1,
      startTime: String(8+i).padStart(2,'0') + ':00', endTime: String(9+i).padStart(2,'0') + ':00',
    } });
  }
  const standard = await chat("Combien d'heures de cours la 3B a-t-elle dans la semaine ?");
  assert.equal(standard.webReport?.highlight, '15 h');
  assert.equal(standard.webReport?.metrics?.find(x => x.label === 'Séances')?.value, '15');
  const monday = await fresh('Planning 1A lundi');
  assert.equal(monday.webReport?.rows.length, 2);
  const elsewhere = await reply(monday.conversationId, 'Et seulement en 2A ?');
  assert.equal(elsewhere.webReport?.kind, 'timetable', elsewhere.message);
  assert.match(elsewhere.webReport!.subtitle!, /2A/);
  assert.equal(elsewhere.webReport!.rows.length, 0);
  assert.match(elsewhere.webReport!.empty!, /Aucun planning/);
  const returned = await reply(monday.conversationId, 'W fi 1A bark ?');
  assert.deepEqual(returned.webReport?.rows, monday.webReport?.rows);
  for (const prompt of ['شنوة يقراو 1A نهار الاثنين؟','Chnoua ya9raw 1A nhar thnin ?']) {
    assert.deepEqual((await fresh(prompt)).webReport?.rows, monday.webReport?.rows);
  }
  const combined = await fresh("Combien d'élèves sont en 1A et quel est leur emploi du temps lundi ?");
  assert.equal(combined.webReport?.metrics?.[0].value, '4');
  assert.equal(combined.webReport?.rows.length, 2);
  const byClass = await fresh("Quelles sont les absences enregistrées aujourd'hui, par classe ?");
  assert.equal(byClass.webReport?.rows.length, 3, byClass.message);
  assert.ok(byClass.webReport?.rows.every(row => row.value === "Appel non effectué"));
  assert.equal((await reply(byClass.conversationId, 'Et hier ?')).webReport?.rows.length, 3);
  assert.match((await fresh("Combien d'absents en 1A demain ?")).message, /à venir/);
  const today = await fresh('Absences du jour');
  assert.equal(today.webReport?.attendance?.missing, 9);
  assert.ok((await reply(today.conversationId, 'Et hier ?')).webReport?.subtitle?.includes(calendarDay('hier')!.date));
  assert.match((await reply(today.conversationId, 'Et demain ?')).message, /à venir/);
  assert.equal((await fresh('Caisse du 25 décembre 2026')).webReport?.cashDate,'2026-12-25');
  assert.equal((await fresh('Caisse du 26 décembre 2026')).webReport?.cashDate,'2026-12-26');
  assert.equal(await prisma.payment.count({ where: { schoolId } }), 2);
  assert.equal(await prisma.aIToolCall.count({ where: { conversation: { adminId }, requiresConfirm: true } }), 0);
});
