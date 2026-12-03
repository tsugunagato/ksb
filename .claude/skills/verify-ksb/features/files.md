# Saving and opening .ksb files

A `.ksb` is a ZIP with `manifest.json`, `document.json`, and `assets/`. The document also autosaves to IndexedDB, so a reload restores it.

## Sub-features

- `save-as`: `名前を付けて保存` uses the File System Access picker where available, otherwise a download.
- `save`: `保存` writes back to the same file handle, or falls back to save-as.
- `open`: `開く` uses the picker where available, otherwise `<input type=file>`. It accepts `.ksb` and `.json` (see [ai-authoring.md](ai-authoring.md)), as does dropping a file on the window.
- `new`: `新規作成` starts a blank one-slide document.
- `discard-guard`: replacing a document with unsaved edits asks first. An untouched new, opened, or sample document does not ask.
- `autosave`: the document plus its file name and handle are written to IndexedDB (`ksb:autosave`) 600 ms after the last change, or at once when the page is hidden or unloaded (`visibilitychange` → hidden, `pagehide`), so an edit made just before closing or reloading is kept. Each picture is written once under `ksb:asset:<id>` in the same transaction, and deleted when no slide uses it.
- `pptx-export`: `PowerPointに書き出し…` opens a dialog (role `dialog`, name `PowerPointに書き出し`) with two radios: `どのPCでも同じに見えるフォント` (`system`: each font becomes the face of its kind in `FONT_KINDS`, `src/model/fonts.ts`: gothic, rounded, display and latin fonts become Yu Gothic, mincho fonts Yu Mincho, JetBrains Mono Consolas) and `ksb と同じフォント` (`ksb`: the family names stay). The first export offers `system`; afterwards the dialog offers the last choice (localStorage `ksb:pptx-fonts`). `書き出す` downloads `<title>.pptx` built by `src/lib/pptx.ts` (pptxgenjs, loaded on demand). Every object becomes a native, editable PowerPoint object: text and shapes as text boxes, lines with arrow or dot ends, tables, charts (bar, line, pie, doughnut), code blocks as one rounded box with colored runs, images as pictures. Backgrounds and notes come along, text keeps italic (`i="1"`) and strikethrough (`strike="sngStrike"`), and with スライド番号 on every slide gets a slide-number field. Groups are flattened, and line-to-shape attachments are dropped (positions stay). Exporting does not change the saved or dirty state.

## How to get to it (user POV)

- Top bar → the file icon (`ファイル`) → the menu items above.
- The status under the title reads `<name> ・ 保存済み` or `未保存の変更あり`, and is absent before the first save (the document is still autosaved in the browser).

## Driving it with ksb.mjs

- **Round trip.** `drive file-save-open` (with `noFsAccess`) inserts a table, Esc, then `名前を付けて保存`, and saves the download to `<evidence>/saved.ksb`. Proof: the unzipped manifest has `format: "ksb"` and `document.json` exists. Next it runs `新規作成` and checks the document is blank. Then it runs `開く`, sets `saved.ksb` on the chooser, and waits for two thumbs. Proof: the reopened document JSON equals the saved one.
- **Discard guard.** `drive discard-guard` runs `新規作成` on the untouched sample. Proof: no dialog, and the document is blank. It then inserts a table and runs `新規作成` again. Proof: exactly one confirm containing `保存していない変更`, and after Cancel the edited document is unchanged.

- **PowerPoint export.** `drive pptx-export` adds a blank slide after the sample's two, then inserts a table (types two cells), a bar chart with values, a pie chart with percentages, a code block with line numbers, a ⌘-drawn arrow, a 3×2 PNG and a Shippori Mincho text in italic and strikethrough, each placed through the context panel's X/Y/W/H fields. It turns スライド番号 on, opens the export dialog (screenshot `font-choice`), checks that `system` is offered, exports to `<evidence>/export.pptx`, then exports again with `ksb と同じフォント` to `export-ksb.pptx`, and reopens the dialog to see `ksb` remembered. Proof: the file names are `<title>.pptx`, the toast shows, the dialog closes, the status line is unchanged, and `scripts/pptx-check.mjs` passes on each download with its `--fonts` against the document read from the store (`doc.json`, `images.json` in the evidence dir). The check asserts slide count, backgrounds, notes, the slide-number placeholder (one per slide, `SLIDE_NUMBER` box, right aligned, only when the document turns numbers on), and per object the element kind, EMU position and size (±1 px), text, italic and strikethrough, table cells, chart series and typefaces. With `--fonts=system` no typeface other than Yu Gothic, Yu Mincho or Consolas may appear on a slide. Its own family → face table must cover every font in `src/model/fonts.ts`, or it refuses to run. A `ksb`-font file checked as `system` fails, which shows the font check bites.
- **Looking at it.** The same run writes `thumbs/ksb-slide-<n>.png` (the editor's canvas) next to `thumbs/slide-<n>.pptx.png` (that slide alone, rendered by `qlmanage -t`, macOS's Office renderer). Compare the pairs by eye. For a closer look, open the downloads in Keynote (installed on this Mac): AppleScript `tell application id "com.apple.Keynote"` can `open` the file, list `iWork items of slide n` (a chart must show up as `chart`), and `export … as slide images`. Quick Look resolves only macOS font names, so the thumbnail copies say YuGothic / YuMincho / Menlo where the file says Yu Gothic / Yu Mincho / Consolas; without that, Quick Look falls back to a Mincho face and the thumbnails mislead.
- **Without the browser.** `node .claude/skills/verify-ksb/scripts/pptx-check.mjs --sample [--fonts=system|ksb] --thumbs=<dir>` builds the sample plus one slide of every object type in Node and checks it. `--doc=… --images=… [--pptx=…]` checks any document or downloaded file.

## Gotchas

- The File System Access picker path (Chrome's native save and open dialogs) cannot be driven headlessly and is not covered. Only the download and file-input fallbacks are.
- Auto-measured heights are written after render. They must not count as edits, or a freshly opened file would show `未保存の変更あり`.
- A fresh context always starts from the sample. `old-document` covers the autosave restore by writing IndexedDB directly and reloading.
- PDF export opens the print dialog and is not covered.
- pptxgenjs 4.0.1 writes each chart's embedded workbook with a broken table range (`ref="A1:C5'"`, upstream issue gitbrent/PptxGenJS#1531, fix PR #1537 not merged). PowerPoint ignores it, but Keynote, Quick Look and Preview drop the whole chart without a word. `writePptx` in `src/lib/pptx.ts` repairs the range after pptxgenjs writes the file, and pptx-check fails any malformed range. Once a pptxgenjs release carries the fix, drop `writePptx`'s repair. Quick Look now draws the charts, but roughly (a pie in one color, its own axis scale): judge chart looks in Keynote, not in the thumbnails. With `ksb` fonts (web fonts, rarely installed) Quick Look and PowerPoint substitute, often a Mincho face, so glyph shapes and widths differ while positions hold. Whether PowerPoint for Mac or Keynote maps the Windows name `Yu Gothic` to the Mac's 游ゴシック is not verified here (no PowerPoint or Keynote on this machine).
- pptxgenjs always writes a series-level Arial default into pie and doughnut labels; every label also gets its own `<c:dLbl>` with the export's font, so the check leaves that default out.
- pptxgenjs writes notes as one run with CRLF line breaks, and chart targets as absolute `/ppt/charts/…` paths; the check reads both.
