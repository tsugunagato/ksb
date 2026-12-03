---
name: verify-ksb
description: Drive the ksb slide editor (Preact web app written against the React API, Vite dev server) in a real headless Chrome the way a user does — click, drag, type, save and reopen .ksb files, present — and capture screenshots plus the resulting document as proof. Use whenever a change to ksb's editor, objects, files or presentation needs to be shown working in the real app, not just typechecked.
---

# verify-ksb

ksb is a single-page slide editor. The only surface is the browser UI: a 1920×1080 slide (`.canvas`) scaled into the window, a floating toolbar, a filmstrip, a top bar with the file menu and the play button. Everything runs client-side; there is no backend. The harness is one script, `scripts/ksb.mjs`, built on `playwright-core` (already a devDependency) driving the locally installed Google Chrome.

Run every command from the repo root.

## Launch

```bash
node .claude/skills/verify-ksb/scripts/ksb.mjs launch
```

Starts a private Vite dev server on `http://127.0.0.1:5199/` (override with `KSB_VERIFY_PORT`). It prints `ready: … pid <n> rev <git>` once the page HTML is served. It runs `npm ci` first when `node_modules` is missing.

- It uses `scripts/vite.verify.config.mjs`: the repo's `vite.config.ts` plus its own cache dir `.verify/vite-cache` and `--bypass-lock`. So it runs safely beside the user's own `npm run dev` on 5173. Never drive the user's 5173 server: their autosaved document lives in that origin's IndexedDB.
- Data isolation: each journey gets a fresh browser context, so IndexedDB is empty and the app starts from its built-in two-slide sample document.
- If the port is held by a process the harness did not start, launch refuses and names it.

## Doctor

```bash
node .claude/skills/verify-ksb/scripts/ksb.mjs doctor
```

Read-only. It checks four things:

1. The pid in `.verify/run/vite.pid` is alive.
2. That pid owns the port.
3. The git revision being served (`+dirty` means uncommitted edits are live, since Vite serves the working tree).
4. A fresh page renders `.canvas .slide-surface` and the toolbar, with no console errors.

Run it first whenever a drive fails strangely.

## Drive

```bash
node .claude/skills/verify-ksb/scripts/ksb.mjs list
node .claude/skills/verify-ksb/scripts/ksb.mjs drive all
node .claude/skills/verify-ksb/scripts/ksb.mjs drive connectors --headed
```

Journeys live in `scripts/journeys.mjs`. Each is `{ about, options?, run(t) }`. `t` has:

- `page`: Playwright page
- `dir`: the evidence directory
- `log(msg)`
- `shot(label)`: screenshot into `dir`
- `expect(cond, msg)`: records pass/FAIL and throws on FAIL

A journey fails on any console error or `pageerror`. It also fails on any unexpected `alert`/`confirm` dialog, because Playwright would otherwise silently dismiss it and the journey would carry on in a cancelled state. A journey that expects a dialog replaces the listener itself, as `discard-guard` does. `options: { noFsAccess: true }` removes `showSaveFilePicker`/`showOpenFilePicker`, so saving takes the download path and opening takes an `<input type=file>` chooser. `options: { allowErrors: [/regex/] }` lets console errors the journey causes on purpose (an aborted download) through; page errors still fail it.

To add a journey, use these handles from the app. Prefer them to coordinates:

- **Toolbar tools:** buttons named by `aria-label` (the label slides out on hover, the buttons have no `title`): `getByRole('button', { name: '選択' | 'テキストを挿入' | '四角形を描く' | '楕円を描く' | '線・矢印を描く', exact: true })`, or the keys `v t r o l`.
- **Inserts:** `getByRole('button', { name: '画像を挿入' | '表を挿入' | 'グラフを挿入' | 'コードブロックを挿入', exact: true })`. Each inserts on the current slide and selects the new object. Code blocks start in edit mode.
- **File menu:** `getByRole('button', { name: 'ファイル', exact: true })`, then `.menu-item` with text `新規作成`, `開く`, `保存`, `名前を付けて保存`, `PDFに書き出し`, `PowerPointに書き出し…` (opens the font dialog; see `features/files.md`).
- **Present:** `.play` (fullscreen show) or `getByRole('button', { name: '発表者ビューで発表' })`. The show is `.show` and its counter is `.show-counter` (`"1 / 2"`).
- **Filmstrip:** `.film .thumb` (nth = slide), `getByTitle('スライドを追加')` opens the template picker (dialog `テンプレート`, items `.layout-item` by name).
- **Context panel** for the selection: `.ctx`. Chart kinds are buttons `棒 / 折れ線 / 円 / ドーナツ`, the code language is `.ctx select`, and the chart data editor opens with the button `データを編集` and closes with `完了`; its cells are `[data-grid="row,col"]`.
- **Table cells on the slide:** `.canvas td[data-cell="row,col"]`. Double-click to edit; Tab and Enter move.

When a journey must act on a slide position (dragging objects, drawing lines), convert slide coordinates with the `toScreen(page, x, y)` helper. It reads `.canvas`'s bounding box, so it is right at any zoom. The `drag(page, from, to, { hold: ['Meta'] })` helper holds modifier keys. `MOD` is Meta on macOS and Control elsewhere: ⌘ turns snapping off.

## Evidence

Each drive writes `.verify/evidence/<ISO stamp>/<journey>/` containing numbered screenshots and `result.json` (`ok`, `error`, `revision`, the pass/FAIL log, and console errors). The stamp directory is printed at the end of the run. `.verify/` is gitignored.

Proof standards for this app:

- Act through the UI (mouse, keyboard, menus, file chooser), never by calling store actions.
- Assert on the stored document after the action, not only on pixels. `state(page)` in `journeys.mjs` returns `{ doc, slideId, selection, editingId, tool, presenting }` from the live zustand store. It is read-only: it imports the exact module URL the app loaded, because importing `/src/store/store.ts` directly yields a second, empty store instance.
- Check side effects. A saved `.ksb` is unzipped and its `manifest.json` and `document.json` are inspected, then the file is reopened through the UI and compared to the original document.
- Auto-measured heights (text, code, table) are compared to the rendered element (`offsetHeight`), because the store and the DOM can drift.

## Perf

```bash
node .claude/skills/verify-ksb/scripts/perf.mjs main work --runs=5
node .claude/skills/verify-ksb/scripts/perf.mjs work --runs=0
```

`scripts/perf.mjs` measures how light the app is. It does not use the dev server. For each side (a git ref, or `work` for the working tree) it runs `vite build` (a ref is checked out into a temporary worktree; it shares the working tree's `node_modules` when its `package-lock.json` is the same and runs `npm ci` otherwise), serves `dist/` on a random port, and drives the same session in Chrome with the CPU throttled 4× (`--throttle=N`, 1 turns it off). Sides alternate run by run, so warm-up and drift favor neither.

- **Sizes** (no browser needed): source files, non-blank lines and KB of `src/` plus `index.html`; the JS and CSS that `index.html` loads at startup and all JS, raw, gzip and brotli. `--runs=0` prints only these.
- **Session**: first slide on screen, script time during load, JS heap and ArrayBuffers after a forced GC at start and end, and main-thread busy ms (`script` and `task` from CDP `Performance.getMetrics`) for adding 30 slides from the template picker, a 120-step drag of the title, 20 undos, and 10 edits after inserting a 5.8 MB noise PNG (the autosave cost). Also DOM nodes, the slide count after adding (proof the adds happened) and console errors.

The table prints the median and range per metric; the full runs go to `.verify/perf/<stamp>.json`. Requests outside the local server, Google Fonts included, are aborted to keep runs steady, so the slide text renders in the fallback fonts. Measure font loading separately with the network allowed.

## Cleanup

```bash
node .claude/skills/verify-ksb/scripts/ksb.mjs cleanup
```

Stops the dev server whose pid the harness recorded, and only if its command line contains `vite`. It removes `.verify/run/vite.pid` and never touches `.verify/evidence/`. Browser contexts close at the end of each drive, so no Chrome processes outlive a run. Run cleanup after a failed iteration too.

## Helpers

- `scripts/ksb.mjs`: `launch | doctor | list | drive <journey|all> [--headed] | cleanup`. `--headed` shows the browser, which is useful when writing a new journey.
- `scripts/journeys.mjs`: journeys plus the helpers `state`, `toScreen`, `drag`, `goSlide`, `place` (types into the context panel's X/Y/W/H fields), `imageInfos` (data URL and natural size of every asset), `cards` (the sample's three 520-wide cards on slide 2), `ends` (line endpoints from bbox and flip), and `onSideMid`.
- `scripts/vite.verify.config.mjs`: the isolated Vite config.
- `scripts/perf.mjs`: the lightness yardstick (see Perf).
- `fixtures/ai-deck.json`: a deck as an AI would write it (few fields, no ids). The AI journeys open it, and `public/llms.txt` embeds it as the full example.
- `scripts/pptx-check.mjs`: structural check of a PowerPoint export against its document, runnable without the browser (`--sample`). It runs the TypeScript sources under plain Node with an extension-resolving hook. `--fonts=system|ksb` names the export's font choice (default `system`). It also fails a chart whose embedded workbook has a malformed table range (the pptxgenjs bug Keynote trips on). `--thumbs=<dir>` renders each slide with `qlmanage`. See `features/files.md`.

The feature map in `features/` says what to drive for each user-facing feature. Keep it current with `/maintain-verification-skill`.
