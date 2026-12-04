# ksb

ブラウザで開くだけで使える、シンプルなスライド作成ツールです。

**https://tsugunagato.github.io/ksb/**

インストールもアカウントも要りません。作ったスライドはサーバーに送らず、ブラウザの中と手元のファイルにだけ保存します。

## AI と一緒に作る

| やりたいこと | やり方 |
|---|---|
| AI に作ってもらう | ChatGPT や Claude などの AI に [`llms.txt`](public/llms.txt) を読ませてから、スライドを頼みます。AI が書いた JSON は、ファイルとして開くか、`#doc=` 付きのリンクで開きます |
| AI に直してもらう | 「JSONに書き出し（AI用）」で今のスライドを AI に渡し、手直しした JSON を開きます |
| AI に直接さわらせる | ブラウザを操作できる AI なら、ページの `window.ksb` からスライドを読み書きできます |

## 保存と書き出し

| 項目 | 内容 |
|---|---|
| 自動保存 | 編集した内容は、ブラウザの中に自動で保存されます。ブラウザのデータを消すと一緒に消えるので、残したいものは .ksb ファイルに保存してください |
| .ksb ファイル | スライドと画像を1つのファイルにまとめます。Chrome と Edge では、開いたファイルにそのまま上書き保存します |
| PowerPoint | .pptx に書き出せます。文字・図形・表・グラフなどは、PowerPoint や Keynote で編集できる形になります |
| PDF | ⌘P の印刷画面で「PDF に保存」を選ぶと、1スライド1ページの PDF になります |

## 便利な操作・機能

| 操作 | やり方 |
|---|---|
| 発表を始める | ⌘Enter で今のスライドから、F5 で最初から |
| 発表者ビュー | 手元に次のスライド・ノート・経過時間を出し、観客用は別ウィンドウに出す |
| 数値を変える | パネルの数値欄を押したまま左右に動かす（Shift で 10 倍） |
| スナップを一時的に切る | ドラッグ中に ⌘ を押す |
| 線を図形につなぐ | 線の端を図形の上で離す。図形を動かすと線もついてくる。⌘ を押しながら端を動かすと外れる |
| 開く | .ksb や .json を画面にドラッグ＆ドロップする |

Windows と Linux では、⌘ の代わりに Ctrl を使います。

## .ksb ファイルの中身

中身は ZIP です。拡張子を `.zip` に変えると、中を確認できます。

```
slide.ksb
├── manifest.json   形式とバージョン、画像の一覧
├── document.json   スライドとオブジェクト
└── assets/         画像
```

## 開発

```bash
npm install
```

```bash
npm run dev
```

| コマンド | 内容 |
|---|---|
| `npm run dev` | 開発サーバーを起動する |
| `npm run build` | 型チェックをし、AI 向けの説明が古くないか確かめてから `dist/` に書き出す |
| `npm run ai-docs` | AI 向けの説明（`public/llms.txt`・`public/ksb.schema.json`）をソースから作り直す |

技術構成：TypeScript、Preact（preact/compat）、Vite、zustand、immer、fflate、idb-keyval、highlight.js、pptxgenjs。

## GitHub Pages への公開

`main` ブランチに push すると、GitHub Actions がビルドして公開します。
初めて公開するときだけ、リポジトリの Settings → Pages → Source を「GitHub Actions」にしてください。
