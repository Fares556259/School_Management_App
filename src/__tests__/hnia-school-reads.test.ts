import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ambiguousRead, schoolFollowup as read, tuitionPeriod } from '../lib/agent/webReadQueries';
import { classScheduleSummary } from '../lib/timetableDuration';
import { classCounts, durationLabel, payrollRequest, scheduleMinutes, subjectMatches } from '../lib/agent/schoolInsights';
import { buildWebReport } from '../lib/agent/webReports';
import { calendarDay } from '../lib/agent/schoolCalendar';
import { getExactSchoolRead } from '../lib/agent/schoolRead';

test('weekly grid and Hnia use 125 minutes even when both duration fields default to 120', () => {
  const first = { day: 'MONDAY', slotNumber: 1, startTime: '08:00', endTime: '08:50', duration: 120 };
  const second = { ...first, slotNumber: 2, startTime: '09:30', endTime: '10:45' };
  const summary = classScheduleSummary([first, second]);
  assert.deepEqual(summary, { sessions: 2, minutes: 125 });
  assert.equal(durationLabel(summary.minutes), '2 h 05 min');
  assert.deepEqual(classScheduleSummary([first, second, {...first, endTime: '08:30'}]), summary);
  assert.equal(classScheduleSummary([first, {...first, day: 'TUESDAY'}]).minutes, 100);
  assert.equal(classScheduleSummary([{...first, endTime: '08:00'}]).minutes, undefined);
});

test('FR and derja payment refinements preserve status, month, year and match explicit requests', () => {
  for (const [start, follow, explicit] of [
    ['Chkoun ma khalles chahriyet décembre ?', 'W fi classe 2A bark ?', 'Chkoun ma khalles chahriyet décembre fi 2A ?'],
    ['Qui n’a pas réglé les frais de décembre ?', 'Et seulement en 2A ?', 'Qui n’a pas réglé les frais de décembre en 2A ?'],
    ['شكون ما خلصش ديسمبر؟', 'و في 2A برك؟', 'شكون ما خلصش ديسمبر في 2A؟'],
  ]) {
    const initial = read(start);
    assert.equal(initial?.name, 'get_payments', start);
    assert.equal(initial.args.status, 'UNPAID');
    assert.equal(initial.args.month, 12);
    const narrowed = read(follow, initial);
    assert.deepEqual(narrowed, { name: initial.name, args: { ...initial.args, className: '2A' } });
    assert.deepEqual(narrowed, read(explicit));
    assert.equal(read(follow), undefined);
    assert.ok(ambiguousRead(follow));
  }
  const prior = read('Qui n’a pas réglé les frais de décembre 2023 ?');
  assert.deepEqual(read('Et seulement en 2A ?', prior)?.args, { status: 'UNPAID', year: 2023, month: 12, className: '2A' });
  assert.equal(read('Et en janvier ?', prior)?.args.year, 2024);
  assert.equal(read('Classe 2A', prior), undefined);
  assert.equal(getExactSchoolRead('Classe 2A')?.name, 'get_students');
  assert.equal(read('Planning 1A lundi', prior)?.name, 'get_class_timetable');
  assert.ok(ambiguousRead('Et 1A ou 2A ?'));
  assert.equal(read('Et hier ?', getExactSchoolRead('Absences du jour')!)?.args.date, calendarDay('hier')?.date);
  assert.equal(read('Et hier ?', prior), undefined);
  assert.equal(tuitionPeriod('décembre 2023'), '2023-12');
});

test('directory is distinct from payroll and class cards distinguish the supervisor and unassigned students', () => {
  for (const message of ["Donne-moi la liste des enseignants de l'école", 'Liste des enseignants', 'les professeurs']) {
    assert.deepEqual(read(message), { name: 'get_teachers', args: {} });
    assert.equal(payrollRequest(message), false);
  }
  for (const message of ['Liste des enseignants sans les salaires', 'List teachers without payroll', 'المعلمين بدون رواتب']) {
    assert.equal(payrollRequest(message), false);
  }
  const payroll = 'Salaires des enseignants de décembre 2024';
  assert.equal(payrollRequest(payroll), true);
  assert.deepEqual(read(payroll), { name: 'get_teacher_payroll', args: { year: 2024, month: 12 } });
  const classes = [{ name: '4B', studentCount: 8, supervisor: 'Alpha Beta', capacity: 11 },
    { name: '3D', studentCount: 5, supervisor: 'Non assigné', capacity: 88 },
    { name: '1A', studentCount: 8, supervisor: 'Gamma Delta', capacity: 40 }];
  const full = classCounts(classes, 4, false);
  const report = buildWebReport('get_classes', {}, full, 'id')!;
  assert.deepEqual(report.metrics?.map(m => m.value), ['25', '21', '4']);
  assert.equal(report.rows[0].detail, 'Titulaire · Alpha Beta');
  assert.equal(report.rows[2].detail, 'Titulaire · Gamma Delta');
  assert.deepEqual(classCounts(classes, 4, true).classes.map(c => c.name), ['4B', '1A']);
  assert.deepEqual(classCounts([], 4, true).classes, []);
  assert.equal(read('Quelle classe a le plus d’élèves ?')?.args.largest, true);
  assert.equal(read('Combien d’élèves sont inscrits dans chaque classe ?')?.name, 'get_classes');
});

test('timetable dates, subjects and durations retain only the requested filters', () => {
  for (const msg of ['شنوة يقراو 1A نهار الاثنين؟', 'Chnoua ya9raw 1A nhar thnin ?', 'Planning 1A lundi']) {
    assert.deepEqual(read(msg), { name: 'get_class_timetable', args: { className: '1A', day: 'lundi' } }, msg);
  }
  const math = read('Qui enseigne les mathématiques en 1A ?');
  assert.equal(math?.args.subjectName, 'mathematiques');
  assert.equal(subjectMatches('Mathématiques — Exemple', 'maths'), true);
  assert.equal(subjectMatches('Mathématiques', 'francais'), false);
  const french = read('Et le français ?', math);
  assert.deepEqual(french?.args, { className: '1A', subjectName: 'francais' });
  assert.equal(read('Et lundi ?', french)?.args.subjectName, 'francais');
  assert.equal(read('Et le français ?'), undefined);
  assert.equal(read("Combien d'heures de cours la 1A a-t-elle dans la semaine ?")?.args.includeDuration, true);
  assert.deepEqual(read('À quelle heure Léa Sim enseigne-t-elle à la 1A le lundi ?')?.args,
    { teacherName: 'lea sim', className: '1A', day: 'lundi' });
  assert.equal(read("Combien d'élèves en 1A et quel est leur planning le lundi ?")?.args.includeEnrollment, true);
  assert.equal(durationLabel(scheduleMinutes([{startTime: '08:15',endTime:'09:05'}, {startTime:'14:00', endTime:'15:30'}])), '2 h 20 min');
  for (const endTime of ['08:15', '08:00', '10:99', 'unknown']) {
    assert.equal(scheduleMinutes([{startTime:'08:15', endTime}]), undefined);
  }
  assert.equal(scheduleMinutes([]), undefined);
  const missing = buildWebReport('get_class_timetable', {}, { schedule: [], hasTimetable: false }, 'id');
  assert.match(missing!.empty!, /Aucun planning/);
  assert.match(buildWebReport('get_class_timetable', {}, { schedule: [], hasTimetable: true }, 'id')!.empty!, /Aucune séance/);
});

test('orphan roster narrows by class and explicit cash dates remain calendar days', () => {
  const previous = read('Donne-moi la liste des élèves sans parent');
  assert.equal(previous?.args.withoutParent, true);
  assert.deepEqual(read('W fi 2A bark ?', previous)?.args, { className: '2A', withoutParent: true, limit: 100, offset: 0 });
  for (const day of [25, 26]) assert.equal(read('Caisse du ' + day + ' décembre 2026')?.args.date, '2026-12-' + day);
});

test('payment class refinements require a specific verified scope and explicit recovery works independently', () => {
  const requested = { name: 'get_payments', args: { status: 'UNPAID', month: 12, year: 2026, className: '2A' } };
  for (const q of ['Chkoun ma khallessch les frais mta3 décembre 2026 ?', 'Chkon ma 5allesch el frais mt3 decembre 2026 ?']) {
    const last = read(q);
    assert.equal(last?.name, 'get_payments', q);
    for (const follow of ['W ken 2A ?', 'W ken fi classe 2 a bark ?', 'Et seulement en 2A ?']) {
      assert.deepEqual(read(follow, last), requested);
      assert.equal(read(follow, { name: 'get_payments', args: { ...last.args, studentName: 'Test' } }), undefined);
    }
    assert.equal(read('W ken 2A ou 1A ?', last), undefined);
    assert.ok(ambiguousRead('W ken 2A ou 1A ?'));
  }
  for (const q of ['La classe 2A, pour les impayés de décembre 2026', 'En 2A : impayés de décembre 2026',
    'Les impayés de décembre 2026 en 2A']) assert.deepEqual(read(q), requested);
  assert.equal(read('La classe 2A, pour les impayés de décembre 2026 et de janvier'), undefined);
  assert.equal(read('W ken 2A ?', read('Liste des enseignants')), undefined);
});
