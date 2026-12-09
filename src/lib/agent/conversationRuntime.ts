import prisma from '@/lib/prisma';
import type { ToolContext } from '@/lib/telegram/tools/readTools';
import type { Continuation } from './continuation';
import { registeredTool, ToolFailure } from './toolRegistry';

export const contextReferenceInstruction =
  'Use $student, $parent or $class in the corresponding identity argument only when the user refers to the verified conversation context. Use $period for a referenced verified billing period. Never substitute context for a new explicit name. Ask when no verified referent is available. Preserve the requested trimester separately from the payment month. A request for status or amounts already paid is a read. A statement that money was received may prepare a proposal, and only an explicit reviewed card can record it.';

export async function bindVerifiedContext(
  name: string, args: Record<string, any>, state: Continuation | null, context: ToolContext,
) {
  const { definition } = registeredTool(name);
  const fields = definition.declaration.parameters?.properties ?? {};
  const bound = { ...args };
  const active = state && state.expiresAt > Date.now() ? state : null;
  const references = /^(\$student|\$parent|\$class|\$period)$/;
  for (const [key, value] of Object.entries(args)) {
    if (typeof value !== 'string' || !references.test(value)) continue;
    if (!active) throw new ToolFailure('INVALID_ARGUMENTS');
    if (key === 'studentNameOrId' && value === '$student' && active.studentId) {
      const student = await prisma.student.findFirst({ where: { id: active.studentId, schoolId: context.schoolId }, select: { id: true } });
      if (!student) throw new ToolFailure('INVALID_ARGUMENTS');
      bound[key] = student.id;
    } else if (key === 'parentNameOrId' && value === '$parent' && active.parentId) {
      const parent = await prisma.parent.findFirst({ where: { id: active.parentId, schoolId: context.schoolId }, select: { id: true } });
      if (!parent) throw new ToolFailure('INVALID_ARGUMENTS');
      bound[key] = parent.id;
    } else if (key === 'className' && value === '$class' && active.classId) {
      const record = await prisma.class.findFirst({
        where: { id: active.classId, schoolId: context.schoolId }, select: { name: true },
      });
      if (!record) throw new ToolFailure('INVALID_ARGUMENTS');
      bound[key] = record.name;
    } else if (key === 'period' && value === '$period' && active.period) {
      if (!fields.period && fields.month && fields.year) {
        const [year, month] = active.period.split('-').map(Number);
        bound.year ??= year;
        bound.month ??= month;
        delete bound.period;
      } else if (fields.period) {
        bound.period = active.period;
      } else {
        throw new ToolFailure('INVALID_ARGUMENTS');
      }
    } else {
      throw new ToolFailure('INVALID_ARGUMENTS');
    }
  }
  return bound;
}
