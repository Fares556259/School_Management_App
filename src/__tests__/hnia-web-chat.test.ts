import test from 'node:test';
import assert from 'node:assert/strict';
import { startEnrollment, updateEnrollment } from '../lib/agent/enrollmentDraft';
import { getExactSchoolRead } from '../lib/agent/schoolRead';
import { attendanceLookup } from '../lib/agent/webAttendance';
import { buildWebReport } from '../lib/agent/webReports';
import { schoolFollowup, tuitionPeriod } from '../lib/agent/webReadQueries';
import { paymentQuestion, tuitionQuestion } from '../lib/agent/webBilling';
import { needsFreshSchoolData } from '../lib/agent/dataAccuracy';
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
