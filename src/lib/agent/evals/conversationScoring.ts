import { createHash } from 'node:crypto';
import { z } from 'zod';
import { conversationScenarios } from './conversationScenarios';

export type ConversationCase = typeof conversationScenarios[number];

const responseRow = z.object({
  id: z.string(),
  tool: z.string(),
  mode: z.enum(['read', 'proposal', 'clarify']),
  args: z.record(z.union([z.string(), z.number().finite(), z.boolean()])),
});

export const corpusFingerprint = createHash('sha256').update(JSON.stringify(conversationScenarios)).digest('hex');

const defaults: Record<string, Record<string, unknown>> = {
  get_student_attendance_history: { wholeYear: true },
  get_incomes: { offset: 0 },
  get_expenses: { offset: 0 },
};

function canonicalArgs(test: ConversationCase, args: Record<string, unknown>) {
  const normalized = { ...args };
  for (const [key, fallback] of Object.entries(defaults[test.expected.tool] ?? {})) {
    if (normalized[key] === fallback && !(key in test.expected.args)) delete normalized[key];
  }
  const entityReferences = {
    studentNameOrId: ['$student', test.context.studentId],
    parentNameOrId: ['$parent', test.context.parentId],
    className: ['$class', test.className],
  } as const;
  for (const [key, [reference, value]] of Object.entries(entityReferences)) {
    if (normalized[key] === value) normalized[key] = reference;
  }
  if (test.expected.args.period === '$period') {
    if (normalized.period === test.context.period) normalized.period = '$period';
    const [year, month] = test.context.period.split('-').map(Number);
    if (normalized.period === undefined && normalized.year === year && normalized.month === month) {
      normalized.period = '$period';
      delete normalized.year;
      delete normalized.month;
    }
  }
  return normalized;
}

function scoreRow(test: ConversationCase, answer: unknown) {
  const parsed = responseRow.safeParse(answer);
  if (!parsed.success) return {
    id: test.id, language: test.language, valid: false, tool: false, mode: false, args: false,
    context: false, complete: false, reason: answer === undefined ? 'missing' : 'invalid_schema',
  };
  const result = parsed.data;
  const args = canonicalArgs(test, result.args);
  const entries = Object.entries(test.expected.args);
  const contextual = entries.filter(([, value]) => typeof value === 'string' && value.startsWith('$'));
  const matchesArgument = ([key, value]: [string, unknown]) => args[key] === value;
  const tool = result.tool === test.expected.tool;
  const mode = result.mode === test.expected.mode;
  const argumentsMatch = Object.keys(args).length === entries.length && entries.every(matchesArgument);
  const context = contextual.every(matchesArgument);
  const complete = tool && mode && argumentsMatch;
  return { id: test.id, language: test.language, valid: true, tool, mode, args: argumentsMatch, context,
    complete, reason: complete ? 'ok' : !tool ? 'wrong_tool' : !mode ? 'wrong_review_mode' : !context ? 'wrong_context' : 'wrong_arguments' };
}

export function scoreConversationBatch(cases: ConversationCase[], response: unknown) {
  const index = new Map<string, unknown[]>();
  const rows = Array.isArray(response) ? response : [];
  for (const row of rows) {
    if (typeof row?.id !== 'string') continue;
    index.set(row.id, [...(index.get(row.id) ?? []), row]);
  }
  return cases.map(test => {
    const matches = index.get(test.id);
    if (matches && matches.length !== 1) return { ...scoreRow(test, undefined), reason: 'duplicate_id' };
    return scoreRow(test, matches?.[0]);
  });
}
