/** Offline browser regression for the real planning header and Recharts tooltips. */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { build } from 'esbuild';
import { dashboardPoints, dashboardRange } from '../lib/dashboardFinance';

async function verify() {
  const dates = dashboardRange('2028-12-31', '2029-01-01');
  const points = dashboardPoints(dates.startDate, dates.endDate, [
    { key: '2028-12-31', income: 31.137, expense: 8.011 },
    { key: '2029-01-01', income: 4.542, expense: 1.345 },
  ], 'fr');
  const bundle = await build({
    bundle: true, platform: 'browser', write: false, jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"production"' },
    stdin: { resolveDir: process.cwd(), loader: 'tsx', contents: [
      "import {createRoot} from 'react-dom/client';",
      "import Chart from './src/app/(dashboard)/admin/components/GrowthAnalyticsChart';",
      "import Grid from './src/app/(dashboard)/admin/timetable/components/ScheduleGrid';",
      "const slots = [['08:00','08:50'],['09:30','10:45']].map(([startTime,endTime],i)=>({",
      "id:i+1, slotNumber:i+1, day:'MONDAY',classId:1, duration:120, startTime,endTime}));",
      "createRoot(document.querySelector('main')).render(<><Chart data={" + JSON.stringify(points) + "} is12Months={false}/>",
      "<Grid type='timetable' classId={1} classNameStr='1A' slots={slots} subjects={[]} teachers={[]} rooms={[]} /></>);",
    ].join('\n') },
    plugins: [{ name: 'isolated-summary', setup(b) {
      b.onResolve({filter: /(?:LanguageContext|\.\/ScheduleSlot|@prisma\/client)$/}, args => ({path:args.path,namespace:'isolated'}));
      b.onLoad({filter:/.*/, namespace:'isolated'}, ({path}) => ({
        resolveDir:process.cwd(), contents:path.endsWith('LanguageContext')
          ? "import {translations} from './src/lib/translations'; export const useLanguage=()=>({locale:'fr',t:translations.fr});"
          : path === '@prisma/client'
            ? "export const Day=Object.fromEntries('MONDAY TUESDAY WEDNESDAY THURSDAY FRIDAY SATURDAY'.split(' ').map(d=>[d,d]));"
            : "export default ()=>null;",
      }));
    }}],
  });
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({timezoneId:'America/Los_Angeles'});
    await page.route('**/*', route => route.abort());
    page.setDefaultTimeout(5000);
    page.on('pageerror', error => { throw error; });
    await page.setContent('<style>main{width:840px}main .mt-3{height:290px}</style><main></main>');
    await page.addScriptTag({content:bundle.outputFiles[0].text});
    await page.getByText(/2 .* · 2 h 05 min \/ semaine/).first().waitFor();
    for (const [label,values] of [
      [/31 déc/i,['31,137','8,011','23,126']],
      [/1 janv/i,['4,542','1,345','3,197']],
    ] as const) {
      const tick = page.locator('.recharts-xAxis .recharts-cartesian-axis-tick-value').filter({hasText:label});
      await tick.waitFor();
      const box = await tick.boundingBox();
      assert(box);
      await page.mouse.move(box.x + box.width / 2, box.y - 55);
      const tooltip = page.locator('.recharts-tooltip-wrapper').filter({hasText:label});
      await tooltip.waitFor();
      const text = await tooltip.innerText();
      for (const value of values) assert(text.includes(value + ' DT'), text);
    }
    console.log('Verified weekly times and both nonzero day tooltips in Chromium.');
  } finally { await browser.close(); }
}
verify().catch(error => {console.error(error); process.exitCode = 1;});
