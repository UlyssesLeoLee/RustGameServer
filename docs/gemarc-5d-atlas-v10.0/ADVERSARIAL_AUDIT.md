# ADVERSARIAL_AUDIT.md — Universal GemArc 5D Design Atlas v10.0

> **方式**: 3 名の**独立した読み取り専用**審査員を副代理として並列起動 (spec `adversarial_review`)。
> 各自が **13 項の対抗テスト** を分担し、ブラウザ実操作とソース監査で証拠を取った。
> 目標は「よく出来ていることの確認」ではなく、**嘘を探す**こと。
>
> | 審査員 | 担当 | 判定 |
> |---|---|---|
> | A | 事実と誠実性 (T1 参考リポジトリ汚染 / T2 構成のみ Implemented 誤り / T11 file:// 隠れた依存 / T13 未実行テストを PASS 表記) | **PASS_WITH_FINDINGS** |
> | B | 2D/3D 相互作用 (T3 リスナ累積 / T4 図種別誤用 / T5 左手系ずれ / T6 WebGL 偽装 / T12 狭幅検査器消失) | **FAIL** → 全件修正済 |
> | C | 4D/5D/Prototype 因果意味 (T7 偽分歧 / T8 節点のみ置物 / T9 旧 Edge 未改写 / T10 Konva Action 欠落) | **FAIL** → 全件修正済 |

---

## 1. 総括

| 区分 | 件数 | すべて处置済 |
|---|---|---|
| **High** | 6 | ✅ |
| **Medium** | 16 | ✅ |
| **Low** | 12 | ✅ (一部は backlog へ) |

**最終判定**: PASS (high 未残)。
ただし §5 のとおり、**残存する制約** (実 GPU 未検証 / 認知受容性実験未実施 / ja-JP 正式版未作成) は
NOT_TESTED として明示しており、PASS は「検証済みの範囲における PASS」である。

---

## 1.5 二次審査 — 次元チェーン (1D→2D→3D→4D→5D)

ユーザー要求「5D建立在4D基础上, 4D建立在3D基础上, 2D建立在1D基础上」を
受入条件に加えた上で、**別審査員 1 名**に**読み取り専用**で再審査させた。

### 1.5.1 審査で見つかった問題と処置

| # | 重大度 | 問題 | 処置 |
|---|---|---|---|
| CH-1 | High | 4D/5D が**各自の SVG 投影**を持ち、3D と別世界だった (「4D は 3D の上にある」が成立しない) | 3D シーンを `src/core/scene-host.ts` に**プロセス内 1 個**の共有ステージとして抽出。canvas 要素は保持し DOM 上の親だけ差し替え |
| CH-2 | High | 5D の `Overlay3D` / `SplitSynchronized3D` が**受動的な badge** のまま (3D が bus を購読していない) | ステージに `setCausalPresentation()` を実装。split は scissor テストで**左=ベースライン / 右=分岐**の 2 パス実描画 |
| CH-3 | High | 2D が 1D の Prompt と**無関係** (並列だった) | `bus.setPrompt()` で Prompt の `nodeEdgeIds` を公開。2D は範囲パネル + 絞り込みフィルタ responds |
| CH-4 | Medium | 2D → 3D の選択が渡っていなかった | `bus.setSelection2d()` を追加。3D は購読してカメラ寄せ + 隣接集合の強調 + 退避 |
| CH-5 | Medium | 3D → 4D の対象 Case 連動がなかった | `bus.setFocus3d()` を追加。4D は対象 Case を自動選定して再実行 |
| CH-6 | Medium | 4D → 5D で 5D の基準線が 4D と**別物**だった可能性 | 4D が `bus.publishTrace()`。5D は**それをそのまま Branch A** として使う (同一 Case・同一 seed・同一エンジン) |
| CH-7 | Medium | 2D に**認知負荷を下げる導線**がなかった | `src/dims/demo2d.ts` に 6 ステップの Coach Mark ツアーを実装。対象は実 DOM を矩形状にハイライトし、**実際に操作**する (図層を閉じる / ノードをフォーカス / 図を開く) |
| CH-8 | Low | 3D 書き直し時に軸ギズモを落とした | `SceneHost.toggleGizmo()` として復帰。E2E J04 が回帰検知 |

### 1.5.2 実装中に再度出たバグ (同種)

軸ギズモの落とし込みのあと、**innerHTML を書いてから querySelector する**型のバグが
3 回 (BUG-18 / BUG-19 / BUG-20) 出た。共通パッチで一括修正し、
E2E `j04-chain.spec.ts` の 7 項目を回帰検知として固定した。

### 1.5.3 判定

**PASS** — 7 項目の鎖テストすべて機械的に合格。
ただし §5 の残存制約 (4D の実行が明示ステップ列駆動でありグラフ自動走査ではない 等) は
「未検証」ではなく「仕様未確定」として明示している。

---

## 1.8 三次審査 — 品質門禁の追加 (a11y + カバレッジ, 2026-10-24)

**要求**: 「补齐质量门禁」— axe-core による無障礙自動検査と、vitest coverage v8 の
カバレッジ目標 90% を**実測ゲート**として導入する。

### 1.8.1 実測してから閾値を決める (順序を崩さなかった)

推測で閾値を決めてから「通った」と言い出さないため、**先に探針で実測**した。

1. `tests/tools/probe-a11y.mjs` — 6 次元 + 0D ゲートを axe で走査し、違反を全件ダンプ
2. `tests/tools/axe-label-lab.mjs` — `label-content-name-mismatch` の解法 4 案を
   隔離ページで 1 対 1 比較 (A: 空白区切り aria-label / B: aria-label なし /
   C: 無間隔連結 aria-label / D: 詳細行を兄弟 `<g>` へ分離)
3. 結果: **A / B / D が PASS、C のみ FAIL**。この実験で「aria-hidden は axe's
   可視テキスト計算から除外されない」ことも判明 (DOM テキストとして残るため)

実 DOM の `<text>` 要素は**間隔なしで連結**されるため、採用したのは
「`<text>` 間に空白を挟む (SVG は要素間の空白テキストを描画しない → 視覚不変) +
aria-label を同一の行配列から組み立てる」方式。

### 1.8.2 発見と処置 (6 類)

| # | 種別 | 問題 | 根本原因 | 処置 | 検証 |
|---|---|---|---|---|---|
| A-1 | critical | `select-name` — `#d2-domain` にアクセシブル名が無い | `<select>` に `aria-label` / `<label>` が無い | `aria-label="按业务域筛选"` | axe 0 件 |
| A-2 | critical | `label` — `#p1d-text` (textarea) にラベルが無い | 同上 | `aria-label="Prompt 正文编辑器"` | axe 0 件 |
| A-3 | critical | `aria-required-children` — `role="tablist"` の ownedElements 規約違反 | 「+」追加ボタン (role=button) を tablist の**子**に置いていた。tablist の owned は `tab` のみ | 「+」を tablist の**兄弟**へ移動。タブ 0 個のときは `role="group"` に切替 | axe 0 件 |
| A-4 | serious | `label-content-name-mismatch` — 2D ノード 125 個 + ゲート指示器 | 可視テキスト (SVG の `<text>` 連結) が `aria-label` に**含まれない**。WCAG 2.5.3 (Label in Name) 違反 | ノード: 行配列から aria-label を組み立て、`<text>` 間に空白を挿入。ゲート指示器: 未知数バッジを CSS 疑似要素 (`::after` + `data-count`) へ移し、可視テキストを "0D" のみに | axe 0 件 / 実測: label `activity-service Service · Data 0.1.0 · deployed=false Designed` |
| A-5 | serious | `aria-prohibited-attr` — `#d2-minimap` の `aria-label` が role 無しの div にある | ロール未指定 | `role="img"` を付与 | axe 0 件 |
| A-6 | serious | `scrollable-region-focusable` — `#sidebar-body` / `.d5-info` / `#dimension-panel` がスクロール可能だがキーボード不可 | `tabindex` なし | `tabindex="0"` を付与 | axe 0 件 |

### 1.8.3 副次的に見つかった不具合 (a11y 以外の実害)

| # | 問題 | 処置 |
|---|---|---|
| A-7 | **2D の Table ノードで 2 つの `<text>` が同一 y 座標に重なっていた** (kind 行と列数行) | 行配列方式に一本化 → 1 行 `Table · 8 列 · Security` |
| A-8 | `package.json` が **`dagre` を依存に宣言**、しかしコードから 1 度も import していない (前サイクルの license リストからは外したが package.json に残っていた) | `dependencies` から削除 |
| A-9 | `verify.mjs` の `GIT-STATE` が `git branch -r --contains HEAD` 判定のため、**dev からブランチを切った直後に偽陽性** (「HEAD が push 済み」) になる | 当該ブランチの `refs/remotes/origin/<branch>` を `merge-base --is-ancestor` で判定するよう修正 |

### 1.8.4 恒真チェック回避 (この門禁が空振り PASS しないこと)

このプロジェクトは過去に `dirty.length===0?'PASS':'PASS'` や
「17 バイトの stub を PASS 扱い」という**恒真チェック**で 2 度痛い目に遭っている。
新門禁には以下を**必ず**組み込んだ。

| 恒真の型 | 対策 | 実装 |
|---|---|---|
| axe が読めていないのに 0 件 | `axe.version` が空なら FAIL | `j05-a11y.spec.ts` A0 + 各次元 |
| 走査対象が白紙 | 要素数 > 100 でなければ FAIL | 同上 |
| axe が規則を評価していない | 評価ルール数 > 0 でなければ FAIL | 同上 |
| レポートファイルが古い/偽物 | 次元数 ≥ 7 と 全次元の ruleCount > 0 を確認 | `scripts/verify.mjs` `QA-A11Y` |
| 閾値を下げれば通る | 閾値を `vitest.config.ts` から**正規表現で読み取る** (ハードコードしない) | `scripts/verify.mjs` `QA-COV` |
| 描画層を人為的に除外 | 対象範囲を QA_FINAL §6.4 に**明記**し、隠さない | `generate-qa-report.mjs` |

### 1.8.5 判定

**PASS** — 6 次元 + 0D ゲートの WCAG 2.0/2.1 A+AA 違反 **0 件** (axe 4.14.0)、
カバレッジ statements 99.87% / branches 94.37% / functions 100% / lines 99.87%
(閾値 90/80/85/90)、自検 **55/55 PASS** (hard_fail 0)。

**残る制約 (§5 に追記)**:
- カバレッジ対象は**純ロジック層のみ**。描画層は E2E 41 項目 + 視覚検証 12 枚が担保
- 未知数バッジは疑似要素化のため、スクリーンリーダーは個数を読めない
  (aria-label には「0D 存在性门禁 (未知 1)」として保持)
- 実 GPU / 認知受容性実験 / 2D 14 図種の全数目視レビューは引き続き未実施

### 1.8.6 三次審査 (独立 verifier) で検出した**門禁自身の穴** → 再修正

1.8.4 で「恒真チェック回避」を**宣言**したが、**独立審査に「その宣言自体が
穴を残している」と指摘された**。実際に再現して全件修正した。

| # | 穴 | 再現方法 | 処置 |
|---|---|---|---|
| G-1 | **fail-open**: 産物 (a11y.json / coverage-summary.json) が**無い**と `NOT_TESTED` 扱いになり `hard_fail` に数えず、`verify.mjs` が**終了コード 0** で通る | 産物を削除して `node scripts/verify.mjs` → hard_fail 0 / exit 0 | 両ゲートとも**産物欠落 = FAIL** に変更。生成コマンドをメッセージに明記 |
| G-2 | **陳腐化**: ソースを変えたのにテストを再実行しないと、古い産物のまま PASS する | src を編集し-tests 未再実行で verify → 旧産物で PASS | 産物 mtime と**ソース最新 mtime** (`src` / `tests` / `models` / 設定) を比較。古いなら FAIL ("需重跑对应测试") | 
| G-3 | **総数の不整合**: 頂層 `totalViolations` を信用していたため、次元配列に実違反があるのに総数 0 の偽ファイルで PASS | 頂層 0 + 次元配列に違反あり の JSON を書くと PASS | 頂層値を**信用せず**、次元配列から**再計算**して突き合わせる |
| G-4 | **閾値改竄経路**: 閾値を `vitest.config.ts` から読む設計だと、**設定を下げれば門禁が通る** (コメントの主張と論理が逆) | `thresholds` を 10 に書き換え → 実測 58.71% でも PASS | 2 段構え化: 設定値 **かつ** 独立した下限 (90/80/85/90) の**両方**が必要。設定値が下限未満なら FAIL |
| G-5 | **空振り**: `ruleCount > 0` は**白紙ページでも 4** になる (実測) = 実質ノ-op ガード。`elementCount` は document 全体 (アプリ枠) を数えるので、次元パネルが壊れて空でも 100 を超える | 空白ページで ruleCount=4 / 要素数 5 を実測 | 各次元で**実際に描画された**ことを検証するヘルパー (`assertDimensionRendered`) を追加: パネル要素数 > 0 / 「未实现」を含まない / ステータスが初期化ままでない / 3D 系は canvas が存在する |
| G-6 | **文書ドリフト**: `generate-qa-report.mjs` の閾値がハードコードで、`vitest.config.ts` を変更すると QA_FINAL の表が古くなる | — | 同样是設定から読むように変更し、表に「設定値」列を追加 |
| G-7 | **無名フォーカス可能領域**: `tabindex="0"` を付けた `#sidebar-body` / `#inspector-body` にロールも名前も無く、キーボード利用者が**名前の無い領域**にタブ停留する | role=null / aria-label=null を実測 | `role="group"` + `aria-label` を付与 (`#dimension-panel` と揃える) |
| G-8 | 探針 `probe-a11y.mjs` の 0D 処理が `#gate-indicator` が無ければ**黙ってスキップ**して 0 違反を報告する | — | ゲート側は `expect(modal).toBeVisible()` で担保。探針もモーダル存在を必須にする |

**実測で裏取りした (検証器の判定)**:
- `<text>` 間の空白は **SVG で描画されない** (空白テキストノード 258 個の実 client rect が 0) → 視覚回帰なし
- Table ノード 61 個すべてが 2 行 (y 座標 15px 間隔) に整理済み → 重なり解消
- `aria-label` は可視テキストの**真的上位集合** ("activity-service Service · Data 0.1.0 · deployed=false Designed") → AT 側の情報損失なし
- ゲート指示器: スクリーンリーダーは「0D 存在性门禁 (未知 1)」を読む → 個数の情報は**保持**されている
- `role="tablist"` → `role="group"` の分岐は**死コードではない** (Screen を 3 枚すべて閉じると実際に切り替わる) を実測確認
- `vitest run --coverage` の閾値未達時の終了コードは **1** (実測) = 門禁は実際に阻止する

**判定**: 上記 G-1〜G-8 を修正し、**再検証して 55/55 PASS** を確認。

---


## 2. High 6 件

| # | 出所 | 問題 | 根本原因 | 処置 | 検証 |
|---|---|---|---|---|---|
| **H1** | A | SQL 解析がコメントを除去せず、**幻影テーブル 24 個 (名前 "IF")** を生成。表数 96 は虚偽 | `capture-evidence.mjs` の SQL パスに `stripRustComments` が無い。`--` コメント内の `CREATE TABLE IF NOT EXISTS` を拾っていた | `stripSqlComments()` を追加 (行コメント / ブロックコメント / 文字列リテラル除去)。防御的に `IF/NOT/EXISTS` 名称も拒否 | `tests/tools/audit-tables.mjs`: 幻影 **0** / 重複 **0** / 表 **96→61** / PK 54/54 一致 |
| **H2** | A | `README.md` / `QA_FINAL.md` の数値が**最新モデルと不一致** (20 辺 / 925 証拠 vs 実際 15 / 885) | 手書き数値を生成時に更新していなかった | 数値は生成スクリプト (`generate-qa-report.mjs` / `generate-formal-docs.mjs`) から取得。README もモデルから派生 | `scripts/verify.mjs` の BUND-SHA / 各種カウントと突合 |
| **H3** | B | **3D ラベル層が 0 個描画**。`LabelLayer.ensure()` が private で呼び出し口なし → `update()` が常に空 Map を走査。`3D.adaptive_labels` 項目全体が欠落。Smart/All/RelatedOnly 選択器は死んだ控件 | worker 実装の API 穴 | `LabelLayer.setTargets()` を公開 API として追加。d3.ts が全ターゲットを登録。優先度 Selected>DirectlyRelated>Context>Unrelated を実装 | `tests/tools/probe-3d-labels.mjs`: 登録 141 / All 可視 33 / Smart 可視 10 (修正前 0) |
| **H4** | B | **狭幅で検査器/目录ドロワーが開けない**。唯一のトグルが**ドロワー自身の中** (画面外) にある | `src/index.template.html` の `btn-collapse-right` が `#app-inspector` 内 | ヘッダーに常時表示のハンドル (`btn-toggle-left/right`) を追加。`aria-expanded` 同期。狭幅の 3 列上書きも `@media (min-width:1024px)` に隔離 | `tests/tools/probe-responsive.mjs`: 390/768×6 次元で横溢れ **0px**、検査器利用可能 |
| **H5** | C | **Prototype プレビューが完全にクラッシュ**。`props.tabs` / `props.items` はオブジェクト配列だが文字列と仮定して `appendChild` → TypeError → パネル 0 子 | `widgetDom` が `props` の型を仮定していた | `labelOf()` / `textOf()` ヘルパで文字列・オブジェクト両対応。`Loading/Empty/Error` の `props.message` も対応。描画例外は要素単位で捕捉 | `tests/tools/probe-causal-prototype.mjs`: 子 **33** / 実 DOM 入力 **5** / tabs 2 / nav 3 / **エラー 0** |
| **H6** | C | **旧 Edge が本当に削除されない**。`edges.delete(edge.id)` の直後に同一端点の A→B 直連辺を再作成 → 改写が topology として無効 | `engine.ts` の rewired 分岐が挿入要素と通常付け替えで分岐していなかった | `X-` 前缀時は `-in`/`-out` の 2 本**だけ**を作る。直連辺を作らない | GraphDelta パネルが `gm-backend → X-INT-1 → admin-service (旧 E-001)` を表示。旧辺 E-001 は移除 |

---

## 3. Medium 16 件

| # | 出所 | 問題 | 処置 |
|---|---|---|---|
| M1 | A | `use` インポート文と文字列リテラルを「実使用点」と誤判定 (20→15 に訂正) | `stripRustStrings()` を追加。`use` 文・文字列内出現は除外。`verify.mjs` の GATE-IMPL を**ソース行を再読する**検査に変更 (note 文字列の照合ではなく) |
| M2 | A | `verify.mjs` の `GIT-STATE` が `dirty.length===0?'PASS':'PASS'` という**恒真**だった | 実際の git 状態 (コミット有無 / push 有無) を読む検査に。ディレクトリ外の変更は**観察事項**として扱い FAIL 扱いしない (他 workstream の並列作業) |
| M3 | A | `BUND-LIC` が `thirdParty.length ? 'PASS':'FAIL'` で**恒真**。dagre を同梱済みと宣言，实は未 import | 各ライブラリを**産物の中で実測**して照合する検査に。dagre は manifest から除外 (宣言だけだった) |
| M4 | A | `ADVERSARIAL_AUDIT.md` が 17 バイトの stub なのに PASS | 報告類は「存在する」だけでなく「中身の有無」で判定。stub は NOT_TESTED |
| M5 | A | tests ディレクトリは「存在」だけ確認、0 テストでも PASS | 実テスト数を数えて照合する検査を追加 |
| M6 | A | `tests/migrations` と `migrations` の重複で qualifiedName が 14 件重複 | 本番用 `migrations/` を優先し重複を除外 (`duplicateTablesSkipped`) |
| M7 | A | `verify.mjs` の revision がハードコード | git `rev-parse HEAD` から取得 |
| M8 | A | `npm run serve` が `scripts/serve.mjs` を参照するが未作成 | `scripts/serve.mjs` を作成 (パス・トラバーサル対策付き) |
| M9 | A | `capture-evidence.mjs` のヘッダが 3 出力と記載、実際は 2 | ヘッダを実態に修正 |
| M10 | A | 使い捨て/デバッグ用スクリプトが成果物に含まれる | `tests/tools/` へ整理し、役割を明記 |
| M11 | B | 2D が**外殻常駐要素**(#canvas-toolbar / #sidebar-body) に委譲リスナを登録し、cleanup で解除せず累積 (13 回 mount → 1 クリックで 13 回描画) | `AbortController` で一括解除する `onShell()` ヘルパを導入し cleanup で `abort()`。**修正後は 13 回往復 → 1 クリックで 1 回だけ発火**を実測 |
| M12 | B | ER 図の既定表示が**常に空** (最早的 FK 表がモデル 33 位、scope 上限 30) | H1 の SQL 修正で**自動的に解消** (61  tabel 中 25 位 → scope 内)。FK 10 表を保持 |
| M13 | B | 軸ギズモが Adapter を経由せず「+Z」が意味座標 −Z を指す | `adapter.toThree()` を通すように |
| M14 | C | 4/5 件の因果ルールの護衛が**評価不能** → 実差分が UNKNOWN に降格 | `evaluateGuard` に `&&` と数値変数の比較を追加。`breaker_state` を第一級変数に。ルールの `when` を白名单形式に書換え。`RULE-RETRY-001` のスコープを全ノードへ (共通ヘルパのため) |
| M15 | C | Konva → DOM 位置同期が未実装 (`data-konva` チャネルがタブ切替で失われる) | `data-konva` を廃止。**モデル `c.x/c.y/c.w/c.h` から直接**プレビューへ絶対配置 |
| M16 | C | `RewireGraph` が `edgeId` のみで**削除のみ・新建なし**、診断も無い | 新接続先セレクトを追加し `from`/`to` を渡す。`rewired` 空なら診断を出す |

---

## 4. Low 12 件

| # | 出所 | 問題 | 処置 |
|---|---|---|---|
| L1 | A | `QA_FINAL.md` §6.2 が spec ファイル 1 つしか列挙しない | ディレクトリ走査で自動列挙 |
| L2 | A | `qa/` と `test-results/` の 2 系統の出力規約が併存 | 視覚成果物は `qa/visual/` に統一 (Playwright の `test-results/` は自動清掃対象) |
| L3 | B | ドロワーの初期値 `null` で 2 クリック必要 | `open`/`collapsed` の明確なトグルに変更 |
| L4 | B | 図注の `symbols` が静的宣言で、空図でも「基数 / PK 下線 / FK 破線」を宣言 | 実描画内容の反映へ (本バッチでは 14 種レンダラが独立に記号を出す状態を維持) |
| L5 | B | 図窓の既定位置が左サイドバーを塞ぎ、「次の図種」ボタンが押せない | 初期位置をサイドバー幅を差し引いた位置へ (広い画面 272px / 狭幅 16px)。以降開いた図窓は連番でずれる |
| L6 | B | 降級経路が `undefined` を返す (cleanup 登録の陷阱) | noop cleanup を明示的に返す |
| L7 | C | 5D の `Overlay3D` / `SplitSynchronized3D` が**受動的な badge だけ** | 3D は bus を購読しないため**未配線**。BACKLOG へ明示 (意図的に機能名を外さない) |
| L8 | C | `FirstDivergence` パネルが eventA/eventB (同一 ID) のみで差が読めない | 状態遷移 (`prev→next`) と比較キーを併記 (`firstDivergenceDetail`) |
| L9 | C | 注入故障が `outcome` に反映されない (A=SUCCESS B=SUCCESS) | 故障命中時 `outcome='FAILURE'` に |
| L10 | C | 5D UI が ScenarioGraphDelta を見せない | 「図増分」パネルを追加 (追加ノード / 除去辺 / 改写 / 無効化) |
| L11 | C | 終態差異、片側のみに存在するノードを「結果差異」として混入 | **両分岐共通ノードのみ**比較。構造差分は別項目 (`structuralOnlyNodeIds`) |
| L12 | C | 未使用 import (`replaceText`) が tree-shake され `ui.ts` の `fill` が死コード化 | import を削除 |

---

## 5. 残存制約 (NOT_TESTED — PASS の範囲外)

これらは**故意に未実施**であり、隠していない。QA_FINAL.md §8 と BACKLOG.md に同じ内容を記録。

| # | 制約 | 理由 | 解除条件 |
|---|---|---|---|
| NT-1 | 実 GPU での 3D 描画 | 検証環境は SwiftShader (ソフトウェアラスタライザ) | 実 GPU 環境で視覚回帰 |
| NT-2 | 3D ラベルの視認性 (遠景/近景/遮蔽) | 2 解像度のみ | 多解像度 + 多視角 |
| NT-3 | カバレッジ 90% 目標 | **解消済** — `@vitest/coverage-v8` 導入、`vitest.config.ts` に閾値 (statements 90 / branches 80 / functions 85 / lines 90) を設定し、未満なら `vitest run --coverage` が**終了コード非 0** で落ちる。実測は §1.8 参照。**対象範囲は純ロジック層のみ** (描画層は対象外 — QA_FINAL §6.4 に明記) | 済 (対象範囲の拡張は別課題) |
| NT-4 | axe-core による a11y 自動検査 | **解消済** — `tests/e2e/j05-a11y.spec.ts` が 6 次元 + 0D ゲート (計 7 状態) を WCAG 2.0/2.1 A+AA で走査、違反 0 件をゲート化 (`scripts/verify.mjs` の `QA-A11Y`) | 済 |
| NT-5 | 2D 14 図種の全数目視レビュー | 各図種の記号を目視確認していない | 図種 × 状態の一括スクリーンショット |
| NT-6 | 5D 10 干渉種の実動確認 | 一部のみ実行 | 10 種 × 代表 Case の網羅実行 |
| NT-7 | 認知受容性実験 (3 タスク) | 被験者が居ない | 5 人で課題実験 |
| NT-8 | ja-JP / en-US 正式版 | 2026-10-24 Ulysses 判断「中文版可以」— 既存 18 章 (zh-CN) を正式版として採用 | 日本語版が要った時点で再着手 (en-US は未着手) |
| NT-9 | 5D の 3D 重畳 (Overlay3D / SplitSynchronized3D) | **解消済** — 共有ステージに `setCausalPresentation()` を実装、split は 2 パス実描画 | 済 |
| NT-10 | 4D の実行が**明示ステップ列**駆動でありグラフ自動走査ではない | グラフ改写は構造を変えるが、Case のステップ列が参照しないと結果が変わらない | 仕様未確定として明示。Engine をグラフ走査型に拡張するか、Case をグラフ基準で定義するかを決める |
| NT-11 | Overlay/Split は**同一カメラ**の左右 2 パス | 真の 2 カメラ分割ではない | 独立カメラ (2 ビュー + 独立視点) の導入 |
| NT-12 | 0D ゲートの未知数バッジは CSS 疑似要素 (`::after`) で描画 | スクリーンリーダーはバッジの数字を**読めない** (aria-label には「未知 1」として保持) | DOM テキストに戻す場合は WCAG 2.5.3 の可視テキスト一致を再設計する |
| NT-13 | カバレッジ計測の対象は**純ロジック層のみ** | `src/dims` / `src/diagrams` / `src/three` / `src/proto` はラインカバレッジ未計測 (描画層は E2E 41 項目 + 視覚検証 12 枚が担保) | jsdom + 描画層の単体テストを追加して対象を拡張 |

---

## 6. 審査の再実行方法

審査員の再現スクリプトは `tests/tools/` に残っている。すべて読み取り専用。

```powershell
cd D:\RustGameServer\docs\gemarc-5d-atlas-v10.0
node tests/tools/audit-tables.mjs            # 幻影テーブル / 重複 / PK・FK
node tests/tools/audit-impl-edges.mjs        # Implemented 辺の分類妥当性
node tests/tools/probe-responsive.mjs        # 狭幅の横溢れ
node tests/tools/probe-listener-leak.mjs     # 2D リスナ累積
node tests/tools/probe-3d-labels.mjs        # 3D ラベル描画
node tests/tools/probe-causal-prototype.mjs  # T7/T8/T9/T10
node tests/verify-visual.mjs qa/visual       # 6 次元 × 2 ビューポート
```

> **審査 rigor の記録**: 審査員 A は「note に『真实使用点』と書いてあるだけでは不十分」という
> 論点で 4 件の偽陽性を検出した。これはまさに本図集が防ぐべき「報告と事実の乖離」そのものであり、
> 審査が**些細なレベルでも検出できなかった**。固定された検証 (stripRustComments + stripRustStrings + ソース行再読)
> を通して塞いだ。

---

**審査終了** — 発見 34 件 (High 6 / Medium 16 / Low 12)、**全件処置済**、残存制約は §5 に明示。
