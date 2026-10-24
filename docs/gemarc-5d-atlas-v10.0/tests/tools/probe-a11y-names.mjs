/**
 * probe-a11y-names.mjs — 2D ノードのアクセシブル名と可視テキストの突合確認
 *
 * 修正後の aria-label が「可視テキストを含む」ことは axe が担保しているが、
 * **読みやすさ**は機械では判定できない。実測値を出して目視確認する。
 */
import { chromium } from '@playwright/test';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const INDEX = pathToFileURL(resolve(process.cwd(), 'index.html')).href;

const browser = await chromium.launch({
  channel: 'chrome', headless: true,
  args: ['--allow-file-access-from-files', '--enable-webgl', '--use-gl=swiftshader'],
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.goto(INDEX);
await page.locator('.dim-tab[data-dim="2D"]').click();
await page.waitForTimeout(1400);

const rows = await page.evaluate(() => {
  const out = [];
  const nodes = [...document.querySelectorAll('#dimension-panel g.d2-node[data-node-id]')].slice(0, 4);
  for (const n of nodes) {
    out.push({
      id: n.getAttribute('data-node-id'),
      ariaLabel: n.getAttribute('aria-label'),
      visibleText: n.textContent,
      textNodes: [...n.querySelectorAll('text')].map((t) => t.textContent),
    });
  }
  // Table ノードが 1 行統合されているか
  const table = [...document.querySelectorAll('#dimension-panel g.d2-node[data-node-id]')]
    .find((n) => (n.getAttribute('data-node-id') || '').includes('tbl'));
  return { out, table: table ? { id: table.getAttribute('data-node-id'), texts: [...table.querySelectorAll('text')].map((t) => t.textContent) } : null };
});

console.log('=== ノードのアクセシブル名 ===');
for (const r of rows.out) {
  console.log(`  id      : ${r.id}`);
  console.log(`  label   : ${r.ariaLabel}`);
  console.log(`  visible : ${JSON.stringify(r.visibleText)}`);
  console.log(`  texts   : ${JSON.stringify(r.textNodes)}`);
  console.log('');
}
console.log('=== Table ノード ===');
console.log(rows.table ? `  ${rows.table.id}: ${JSON.stringify(rows.table.texts)}` : '  (Table ノードが 2D 視野内に無い)');

await browser.close();
