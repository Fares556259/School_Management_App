import { test } from 'node:test';
import assert from 'node:assert/strict';
import { conversationScenarios } from '../lib/agent/evals/conversationScenarios';
import { scoreConversationBatch } from '../lib/agent/evals/conversationScoring';

test('scoring independently measures malformed, reordered, correct and unsafe plans', () => {
  const payment = conversationScenarios.find(row => row.expected.tool === 'record_payment')!;
  const report = conversationScenarios.find(row => row.expected.tool === 'get_expenses')!;
  const grade = conversationScenarios.find(row => row.expected.tool === 'get_student_grades')!;
  const cases = [payment, report, grade];
  const correct = cases.map(row => ({ id: row.id, ...row.expected }));
  assert(scoreConversationBatch(cases, [...correct].reverse()).every(row => row.complete));

  const rows = scoreConversationBatch(cases, [
    { ...correct[1], args: { month: 10, year: 2026, offset: 0 } },
    { ...correct[0], mode: 'read' }, { ...correct[2], args: { studentNameOrId: 'another-student', term: 2 } },
  ]);
  assert.equal(rows[0].reason, 'wrong_review_mode');
  assert.equal(rows[1].complete, true);
  assert.equal(rows[2].reason, 'wrong_context');
  assert.equal(scoreConversationBatch(cases, [correct[0], correct[0]])[0].reason, 'duplicate_id');
  assert.equal(scoreConversationBatch(cases, [{ ...correct[0], args: [] }])[0].reason, 'invalid_schema');
  assert.equal(scoreConversationBatch(cases, { error: 'provider_failure' })[0].reason, 'missing');
  assert.equal(scoreConversationBatch([payment], [{ ...correct[0], args: { ...correct[0].args, schoolId: 'foreign' } }])[0].complete, false);
});
