// Offline test of the shipping renderer and its compiled utility classes.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { build } from 'esbuild';
import { chromium } from 'playwright';
import postcss from 'postcss';
import tailwindcss from 'tailwindcss';

async function checkMarkdown() {
  const file = 'src/app/(dashboard)/admin/components/HniaMarkdown.tsx';
  const css = await postcss([tailwindcss({ content: [{ raw: readFileSync(file, 'utf8'), extension: 'tsx' }] })])
    .process('@tailwind base; @tailwind utilities;', { from: undefined });
  const token = 'q'.repeat(1300);
  const code = 'const s = "• className: X · address: kept · ** bold ** ---- &lt;";\n' +
    'if (i < 4 && j > 0) sample<T>("' + token + '");';
  const text = [
    '## Exemple', '** Résumé **', '', '- test **important**', '- ' + token, '',
    '`**literal** &lt; <b>`', '', '```ts', code, '```', '',
    '| A | B |', '| --- | --- |', '| texte | ' + token + ' |', '',
    '<img src="https://invalid.invalid/a" onerror="window.compromised=true">', '',
    '<script>window.compromised=true</script>', '', '![skip](https://invalid.invalid/b)',
    '[unsafe](javascript:alert%281%29)', '', '[link](https://example.invalid/' + token + ')',
  ].join('\n');
  const bundle = await build({
    write: false, bundle: true, platform: 'browser', jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"production"' },
    stdin: { resolveDir: process.cwd(), loader: 'tsx', contents: [
      "import {createRoot} from 'react-dom/client';",
      "import Message from './" + file + "';",
      "createRoot(document.querySelector('main')).render(<Message text={" + JSON.stringify(text) + "} />);",
    ].join('\n') },
  });
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.route('**/*', route => route.abort());
    page.setDefaultTimeout(5000);
    await page.setContent('<article style="display:flex;padding:12px"><div style="max-width:740px;min-width:0;flex:1"><main style="width:fit-content;max-width:100%;padding:16px"></main></div></article>');
    await page.addStyleTag({ content: css.css });
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    await page.locator('pre').waitFor();
    assert.deepEqual(await page.locator('strong').allTextContents(), ['Résumé', 'important']);
    assert.equal(await page.locator('p code').textContent(), '**literal** &lt; <b>');
    assert.equal(await page.locator('pre code').textContent(), code + '\n');
    assert.equal(await page.locator('main img, main script, main [onerror], main [href^="javascript:"]').count(), 0);
    assert.equal(await page.evaluate(() => 'compromised' in window), false);
    assert.equal(await page.locator('table').count(), 1);
    for (const width of [320, 390, 1024]) {
      await page.setViewportSize({ width, height: 800 });
      assert.deepEqual(await page.locator('html, article, main, main > div, pre, li, p').evaluateAll(nodes =>
        nodes.filter(node => node.scrollWidth > node.clientWidth + 1).map(node => node.tagName)), [], String(width));
    }
    console.log('Hnia rich text, code fidelity, unsafe content and narrow layouts passed.');
  } finally {
    await browser.close();
  }
}
void checkMarkdown();
