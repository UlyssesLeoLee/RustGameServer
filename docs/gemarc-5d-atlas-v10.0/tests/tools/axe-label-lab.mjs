/**
 * axe-label-lab.mjs — label-content-name-mismatch の解法 isolates 実験
 *
 * 背景: axe の "Label in Name" (WCAG 2.5.3) は
 *   「要素の可視テキストがアクセシブル名に**含まれる**こと」を要求する。
 *   SVG の <g> は複数の <text> を持ち、DOM 上は**間隔なしで連結**される。
 *   どの書き方なら通るかを推測せず機械的に決めるための実験台。
 *
 * 4 案を同一ページに置き、axe で判定する:
 *   A: aria-label は空白区切り連結 ("name kind · domain")
 *   B: aria-label なし (name-from-content に任せる)
 *   C: aria-label は DOM と同じ無間隔連結
 *   D: 詳細行を**兄弟** <g> へ分離 (pointer-events:none)
 *
 * 出力: 各案の PASS/FAIL と実際の accessible name / visible text
 */
import { chromium } from '@playwright/test';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const AXE = resolve(process.cwd(), 'node_modules/axe-core/axe.min.js');

const NAME = 'activity-service';
const L2 = 'Service · Data';
const L3 = '0.1.0 · deployed=false';

const html = `<!doctype html><html lang="ja"><head><meta charset="utf-8">
<style>
  .detail { pointer-events: none; }
  .node { cursor: pointer; }
</style></head><body>
<svg width="400" height="300" viewBox="0 0 400 300">
  <!-- A: aria-label 空白区切り -->
  <g class="node" id="A" tabindex="0" role="button" aria-pressed="false"
     aria-label="${NAME} ${L2} ${L3} Designed">
    <rect x="10" y="10" width="180" height="44" fill="#eee" stroke="#333"/>
    <text x="22" y="30">${NAME}</text>
    <text x="22" y="45">${L2}</text>
    <text x="22" y="58">${L3}</text>
  </g>

  <!-- B: aria-label なし -->
  <g class="node" id="B" tabindex="0" role="button" aria-pressed="false">
    <rect x="10" y="70" width="180" height="44" fill="#eee" stroke="#333"/>
    <text x="22" y="90">${NAME}</text>
    <text x="22" y="105">${L2}</text>
    <text x="22" y="118">${L3}</text>
  </g>

  <!-- C: aria-label 無間隔連結 -->
  <g class="node" id="C" tabindex="0" role="button" aria-pressed="false"
     aria-label="${NAME}${L2}${L3} Designed">
    <rect x="10" y="130" width="180" height="44" fill="#eee" stroke="#333"/>
    <text x="22" y="150">${NAME}</text>
    <text x="22" y="165">${L2}</text>
    <text x="22" y="178">${L3}</text>
  </g>

  <!-- D: 詳細行を兄弟 <g> へ分離 -->
  <g class="node" id="D" tabindex="0" role="button" aria-pressed="false"
     aria-label="${NAME} Service Data Designed">
    <rect x="10" y="190" width="180" height="44" fill="#eee" stroke="#333"/>
    <text x="22" y="210">${NAME}</text>
  </g>
  <g class="detail" id="D-detail" aria-hidden="true">
    <text x="22" y="225">${L2}</text>
    <text x="22" y="238">${L3}</text>
  </g>
</svg>
</body></html>`;

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage();
await page.setContent(html);
await page.addScriptTag({ path: AXE });

const res = await page.evaluate(async () => {
  // @ts-ignore
  const r = await window.axe.run(document, {
    runOnly: { type: 'rule', values: ['label-content-name-mismatch'] },
  });
  const out = {};
  for (const id of ['A', 'B', 'C', 'D']) {
    const el = document.getElementById(id);
    out[id] = {
      visibleText: el.textContent,
      ariaLabel: el.getAttribute('aria-label'),
    };
  }
  return { violations: r.violations.map((v) => ({ id: v.id, targets: v.nodes.map((n) => n.target) })), out };
});

console.log('=== 実測 ===');
for (const [k, v] of Object.entries(res.out)) {
  console.log(`  ${k}: visible=${JSON.stringify(v.visibleText)}  aria-label=${JSON.stringify(v.ariaLabel)}`);
}
const flagged = res.violations.flatMap((v) => v.targets.map((t) => t.join(' ')));
console.log('\n=== 判定 ===');
for (const k of ['A', 'B', 'C', 'D']) {
  const hit = flagged.some((t) => t.includes(`#${k}`));
  console.log(`  ${k}: ${hit ? 'FAIL' : 'PASS'}`);
}
console.log('\nviolations:', res.violations.length ? JSON.stringify(res.violations, null, 2) : 'なし');

await browser.close();
void pathToFileURL;
