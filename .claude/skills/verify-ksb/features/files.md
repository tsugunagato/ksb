# Saving and opening .ksb files

A `.ksb` is a ZIP with `manifest.json`, `document.json`, and `assets/`. The document also autosaves to IndexedDB, so a reload restores it.

## Sub-features

- `save-as`: `名前を付けて保存` uses the File System Access picker where available, otherwise a download.
- `save`: `保存` writes back to the same file handle, or falls back to save-as.
- `open`: `開く` uses the picker where available, otherwise `<input type=file>`.
- `new`: `新規作成` starts a blank one-slide document.
- `discard-guard`: replacing a document with unsaved edits asks first. An untouched new, opened, or sample document does not ask.
- `autosave`: the document plus its file name and handle are written to IndexedDB on change.

## How to get to it (user POV)

- Top bar → the file icon (`ファイル`) → the menu items above.
- The status under the title reads `<name> ・ 保存済み` or `未保存の変更あり`, or `ブラウザに自動保存中` before the first save.

## Driving it with ksb.mjs

- **Round trip.** `drive file-save-open` (with `noFsAccess`) inserts a table, Esc, then `名前を付けて保存`, and saves the download to `<evidence>/saved.ksb`. Proof: the unzipped manifest has `format: "ksb"` and `document.json` exists. Next it runs `新規作成` and checks the document is blank. Then it runs `開く`, sets `saved.ksb` on the chooser, and waits for two thumbs. Proof: the reopened document JSON equals the saved one.
- **Discard guard.** `drive discard-guard` runs `新規作成` on the untouched sample. Proof: no dialog, and the document is blank. It then inserts a table and runs `新規作成` again. Proof: exactly one confirm containing `保存していない変更`, and after Cancel the edited document is unchanged.

## Gotchas

- The File System Access picker path (Chrome's native save and open dialogs) cannot be driven headlessly and is not covered. Only the download and file-input fallbacks are.
- Auto-measured heights are written after render. They must not count as edits, or a freshly opened file would show `未保存の変更あり`.
- The autosave restore on reload is not in a journey yet. A fresh context always starts from the sample.
- PDF export opens the print dialog and is not covered.
