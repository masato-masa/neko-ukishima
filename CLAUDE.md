# ねこのうきしま（neko-ukishima）

島づくりパズル系（数字の猫の大きさの島を海に作る。全 40 面・8 ワールド）。仕様・検証は README.md。全アプリ共通の進め方は C:\claude\CLAUDE.md。

- ヘッダー・シート・ホームは shared-ui（`src/styles/shared/`・`src/ui/shared/` は生成物。直接編集しない）。
- 面は `npm run levels` で作る（`scripts/build-levels.ts` → `src/levels.json`。設計図は `scripts/plan.ts`、しまの並べ方は `scripts/gen-core.ts`）。環境変数は読まない。ワールド単位の引数実行は前のワールドの成功率を引き継がないので、公開用は必ず全体を作る。パラメータを変えたら `npm test`（audit）を必ず流す。
- 論理は `src/logic.ts`（実装 A: 手筋の推論 + 深さ優先）、独立の検算は `scripts/audit.ts`（実装 B: マスを順に決める全探索）。
- タッチ判定は純粋関数 `src/ui/touch.ts`。測定は `scripts/touch-sim.ts`（純粋）と `scripts/touch-audit.mjs`（ブラウザ）。
- 保存キーの接頭辞は `ukishima:`。公開は `npm run deploy`（gh-pages）。dev ポートは 5415。
- 絵はすべてコード製の SVG（`src/ui/art.ts`）。画像ファイルは持たない。
