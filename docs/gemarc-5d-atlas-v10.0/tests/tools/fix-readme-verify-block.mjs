import { readFileSync, writeFileSync } from 'node:fs';

const p = 'D:/RustGameServer/docs/gemarc-5d-atlas-v10.0/README.md';
const lines = readFileSync(p, 'utf8').split(/\r?\n/);

// 「### 検証」直後の powershell ブロックを置き換える (行数に依存しない marker 基準)
const head = lines.findIndex((l) => l.trim() === '### 検証');
if (head < 0) throw new Error('「### 検証」が見つからない');
const fenceStart = lines.findIndex((l, i) => i > head && l.trim() === '```powershell');
if (fenceStart < 0) throw new Error('powershell フェンスが見つからない');
const fenceEnd = lines.findIndex((l, i) => i > fenceStart && l.trim() === '```');
if (fenceEnd < 0) throw new Error('閉じフェンスが見つからない');

const block = [
  '```powershell',
  '# 推奨: 一括 (fail-closed)。途中で失敗したら產物は残らない',
  'npm run check',
  '# = build → vitest --coverage → playwright (E2E + a11y) → 視覚検証 → verify.mjs → QA_FINAL 再生成',
  '',
  '# 個別に走らせる場合 (個数は QA_FINAL.md / results.json を参照)',
  'npx vitest run --coverage                            # 単体 + 覆盖率門禁',
  'npx playwright test --project=file-desktop            # E2E + 無障礙門禁 (axe-core, file://)',
  'node tests/verify-visual.mjs qa/visual               # 6 次元 × 2 ビューポート 撮影',
  'node scripts/verify.mjs                              # 構造チェック',
  'node scripts/generate-qa-report.mjs                  # QA_FINAL.md を再生成',
  '```',
];

const note = [
  '',
  '> JSON の構造化結果は **reporter 設定側** (`vitest.config.ts` / `playwright.config.ts`) で',
  '> `qa/test-results/*.json` に直接出力される。CLI で `--reporter=json` を付けると',
  '> ファイル出力されないため**使わない** (古い数値が残り PASS に見える drift の原因)。',
  '> `vitest run --coverage` は `qa/coverage/` を掃除してから書くため、途中で落ちると',
  '> 產物が消える — `verify.mjs` はそれを **FAIL** として扱う (fail-closed)。',
];

const out = [...lines.slice(0, fenceStart), ...block, ...note, ...lines.slice(fenceEnd + 1)];
writeFileSync(p, out.join('\n'), 'utf8');
console.log(`README.md: ${fenceStart + 1} 行目付近の検証ブロックを置換 (${fenceEnd - fenceStart + 1} → ${block.length + note.length} 行)`);
