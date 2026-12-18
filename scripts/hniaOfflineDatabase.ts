// Install before importing any agent module. Unmocked operations must never reach a database.
const db = {
  admin: {}, aIConversation: {}, aIMessage: {}, class: {}, expense: {}, aIKnowledge: {},
  aIToolCall: { upsert: async () => ({}) },
  $executeRaw: async () => 0,
  $transaction: async (run: (tx: unknown) => Promise<unknown>): Promise<unknown> => run(db),
};
Object.assign(globalThis, { prisma: db });
