/**
 * probe-a11y.mjs — axe-core 走查 6 个次元, 出力违例明细
 *
 * 目的: **先に実測**。門禁の閾値を決める前に、何が実際に違反しているかを
 * 機械的に把握する（推測で閾値を的决定しない）。
 *
 * 出力: qa/test-results/a11y-probe.json
 *   { dimensions: [{dim, violations: [{id, impact, help, nodes: [...]}]}], totals }
 */
import { chromium } from '@playwright/test';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { mkdirSync, writeFileSync } from 'node:fs';

const INDEX = pathToFileURL(resolve(process.cwd(), 'index.html')).href;
const AXE = resolve(process.cwd(), 'node_modules/axe-core/axe.min.js');
const OUTDIR = resolve(process.cwd(), 'qa/test-results');
mkdirSync(OUTDIR, { recursive: true });

const DIMS = ['0D', '1D', '2D', '3D', '4D', '5D', 'Prototype'];

const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--allow-file-access-from-files', '--enable-webgl', '--use-gl=swiftshader'],
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errs = [];
page.on('pageerror', (e) => errs.push(`pageerror: ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error') errs.push(`console: ${m.text()}`); });

await page.goto(INDEX);
await page.waitForTimeout(800);

const results = [];
for (const dim of DIMS) {
  // 門禁 (tests/e2e/j05-a11y.spec.ts) と同じく、**毎回リロード**してから入る。
  // 連続遷移だと前の次元の残骸が積み上がり、孤立した状態の見落としが生じる。
  await page.goto(INDEX);
  await page.waitForTimeout(800);

  // 0D はモーダルなのでタブが無���、実 DOM を直接開く
  if (dim === '0D') {
    const gate = page.locator('#gate-indicator');
    if (await gate.count()) {
      await gate.click();
      await page.waitForTimeout(500);
    }
  } else {
    await page.locator(`.dim-tab[data-dim="${dim}"]`).click();
    await page.waitForTimeout(1200);
  }

  await page.addScriptTag({ path: AXE });
  const res = await page.evaluate(async () => {
    // @ts-ignore — axe は注入済み
    const r = await window.axe.run(document, {
      resultTypes: ['violations'],
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
    });
    return r.violations.map((v) => ({
      id: v.id,
      impact: v.impact,
      help: v.help,
      helpUrl: v.helpUrl,
      tags: v.tags,
      nodes: v.nodes.slice(0, 6).map((n) => ({
        target: n.target,
        html: (n.html || '').slice(0, 220),
        textContent: (() => {
          try {
            const el = document.querySelector(n.target[0]);
            return el ? JSON.stringify(el.textContent) : '(not found)';
          } catch { return '(err)'; }
        })(),
        anyData: (n.any || []).map((a) => ({ id: a.id, data: a.data })),
        failureSummary: (n.failureSummary || '').slice(0, 320),
      })),
      nodeCount: v.nodes.length,
    }));
  });

  results.push({ dim, violations: res });
  console.log(`\n=== ${dim} === violations: ${res.length}`);
  for (const v of res) {
    console.log(`  [${v.impact ?? 'n/a'}] ${v.id} — ${v.help}  (${v.nodeCount} nodes)`);
    for (const n of v.nodes.slice(0, 2)) {
      console.log(`      ${JSON.stringify(n.target)}`);
      console.log(`        html       : ${n.html}`);
      console.log(`        textContent: ${JSON.stringify(n.textContent)}`);
      console.log(`        anyData    : ${JSON.stringify(n.anyData)}`);
    }
  }
}

const all = results.flatMap((r) => r.violations);
const byId = {};
for (const r of results) {
  for (const v of r.violations) {
    byId[v.id] = byId[v.id] ?? { id: v.id, impact: v.impact, help: v.help, dims: new Set(), count: 0 };
    byId[v.id].dims.add(r.dim);
    byId[v.id].count += v.nodeCount;
  }
}
const summary = Object.values(byId).map((v) => ({ ...v, dims: [...v.dims] }))
  .sort((a, b) => (b.count - a.count));

console.log('\n================ SUMMARY ================');
console.log(`total violations across dims: ${all.length}`);
for (const v of summary) {
  console.log(`  [${v.impact ?? 'n/a'}] ${v.id} — ${v.count} nodes in ${v.dims.join(',')}`);
}
console.log('console errors:', errs.length ? errs : 'なし');

writeFileSync(
  `${OUTDIR}/a11y-probe.json`,
  JSON.stringify({ dimensions: results, summary, consoleErrors: errs }, null, 2),
  'utf8',
);
console.log(`\n→ qa/test-results/a11y-probe.json`);

await browser.close();
