# 写真の位置情報・EXIF一括削除（MVP）

JPEG写真に記録されたEXIF（GPS位置情報・撮影日時・カメラ機種名など）を取り除き、
別ファイルとして保存する小さい道具。複数ファイルをまとめて処理できる。
Microsoft Store向け候補として作成したローカルMVP。未提出・未公開。

## できること

- JPEGファイル（.jpg / .jpeg）を複数まとめてドラッグ＆ドロップ、またはファイル選択（1ファイル50MBまで、最大100件）
- 削除前に、ファイルごとに含まれる主な情報を表示
  - 位置情報（GPS）の有無、撮影日時（DateTimeOriginal優先）、カメラのメーカー名・機種名
  - サムネイル表示と、保存後のファイルサイズの目安
- EXIF削除はJPEGのAPP1セグメント（EXIF / XMP）を丸ごと取り除く方式
  - 画像データ本体（SOS以降）はバイト単位でそのまま保持するので、写真の見た目は変わらない
  - 壊れたEXIFでもセグメント単位で削除できる
- 結果は「元の名前_EXIF削除済み.jpg」の別ファイルで保存。元のファイルは変更しない
- ファイル内容を外部送信しない。ファイルはPC内だけで処理する
- PNG / GIF / WebP / BMP / TIFF などJPEG以外の形式は対象外としてエラー表示する
- 個別保存と一括保存の両方に対応

## 動かし方

静的ファイルのみ。ローカルサーバーで開くのが確実（Service Workerのため）。

```sh
python3 -m http.server 8933
# http://localhost:8933/index.html を開く
```

動作確認用に `sample-exif.jpg`（GPS・撮影日時・機種名入りのEXIF付き実サンプル）を同梱。
読み込むと「位置情報（GPS）あり」「撮影日時: 2024:01:02 03:04:05」「機種: TestCam TestModel X」と表示され、
保存したファイルはEXIFなしになる（検証済み）。

## テスト

```sh
node --test test/core.test.js
```

EXIF付き最小JPEGをテストコード内で構築し、GPS・日時・機種の読み取り、APP1除去、
画像データ本体（SOS以降）のバイト一致、XMP除去、壊れたEXIFの扱いなど10件。

## 構成

- `index.html` … 画面
- `core.js` … JPEGセグメント解析・EXIF読み取り・除去ロジック（ブラウザ/Node共通）
- `manifest.webmanifest` / `sw.js` / `icon-*.png` … PWA用
- `src-tauri/` / `packaging/` / `scripts/prepare-web.mjs` … Tauri化とMSIX作成（CSV文字化け修復と同じ方式）
- `privacy.html` … プライバシーポリシーの公開用ページ
- `docs/store-listing.md` … Store掲載文案
- `PRIVACY.md` … プライバシーポリシー案
- `sample-exif.jpg` … 動作確認用サンプル（EXIF付き実JPEG）

## 既知の制限

- 対応形式はJPEGのみ。PNG等に埋め込まれた位置情報・メタデータは扱わない
- 削除対象はAPP1セグメント（EXIF / XMP）。COMセグメントやメーカー独自領域に
  書き込まれた情報は残る場合がある
- EXIF読み取りは主なタグ（GPS・撮影日時・メーカー・機種）のみ。全タグの表示はしない
- サムネイル表示はブラウザの画像デコード機能に依存する（壊れたJPEGは表示されないことがある）

## Store提出の進め方（CSV文字化け修復と同じ方式）

- Tauri化の準備は済み：`src-tauri/` 一式、`packaging/AppxManifest.xml` と `pack-msix.ps1`、
  `scripts/prepare-web.mjs`、`.github/workflows/build-msix.yml`（ローカル作成済み）を用意した。
- **Identityは仮置き**：`packaging/AppxManifest.xml` の Identity Name / Publisher は
  プレースホルダのまま。Partner Centerで製品を作成したあと、「製品ID」ページの値に
  差し替えてからビルドすること。差し替えずに提出すると認定で落ちる。
- プライバシーポリシーは `privacy.html` を同梱。GitHub Pagesを有効化すると
  https://momokuomomo-crypto.github.io/win-app-exif-cleaner/privacy.html で公開される想定
  （リポジトリ作成後に有効化すること）。
- `.github/workflows/build-msix.yml` はGitHub連携の権限ではpushできないため、
  ブラウザ等でリポジトリへ設置してからワークフローを実行し、MSIXと実画面
  スクリーンショット（1366x768）を取得する。

## Store提出に向けた残作業（未実施）

- GitHubリポジトリ作成とpush、GitHub Pages有効化
- Partner Centerでの製品作成（名前予約・価格680円・試用1日・カテゴリ設定）とIdentity差し替え
- ワークフロー設置とMSIXビルド、実画面スクリーンショットの取得
- Partner Centerへの提出
