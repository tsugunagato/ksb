# ksb feature map

One file per user-facing feature. Each says how a user reaches it, which journey drives it, and what end state proves it. Journeys are in `../scripts/journeys.mjs`; run one with `node .claude/skills/verify-ksb/scripts/ksb.mjs drive <journey>`.

| Feature | File | Journeys |
| --- | --- | --- |
| Moving, snapping, editing text, undo, align, keys, zoom, dialogs, the context panel's number fields, reordering slides | [canvas-editing.md](canvas-editing.md) | `snapping`, `text-undo`, `text-empty-esc`, `text-empty-style`, `align`, `text-align`, `editor-keys`, `dialogs`, `dialog-ime-esc`, `paste-under-dialog`, `number-field-clamp`, `font-size-scrub`, `insert-then-place`, `filmstrip-reorder`, `zoom` |
| Tables | [tables.md](tables.md) | `table` |
| Charts | [charts.md](charts.md) | `chart` |
| Lines and arrows attached to shapes | [connectors.md](connectors.md) | `connectors` |
| Code blocks | [code-blocks.md](code-blocks.md) | `code-block`, `code-language-retry` |
| Saving and opening .ksb files, PowerPoint export | [files.md](files.md) | `file-save-open`, `discard-guard`, `pptx-export` |
| Images | [images.md](images.md) | `image` |
| Presenting | [presenting.md](presenting.md) | `present` |
| Fonts, italic, strikethrough, line spacing, old documents | [text-style.md](text-style.md) | `text-style`, `old-document` |
| Slide numbers | [slide-numbers.md](slide-numbers.md) | `slide-numbers`, `slide-number-hide` |
| Templates (the `スライドを追加` picker) | [templates.md](templates.md) | `templates`, `layout-picker-fit` |
| Decks written by an AI: JSON open and drop, `#doc=` links, JSON export, `window.ksb` | [ai-authoring.md](ai-authoring.md) | `ai-json-open`, `ai-json-drop`, `ai-json-zero-size`, `doc-link`, `json-roundtrip`, `ksb-api` |

Not driven yet. Add a journey before claiming these work:

- image paste and drop, fit, and radius
- the slide list's duplicate and delete, and cancelling a reorder with Esc (Playwright's drag cannot press Esc mid-drag; letting go outside the filmstrip takes the same dragend path)
- the light and dark theme toggle
- PDF export through the real print dialog (`slide-numbers` stands in for `window.print` and reads the print pages)
- the presenter view's audience popup
