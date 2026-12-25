import test from 'node:test';
import assert from 'node:assert/strict';
import { startEnrollment, updateEnrollment } from '../lib/agent/enrollmentDraft';
import { getExactSchoolRead } from '../lib/agent/schoolRead';
import { attendanceLookup } from '../lib/agent/webAttendance';
import { buildWebReport } from '../lib/agent/webReports';
import { webText } from '../lib/agent/webText';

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
