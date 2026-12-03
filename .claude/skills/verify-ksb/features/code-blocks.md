# Code blocks

A code block is monospace text with highlight.js syntax colors, a language picker, and a few fixed themes. Its height follows its content.

## Sub-features

- `insert` adds a sample JavaScript block from the toolbar button `コード`. It starts in edit mode with the caret at the end.
- `edit` lets you type; clicking away commits. Ligatures are off, so `=>` stays two characters.
- `language` is the `.ctx select` (23 languages plus plain text).
- `highlight` shows token spans (`.hljs-keyword` and others) on the slide. highlight.js and each language load on first use, so a block is plain text for a moment the first time its language appears.

## How to get to it (user POV)

- Toolbar → `コード`, then type. Click on an empty part of the slide to finish.
- Select the block and pick a language on the right.

## Driving it with ksb.mjs

- **Type and commit.** `drive code-block` clicks `コード`, types `\nconst verified = true`, and clicks slide (60,60). Proof: the stored `code` ends with that line.
- **Highlight.** Proof: `.canvas .obj-code .hljs-keyword` exists, and `offsetHeight` matches the stored `h`.
- **Language.** Click the block, then `selectOption('python')` on `.ctx select`. Proof: `language === 'python'`.
- **Language download fails.** `drive code-language-retry` aborts the python module with `page.route`, picks python, then lifts the route and picks javascript and python again. Proof: no `.hljs-keyword` while offline and no page error; keywords colored after. Its `allowErrors` lets only Chrome's `Failed to load resource: net::ERR_FAILED` line through.

## Gotchas

- Typing right after insert appends, because the caret is placed at the end, not on a select-all. A journey that expects replacement must select first.
- Tab inside a code block inserts indentation, not focus movement.
