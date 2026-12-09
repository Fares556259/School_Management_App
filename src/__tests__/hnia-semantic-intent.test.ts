import assert from 'node:assert/strict';
import { test } from 'node:test';
import { explicitReceivedAmount, resolveSemanticIntent } from '../lib/agent/semanticIntent';
import { semanticHoldout, semanticHoldoutContext } from '../lib/agent/evals/semanticHoldout';

test('domain binding resolves all fixed holdout slots given the correct intent', () => {
  for (const [language, utterance, intent, args] of semanticHoldout) {
    assert.deepEqual(resolveSemanticIntent(intent, utterance, semanticHoldoutContext)?.args, args, language);
  }
});

test('proposal amounts require positive, unambiguous current-turn currency evidence', () => {
  assert.equal(explicitReceivedAmount('الولي عطاني ٣١٫٥ دينار'), 31.5);
  assert.equal(explicitReceivedAmount('reçu ۲۷ DT'), 27);
  for (const text of ['Lui aussi', '20 DT et 30 DT', '-48 DT', '0 TND']) {
    assert.equal(explicitReceivedAmount(text), undefined);
  }
  assert.equal(resolveSemanticIntent('family_payment', '45 DT', { studentId: 's' }), null);
  assert.deepEqual(resolveSemanticIntent('student_payment', 'Même élève', { studentId: 's' }), {
    tool: 'record_payment', mode: 'proposal', args: { studentNameOrId: '$student' },
  });
});
