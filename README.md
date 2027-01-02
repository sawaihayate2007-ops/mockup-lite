# mockup-lite（GitHub版）

スペース版 mockup-lite と**同じコード**で作った GitHub Pages 版。
使うのはスペース版のまま。この版は、スペース版の中で mockup-lite
自体の画面を URL 埋め込みして、部品選択・ドラッグ・赤入れで編集
できるようにするための編集対象。見た目を似せた再現ではない。

版: v28（スペース版と共通）

v28: 英語React Grab試用URL（https://english-react-grab-trial.pages.dev）を埋め込み先プリセット「北大英語（試用）」として追加（本番URLは置き換えない）。部品選択時、bridge応答の componentName / sourceFile / sourcePath / sourceLine / sourceColumn を表示し、要望へ自動添付する。フィールドが無い本番埋め込みでは従来通り。

## 同じコードである根拠

| ファイル | スペース版との関係 |
| --- | --- |
| `client/src/App.tsx` | 一字一句同じ（sha256 `ae4d66a4…`） |
| `client/src/bridge.ts` | 一字一句同じ（sha256 `2889359c…`） |
| `client/src/theme.css` | 一字一句同じ（sha256 `a73773b8…`） |
| `client/src/globals.d.ts` | 一字一句同じ（sha256 `35d26ea6…`） |
| `client/src/api.ts` | **差し替え**。スペース版はサーバ側アクションを呼ぶ。GitHub版は同じメソッド名・引数・戻り値の形で、保存先だけ端末の localStorage。検証用 zod スキーマはサーバ側 `server/src/actions.ts` から一字一句写した |
| `client/src/main.tsx` | ほぼ同じ。QueryClient を自前で作り、SDK 用ルートクラスの付け外しだけ違う |
| `shims/space-sdk-client.ts` | `bytesToBase64` の差し替え（App.tsx の import は無変更、ビルド時に向き先を変える） |
| `shims/space-sdk-fields.ts` | 入力制限マクロの差し替え。制限値はサーバ側スキーマの写し |
| `server/src/actions.ts` | 型だけの置き場。実行時コードなし |
| `index.html` / `assets/` | Pages 用の入口と、上のソースからビルドした成果物 |

App.tsx の import 文は1行も変えていない。`@hatch/space-sdk/client`
と `@hatch/space-sdk/fields` の解決先を `build.mjs` が `shims/` へ
向け替える。

## データ

- プロジェクト・要望・保存部品は**空から始まる**。スペース版の
  データは入っていない。
- 保存はこの端末の localStorage（キー `mockup-lite-github:v1`）。
  スクリーンショットも data URL で同じ場所に入るので、端末の保存
  容量（目安5MB）が上限。
- 要望を書いてもスペース版へは届かない。編集対象として使う前提。

## 連携口（bridge）

`client/src/bridge.ts` がそのまま入っている（部品一覧・ready・
navigate・state、仕様は mockup-lite-bridge/PROTOCOL.md）。親が
`*.muse.ai` なら応答するので、スペース版から部品選択できる。
発売・公開時は連携口を外す前提（bridge.ts 冒頭の注記どおり）。

## サーバ版と違う点（正直に）

- `checkEmbedUrl`（埋め込み可否の確認）はブラウザからヘッダーを
  読めないため `unknown` を返す。URL の形と http(s) の確認だけ
  サーバ版と同じ。埋め込んだ画面が映るかどうかは表示で分かる。
- スペース側の一回きり投入（初期プロジェクト作成、スクショ画面の
  投入、GitHub版画面の追加）はクライアントが呼ばないので置いて
  いない。

## ビルドと更新

```sh
bun install
bun run build      # assets/app.js / assets/app.css を作り直す
bun run typecheck  # App.tsx を含め型検査（通ることを確認済み）
```

変更はスペース版へ先に入れる。その後
`scripts/export-from-space.sh` で同一ファイル4つを写し直し、
ビルドして push する。GitHub版だけ手で直してずらさない。
