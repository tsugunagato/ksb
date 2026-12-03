# Text style: font, italic, strikethrough, line spacing

Text, shapes, tables and charts share one text style (`TextStyle` in `src/model/types.ts`). The 文字 section of the context panel edits it for every selected object that has one.

## Sub-features

- `font`: the `書体` select lists the fonts of `src/model/fonts.ts` (14 OFL Google Fonts) grouped by kind: ゴシック, 丸ゴシック, 明朝, デザイン, 欧文, 等幅. The document stores the family name (`'Shippori Mincho'`); the registry owns the CSS stack, the Google Fonts weights, and the PowerPoint face. In Chrome 135+ the open list (`appearance: base-select`) shows each name in its own face; other browsers show a plain list.
- `font-loading`: `src/lib/webFonts.ts` adds one `<link>` per family the document uses, the first time it is used. index.html preloads the UI fonts (Zen Kaku Gothic New, Inter, JetBrains Mono). Opening the list loads one small stylesheet with just the glyphs of the names. Presenting and PDF export wait for the document's fonts (`documentFontsReady`, presenting gives up after 1.5 s so fullscreen still opens).
- `italic` / `strike`: the `斜体` and `取り消し線` buttons next to `太字` (not for charts).
- `line-height`: the `行間` field next to `pt`, step 0.1, clamped to 0.8–3.0 (not for charts). ↑↓ step by 0.1, Shift by 1.
- `old-documents`: files and autosaves written before these fields existed load with `italic: false`, `strike: false`, `slideNumbers: false`, and their CSS font stacks become family names (first family in the stack; unknown names become Zen Kaku Gothic New). This happens once, at the load boundary (`normalizeDocument` in `src/lib/ksbFile.ts`, called by `decodeKsb` and the autosave restore).

## How to get to it (user POV)

- Select a text (the sample title on slide 1). The 文字 section shows 書体, colors, `pt` and `行間`, then B / I / S, then alignment.

## Driving it with ksb.mjs

- **Style a title.** `drive text-style` selects the sample title, opens the font list (screenshot `font-list`), presses Esc (the selection stays), picks `Shippori Mincho`, clicks 斜体 and 取り消し線, and types 2 into 行間. Proof: the stored style has `fontFamily: 'Shippori Mincho'`, `italic`, `strike`, `lineHeight: 2`; the rendered element's computed style is italic, line-through, 240px line height and Shippori first; the stored height grew and matches the DOM; `document.fonts.check` is true for the title text; exactly one stylesheet link for the family was added. Double-clicking to edit keeps italic, line-through and the font on the editable. ⌘Z restores the old line height.
- **Old files.** `drive old-document` (with `noFsAccess`) writes a pre-change `.ksb` (font stacks like `'"Inter", sans-serif'`, no italic/strike/slideNumbers), opens it through `開く`, and checks the normalized store and that the picker shows `Inter` for the Inter text. It then writes the same old document into IndexedDB as an autosave (`keyval-store` / `keyval` / `ksb:autosave`) and reloads. Proof: the restored document is normalized the same way and still counts as saved.
- **PowerPoint.** `drive pptx-export` includes a Shippori Mincho text in italic and strikethrough; see `files.md`.

## Gotchas

- Most Japanese fonts here have no italic; the browser slants the upright face, and PowerPoint does the same with `i="1"`.
- A font without the requested weight renders the nearest one it has (Dela Gothic One has only 400, so 太字 is synthesized).
- The font list's per-option faces need Chrome 135+ (`appearance: base-select`). Playwright's `selectOption` works either way.
