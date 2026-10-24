import { defineConfig } from 'vitest/config';

/**
 * vitest 設定 — 単体テストのみ
 *
 * 陷阱: vitest の既定 include は「全 .test/.spec ファイル」なので、
 * Playwright の E2E ファイル (tests/e2e/ 配下の spec) まで拾って
 * 「Playwright Test did not expect test.describe() to be called here」で落ちる。
 * include を tests/unit に限定して**ディレクトリ境界**を守る。
 */
export default defineConfig({
  test: {
    include: ['tests/unit/**/*.test.ts'],
    exclude: ['node_modules/**', 'tests/e2e/**', 'dist/**', '.build/**'],
    environment: 'node',
    /**
     * JSON レポーターは**設定ファイル内で** outputFile を指定する。
     * CLI で `--reporter=json` を付けるとファイル出力ではなく標準出力だけになり、
     * `verify.mjs` が読む `qa/test-results/vitest.json` が更新されないまま残る
     * (古い数値で PASS する drift)。設定に埋め込むことでFootgun を無くす。
     */
    reporters: [['json', { outputFile: 'qa/test-results/vitest.json' }], 'basic'],
    coverage: {
      provider: 'v8',
      /**
       * 覆盖范围 = **可纯逻辑单测的核心**, 不含 DOM/three.js 渲染层.
       *   src/sim/**        事件引擎 + 因果 A/B (4D / 5D 的脑子)
       *   src/core/graph.ts 图查询原语 (ancestors / findPath / findCycles / impact)
       *   src/core/bus.ts   维度脊柱 (1D→2D→3D→4D→5D 的唯一连接点)
       * 渲染层 (dims / diagrams / three / proto) 由 E2E 覆盖, 走覆盖率统计意义不大.
       */
      include: ['src/sim/**', 'src/core/graph.ts', 'src/core/bus.ts'],
      reporter: ['text-summary', 'text', 'json-summary'],
      reportsDirectory: 'qa/coverage',
      /**
       * 门禁阈值 —— 数字是**实测后回填**的, 不是拍脑袋.
       * 低于阈值直接让 `vitest run --coverage` 失败, 门禁不能是摆设.
       */
      thresholds: {
        statements: 90,
        branches: 80,
        functions: 85,
        lines: 90,
      },
    },
  },
});
