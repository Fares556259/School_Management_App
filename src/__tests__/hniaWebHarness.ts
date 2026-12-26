import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import type * as Actions from '../app/(dashboard)/admin/actions/hniaActions';

// Run the real web action, validation, routing and persistence. Replace only
// the authenticated request identity in this test module, never in the app.
export function webActions({ schoolId, adminId }: { schoolId: string; adminId: string }) {
  const path = resolve('src/app/(dashboard)/admin/actions/hniaActions.ts');
  const load = createRequire(path);
  const code = ts.transpileModule(readFileSync(path, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  }).outputText;
  const actions = {} as typeof Actions;
  runInNewContext(code, { exports: actions, Date, require(name: string) {
    if (name === '@/lib/studentProfile') return { getStudentAdminSchool: async () => schoolId };
    if (name === '@/utils/supabase/server') return { getAuthenticatedUser: async () => ({ id: adminId }) };
    return load(name);
  } });
  async function send(input: Parameters<typeof actions.sendHniaWebMessage>[0]) {
    const result = await actions.sendHniaWebMessage(input);
    if ('changed' in result) throw new Error(result.message);
    return result;
  }
  return { send, decide: actions.decideHniaWebAction };
}
