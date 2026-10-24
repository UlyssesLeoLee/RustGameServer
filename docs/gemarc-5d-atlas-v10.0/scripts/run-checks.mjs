#!/usr/bin/env node
/**
 * run-checks.mjs — 検証チェーンを一括実行する (fail-closed)
 *
 * なぜこれが必要か (对抗審査で実測した穴):
 *   - vitest の coverage provider は**レポートディレクトリを掃除してから**書く。
 *     したがってテストが途中で落ちると `coverage-summary.json` が**消えたまま**残る。
 *   - 旧実装の `verify.mjs` は産物欠落を `NOT_TESTED` (= hard_fail 0) 扱いし、
 *     検証全体が**終了コード 0** で通っていた (fail-open)。
 *
 * 本スクリプトの責務:
 *   1. 先に**産物(delete)**する — 後の工程が失敗しても「前回成功的産物」が残らない
 *   2. 検証を順番に実行し、**1 つでも失敗したら非 0 で終わる**
 *   3. どの段で落ちたかを明確に出力する
 *
 * 使い方: node scripts/run-checks.mjs
 */

import { rmSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

/** 実行前に消す物 (=test の構造化結果。消さないと「前回の成功」が混ざる) */
const ARTIFACTS = [
  'qa/test-results/vitest.json',
  'qa/test-results/e2e.json',
  'qa/test-results/a11y.json',
  'qa/test-results/a11y-probe.json',
  'qa/coverage',
];

function clean() {
  for (const rel of ARTIFACTS) {
    const p = join(ROOT, rel);
    if (!existsSync(p)) continue;
    rmSync(p, { recursive: true, force: true });
    console.log(`[clean] removed ${rel}`);
  }
}

function run(label, cmd, args) {
  console.log(`\n──── ${label} ────`);
  try {
    execFileSync(cmd, args, { cwd: ROOT, stdio: 'inherit', shell: process.platform === 'win32' });
  } catch (e) {
    console.error(`\n✗ ${label} が失敗 (exit=${e.status ?? 'signal'})`);
    console.error('  产物は実行前に削除済みなので、古い成果物が「PASS の証拠」として残ることはない。');
    process.exit(e.status || 1);
  }
  console.log(`✓ ${label}`);
}

clean();

run('build (単一 HTML + オフライン門禁)', 'node', ['scripts/build.mjs']);
run('unit + coverage (vitest)', 'npx', ['vitest', 'run', '--coverage']);
run('e2e + a11y (Playwright / file://)', 'npx', ['playwright', 'test', '--project=file-desktop']);
run('visual (6 次元 × 2 ビューポート)', 'node', ['tests/verify-visual.mjs', 'qa/visual']);
run('structural self-check (verify.mjs)', 'node', ['scripts/verify.mjs']);
run('QA report regeneration', 'node', ['scripts/generate-qa-report.mjs']);

console.log('\n✅ 検証チェーン完走 — 全工程 PASS');
