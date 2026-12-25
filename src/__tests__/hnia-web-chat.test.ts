import test from 'node:test';
import assert from 'node:assert/strict';
import { startEnrollment, updateEnrollment } from '../lib/agent/enrollmentDraft';
import { getExactSchoolRead } from '../lib/agent/schoolRead';
import { attendanceLookup } from '../lib/agent/webAttendance';
import { buildWebReport, cashReportDay } from '../lib/agent/webReports';
import { calendarDay } from '../lib/agent/schoolCalendar';
import { calendarClarification, schoolFollowup, tuitionPeriod } from '../lib/agent/webReadQueries';
import { paymentQuestion, tuitionQuestion, verifiedBillingSubject } from '../lib/agent/webBilling';
import { getNamedPaymentDraft, getPronounPayment } from '../lib/agent/paymentDraft';
import { schoolDate, needsFreshSchoolData } from '../lib/agent/dataAccuracy';
import { unverifiedRoster, webText } from '../lib/agent/webText';

test('school intent survives Derja, typos and abbreviated class replies', () => {
  assert.deepEqual(startEnrollment('famma eleve jdid bech n9Aydou'), {});
  assert.deepEqual(updateEnrollment({}, 'Sami Test'), { name: 'Sami', surname: 'Test' });
  assert.equal(updateEnrollment({}, 'liste des classes'), null);
  assert.equal(updateEnrollment({}, 'Impayés du mois'), null);
  assert.equal(attendanceLookup('absance fares')?.query, 'fares');
  assert.deepEqual(attendanceLookup('1A', 'fares'), { query: 'fares', className: '1A' });
  assert.equal(attendanceLookup('Absences du jour'), undefined);
  assert.equal(attendanceLookup('1A'), undefined);
  assert.equal(getExactSchoolRead('classe 1A')?.name, 'get_students');
});

test('class results exclude technical and personal metadata', () => {
  const report = buildWebReport('get_students', { className: '1A' }, {
    total: 1, students: [{ id: 'abc', fullName: 'يوسف Test', class: '1A', address: 'private', nationalId: 'private', createdAt: 'private' }],
  }, 'test-read');
  assert.equal(report?.title, 'Classe 1A');
  assert.deepEqual(report?.rows, [{ label: 'يوسف Test', studentId: 'abc', detail: '1A' }]);
  assert.doesNotMatch(JSON.stringify(report), /private|className|createdAt/);
  assert.equal(buildWebReport('get_students', {}, { error: 'failed' }, 'test-read'), undefined);
});

test('monthly balances keep outstanding amounts, paid counts and actionable student ids', () => {
  const report = buildWebReport('get_payments', { status: 'UNPAID' }, {
    totalOutstanding: 1050, overview: { paidCount: 6, unpaidCount: 6, partialCount: 0 },
    records: [{ studentId: 's1', studentName: 'Lina', class: '1A', dueAmount: 170, parentPhone: 'private' }],
  }, 'read');
  assert.equal(report?.highlight?.replace(/\s/g,''), '1050DT');
  assert.equal(report?.rows[0].value, '170 DT');
  assert.equal(report?.rows[0].studentId, 's1');
  assert.doesNotMatch(JSON.stringify(report), /private/);
  const empty = buildWebReport('get_daily_caisse', {}, { summary: { netCashBalance: 0 } }, 'test');
  assert.equal(empty?.highlight, '0 DT');
});

test('daily cash reports expose only original receipt references and a verified calendar day', () => {
  const subtitle = 'vendredi 25 décembre 2026';
  const report = buildWebReport('get_daily_caisse', {}, {
    date: subtitle, cashDate: '2026-12-25', summary: { netCashBalance: 11 },
    incomesDetail: [
      { title: 'Tuition', category: 'Tuition', amount: 11, receiptId: 'r-1', referenceId: 'private' },
      { title: 'Tuition', category: 'Tuition', amount: 11, receiptId: 'r-2' },
      { title: 'Manual', amount: 11 }, { title: 'Invalid', amount: 11, receiptId: '../private' },
    ],
    expensesDetail: [{ title: 'Expense', amount: 33, receiptId: 'r-1' }],
  }, 'test')!;
  assert.deepEqual(report.rows.map(r => r.receiptId), ['r-1', 'r-2', undefined, undefined, undefined]);
  assert.doesNotMatch(JSON.stringify(report), /private/);
  assert.equal(cashReportDay(report), '2026-12-25');
  const old = { ...report, cashDate: undefined };
  assert.equal(cashReportDay(old), '2026-12-25');
  assert.equal(cashReportDay({ ...old, subtitle: 'lundi 1 février 2027' }), '2027-02-01');
  assert.equal(cashReportDay({ ...old, subtitle: 'mardi 1 février 2027' }), undefined);
  assert.equal(cashReportDay({ ...old, subtitle: 'aujourd’hui' }), undefined);
  assert.equal(cashReportDay({ ...report, cashDate: '2026-02-29' }), undefined);
  assert.equal(cashReportDay({ ...report, title: 'Bilan financier' }), undefined);
});

test('old web replies no longer show raw metadata and Telegram formatting', () => {
  const result = webText('🔴 **Total restant dû ** • className: 1A · address: Exemple · createdAt: 2026-12-01T04:57:56.911Z · parent: Hana');
  assert.doesNotMatch(result, /className|address|createdAt|2026|🔴/);
  assert.match(result, /\*\*Total restant dû\*\*\n\nClasse · 1A/);
});

test('ordinary French class phrasing gets the same scoped read as a class shortcut', () => {
  for (const question of ['les eleves de 1A', 'Les élèves de la classe 1A ?', 'les eleves en 1 a',
    'montre-moi les élèves de 1A stp', 'la liste des eleves de 1A', 'students in class 1A', 'تلاميذ القسم 1A']) {
    assert.deepEqual(getExactSchoolRead(question), { name: 'get_students', args: { className: '1A', offset: 0, limit: 100 } }, question);
    assert(needsFreshSchoolData(question));
  }
  assert.notEqual(getExactSchoolRead('les eleves absents de 1A')?.args.className, '1A');
  assert(needsFreshSchoolData('les eleves absents de 1A'));
  assert(needsFreshSchoolData('les eleves inscrits chez nous'));
  assert(needsFreshSchoolData('Sami Test a paye?'));
  assert.equal(unverifiedRoster('les eleves de 1A', 'Voici les élèves de la classe **1A**\n- **Nom Exemple** (1A)'), '1A');
  assert.equal(unverifiedRoster('les eleves de 1A', 'Classe inconnue.'), undefined);
});

test('a named status question is a read while a payment statement remains a proposal', () => {
  for (const q of ['Sami Test a paye?', 'Sami Test a payé ?', 'Est-ce que Sami Test a payé',
    'Sami Test a-t-il payé ce mois ?', 'Sami Test khales?', 'Sami Test a payé ou pas ?']) {
    assert.equal(paymentQuestion(q), 'Sami Test', q);
  }
  assert.equal(paymentQuestion('يوسف Exemple 6 a paye?'), 'يوسف Exemple 6');
  for (const text of ['Qui a payé ?', 'Sami Test a payé', 'Sami Test a payé 50 DT', 'Sami Test khalesni', 'Sami a payé 20 DT en mars ?']) {
    assert.equal(paymentQuestion(text), undefined, text);
  }
});

test('spoken payment questions stay read-only with dropped punctuation and apostrophes', async () => {
  const current = schoolDate().slice(0, 7);
  const context = { schoolId: 'unused', adminId: 'unused', adminName: 'Test', language: 'fr' };
  for (const q of ['Sami Test a paye ou pa', 'Sami Test a payé, ou non ?', 'Sami Test khales walla lé', 'Sami Test khalesni ou pa',
    'est ce que Sami Test a réglé ou pas', 'Sami Test a payé ou pas ce mois ?']) {
    assert.equal(paymentQuestion(q), 'Sami Test', q);
    assert.equal(await getNamedPaymentDraft(q, context), null, q);
  }
  for (const q of ['est ce qu il a paye ce mois?', "Est-ce qu'il a payé ce mois-ci", 'est ce qu’il a payé ce mois ?',
    'il a payé ce mois ou pa', 'a-t-il payé ce mois ?']) {
    assert.deepEqual(tuitionQuestion(q), { name: 'il', period: current }, q);
    assert.equal(getPronounPayment(q), null, q);
    assert.equal(await getNamedPaymentDraft(q, context), null, q);
  }
  assert.deepEqual(tuitionQuestion('Et est ce qu elle a payé en janvier 2027 ?'), { name: 'elle', period: '2027-01' });
  assert.deepEqual(tuitionQuestion('Elle a payé ou pas en novembre 2026'), { name: 'Elle', period: '2026-11' });
  assert.equal(paymentQuestion('Sami Wala a payé ?'), 'Sami Wala');
  assert.equal(paymentQuestion('Sami Wala a payé'), undefined);
  assert.equal(paymentQuestion('Sami Test a réglé par chèque'), undefined);
  assert.equal(getPronounPayment('il a payé 20 DT'), 'a payé 20 DT');
});

test('a pronoun needs a current, single-student source', () => {
  const state = { intent: 'payment', phase: 'cancelled', action: 'record_payment', version: 1,
    proposalId: 'card', studentId: 'student', expiresAt: Date.now() + 30000 } as const;
  assert.equal(verifiedBillingSubject(state), 'student');
  assert.equal(verifiedBillingSubject({ ...state, expiresAt: Date.now() - 1 }), undefined);
  assert.equal(verifiedBillingSubject({ ...state, action: 'record_parent_payment' }), undefined);
  assert.equal(verifiedBillingSubject({ ...state, phase: 'awaiting_entity' }), undefined);
  assert.equal(verifiedBillingSubject({ ...state, phase: 'failed' }), undefined);
  assert.equal(verifiedBillingSubject(null), undefined);
});

test('short attendance requests can be narrowed by class, preserving the verified day', () => {
  for (const q of ['famma absanceS?', 'fama des absences ?', 'famma absence', 'Absances ?', 'les absents ?']) {
    const roll = schoolFollowup(q);
    assert.deepEqual(roll, { name: 'get_attendance', args: { date: schoolDate() } }, q);
    assert.deepEqual(schoolFollowup('1A', roll), { name: 'get_attendance', args: { className: '1A', date: schoolDate() } });
  }
  assert.deepEqual(schoolFollowup('famma absances hier en 1B ?')?.args, { className: '1B', date: calendarDay('hier')!.date });
  assert.equal(schoolFollowup('absance Sami'), undefined);
  assert.equal(schoolFollowup('marque Sami absent en 1A'), undefined);
  assert.equal(schoolFollowup('famma absances ce mois ?'), undefined);
});

test('current tuition distinguishes full, partial, unpaid and missing charges', () => {
  const args = { kind: 'TUITION', period: '2026-12' };
  for (const [paid, due, label] of [[0, 170, 'Non payée'], [20, 150, 'Partiellement payée'], [170, 0, 'Payée']] as const) {
    const card = buildWebReport('get_student_billing', args, { beneficiary: 'Test', rows: [{ ...args, paid, due }] }, 'id');
    assert.equal(card?.metrics?.[0].value, label);
    assert.equal(card?.metrics?.[2].value, due + ' DT');
    assert.equal(card?.settled, due === 0);
  }
  const missing = buildWebReport('get_student_billing', args, { beneficiary: 'Test', rows: [] }, 'id');
  assert.equal(missing?.metrics?.[0].value, 'Aucune échéance trouvée');
  assert.equal(missing?.settled, true);
});

test('monthly tuition questions and follow-ups preserve the requested school month', () => {
  for (const q of ['Sami a payé en novembre 2026 ?', 'Est-ce que Sami a payé pour novembre 2026', 'Sami khales novembre 2026 ?']) {
    assert.deepEqual(tuitionQuestion(q), { name: 'Sami', period: '2026-11' }, q);
  }
  assert.deepEqual(tuitionQuestion('علي خلص في جانفي 2027 ؟'), { name: 'علي', period: '2027-01' });
  assert.equal(tuitionPeriod('Et en janvier ?', '2026-12'), '2027-01');
  assert.equal(tuitionPeriod('w septembre', '2027-02'), '2026-09');
  assert.equal(tuitionPeriod('novembre 2025', '2026-12'), '2025-11');
  assert.equal(tuitionPeriod('Et pour 2026-11 ?'), '2026-11');
  assert.equal(tuitionPeriod('Et en 2026-13 ?'), undefined);
  assert.equal(tuitionPeriod('annule'), undefined);
  assert.equal(tuitionQuestion('Sami a payé 50 DT en novembre'), undefined);
});

test('class context survives read-only tasks, month and class changes, and explicit school requests', () => {
  const roster = { name: 'get_students', args: { className: '1A' } };
  for (const message of ["qui n'a pas payé ?", 'Qui n’a pas payé ?', 'chkoun ma khalesch ?', 'شكون ما خلصش']) {
    const plan = schoolFollowup(message, roster);
    assert.equal(plan?.name, 'get_payments');
    assert.equal(plan?.args.status, 'UNPAID');
    assert.equal(plan?.args.className, '1A');
  }
  for (const [q, name] of [['Absences de la classe 1A', 'get_attendance'], ['Emploi du temps de 1A', 'get_class_timetable'],
    ["combien d’élèves en 1A ?", 'get_students'], ['9adeh eleve fi 1A', 'get_students']]) {
    assert.equal(schoolFollowup(q)?.name, name);
    assert.equal(schoolFollowup(q)?.args.className, '1A');
  }
  const paid = schoolFollowup('Qui a payé en novembre 2026 ?', roster);
  assert.deepEqual(paid, { name: 'get_payments', args: { className: '1A', status: 'PAID', year: 2026, month: 11 } });
  const other = schoolFollowup('Et en 1B ?', paid);
  assert.deepEqual(other?.args, { className: '1B', status: 'PAID', year: 2026, month: 11 });
  assert.deepEqual(schoolFollowup('Et en janvier ?', other)?.args, { className: '1B', status: 'PAID', year: 2027, month: 1 });
  assert.equal(schoolFollowup('Et en 1B ?', roster)?.args.className, '1B');
  assert.equal(schoolFollowup('Impayés du mois', roster), undefined);
  assert.equal(schoolFollowup('Absences du jour', roster), undefined);
  assert.equal(schoolFollowup('Classe 1B', paid), undefined);
  assert.equal(schoolFollowup('Encaisse 50 DT pour Lina', roster), undefined);
  assert.equal(schoolFollowup('Et en novembre ?', roster), undefined);
  assert.equal(schoolFollowup('Et en janvier ?', { name: 'get_payments', args: { studentName: 'Test' } }), undefined);
});

test('web cards distinguish draft schedules, class scopes and school totals', () => {
  const draft = buildWebReport('get_class_timetable', {}, { class: '1A', schedule: [{ isDraft: true, subject: 'Sport' }] }, 'test');
  assert.match(draft!.subtitle!, /Brouillon/);
  const stats = buildWebReport('get_school_stats', {}, { classes: 3, teachers: 2, students: 12, staff: 1, parents: 10 }, 'test');
  assert.equal(stats?.metrics?.[0].value, '12');
  assert.equal(stats?.rows[0].value, '2');
  assert.equal(buildWebReport('get_students', {className: '1A'}, {students: []}, 'test')?.rosterClass, '1A');
  const report = { records: [], feePeriodFrench: 'Novembre 2026', totalOutstanding: 0 };
  assert.equal(buildWebReport('get_payments', {}, report, 'test')?.subtitle, 'Novembre 2026 · Toute l’école');
  assert.equal(buildWebReport('get_payments', {className: '1A'}, report, 'test')?.subtitle, 'Novembre 2026 · Classe 1A');
});

test('school calendar covers leap days, Sundays and the Tunis year boundary', () => {
  assert.deepEqual(calendarDay('hier', '2024-03-01'), { day: 'jeudi', date: '2024-02-29' });
  assert.deepEqual(calendarDay('demain', '2026-12-31'), { day: 'vendredi', date: '2027-01-01' });
  assert.deepEqual(calendarDay('البارح', '2027-01-01'), { day: 'jeudi', date: '2026-12-31' });
  assert.deepEqual(calendarDay('dimanche', '2026-12-21'), { day: 'dimanche', date: '2026-12-20' });
  assert.deepEqual(calendarDay('ghodwa', '2026-12-26'), { day: 'dimanche', date: '2026-12-27' });
  assert.equal(calendarDay('2025-02-29'), undefined);
  assert.equal(calendarDay('2026-13-01'), undefined);
  assert.equal(calendarDay('lundi ou mardi'), undefined);
  assert.deepEqual(calendarClarification('Absences de la classe 1A le 2025-02-29'), { invalid: true });
  assert.equal(calendarClarification('Et jeudi ?')?.suggestions?.[0], 'Emploi du temps jeudi');
  assert.equal(calendarClarification('Sami'), undefined);
});

test('a schedule request asks for a class and keeps the selected day across class changes', () => {
  const picker = schoolFollowup('Emploi du temps mardi');
  assert.deepEqual(picker, { name: 'get_classes', args: {}, pickTimetable: { day: 'mardi' } });
  const report = buildWebReport('get_classes', {}, { classes: [{ name: 'Les Étoiles', studentCount: 3 }] }, 'test', picker?.pickTimetable);
  assert.deepEqual(schoolFollowup(report!.rows[0].prompt!, picker), {
    name: 'get_class_timetable', args: { className: 'Les Étoiles', day: 'mardi' },
  });
  const first = schoolFollowup('1A', picker);
  assert.deepEqual(first?.args, { className: '1A', day: 'mardi' });
  const other = schoolFollowup('Et en 1B ?', first);
  assert.deepEqual(other?.args, { className: '1B', day: 'mardi' });
  for (const q of ['Et jeudi ?', 'and Thursday?', 'و الخميس؟', 'w nhar khmis']) {
    assert.deepEqual(schoolFollowup(q, other)?.args, { className: '1B', day: 'jeudi' });
  }
  assert.deepEqual(schoolFollowup('Toute la semaine', other)?.args, { className: '1B' });
  assert.deepEqual(schoolFollowup('planning 1A dimanche')?.args, { className: '1A', day: 'dimanche' });
  assert.deepEqual(schoolFollowup('emploi du temps de la classe 1A le mercredi')?.args, { className: '1A', day: 'mercredi' });
  assert.equal(schoolFollowup('et lundi ?', { name: 'get_payments', args: { className: '1A' } }), undefined);
  for (const q of ['annule lundi', 'planning 1A et 1B', 'mardi et jeudi', 'déplace le cours de mardi', '1A 50 DT']) {
    assert.equal(schoolFollowup(q, first), undefined);
  }
});

test('attendance dates keep one verified class without hijacking name searches or writes', () => {
  const roll = schoolFollowup('Absences 1A le 2024-02-29');
  assert.deepEqual(roll, { name: 'get_attendance', args: { date: '2024-02-29', className: '1A' } });
  assert.deepEqual(schoolFollowup('Et hier ?', roll)?.args, { date: calendarDay('hier')!.date, className: '1A' });
  assert.deepEqual(schoolFollowup('Et en 1B ?', roll)?.args, { date: '2024-02-29', className: '1B' });
  assert.deepEqual(schoolFollowup('Absences mardi en 1A')?.args, { className: '1A', date: calendarDay('mardi')!.date });
  assert.deepEqual(schoolFollowup('Absences du 2024-02-28 de la classe «1A»'), {
    name: 'get_attendance', args: { className: '1A', date: '2024-02-28' },
  });
  assert.equal(schoolFollowup('غيابات اليوم', roll), undefined);
  assert.equal(schoolFollowup('Absences du jour', roll), undefined);
  assert.equal(schoolFollowup('Absences de Sami 1A', roll), undefined);
  assert.equal(schoolFollowup('Note Sami absent lundi', roll), undefined);
  assert.deepEqual(attendanceLookup('Et en 1B ?', 'Sami'), { query: 'Sami', className: '1B' });
});

test('timetable and roll call reports keep scope but exclude private fields', () => {
  const schedule = buildWebReport('get_class_timetable', {}, { class: '1A', selectedDay: 'mardi', isDraft: true,
    schedule: [{ subject: 'Sport', day: 'Mardi', time: '08:00 - 09:00', teacher: 'Test', group: 2, private: 'hidden' }] }, 'r');
  assert.deepEqual(schedule?.timetable, { className: '1A', day: 'mardi', draft: true });
  assert.equal(schedule?.rows[0].detail, 'Test · Groupe 2');
  const roll = buildWebReport('get_attendance', { className: '1A' }, { date: '2024-03-01',
    summary: { totalInscrits: 4, unrecordedCount: 3 }, absentStudents: [{ name: 'Test', parentPhone: 'hidden' }] }, 'r');
  assert.deepEqual(roll?.attendance, { className: '1A', previous: '2024-02-29', enrolled: 4, missing: 3 });
  assert.doesNotMatch(JSON.stringify([roll, schedule]), /hidden/);
});
