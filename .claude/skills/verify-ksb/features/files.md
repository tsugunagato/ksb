# Saving and opening .ksb files

A `.ksb` is a ZIP with `manifest.json`, `document.json`, and `assets/`. The document also autosaves to IndexedDB, so a reload restores it.

## Sub-features

- `save-as`: `名前を付けて保存` uses the File System Access picker where available, otherwise a download.
- `save`: `保存` writes back to the same file handle, or falls back to save-as.
- `open`: `開く` uses the picker where available, otherwise `<input type=file>`.
- `new`: `新規作成` starts a blank one-slide document.
- `discard-guard`: replacing a document with unsaved edits asks first. An untouched new, opened, or sample document does not ask.
- `autosave`: the document plus its file name and handle are written to IndexedDB on change.
- `pptx-export`: `PowerPointに書き出し` downloads `<title>.pptx` built by `src/lib/pptx.ts` (pptxgenjs, loaded on demand). Every object becomes a native, editable PowerPoint object: text and shapes as text boxes, lines with arrow or dot ends, tables, charts (bar, line, pie, doughnut), code blocks as one rounded box with colored runs, images as pictures. Backgrounds and notes come along. Groups are flattened, and line-to-shape attachments are dropped (positions stay). Exporting does not change the saved or dirty state.

## How to get to it (user POV)

- Top bar → the file icon (`ファイル`) → the menu items above.
- The status under the title reads `<name> ・ 保存済み` or `未保存の変更あり`, or `ブラウザに自動保存中` before the first save.

## Driving it with ksb.mjs

- **Round trip.** `drive file-save-open` (with `noFsAccess`) inserts a table, Esc, then `名前を付けて保存`, and saves the download to `<evidence>/saved.ksb`. Proof: the unzipped manifest has `format: "ksb"` and `document.json` exists. Next it runs `新規作成` and checks the document is blank. Then it runs `開く`, sets `saved.ksb` on the chooser, and waits for two thumbs. Proof: the reopened document JSON equals the saved one.
- **Discard guard.** `drive discard-guard` runs `新規作成` on the untouched sample. Proof: no dialog, and the document is blank. It then inserts a table and runs `新規作成` again. Proof: exactly one confirm containing `保存していない変更`, and after Cancel the edited document is unchanged.

- **PowerPoint export.** `drive pptx-export` adds a blank slide after the sample's two, then inserts a table (types two cells), a bar chart with values, a pie chart with percentages, a code block with line numbers, a ⌘-drawn arrow and a 3×2 PNG, each placed through the context panel's X/Y/W/H fields. It runs `PowerPointに書き出し` and saves the download to `<evidence>/export.pptx`. Proof: the file name is `<title>.pptx`, the toast shows, the status line is unchanged, and `scripts/pptx-check.mjs` passes on the download against the document read from the store (`doc.json`, `images.json` in the evidence dir). The check asserts slide count, backgrounds, notes, and per object the element kind, EMU position and size (±1 px), text, table cells and chart series.
- **Looking at it.** The same run writes `thumbs/ksb-slide-<n>.png` (the editor's canvas) next to `thumbs/slide-<n>.pptx.png` (that slide alone, rendered by `qlmanage -t`, macOS's Office renderer). Compare the pairs by eye.
- **Without the browser.** `node .claude/skills/verify-ksb/scripts/pptx-check.mjs --sample --thumbs=<dir>` builds the sample plus one slide of every object type in Node and checks it. `--doc=… --images=… [--pptx=…]` checks any document or downloaded file.

## Gotchas

- The File System Access picker path (Chrome's native save and open dialogs) cannot be driven headlessly and is not covered. Only the download and file-input fallbacks are.
- Auto-measured heights are written after render. They must not count as edits, or a freshly opened file would show `未保存の変更あり`.
- The autosave restore on reload is not in a journey yet. A fresh context always starts from the sample.
- PDF export opens the print dialog and is not covered.
- `qlmanage` draws no charts from these files (it skips chart parts even with relative targets), so chart thumbnails are blank. Charts are covered by the series check only. The fonts (Zen Kaku Gothic New, Inter, JetBrains Mono) are web fonts; where they are not installed, Quick Look and PowerPoint substitute, so glyph shapes and widths differ while positions hold.
- pptxgenjs writes notes as one run with CRLF line breaks, and chart targets as absolute `/ppt/charts/…` paths; the check reads both.
