# Decks written by an AI (JSON, #doc= links, window.ksb)

Every load path (`.ksb`, autosave, JSON file, `#doc=` link, `window.ksb.loadDocument`) goes through `parseDocument` in `src/lib/docJson.ts`. It fills omitted fields from the factory creators (`OBJECT_DEFAULTS`), generates missing ids, and places objects without `x`/`y` at the margin, below the previous one. A text with no `w`/`h` spans to the right margin and gets its height estimated. Bad values are fixed and reported as Japanese warnings (toast and `console.warn`). It throws only when no slide is usable. The AI-facing guide `public/llms.txt` and `public/ksb.schema.json` are generated from the same modules by `scripts/gen-ai-docs.mjs`. `npm run build` fails when they are stale.

## Sub-features

- `json-open`: `開く…` and drag-and-drop accept `.json` as well as `.ksb`. ZIP or JSON is decided from the bytes. A JSON opens without a file name or handle (saving goes to `名前を付けて保存`), titled from the file name when it has no title, and counts as saved.
- `doc-link`: `#doc=<base64url of deflate-raw JSON>` (plain base64url JSON also works) opens on startup and on `hashchange`. The hash is cleared at once. Unsaved edits get the usual discard confirm. Then the deck autosaves like any other.
- `json-export`: `ファイル → JSONに書き出し（AI用）` downloads `<title>.json`. Fields equal to the defaults are left out, there is one object per line, and `$schema` is set. Pictures go in `assets` as data URLs, and the toast gives the size when the file reaches 1 MB. Exporting does not change the saved state.
- `window.ksb`: `docs` (the llms.txt URL), `getDocument()` (same JSON as the export, pictures by `assetId` only), `loadDocument(json | string)` (replaces the deck as one undoable edit, reuses pictures already in the page, and returns `{ warnings }`).

## Driving it with ksb.mjs

- `drive ai-json-open`: opens `fixtures/ai-deck.json` (5 slides, no ids, few fields) through the file chooser. Proof: `checkAiDeck` checks the stored defaults (margin, flow below the previous object, rect and chart defaults, arrows bound by id ending on the shapes' sides, table cols normalized). The toast reports no fixes, the deck is not unsaved, and there is one screenshot per slide.
- `drive ai-json-drop`: drops a small JSON with three mistakes (unknown font, unknown type, short chart values) on the canvas. Proof: the title comes from the file name, the mistakes are fixed, and the toast says `3件を直しました`.
- `drive ai-json-zero-size`: drops a JSON whose first text has `"w": 0` and no `h`, then a second text. Proof: every x/y/w/h is finite, the zero width is treated as omitted (full width), and the second text sits 40 below the first.
- `drive doc-link`: builds the link with the **JS snippet copied out of `public/llms.txt`** and loads it on a fresh start. Proof: the same `checkAiDeck`, the hash is empty, and the deck survives a reload. It then makes an edit and sets the hash to a link built with the **Python snippet from llms.txt**. Proof: exactly one discard confirm, then the new deck opens.
- `drive json-roundtrip`: adds a 3×2 PNG and a chart, exports through the menu, runs `新規作成`, and opens the JSON. Proof: the file has `$schema`, the data-URL asset, one object per line, and no default values. The reopened document equals the exported one (key order ignored), and the picture decodes at 3×2.
- `drive ksb-api`: `getDocument` → push a slide → `loadDocument`. Proof: the API has exactly `docs, getDocument, loadDocument`. The old slides are identical, ids included. The warning names the unknown field. `{ slides: 'none' }` throws. ⌘Z restores the old deck.
- `drive old-document` stays the proof that pre-change `.ksb` files and autosaves still load through the new parser.
- Without the browser: `node scripts/gen-ai-docs.mjs --check` regenerates both files in memory, compares them with the committed ones, and also requires that every example in llms.txt (and the fixture) parses with zero warnings.

## Gotchas

- `http(s)` picture URLs are fetched by the browser. CORS often blocks them, and the picture is then dropped with a warning. data URLs always work.
- A text's estimated height is replaced by the measured one only when its slide is shown in the editor.
- The notes panel catches up with the slide one frame late, so `shotAll` waits two animation frames before each screenshot.
