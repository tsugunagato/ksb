# Templates

The filmstrip's `スライドを追加` opens the テンプレート picker (dialog `テンプレート`, heading `テンプレート`). Each item inserts a new slide after the current one, built fresh by `LAYOUTS` in `src/model/templates.ts`.

## Sub-features

- Existing: 白紙, 表紙, 章の区切り, タイトルと本文, 2カラム, 3つのカード, 大きな数字, 引用, コード, 表, グラフ, 結び.
- `お品書き`: a table of contents. Kicker `CONTENTS`, title `お品書き`, items `01`–`04` with placeholder text.
- `インパクト`: one centered text `夢は\nでっかく` at 300px, vertically centered.
- `自己紹介`: name, accent bar, then 所属, 肩書き, 好きな技術, GitHub, Twitter as label/value rows, all on the right half; the left half is left empty for a photo.
- `シネスコ`: solid bands over the top 15% (162px) and bottom 10% (108px), soft charcoal `#2F2E36`, the rest empty.

## Driving it with ksb.mjs

- `drive templates` opens the picker four times and inserts each new template. Proof: the heading reads `テンプレート`; お品書き has `お品書き` and `01`–`04`; インパクト is one 300px centered text near the vertical middle; 自己紹介 has all five labels and every object at x ≥ 960; シネスコ has rects (0,0,1920,162) and (0,972,1920,108) in the same non-black color; six slides at the end. Screenshots of the picker and each new slide.
- **Fits laptop windows.** `drive layout-picker-fit` opens the picker at 1280×680 and 1366×625 (laptop browser windows). Proof: all 16 templates sit inside the dialog and the window, and the dialog does not scroll. At 1000×520 the thumbnails stay at least 140px wide and the dialog scrolls instead. The thumbnail width comes from the window size (4 columns, 140–176px).
