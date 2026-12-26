/** Offline Chromium regression. Run with node --import tsx src/__tests__/hnia-school-actions.browser.ts
 * after installing the project's Playwright Chromium. No school or external network involved. */
import { chromium } from 'playwright';
import { build } from 'esbuild';
import assert from 'node:assert/strict';
import { parseSchoolDraft } from '../lib/agent/schoolActionDraft';
import { buildActionCardMetadata } from '../lib/agent/actionCards';

async function exerciseEditor() {
  const draft = parseSchoolDraft('Ajoute un élève de test synthétique : prénom QAÉlève, nom HniaTest, sexe garçon, né le 01/01/2018, classe 1A, parent QA HniaTest. Ne contacte personne. Montre le récapitulatif avant toute création.')!;
  const { guardianQuery, ...explicit } = draft.args;
  const proposal = buildActionCardMetadata('test', draft.name, { ...explicit, parentNameOrPhone: 'synthetic', parentName: guardianQuery,
    enrollmentTerms: { tuition: 182, level: 1, registration: { amount: 135, dueNow: true, academicYear: '2026-2027' } } }, 'Vérifiez');
  const bundle = await build({
    write: false, bundle: true, platform: 'browser', jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"production"', 'process.env.NEXT_PUBLIC_SUPABASE_URL': '"https://invalid.invalid"' },
    stdin: { resolveDir: process.cwd(), loader: 'tsx', contents: [
      "import {createRoot} from 'react-dom/client';",
      "import Card from './src/app/(dashboard)/admin/components/HniaActionCard';",
      "const card = " + JSON.stringify(proposal) + ";",
      "const record = (action, edits) => document.getElementById('result').textContent = JSON.stringify({action, edits});",
      "createRoot(document.querySelector('main')).render(<Card card={card} busy={false} decide={record} />);",
    ].join('\n') },
    plugins: [{ name: 'isolated-editor', setup(b) {
      b.onResolve({ filter: /(?:hniaActions|LanguageContext|next\/image)$/ }, args => ({ path: args.path, namespace: 'isolated' }));
      b.onLoad({ filter: /.*/, namespace: 'isolated' }, args => ({
        resolveDir: process.cwd(), contents: args.path.endsWith('LanguageContext')
          ? "import { translations } from './src/lib/translations'; export const useLanguage = () => ({locale:'fr', t:translations.fr});"
          : args.path === 'next/image' ? 'export default () => null;'
          : "export const getHniaWebEnrollment = async id => ({classes:['2A','1A'], parent:id==='synthetic'?'QA HniaTest':null});" +
            "export const searchHniaWebParents=async()=>[], getHniaWebReceiptId=()=>null, uploadHniaEnrollmentPhoto=()=>null;",
      }));
    } }],
  });
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.route('**/*', route => route.abort());
    page.setDefaultTimeout(5000);
    page.on('pageerror', error => { throw error; });
    await page.setContent('<main></main><output id="result"></output>');
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    await page.getByText(/135 DT/).waitFor();
    await page.getByRole('button', { name: 'Modifier' }).click();
    const modal = page.getByRole('dialog');
    await modal.getByText('QA HniaTest', { exact: true }).waitFor();
    for (const [key, value] of Object.entries(explicit)) {
      assert.equal(await modal.locator('[name="' + key + '"]').inputValue(), value, key);
    }
    await modal.getByRole('button', { name: 'Vérifier' }).click();
    const submitted = JSON.parse((await page.locator('#result').textContent())!);
    assert.deepEqual({ ...proposal.arguments, ...submitted.edits, tuitionOverrides: [] },
      { ...proposal.arguments, nationalId: null, phone: null, address: null, customTuition: null, tuitionOverrides: [] });
    assert(Array.isArray(submitted.edits.tuitionOverrides));
    console.log('Enrollment prompt, review card, prefilled editor and unchanged review passed.');
  } finally { await browser.close(); }
}
exerciseEditor().catch(error => { console.error(error); process.exitCode = 1; });
