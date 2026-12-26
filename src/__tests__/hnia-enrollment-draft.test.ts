import assert from 'node:assert/strict';
import { test } from 'node:test';
import { enrollmentFeeUpdate, enrollmentQuestion, startEnrollment, updateEnrollment } from '../lib/agent/enrollmentDraft';
import { birthdayIssue, birthdayMessage, validTuition } from '../lib/agent/enrollmentValidation';
import { enrollmentPeriods, parseTuition, validEnrollmentSchedule } from '../lib/studentTuitionSchedule';
import { enrollmentFields } from '../lib/agent/enrollmentFields';
import { schoolDate } from '../lib/agent/dataAccuracy';
import { getExactSchoolRead } from '../lib/agent/schoolRead';
import { getNamedPaymentDraft } from '../lib/agent/paymentDraft';

test('school-year tuition retains free months, decimal dinars and only one rate per period', () => {
  const old = enrollmentPeriods(new Date('2026-06-30T22:59:00Z'));
  const next = enrollmentPeriods(new Date('2026-06-30T23:00:00Z'));
  assert.equal(old.at(-1), '2026-06');
  assert.equal(next[0], '2026-09');
  assert.equal(next.at(-1), '2027-06');
  assert.equal(parseTuition('0'), 0);
  assert.equal(parseTuition(' 130,125 '), 130.125);
  for (const raw of ['', ' ', '-0.1', '0.0001', '1e3', '1000001', '2,3,4']) assert.equal(parseTuition(raw), null);
  const period = enrollmentPeriods()[0];
  const free = { period, amount: 0 };
  assert(validEnrollmentSchedule([free]));
  assert(!validEnrollmentSchedule([free, free]));
  assert(!validEnrollmentSchedule([{ period: '2001-09', amount: 40 }]));
  assert(!validEnrollmentSchedule([{ period, amount: -1 }]));
  assert.deepEqual(enrollmentFields({ tuitionOverrides: [free] }, 'fr').at(-1), { label: 'Tarif septembre ' + period.slice(0, 4), value: '0 DT' });
});

test('opening a new enrollment in Derja never guesses a student name', () => {
  for (const phrase of ['bech n9Ayed eleve jdid', 'nheb nqayyed une élève jdida', 'Bch n9ayed tlmid jdid']) {
    assert.deepEqual(startEnrollment(phrase), {});
  }
  assert.equal(enrollmentQuestion({}, 'en'), 'What are the student’s first and last names?');
  const student = updateEnrollment({ name: 'Test', surname: 'Synthetic' }, 'Class 1B')!;
  assert.equal(updateEnrollment(student, 'Boy')?.sex, 'MALE');
  assert.equal(updateEnrollment(student, 'Girl')?.sex, 'FEMALE');
  assert.equal(updateEnrollment(student, 'القسم 1A')?.className, '1A');
});

test('pasted bullets keep compound surnames and allow gender before the class', () => {
  for (const marker of ['- ', '– ', '— ', '• ', '* ', '2. ', '2) ', '']) {
    const initial = startEnrollment(marker + 'famma eleve jdid bech n9aydou');
    assert.deepEqual(initial, {});
    const identity = updateEnrollment(initial!, marker + 'Sami Ben Ali');
    assert.deepEqual(identity, { name: 'Sami', surname: 'Ben Ali' });
    const boy = updateEnrollment(identity!, marker + 'ولد');
    assert.deepEqual(boy, { ...identity, sex: 'MALE' });
    assert.deepEqual(updateEnrollment(boy!, marker + '1a'), { ...boy, className: '1A' });
  }
  assert.deepEqual(updateEnrollment({}, '• Anne-Marie Ben-Salem'), { name: 'Anne-Marie', surname: 'Ben-Salem' });
  assert.deepEqual(updateEnrollment({}, '- بنت'), { sex: 'FEMALE' });
  assert.equal(updateEnrollment({}, '- liste des classes'), null);
  assert.equal(updateEnrollment({}, '-100 DT'), null);
});

test('tuition replies keep the school calendar, zero and millimes separate from payments', () => {
  const [september, october] = enrollmentPeriods();
  const draft = { tuitionOverrides: [{ period: september, amount: 0 }] };
  assert.deepEqual(enrollmentFeeUpdate({}, 'Frais mensuels : 100,125 DT')?.changes, { customTuition: 100.125 });
  assert.deepEqual(enrollmentFeeUpdate(draft, '• octobre offert')?.changes, {
    tuitionOverrides: [...draft.tuitionOverrides, { period: october, amount: 0 }],
  });
  assert.deepEqual(enrollmentFeeUpdate(draft, 'septembre 45,5 DT')?.changes, {
    tuitionOverrides: [{ period: september, amount: 45.5 }],
  });
  for (const msg of ['frais mensuels -50 dt', 'frais mensuels 0.0001', 'août gratuit', 'septembre 1999 gratuit']) {
    assert.equal(enrollmentFeeUpdate(draft, msg)?.invalid, true, msg);
  }
  assert.equal(enrollmentFeeUpdate(draft, 'Sami a payé 120 DT'), null);
  assert.equal(enrollmentFeeUpdate(draft, 'Sami 120 DT'), null);
});

test('enrollment uses Tunis calendar days, optional birthday, valid tuition and localized details', () => {
  const today = schoolDate(new Date('2026-12-24T23:30:00Z'));
  assert.equal(today, '2026-12-25');
  assert.equal(birthdayIssue('2026-12-26', today), 'future');
  assert.equal(birthdayIssue(today, today), null);
  assert.equal(birthdayIssue(null, today), null);
  assert.equal(birthdayIssue('2025-02-29', today), 'invalid');
  assert.equal(birthdayIssue('2024-02-29', today), null);
  assert.match(birthdayMessage('future', 'ar'), /المستقبل/);
  for (const n of [0, 12.345, 1000000]) assert(validTuition(n));
  for (const n of [NaN, Infinity, 0.0001, -1, 1000001]) assert(!validTuition(n));
  const rows = enrollmentFields({ name: 'Test', surname: 'Student', sex: 'MALE', customTuition: 0, nationalId: '00012' }, 'en');
  assert.equal(rows.find(r => r.label === 'Student ID')?.value, '00012');
  assert.equal(rows.find(r => r.label === 'Monthly tuition')?.value, '0 DT');
  assert.equal(rows.find(r => r.label === 'Sex')?.value, 'Male');
  assert.equal(rows.find(r => r.label === 'Class')?.value, 'Unassigned');
});

test('enrollment collects class, surname and declared sex before review', () => {
  const draft = startEnrollment('Famma eleve jdid nheb n9aydou esmou Sami')!;
  assert.deepEqual(draft, { name: 'Sami' });
  assert.match(enrollmentQuestion(draft)!, /classe/);
  const group = updateEnrollment(draft, '1a')!;
  assert.match(enrollmentQuestion(group)!, /nom de famille/);
  assert.equal(updateEnrollment(group, 'oui'), null);
  assert.equal(updateEnrollment(group, 'montre les absences'), null);
  const surname = updateEnrollment(group, 'Benali')!;
  assert.deepEqual(surname, { name: 'Sami', surname: 'Benali', className: '1A' });
  assert.match(enrollmentQuestion(surname)!, /sexe/);
  assert.equal(enrollmentQuestion(updateEnrollment(surname, 'ولد')!), null);
});

test('status questions use reads rather than opening payment or enrollment drafts', async () => {
  const message = 'Behi adem khales walle';
  assert.deepEqual(getExactSchoolRead(message), {
    name: 'get_students', args: { query: 'adem', limit: 50, offset: 0 },
  });
  assert.equal(await getNamedPaymentDraft(message, { schoolId: 'unused', adminId: 'unused', adminName: 'Synthetic Admin', language: 'fr' }), null);
  assert.deepEqual(getExactSchoolRead('Sami Benali sajeltou?'), {
    name: 'get_students', args: { query: 'Sami Benali', limit: 50, offset: 0 },
  });
  assert.equal(startEnrollment('Sami Benali sajeltou?'), null);
});

test('Arabizi enrollment keeps the full name and class from the opening turn', () => {
  for (const message of [
    'Bch n9ayed tlmidha jdida esmha Meriem Benali ta9ra 1a',
    'Bech nqayyed talmid jdid esmou Sami Benali ya9ra fi 1 a',
  ]) {
    const draft = startEnrollment(message)!;
    assert.equal(draft.className, '1A');
    assert.equal(draft.surname, 'Benali');
    assert.match(enrollmentQuestion(draft)!, /sexe/);
  }
});
