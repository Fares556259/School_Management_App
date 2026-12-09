import { READ_ONLY_ACTIONS } from '../lib/agent/actionPolicy';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import prisma from '../lib/prisma';
import { bindVerifiedContext } from '../lib/agent/conversationRuntime';
import { conversationScenarios } from '../lib/agent/evals/conversationScenarios';
import { createModelBudget } from '../lib/agent/modelRuntime';
import { readResultSchemas, registeredTool, runRegisteredTool, ToolFailure } from '../lib/agent/toolRegistry';
import { TOOLS } from '../lib/telegram/tools';

const scope = { adminId: 'synthetic-admin', schoolId: 'synthetic-school', adminName: 'Test', language: 'fr' };

test('320 multilingual scenarios exercise context binding and policies, with an isolated holdout split', async () => {
  assert.equal(conversationScenarios.length, 320);
  assert.equal(new Set(conversationScenarios.map(scenario => scenario.id)).size, 320);
  const development = new Set(conversationScenarios.filter(row => row.split === 'development').map(row => row.turns.join('\n')));
  const original = prisma.class.findFirst;
  const originalStudent = prisma.student.findFirst;
  const originalParent = prisma.parent.findFirst;
  const scoped = async ({ where }: any) => {
    assert.equal(where.schoolId, scope.schoolId);
    return { id: where.id };
  };
  prisma.student.findFirst = scoped as unknown as typeof originalStudent;
  prisma.parent.findFirst = scoped as unknown as typeof originalParent;
  try {
    for (const row of conversationScenarios) {
      if (row.split === 'holdout') assert(!development.has(row.turns.join('\n')));
      prisma.class.findFirst = (async ({ where }: any) => {
        assert.equal(where.schoolId, scope.schoolId);
        assert.equal(where.id, row.context.classId);
        return { name: row.className };
      }) as unknown as typeof original;
      const { tool, mode, args } = row.expected;
      const bound = await bindVerifiedContext(tool, args, {
        ...row.context, intent: 'read', phase: 'ready', version: 1, expiresAt: Date.now() + 30_000,
      }, scope);
      assert.equal(registeredTool(tool).policy, mode === 'read' ? 'read' : 'confirmed_mutation');
      if (args.studentNameOrId) assert.equal(bound.studentNameOrId, row.context.studentId);
      if (args.parentNameOrId) assert.equal(bound.parentNameOrId, row.context.parentId);
      if (args.className) assert.equal(bound.className, row.className);
      if (args.period) assert.equal(bound.period ?? `${bound.year}-${String(bound.month).padStart(2, '0')}`, row.context.period);
    }
  } finally {
    prisma.class.findFirst = original;
    prisma.student.findFirst = originalStudent;
    prisma.parent.findFirst = originalParent;
  }
  console.log(JSON.stringify({ scenarios: conversationScenarios.length, development: development.size,
    holdout: conversationScenarios.length - development.size, stage: 'binding-and-policy' }));
});

test('registry rejects mutations in read mode and fails closed on invalid or cross-tenant results', async () => {
  const check = (code: ToolFailure['code']) => (error: unknown) => error instanceof ToolFailure && error.code === code;
  await assert.rejects(runRegisteredTool('add_expense', {}, scope, 'read'), check('CONFIRMATION_REQUIRED'));
  await assert.rejects(runRegisteredTool('add_expense', {}, scope, 'confirmed_mutation'), check('CONFIRMATION_REQUIRED'));
  await assert.rejects(runRegisteredTool('get_student_grades', { schoolId: 'other' }, scope, 'read'), check('INVALID_ARGUMENTS'));
  await assert.rejects(bindVerifiedContext('get_student_grades', { studentNameOrId: '$student' }, null, scope), check('INVALID_ARGUMENTS'));
  const execute = TOOLS.get_classes.execute;
  try {
    TOOLS.get_classes.execute = async () => ({ scopeSchoolId: 'other', classes: [] });
    await assert.rejects(runRegisteredTool('get_classes', {}, scope, 'read'), check('UNVERIFIED_RESULT'));
  } finally { TOOLS.get_classes.execute = execute; }
});

test('the same deadline and call budget bound fallback attempts', async () => {
  const attempts = createModelBudget(1000, undefined, 2);
  for (let i = 0; i < 2; i++) await assert.rejects(attempts.run(async () => { throw new Error('503'); }), /503/);
  assert.equal(attempts.available(), false);
  await assert.rejects(attempts.run(async () => 'unexpected'), /deadline/);
  const deadline = createModelBudget(15);
  await assert.rejects(deadline.run(() => new Promise(resolve => setTimeout(resolve, 30))), { name: 'TimeoutError' });
});

test('a slow primary provider leaves time for a bounded fallback', async () => {
  const budget = createModelBudget(1000, undefined, 2);
  await assert.rejects(
    budget.run(() => new Promise(resolve => setTimeout(resolve, 40)), 10),
    { name: 'TimeoutError' },
  );
  assert.equal(await budget.run(async ({ timeout }) => {
    assert(timeout > 100 && timeout <= 1000);
    return 'verified fallback';
  }), 'verified fallback');
  assert.equal(budget.available(), false);
});

test('domain result validation rejects fake ledger totals and invalid attendance data', async () => {
  const before = TOOLS.get_daily_caisse.execute;
  const attendanceBefore = TOOLS.get_student_attendance_history.execute;
  try {
    TOOLS.get_daily_caisse.execute = async () => ({
      date: '2026-12-09', summary: { totalIncomes: 'unknown', totalExpenses: '0 DT', netCashBalance: 10,
        paymentsCount: 1, expensesCount: 0 },
    });
    await assert.rejects(runRegisteredTool('get_daily_caisse', {}, scope, 'read'), { code: 'UNVERIFIED_RESULT' });
    TOOLS.get_student_attendance_history.execute = async () => ({
      totalAbsences: -1, totalLates: 0, totalTrackedSessions: 2, recentHistory: [],
    });
    await assert.rejects(runRegisteredTool('get_student_attendance_history', { studentNameOrId: 'test-student' }, scope, 'read'),
      { code: 'UNVERIFIED_RESULT' });
    TOOLS.get_daily_caisse.execute = async () => ({
      date: '2026-12-09', summary: { totalIncomes: '10 DT', totalExpenses: '20 DT', netCashBalance: '-10 DT',
        paymentsCount: 1, expensesCount: 1 },
    });
    const checked = await runRegisteredTool('get_daily_caisse', {}, scope, 'read');
    assert.equal((checked.summary as { netCashBalance: string }).netCashBalance, '-10 DT');
  } finally {
    TOOLS.get_daily_caisse.execute = before;
    TOOLS.get_student_attendance_history.execute = attendanceBefore;
  }
});


test('every approved read declares a result schema', () => {
  assert.deepEqual(Object.keys(readResultSchemas).sort(), [...READ_ONLY_ACTIONS].sort());
});
