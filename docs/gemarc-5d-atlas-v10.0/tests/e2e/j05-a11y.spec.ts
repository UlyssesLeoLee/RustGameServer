/**
 * j05-a11y.spec.ts — axe-core 無障礙門禁
 *
 * 仕様 `quality_assurance.accessibility`:
 *   全 6 次元 (0D ゲートモーダル / 1D / 2D / 3D / 4D / 5D / Prototype) に対して
 *   WCAG 2.0 A / 2.0 AA / 2.1 A / 2.1 AA の違反が **0 件**であること。
 *
 * ⚠ 恒真チェック回避 (この門禁が「空振り PASS」しないこと):
 *   axe が読み込まれていない / ページが白紙 の場合に run() が返すのは
 *   「違反 0 件」であって「合格」ではない。従って以下を**必ず**検証してから
 *   違反数を見る:
 *     1. アプリが実際に起動している (#app が見えている / data-dimension がある)
 *     2. axe 本体が注入されている (typeof window.axe === 'function')
 *     3. axe が実際に規則を評価した (評価ルール数 > 0)
 *     4. 走査対象の DOM が十分大きい (要素数 > 100)
 *   この 4 つが 1 つでも欠けたら **FAIL** (NOT_PASS) とする。
 */

import { test, expect } from '@playwright/test';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';

const INDEX = pathToFileURL(resolve(process.cwd(), 'index.html')).href;
const AXE = resolve(process.cwd(), 'node_modules/axe-core/axe.min.js');
const OUT = resolve(process.cwd(), 'qa/test-results/a11y.json');

/** 走査対象の次元。0D はモーダル (タブではない) ため別扱い。 */
const DIMS = ['1D', '2D', '3D', '4D', '5D', 'Prototype'];

type AxeResult = {
  dim: string;
  violations: { id: string; impact: string | null; help: string; nodes: number }[];
  ruleCount: number;
  elementCount: number;
  axeVersion: string;
};

const collected: AxeResult[] = [];

/**
 * 次元が**実際に描画された**ことの確認 (空振り防止の要)。
 *
 * なぜ必要か: axe の ruleCount > 0 は**白紙ページでも 4 になる**ため
 * 「走査対象が空か」の実測になっていない。また elementCount は
 * document 全体 (アプリ枠) を数えるので、次元パネルが壊れて空でも
 * 100 を超える。因此「その次元が本当に描画された」ことを別途確認する。
 */
async function assertDimensionRendered(page: import('@playwright/test').Page, dim: string) {
  await expect(page.locator('#app')).toHaveAttribute('data-dimension', dim);

  const panel = page.locator('#dimension-panel');
  await expect(panel).toBeVisible();

  const info = await page.evaluate(() => {
    const p = document.getElementById('dimension-panel');
    return {
      childElements: p ? p.querySelectorAll('*').length : 0,
      text: (p?.textContent ?? '').slice(0, 400),
      canvases: p ? p.querySelectorAll('canvas').length : 0,
      status: (document.getElementById('status-text')?.textContent ?? '').trim(),
    };
  });

  expect(info.childElements, `${dim} のパネルに要素が無い = 描画されていない`).toBeGreaterThan(0);
  expect(info.text, `${dim} が未実装扱いされている`).not.toContain('未实现');
  expect(info.status.length, `${dim} のステータスが空 = 初期化されていない`).toBeGreaterThan(0);
  expect(info.status, `${dim} のステータスが初期化のまま`).not.toContain('初始化');
  if (dim === '3D' || dim === '4D' || dim === '5D') {
    expect(info.canvases, `${dim} に canvas が無い = 3D ステージ未マウント`).toBeGreaterThan(0);
  }
}

test.describe.configure({ mode: 'serial' });

test.afterAll(() => {
  mkdirSync(resolve(process.cwd(), 'qa/test-results'), { recursive: true });
  /** プロジェクトごとに結果を突き合わせる (同一ファイルに集約) */
  let merged: Record<string, unknown> = { projects: {} };
  try {
    merged = JSON.parse(readFileSync(OUT, 'utf8'));
  } catch { /* 初回は空 */ }
  const projects = (merged.projects ?? {}) as Record<string, unknown>;
  projects[test.info().project.name] = {
    scannedAt: new Date().toISOString(),
    dimensions: collected,
    totalViolations: collected.reduce((n, d) => n + d.violations.length, 0),
  };
  merged.projects = projects;
  merged.totalViolations = Object.values(projects).reduce(
    (n: number, p: any) => n + (p?.totalViolations ?? 0), 0,
  );
  writeFileSync(OUT, JSON.stringify(merged, null, 2), 'utf8');
});

test.describe('axe-core 無障礙門禁 (WCAG 2.0/2.1 A + AA)', () => {

  test('A0: 前提 — アプリが起動し axe が実際に注入されている', async ({ page }) => {
    await page.goto(INDEX);
    await expect(page.locator('#app')).toBeVisible();
    await expect(page.locator('#app')).toHaveAttribute('data-dimension', /.+/);
    await page.addScriptTag({ path: AXE });
    const axeOk = await page.evaluate(() => typeof (window as any).axe?.run === 'function');
    expect(axeOk, 'axe-core が注入されていない').toBe(true);
  });

  for (const dim of DIMS) {
    test(`A-${dim}: ${dim} に WCAG 違反 0 件`, async ({ page }) => {
      await page.goto(INDEX);
      await page.locator(`.dim-tab[data-dim="${dim}"]`).click();
      await page.waitForTimeout(1200);
      // 先に「本当に描画された」ことを確認する (空振り防止)
      await assertDimensionRendered(page, dim);
      await page.addScriptTag({ path: AXE });

      const res = await page.evaluate(async () => {
        const axe = (window as any).axe;
        if (typeof axe?.run !== 'function') {
          return { error: 'axe-not-loaded', violations: [], ruleCount: 0, elementCount: 0, version: '' };
        }
        const r = await axe.run(document, {
          runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
        });
        return {
          error: '',
          violations: r.violations.map((v: any) => ({
            id: v.id, impact: v.impact ?? null, help: v.help, nodes: v.nodes.length,
          })),
          ruleCount: (r.passes?.length ?? 0) + (r.violations?.length ?? 0) + (r.incomplete?.length ?? 0),
          elementCount: document.querySelectorAll('*').length,
          version: String(axe.version ?? ''),
        };
      });

      // ── 恒真チェックの逆向きガード ──────────────────────────────
      expect(res.error, `axe 実行エラー: ${res.error}`).toBe('');
      expect(res.axeVersion ?? res.version, 'axe のバージョンが取れない').not.toBe('');
      expect(res.ruleCount, 'axe が規則を 1 つも評価していない = 空振り').toBeGreaterThan(0);
      expect(res.elementCount, '走査対象 DOM が空 = ページが読めていない').toBeGreaterThan(100);

      collected.push({
        dim,
        violations: res.violations,
        ruleCount: res.ruleCount,
        elementCount: res.elementCount,
        axeVersion: res.version,
      });

      const detail = res.violations
        .map((v: any) => `[${v.impact ?? 'n/a'}] ${v.id} (${v.nodes} nodes) — ${v.help}`)
        .join(' | ');
      expect(res.violations, `WCAG 違反:\n${detail}`).toHaveLength(0);
    });
  }

  test('A-0D: 0D 存在性ゲートモーダルに WCAG 違反 0 件', async ({ page }) => {
    await page.goto(INDEX);
    const gate = page.locator('#gate-indicator');
    await expect(gate).toBeVisible();
    await gate.click();
    await expect(page.locator('#modal-root .modal')).toBeVisible();
    await assertDimensionRendered(page, '2D');
    await page.addScriptTag({ path: AXE });

    const res = await page.evaluate(async () => {
      const axe = (window as any).axe;
      if (typeof axe?.run !== 'function') {
        return { error: 'axe-not-loaded', violations: [], ruleCount: 0, elementCount: 0, version: '' };
      }
      const r = await axe.run(document, {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
      });
      return {
        error: '',
        violations: r.violations.map((v: any) => ({
          id: v.id, impact: v.impact ?? null, help: v.help, nodes: v.nodes.length,
        })),
        ruleCount: (r.passes?.length ?? 0) + (r.violations?.length ?? 0) + (r.incomplete?.length ?? 0),
        elementCount: document.querySelectorAll('*').length,
        version: String(axe.version ?? ''),
      };
    });

    expect(res.error, `axe 実行エラー: ${res.error}`).toBe('');
    expect(res.version, 'axe のバージョンが取れない').not.toBe('');
    expect(res.ruleCount, 'axe が規則を 1 つも評価していない = 空振り').toBeGreaterThan(0);
    expect(res.elementCount, '走査対象 DOM が空 = ページが読めていない').toBeGreaterThan(100);

    collected.push({
      dim: '0D',
      violations: res.violations,
      ruleCount: res.ruleCount,
      elementCount: res.elementCount,
      axeVersion: res.version,
    });

    const detail = res.violations
      .map((v: any) => `[${v.impact ?? 'n/a'}] ${v.id} (${v.nodes} nodes) — ${v.help}`)
      .join(' | ');
    expect(res.violations, `WCAG 違反:\n${detail}`).toHaveLength(0);
  });

});
