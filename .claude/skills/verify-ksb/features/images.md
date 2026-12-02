# Images

Pictures are stored once as assets (bytes plus MIME type) and placed as image objects that reference them by `assetId`. A placed picture keeps its aspect ratio.

## Sub-features

- `pick`: press `I`, or click `画像（I）` in the toolbar, then choose one or more files.
- `paste-drop`: paste an image from the clipboard, or drop files onto the slide (dropped files land where they are dropped).
- `fit`: when the picture is selected, the panel switches between fill and fit and sets the corner radius.

## How to get to it (user POV)

- Press `I` with nothing being edited, then choose a PNG, JPEG, GIF, WebP, SVG, or AVIF file.

## Driving it with ksb.mjs

- **Pick.** `drive image` writes a 3×2 PNG into the evidence directory and clicks an empty spot of the slide. It then presses `i`, catches the `filechooser` event, and sets the file. Proof: an `image` object with an `assetId` is stored, its `w / h` is exactly 1.5, and `.canvas img` renders.
- **Fit.** With the new picture still selected, click `全体を表示` in `.ctx`. Proof: the stored `fit` changes to `contain`.

## Gotchas

- Paste and drop, radius, and the asset's survival through save and reopen are not in a journey yet.
- The picker is a plain `<input type=file>` created on demand, so the journey must start waiting for `filechooser` before pressing `i`.
