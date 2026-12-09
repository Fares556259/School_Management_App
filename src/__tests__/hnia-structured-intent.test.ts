import { resolveSemanticIntent } from '../lib/agent/semanticIntent';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import prisma from '../lib/prisma';
import { resolveStructuredPlan, structuredIntentEnabled } from '../lib/agent/structuredIntent';
import { structuredRuntimeHoldout } from '../lib/agent/evals/structuredRuntimeHoldout';
import type { Continuation } from '../lib/agent/continuation';

const scope = { schoolId: 'verified-school', adminId: 'admin', adminName: 'Test', language: 'fr' };
const state: Continuation = { studentId: 'student', parentId: 'parent', intent: 'read', phase: 'ready',
  version: 1, expiresAt: Date.now() + 60_000 };
const allowed = new Set(['get_student_grades', 'record_parent_payment']);
const grade = { intent: 'grades', target: 'verified_context' };

test('experimental flag requires server-side opt-in', () => {
  assert.equal(structuredIntentEnabled({}), false);
  assert.equal(structuredIntentEnabled({ HNIA_EXPERIMENT_STRUCTURED_INTENT: 'true' }), false);
  assert.equal(structuredIntentEnabled({ HNIA_EXPERIMENT_STRUCTURED_INTENT: '1' }), true);
});

test('structured plans reject writes, model-provided identities, stale state and unapproved tools', async () => {
  assert.equal(await resolveStructuredPlan({ intent: 'family_payment', target: 'verified_context' }, 'Son parent a donné 20 DT', state, scope, allowed), null);
  assert.equal(await resolveStructuredPlan({ ...grade, studentId: 'foreign' }, 'Ses notes', state, scope, allowed), null);
  assert.equal(await resolveStructuredPlan(grade, 'Ses notes', { ...state, expiresAt: 0 }, scope, allowed), null);
  assert.equal(await resolveStructuredPlan(grade, 'Ses notes', { ...state, proposalId: 'pending' }, scope, allowed), null);
  assert.equal(await resolveStructuredPlan(grade, 'Ses notes', state, scope, new Set()), null);
  const find = prisma.student.findFirst;
  try {
    prisma.student.findFirst = (async ({ where }: any) => {
      assert.deepEqual(where, { schoolId: 'verified-school', id: 'student' });
      return { id: 'student' };
    }) as unknown as typeof find;
    const result = await resolveStructuredPlan(grade, 'Ses notes du troisième trimestre', state, scope, allowed);
    assert.deepEqual(result, { tool: 'get_student_grades', mode: 'read', args: { studentNameOrId: 'student', term: 3 } });
    prisma.student.findFirst = (async () => null) as unknown as typeof find;
    await assert.rejects(resolveStructuredPlan(grade, 'Ses notes', state, scope, allowed), { code: 'INVALID_ARGUMENTS' });
  } finally { prisma.student.findFirst = find; }
});

test('frozen corpus has 224 unique fixture/scenario pairs including fallback cases', () => {
  assert.equal(structuredRuntimeHoldout.length, 224);
  assert.equal(new Set(structuredRuntimeHoldout.map(row => row.id)).size, 224);
  assert.equal(structuredRuntimeHoldout.filter(row => !row.expected).length, 96);
  for (const row of structuredRuntimeHoldout) {
    if (!row.expected) continue;
    const plan = resolveSemanticIntent(row.expected.intent, row.turns[1], row.state);
    assert.equal(plan?.tool, row.expected.tool, row.id);
    assert.deepEqual(plan?.args, row.expected.args, row.id);
  }
});
