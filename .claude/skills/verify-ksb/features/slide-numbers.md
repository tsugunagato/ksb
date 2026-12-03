# Slide numbers

A document-level switch (`KsbDocument.slideNumbers`) that puts the page number at the bottom right of every slide, and a per-slide `Slide.hideNumber` that leaves it off one slide (a cover) while still counting it. It is a rendering overlay, not an object: it cannot be selected or edited.

## Sub-features

- `toggle`: with nothing selected, the context panel's `スライド番号` section has the switch `すべてのスライドに付ける`. One undo step.
- `hide`: while numbers are on, the same section shows `このスライドでは隠す` for the current slide. The hidden slide keeps its place in the count (hide the cover and slide 2 still reads `2`). Saved per slide; the AI JSON writes `hideNumber` only when true. One undo step.
- `render`: `SlideView` draws the number for any slide that is in the document, so the canvas, filmstrip thumbnails, slideshow, presenter view and print (PDF) pages all show it; template previews do not. Box, font (Inter 500, 24px) and color (muted) come from `SLIDE_NUMBER` in `src/model/factory.ts`, shared with the PowerPoint export.
- `pptx`: each slide gets PowerPoint's own slide-number field (`<p:ph type="sldNum">`, right aligned, same box), so it renumbers if slides are reordered in PowerPoint. A slide with `hideNumber` gets none.

## Driving it with ksb.mjs

- `drive slide-numbers` presses Esc, checks the switch is off, turns it on. Proof: `doc.slideNumbers` is true, `.canvas .slide-number` reads `1` at the bottom right, the thumbnails read `1`, `2`, slide 2 reads `2`. In the slideshow (`.play`) it reads `2`, then `1` after ←. For the PDF it replaces `window.print` (headless Chrome has no print dialog), presses ⌘P and reads `.print-page .slide-number`: `1`, `2`. Turning the switch off removes every number.
- `drive slide-number-hide` turns numbers on, hides them on the cover. Proof: only `doc.slides[0].hideNumber` is true, the canvas has no number, thumbnails and print pages read `2` only, slide 2 reads `2` and has its own switch off, `ksb.getDocument()` writes `hideNumber` on the cover only, and ⌘Z brings back `1`.
- `drive pptx-export` turns it on before exporting; pptx-check (whose sample hides the first slide's number) asserts one slide-number placeholder per slide that shows one and none on a hidden one, its box, right alignment and typeface (and none when the document has them off).
