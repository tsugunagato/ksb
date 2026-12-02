# ksb feature map

One file per user-facing feature. Each says how a user reaches it, which journey drives it, and what end state proves it. Journeys are in `../scripts/journeys.mjs`; run one with `node .claude/skills/verify-ksb/scripts/ksb.mjs drive <journey>`.

| Feature | File | Journeys |
| --- | --- | --- |
| Moving, snapping, editing text, undo | [canvas-editing.md](canvas-editing.md) | `snapping`, `text-undo` |
| Tables | [tables.md](tables.md) | `table` |
| Charts | [charts.md](charts.md) | `chart` |
| Lines and arrows attached to shapes | [connectors.md](connectors.md) | `connectors` |
| Code blocks | [code-blocks.md](code-blocks.md) | `code-block` |
| Saving and opening .ksb files, PowerPoint export | [files.md](files.md) | `file-save-open`, `discard-guard`, `pptx-export` |
| Images | [images.md](images.md) | `image` |
| Presenting | [presenting.md](presenting.md) | `present` |

Not driven yet. Add a journey before claiming these work:

- image paste and drop, fit, and radius
- slide layouts (the `スライドを追加` picker)
- the slide list (reorder, duplicate, delete)
- the light and dark theme toggle
- PDF export (print dialog)
- the presenter view's audience popup
