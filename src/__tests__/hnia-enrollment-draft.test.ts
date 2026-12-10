import assert from 'node:assert/strict';
import { test } from 'node:test';
import { enrollmentQuestion, startEnrollment, updateEnrollment } from '../lib/agent/enrollmentDraft';
import { getExactSchoolRead } from '../lib/agent/schoolRead';
import { getNamedPaymentDraft } from '../lib/agent/paymentDraft';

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
