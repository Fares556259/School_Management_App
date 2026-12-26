import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';

// Browser scripts and PostgreSQL integrations have their own isolated setup.
const root = 'src/__tests__';
const files = readdirSync(root, { recursive: true })
  .filter(name => name.endsWith('.test.ts') && !name.endsWith('-integration.test.ts'))
  .sort().map(name => join(root, name));
if (!files.length) throw new Error('No TypeScript unit tests found');
const run = spawnSync(process.execPath, [
  '--import', 'tsx', '--test', '--test-concurrency=4', ...files,
], { stdio: 'inherit' });
if (run.error) throw run.error;
process.exitCode = run.status ?? 1;
