import assert from 'node:assert/strict';
import prisma from '../lib/prisma';
import { parseStudentSelection, selectStudent } from '../lib/agent/studentSelection';

async function main() {
  const selection = { readId: 'read-test', studentId: 'student-test', task: 'payment' as const };
  assert.deepEqual(parseStudentSelection(selection), selection);
  assert.equal(parseStudentSelection({ ...selection, task: 'confirm' }), null);
  assert.equal(parseStudentSelection({ ...selection, readId: '../other' }), null);
  const find = prisma.aIToolCall.findFirst;
  const context = { adminId: 'admin-test', schoolId: 'school-test', adminName: 'Test', language: 'fr' };
  try {
    for (const result of [
      null,
      { scopeSchoolId: 'other-school', students: [{ id: 'student-test' }] },
      { scopeSchoolId: 'school-test', students: [{ id: 'other-student' }] },
    ]) {
      prisma.aIToolCall.findFirst = (async ({ where }: any) => {
        assert.equal(where.conversation.adminId, context.adminId);
        assert.equal(where.conversation.admin.schoolId, context.schoolId);
        assert.equal(where.toolName, 'get_students');
        return result && { conversationId: 'conv-test', result };
      }) as unknown as typeof find;
      const response = await selectStudent(selection, context);
      assert('error' in response);
      assert.equal(response.error, 'SELECTION_UNAVAILABLE');
    }
  } finally {
    prisma.aIToolCall.findFirst = find;
  }
  console.log('Student selection rejects missing reads, foreign school results and IDs outside the verified list.');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
