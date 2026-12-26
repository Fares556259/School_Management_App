/** Offline regression for the actual student list filter state. Only child controls,
 * navigation and the table renderer are replaced. No application server needed. */
import { chromium } from 'playwright';
import { build } from 'esbuild';
import assert from 'node:assert/strict';

async function exerciseFilters() {
  const bundle = await build({
    write: false, bundle: true, platform: 'browser', jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"production"' },
    stdin: { resolveDir: process.cwd(), loader: 'tsx', contents: [
      "import {createRoot} from 'react-dom/client';",
      "import List from './src/app/(dashboard)/list/students/StudentListClient';",
      "import {MONTHS} from './src/lib/dateUtils';",
      "const rows = [['a','Élia',1,100],['b','Elia',2,30],['c','مَها',null,0]].map(([id,name,classId,amount]) => ({",
      "id, name, classId, surname:'Fixture', customTuition:100,",
      "payments:amount?[{month:12, year:2026, amount, status:amount===100?'PAID':'PARTIAL'}]:[] }));",
      "createRoot(document.querySelector('main')).render(<List initialData={rows} columns={[]} page={1} count={3}",
      "selectedMonthKey={MONTHS[11]+' 2026'} relatedData={{classId:[{value:'1',label:'1A'},{value:'2',label:'2A'}]}} />);",
    ].join('\n') },
    plugins: [{ name: 'isolated-list', setup(b) {
      b.onResolve({ filter: /^(?:next\/|@\/components\/|@\/lib\/translations\/LanguageContext|\.\/(?:StudentBillingModal|BulkStudentImport))/ },
        args => ({ path: args.path, namespace: 'isolated' }));
      b.onLoad({ filter: /.*/, namespace: 'isolated' }, ({ path }) => ({
        loader: 'tsx', resolveDir: process.cwd(),
        contents: path === 'next/navigation'
          ? 'const params=new URLSearchParams(); export const useRouter=()=>({}),useSearchParams=()=>params,usePathname=()=>"/";'
          : path.endsWith('LanguageContext')
            ? 'export const useLanguage=()=>({locale:"fr",t:{students:{},crud:{fields:{}}}});'
            : path.endsWith('/TableSearch')
              ? 'export default props=><input id="query" onChange={e=>props.onChangeImmediate(e.target.value)}/>;'
              : path.endsWith('/Table')
                ? 'export default props=><output>{props.data.map(row=>row.id).join(",")}</output>;'
                : 'export default ()=>null;',
      }));
    }}],
  });
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(4000);
    await page.route('**/*', route => route.abort());
    await page.setContent('<main></main>');
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    const search = page.locator('#query');
    const group = page.locator('select').first();
    const status = page.locator('select').last();
    const result = () => page.locator('output').textContent();
    assert.equal(await result(), 'a,b,c');
    await search.fill('fixture elia');
    assert.equal(await result(), 'a,b');
    await group.selectOption('2');
    assert.equal(await result(), 'b');
    await status.selectOption('PARTIAL');
    assert.equal(await result(), 'b');
    await group.selectOption('');
    await status.selectOption('PAID');
    assert.equal(await result(), 'a');
    await status.selectOption('');
    await search.fill('');
    await group.selectOption('unassigned');
    assert.equal(await result(), 'c');
    await search.fill('مها');
    assert.equal(await result(), 'c');
    assert.equal(await group.locator('option').first().textContent(), 'Toutes les classes');
  } finally { await browser.close(); }
}
exerciseFilters().catch(error => { console.error(error); process.exitCode = 1; });
