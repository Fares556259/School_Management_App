import { GoogleGenerativeAI } from '@google/generative-ai';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test, after } from 'node:test';
import prisma from '../lib/prisma';
import { runMobileAgent } from '../lib/agent/mobileAgent';
import { loadContinuation } from '../lib/agent/continuation';
import { selectStudent } from '../lib/agent/studentSelection';
import { confirmMobileAction } from '../lib/agent/mobileConfirmation';
import { enrollmentPeriods } from '../lib/studentTuitionSchedule';
import { schoolDate } from '../lib/agent/dataAccuracy';

const url = new URL(process.env.DATABASE_URL ?? 'postgresql://invalid/invalid');
assert(['localhost', '127.0.0.1'].includes(url.hostname) && url.pathname.endsWith('_test'),
  'Use a disposable localhost database ending in _test.');

after(() => prisma.$disconnect());

test('roster selection resumes typed payment across turns and prevents stale writes', async () => {
  const suffix = randomUUID();
  const context = { schoolId: 'school-' + suffix, adminId: 'admin-' + suffix, adminName: 'Synthetic Admin', language: 'fr' };
  await prisma.school.create({ data: { id: context.schoolId, subdomain: suffix, name: 'Synthetic School', updatedAt: new Date() } });
  const [year, month] = schoolDate().split('-').map(Number);
  const startYear = year - Number(month < 9);
  await prisma.institution.create({ data: { schoolId: context.schoolId, academicYear: `${startYear}-${startYear + 1}`,
    yearStart: new Date(Date.UTC(startYear, 8, 1)), yearEnd: new Date(Date.UTC(startYear + 1, 5, 30)) } });
  await prisma.admin.create({ data: { id: context.adminId, username: context.adminId, schoolId: context.schoolId, status: 'active' } });
  const level = await prisma.level.create({ data: { schoolId: context.schoolId, level: 1, tuitionFee: 170 } });
  const group = await prisma.class.create({ data: { name: '1A', capacity: 30, levelId: level.id, schoolId: context.schoolId } });
  const parentId = 'parent-' + suffix;
  await prisma.parent.create({ data: { id: parentId, username: parentId, name: 'Habib', surname: 'Synthetic',
    phone: suffix, address: '', schoolId: context.schoolId } });
  const [student] = await Promise.all(['First', 'Second'].map(surname => {
    const id = surname + '-' + suffix;
    return prisma.student.create({ data: {
      id, username: id, name: 'Adem', surname, sex: 'MALE', bloodType: '', address: '',
      levelId: level.id, classId: group.id, schoolId: context.schoolId, parentId,
    } });
  }));

  // A school-wide attendance question, a class refinement and a fresh student
  // lookup are separate scopes. No payment card should be created by any of them.
  await prisma.class.create({ data: { name: '2A', capacity: 30, levelId: level.id, schoolId: context.schoolId } });
  const web = { ...context, source: 'web' as const };
  const roll = await runMobileAgent({ ...web, newConversation: true, userMessage: 'famma absanceS?' });
  const ask = (userMessage: string) => runMobileAgent({ ...web, conversationId: roll.conversationId, userMessage });
  assert.equal(roll.webReport?.attendance?.missing, 2, roll.message);
  assert.equal((await ask('1A')).webReport?.attendance?.enrolled, 2);
  assert.equal((await ask('2A')).webReport?.attendance?.enrolled, 0);
  const tuition = await ask('adem first a paye ou pa');
  assert.equal(tuition.webReport?.kind, 'billing', tuition.message);
  assert.match(tuition.webReport!.title, /Adem First/);
  const repeat = await ask('est ce qu il a paye ce mois?');
  assert.equal(repeat.webReport?.title, tuition.webReport?.title);
  assert.equal(repeat.webReport?.subtitle, tuition.webReport?.subtitle);
  assert.notEqual(repeat.webReport?.readId, tuition.webReport?.readId);
  assert.equal((await loadContinuation(roll.conversationId, context))?.studentId, student.id);
  assert.equal(await prisma.aIToolCall.count({ where: { conversationId: roll.conversationId, requiresConfirm: true } }), 0);
  const unknown = await runMobileAgent({ ...web, newConversation: true, userMessage: "Est-ce qu'il a payé ?" });
  assert.match(unknown.message, /[Qq]uel élève/);
  assert.equal(await prisma.aIToolCall.count({ where: { conversationId: unknown.conversationId } }), 0);
  const ambiguous = await ask('Adem a payé ou pa');
  assert.equal(ambiguous.webReport?.forBilling, true);
  assert.equal(ambiguous.webReport?.rows.length, 2);
  assert.equal((await loadContinuation(roll.conversationId, context))?.studentId, undefined);

  // Reproduce the previous version's cancelled card. Only its verified student
  // can be reused, never its amount, method, status or approval.
  const draftTurn = await runMobileAgent({ ...web, newConversation: true, userMessage: 'Adem First a payé 10 DT' });
  assert.ok(!Array.isArray(draftTurn.pendingConfirmation));
  const cardId = draftTurn.pendingConfirmation?.toolCallId;
  assert.ok(cardId, draftTurn.message);
  assert.equal((await confirmMobileAction({ ...context, toolCallId: cardId, action: 'cancel' })).actionStatus, 'REJECTED');
  const afterCancel = await runMobileAgent({ ...web, conversationId: draftTurn.conversationId, userMessage: 'est ce qu il a paye ce mois?' });
  assert.equal(afterCancel.webReport?.title, tuition.webReport?.title, afterCancel.message);
  assert.equal(afterCancel.webReport?.tuitionState, tuition.webReport?.tuitionState);
  assert.equal((await loadContinuation(draftTurn.conversationId, context))?.intent, 'read');
  assert.equal((await prisma.aIToolCall.findUniqueOrThrow({ where: { id: cardId } })).status, 'REJECTED');
  assert.equal(await prisma.payment.count({ where: { schoolId: context.schoolId } }), 0);

  const mobileStatus = await runMobileAgent({ ...context, newConversation: true, userMessage: 'Adem First a paye ou pa' });
  assert.equal(mobileStatus.executedTool, 'get_student_billing', mobileStatus.message);
  const mobileRepeat = await runMobileAgent({ ...context, conversationId: mobileStatus.conversationId,
    userMessage: 'est ce qu il a paye ce mois?' });
  assert.equal(mobileRepeat.executedTool, 'get_student_billing', mobileRepeat.message);
  assert.equal((await loadContinuation(mobileStatus.conversationId, context))?.studentId, student.id);
  assert.equal(await prisma.aIToolCall.count({ where: { conversationId: mobileStatus.conversationId, requiresConfirm: true } }), 0);

  const yesterday = await runMobileAgent({ ...context, source: 'web', newConversation: true, userMessage: 'caisse hier' });
  assert.equal(yesterday.executedTool, 'get_daily_caisse');
  assert.equal(yesterday.webReport?.cashDate, schoolDate(new Date(Date.now() - 86400000)));
  const unpaid = await runMobileAgent({ ...context, source: 'web', newConversation: true, userMessage: 'Chkoun ma khallasch fi 1a' });
  assert.equal(unpaid.executedTool, 'get_payments');
  assert.equal(unpaid.webReport?.rows.length, 2, unpaid.message);
  // Preserve the verified class even on a day without published slots.
  const calendar = await runMobileAgent({ ...context, source: 'web', newConversation: true, userMessage: 'Planning 1A' });
  assert.equal(calendar.executedTool, 'get_class_timetable');
  assert.equal((await loadContinuation(calendar.conversationId, context))?.classId, group.id);

  const transport = await prisma.studentCharge.create({ data: {
    schoolId: context.schoolId, studentId: student.id, kind: 'TRANSPORT',
    academicYear: `${startYear}-${startYear + 1}`, period: schoolDate().slice(0,7), amount: 60, dueDate: new Date(),
  } });
  for (const source of ['web', 'mobile'] as const) {
    const split = await runMobileAgent({ ...context, source, newConversation: true,
      userMessage: 'Adem First khalasni 200 dinars, 150 scolarité w 50 transport par chèque' });
    const follow = (userMessage: string) => runMobileAgent({ ...context, source, conversationId: split.conversationId, userMessage });
    const current = () => loadContinuation(split.conversationId, context);
    const initial = await current();
    assert.equal(initial?.amount, 200, split.message);
    assert.equal(initial?.paymentMethod, 'Chèque');
    assert.ok(initial?.proposalId);
    await follow('Lé transport 99 bark.');
    assert.equal((await current())?.proposalId, initial.proposalId);
    const corrected = await follow('Lé transport 40 bark.');
    const revised = await current();
    assert.equal(revised?.amount, 190, corrected.message);
    assert.equal(revised?.paymentMethod, 'Chèque');
    assert.equal(revised?.studentId, student.id);
    assert.equal(revised?.phase, 'awaiting_confirmation');
    assert.deepEqual(revised?.items?.map(i => [i.kind, i.amount]), [['TUITION', 150], ['TRANSPORT', 40]]);
    assert.notEqual(revised?.proposalId, initial.proposalId);
    assert.equal((await prisma.aIToolCall.findUniqueOrThrow({ where: { id: initial.proposalId } })).status, 'REJECTED');
    await follow('annule');
    assert.equal((await current())?.phase, 'cancelled');
  }
  assert.equal((await prisma.studentCharge.findUniqueOrThrow({ where: { id: transport.id } })).paidAmount, 0);
  await prisma.studentCharge.delete({ where: { id: transport.id } });

  // Pasted test steps must update a single reviewable enrollment. No student
  // is created by a name, a fee correction, a stale card or a cancellation.
  for (const source of ['web', 'mobile'] as const) {
    const start = await runMobileAgent({ ...context, source, newConversation: true, userMessage: 'famma eleve jdid bech n9aydou' });
    const { conversationId } = start;
    const next = (userMessage: string) => runMobileAgent({ ...context, source, conversationId, userMessage });
    const currentDraft = () => loadContinuation(conversationId, context);
    const pending = () => prisma.aIToolCall.count({ where: { conversationId, requiresConfirm: true, status: 'PENDING' } });
    const initial = await currentDraft();
    assert.equal(initial?.phase, 'awaiting_enrollment');
    const reply = await next('- Sami Ben Ali');
    assert.match(reply.message, /classe/);
    assert.deepEqual((await currentDraft())?.operation?.args, { name: 'Sami', surname: 'Ben Ali' });
    assert.equal(await pending(), 1);
    await next('ولد');
    const unassigned = await currentDraft();
    assert.equal(unassigned?.phase, 'awaiting_confirmation');
    assert.equal(unassigned?.operation?.args.sex, 'MALE');
    await next('1A');
    await next('frais mensuel 180 dt');
    await next('septembre gratuit');
    const ready = await currentDraft();
    assert.equal(ready?.phase, 'awaiting_confirmation');
    assert.deepEqual(ready?.operation?.args, { name: 'Sami', surname: 'Ben Ali', sex: 'MALE', className: '1A',
      customTuition: 180, tuitionOverrides: [{ period: enrollmentPeriods()[0], amount: 0 }] });
    assert.equal(await pending(), 1);
    assert.equal((await confirmMobileAction({ ...context, toolCallId: unassigned!.proposalId!,
      reviewFingerprint: unassigned!.proposalFingerprint, action: 'confirm' })).actionStatus, 'REJECTED');
    for (const invalid of ['99Z', 'frais mensuels -30 DT', 'septembre 1999 gratuit']) {
      assert.equal((await next(invalid)).widget?.type, 'action_card', invalid);
      assert.equal((await currentDraft())?.proposalId, ready?.proposalId);
    }
    await next('- septembre 95,500 DT');
    assert.deepEqual((await currentDraft())?.operation?.args.tuitionOverrides, [{ period: enrollmentPeriods()[0], amount: 95.5 }]);
    assert.match((await next('- annule')).message, /annulée/);
    assert.equal((await currentDraft())?.phase, 'cancelled');
    assert.equal(await pending(), 0);
    assert.equal(await prisma.student.count({ where: { schoolId: context.schoolId, name: 'Sami' } }), 0);
  }

  const enrollment = await runMobileAgent({ ...context, newConversation: true, userMessage: 'Bch n9ayed tlmid jdid esmou Sami ya9ra 1a' });
  const enroll = (userMessage: string) => runMobileAgent({ ...context, conversationId: enrollment.conversationId, userMessage });
  assert.match((await enroll('1a')).message, /nom de famille/);
  assert.match((await enroll('Benali')).message, /sexe/);
  assert.match((await enroll('oui')).message, /sexe/);
  const originalFetch = globalThis.fetch;
  const previousUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const previousKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const beforeContact = await loadContinuation(enrollment.conversationId, context);
  try {
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://storage-fixture.invalid';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'synthetic-test-token';
    globalThis.fetch = async request => {
      assert.match(String(request), /^https:\/\/storage-fixture\.invalid\/storage\/v1\/object\/uploads\//);
      return new Response(JSON.stringify({ Key: 'uploads/synthetic.png' }), { status: 200 });
    };
    const contact = await runMobileAgent({ ...context, conversationId: enrollment.conversationId,
      userMessage: 'Son père est Habib Synthetic et ça photo', imageBase64: 'iVBORw0KGgo=', imageMimeType: 'image/png' });
    assert.equal(contact.widget?.type, 'action_card');
    const enriched = await loadContinuation(enrollment.conversationId, context);
    assert.notEqual(enriched?.proposalId, beforeContact?.proposalId);
    assert.equal(enriched?.operation?.args.parentNameOrPhone, parentId);
    assert.match(String(enriched?.operation?.args.img), /enrollment_photo\.png$/);
    assert.equal((await prisma.aIToolCall.findUnique({ where: { id: beforeContact!.proposalId! } }))?.status, 'REJECTED');
    assert.equal(await prisma.student.count({ where: { schoolId: context.schoolId, name: 'Sami' } }), 0);
  } finally {
    globalThis.fetch = originalFetch;
    if (previousUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = previousUrl;
    if (previousKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = previousKey;
  }
  const enrollmentProposal = await enroll('garçon');
  assert.equal(enrollmentProposal.widget?.type, 'action_card');
  const enrollmentState = await loadContinuation(enrollment.conversationId, context);
  assert.equal(enrollmentState?.phase, 'awaiting_confirmation');
  assert.deepEqual(enrollmentState?.operation?.args, { name: 'Sami', surname: 'Benali', className: '1A', sex: 'MALE',
    parentNameOrPhone: parentId, img: enrollmentState?.operation?.args.img });
  const review = await runMobileAgent({ ...context, conversationId: enrollment.conversationId,
    userMessage: 'Je confirmz', imageBase64: 'unused-review-attachment' });
  assert.equal(review.widget?.type, 'action_card');
  assert.equal((await loadContinuation(enrollment.conversationId, context))?.proposalId, enrollmentState?.proposalId);
  assert.equal(await prisma.student.count({ where: { schoolId: context.schoolId, name: 'Sami' } }), 0);
  assert.match((await enroll('annule')).message, /annulée/);
  assert.equal(await prisma.student.count({ where: { schoolId: context.schoolId, name: 'Sami' } }), 0);

  const form = await runMobileAgent({ ...context, newConversation: true,
    userMessage: 'Aslema bech n9ayed Meriem Benali 1a' });
  assert.equal(form.widget?.type, 'action_card');
  const formState = await loadContinuation(form.conversationId, context);
  assert.equal(formState?.phase, 'awaiting_enrollment');
  assert.deepEqual(formState?.operation?.args, { name: 'Meriem', surname: 'Benali', className: '1A' });
  const decision = { ...context, toolCallId: formState!.proposalId!, action: 'confirm' as const,
    reviewFingerprint: formState!.proposalFingerprint! };
  assert.equal((await confirmMobileAction(decision)).success, false);
  assert.equal((await confirmMobileAction({ ...decision, schoolId: 'foreign',
    updatedArgs: { sex: 'FEMALE' } })).success, false);
  const savedForm = await confirmMobileAction({ ...decision, updatedArgs: {
    sex: 'FEMALE', birthday: '2018-10-12', parentNameOrPhone: parentId, customTuition: 0, tuitionOverrides: [{ period: `${startYear}-09`, amount: 0 }],
  } });
  assert('proposal' in savedForm && savedForm.proposal);
  assert.equal(await prisma.student.count({ where: { schoolId: context.schoolId, name: 'Meriem' } }), 0);
  const staleForm = await confirmMobileAction(decision);
  assert('reviewRequired' in staleForm && staleForm.reviewRequired);
  const created = await confirmMobileAction({ ...decision, reviewFingerprint: savedForm.proposal.reviewFingerprint });
  assert.equal(created.actionStatus, 'EXECUTED');
  assert.equal((await confirmMobileAction({ ...decision, reviewFingerprint: savedForm.proposal.reviewFingerprint })).actionStatus, 'EXECUTED');
  const students = await prisma.student.findMany({ where: { schoolId: context.schoolId, name: 'Meriem' } });
  assert.equal(students.length, 1);
  assert.deepEqual(students[0].tuitionOverrides, { [`${startYear}-09`]: 0 });
  assert.deepEqual([students[0].classId, students[0].sex, students[0].parentId], [group.id, 'FEMALE', parentId]);

  const opening = await runMobileAgent({ ...context, newConversation: true, userMessage: 'Adem khales lyoma' });
  const { conversationId } = opening;
  const send = (userMessage: string) => runMobileAgent({ ...context, conversationId, userMessage });
  const state = () => loadContinuation(conversationId, context);
  const lookup = await state();
  assert.equal(lookup?.phase, 'awaiting_entity');
  assert(lookup.readId);
  const read = await prisma.aIToolCall.findUniqueOrThrow({ where: { id: lookup.readId } });
  assert.equal(read.toolName, 'get_students');
  assert.equal((read.result as { total: number }).total, 2);
  assert.equal(await loadContinuation(conversationId, { ...context, schoolId: 'foreign' }), null);
  assert.equal((await send('classes')).executedTool, 'get_classes');
  assert.equal((await state())?.selectionReadId, lookup.readId);
  assert.equal((await send('reprends')).evidence?.toolCallId, lookup.readId);
  const selection = await selectStudent({ readId: lookup.readId, studentId: student.id, task: 'profile' }, context);
  assert.equal(selection.success, true);
  assert.deepEqual(await state().then(s => [s?.intent, s?.phase, s?.studentId, s?.parentId, s?.classId]),
    ['payment', 'awaiting_amount', student.id, parentId, group.id]);

  await send('١٠٠');
  const amount = await state();
  assert.equal(amount?.amount, 100);
  assert.equal(amount.phase, 'awaiting_confirmation');
  await send('finalement ١٢٠ دينار');
  assert.equal((await state())?.amount, 120);
  assert.equal(await prisma.aIToolCall.findUnique({ where: { id: amount.proposalId! } }).then(call => call?.status), 'REJECTED');
  await send('w octobre');
  assert.match((await state())?.period ?? '', /-10$/);
  const guardian = await send('son père');
  assert(guardian.success);
  assert.equal((await state())?.action, 'record_parent_payment');
  await send('lui');
  assert.equal((await state())?.action, 'record_payment');
  await send('120');
  const old = await state();
  const interruption = await send('classes');
  assert.equal(interruption.executedTool, 'get_classes');
  assert.equal((await state())?.phase, 'paused');
  const stale = await confirmMobileAction({ ...context, toolCallId: old!.proposalId!, action: 'confirm' });
  assert.equal(stale.actionStatus, 'REJECTED');

  await send('reprends');
  const resumed = await state();
  assert(resumed?.period && resumed.proposalId);
  assert.equal(resumed.amount, 120);
  const reviewed = await send('oui');
  const card = reviewed.pendingConfirmation;
  assert(card && !Array.isArray(card));
  assert.equal(card.toolCallId, resumed.proposalId);
  assert.equal(await prisma.payment.count({ where: { studentId: student.id } }), 0);
  const confirmation = { ...context, toolCallId: card.toolCallId, reviewFingerprint: card.reviewFingerprint, action: 'confirm' as const };
  // Revalidate the year even if it was cleared after the administrator received the card.
  const school = { schoolId: context.schoolId };
  await prisma.institution.update({ where: school, data: { academicYear: '' } });
  const blocked = await confirmMobileAction(confirmation);
  assert.equal(blocked.success, false);
  assert.match(blocked.message, /année scolaire valide/);
  assert.equal(await prisma.payment.count({ where: school }), 0);
  await prisma.institution.update({ where: school, data: { academicYear: `${startYear}-${startYear + 1}` } });
  const competing = await Promise.all([confirmMobileAction(confirmation), confirmMobileAction(confirmation)]);
  assert(competing.some(result => result.actionStatus === 'EXECUTED'), JSON.stringify(competing));
  const payments = await prisma.payment.findMany({ where: { studentId: student.id } });
  assert.equal(payments.length, 1);
  assert.equal(payments[0].amount, 120);
  assert.equal(payments[0].month, 10);
  assert.equal(schoolDate(payments[0].paidAt!), schoolDate());
  assert.equal(await prisma.payment.count({ where: { schoolId: context.schoolId } }), 1);
  assert.equal((await state())?.phase, 'completed');

  const parentSearch = await runMobileAgent({ ...context, newConversation: true, userMessage: 'cherche parent 7abib' });
  assert.equal(parentSearch.executedTool, 'get_parents');
  assert.equal((await loadContinuation(parentSearch.conversationId, context))?.parentId, parentId);
  const classSearch = await runMobileAgent({ ...context, newConversation: true, userMessage: 'cherche classe قسم أولى أ' });
  assert.equal(classSearch.executedTool, 'get_classes');
  assert.equal((await loadContinuation(classSearch.conversationId, context))?.classId, group.id);

  const next = await runMobileAgent({ ...context, newConversation: true, userMessage: 'Adem' });
  const nextState = await loadContinuation(next.conversationId, context);
  assert(nextState?.readId);
  const profile = await selectStudent({ readId: nextState.readId, studentId: student.id, task: 'profile' }, context);
  assert.equal(profile.success, true);
  const sendNext = (userMessage: string) => runMobileAgent({ ...context, conversationId: next.conversationId, userMessage });
  assert.equal((await sendNext('son père')).executedTool, 'get_parents');
  assert.equal((await sendNext('lui')).executedTool, 'get_student_profile');
  const originalModel = GoogleGenerativeAI.prototype.getGenerativeModel;
  const originalKey = process.env.GEMINI_API_KEY;
  const originalFlag = process.env.HNIA_EXPERIMENT_STRUCTURED_INTENT;
  process.env.GEMINI_API_KEY = 'synthetic-model-fixture';
  try {

    process.env.HNIA_EXPERIMENT_STRUCTURED_INTENT = '1';
    let nativeCalls = 0;
    let structuredCalls = 0;
    let invalid = false;
    GoogleGenerativeAI.prototype.getGenerativeModel = ((params: any) => {
      if (params.generationConfig?.responseMimeType === 'application/json') return {
        generateContent: async () => {
          structuredCalls++;
          const value = invalid ? { intent: 'attendance', target: 'verified_context', studentId: 'foreign' }
            : { intent: 'grades', target: 'verified_context' };
          return { response: { text: () => JSON.stringify(value) } };
        },
      };
      return { startChat: () => ({ sendMessage: async () => {
        nativeCalls++;
        return { response: { text: () => '', functionCalls: () => [
          { name: 'get_student_attendance_history', args: { studentNameOrId: '$student' } },
        ] } };
      } }) };
    }) as unknown as typeof originalModel;
    assert.equal((await sendNext('Et ses notes du deuxième trimestre ?')).executedTool, 'get_student_grades');
    assert.equal(nativeCalls + structuredCalls, 0);
    assert.equal((await sendNext('Affiche ses notes du trimestre')).executedTool, 'get_student_grades');
    assert.equal(structuredCalls, 1);
    assert.equal(nativeCalls, 0);
    invalid = true;
    assert.equal((await sendNext('Montre l’historique de ses absences')).executedTool, 'get_student_attendance_history');
    assert.equal(structuredCalls, 2);
    assert.equal(nativeCalls, 1);
    assert.equal(await prisma.payment.count({ where: { schoolId: context.schoolId } }), 1);
    delete process.env.HNIA_EXPERIMENT_STRUCTURED_INTENT;
    const verified = await loadContinuation(next.conversationId, context);
    assert.equal(verified?.studentId, student.id);
    const attendanceRead = await prisma.aIToolCall.findUnique({ where: { id: verified!.readId! } });
    assert.equal((attendanceRead?.arguments as { studentNameOrId: string })?.studentNameOrId, student.id);
    GoogleGenerativeAI.prototype.getGenerativeModel = (() => ({
      startChat: () => ({ sendMessage: async () => { throw Object.assign(new Error('Synthetic outage'), { status: 503 }); } }),
    })) as unknown as typeof originalModel;
    const failure = await sendNext('Explique les options de suivi des absences dans notre école');
    assert.equal(failure.error, 'AI_GENERATION_FAILED');
    assert(!failure.pendingConfirmation);
    assert.equal((await sendNext('classes')).executedTool, 'get_classes', 'Verified shortcuts keep working during the outage.');
    await sendNext('fiche de l’élève ' + student.id);
  } finally {
    GoogleGenerativeAI.prototype.getGenerativeModel = originalModel;
    if (originalFlag === undefined) delete process.env.HNIA_EXPERIMENT_STRUCTURED_INTENT;
    else process.env.HNIA_EXPERIMENT_STRUCTURED_INTENT = originalFlag;
    if (originalKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = originalKey;
  }

  for (const cancel of ['non', 'annule']) {
    const draft = await sendNext('Elle a payé 10 DT');
    const pending = draft.pendingConfirmation;
    assert(pending && !Array.isArray(pending));
    await sendNext(cancel);
    assert.equal((await loadContinuation(next.conversationId, context))?.phase, 'cancelled');
    const rejected = await confirmMobileAction({ ...context, toolCallId: pending.toolCallId, reviewFingerprint: pending.reviewFingerprint, action: 'confirm' });
    assert.equal(rejected.actionStatus, 'REJECTED');
    await sendNext('fiche de l’élève ' + student.id);
  }
  const expired = await sendNext('Elle a payé 10 DT');
  const expiringCard = expired.pendingConfirmation;
  assert(expiringCard && !Array.isArray(expiringCard));
  await prisma.aIToolCall.update({ where: { id: expiringCard.toolCallId }, data: { createdAt: new Date(Date.now() - 31 * 60_000) } });
  const expiry = await confirmMobileAction({ ...context, toolCallId: expiringCard.toolCallId,
    reviewFingerprint: expiringCard.reviewFingerprint, action: 'confirm' });
  assert.equal(expiry.actionStatus, 'EXPIRED');
  const family = await sendNext('Parent ' + parentId + ' a payé ٢٠ DT');
  const familyCard = family.pendingConfirmation;
  assert(familyCard && !Array.isArray(familyCard), family.message);
  assert.equal(familyCard.arguments?.parentNameOrId, parentId);
  assert.equal(familyCard.toolName, 'record_parent_payment');
  const familyWrite = await confirmMobileAction({ ...context, toolCallId: familyCard.toolCallId,
    reviewFingerprint: familyCard.reviewFingerprint, action: 'confirm' });
  assert.equal(familyWrite.actionStatus, 'EXECUTED');
  const expense = await sendNext('Chrina pc b 18 DT');
  const expenseCard = expense.pendingConfirmation;
  assert(expenseCard && !Array.isArray(expenseCard), expense.message);
  assert.equal((await loadContinuation(next.conversationId, context))?.operation?.name, 'add_expense');
  await sendNext('classes');
  const previousExpense = await confirmMobileAction({ ...context, toolCallId: expenseCard.toolCallId,
    reviewFingerprint: expenseCard.reviewFingerprint, action: 'confirm' });
  assert.equal(previousExpense.actionStatus, 'REJECTED');
  await sendNext('reprends');
  const updatedExpense = await sendNext('finalement 22');
  const revised = updatedExpense.pendingConfirmation;
  assert(revised && !Array.isArray(revised));
  assert.equal(revised.arguments?.amount, 22);
  const foreignExpense = await confirmMobileAction({ ...context, schoolId: 'foreign-school', toolCallId: revised.toolCallId,
    reviewFingerprint: revised.reviewFingerprint, action: 'confirm' });
  assert.equal(foreignExpense.success, false);
  const postedExpense = await confirmMobileAction({ ...context, toolCallId: revised.toolCallId,
    reviewFingerprint: revised.reviewFingerprint, action: 'confirm' });
  assert.equal(postedExpense.actionStatus, 'EXECUTED');
  const expenses = await prisma.expense.findMany({ where: { schoolId: context.schoolId } });
  assert.deepEqual(expenses.map(row => row.amount), [22]);
  const revenue = await prisma.income.aggregate({ where: { schoolId: context.schoolId }, _sum: { amount: true } });
  assert.equal(revenue._sum.amount, 140);
});
