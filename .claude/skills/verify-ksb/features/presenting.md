# Presenting

Fullscreen slideshow, plus a presenter view with notes, timer, and next slide that drives an audience window.

## Sub-features

- `show`: `.play` (⌘Enter) starts from the current slide. →, Space, and click advance; ← goes back; Esc leaves.
- `presenter`: `発表者ビューで発表` opens the presenter view and an audience popup window.

## How to get to it (user POV)

- Top bar → the play button, or the screen icon next to it for the presenter view.

## Driving it with ksb.mjs

- **Show.** `drive present` clicks `.play` and waits for `.show`. Proof: `.show-counter` reads `1 / 2`. ArrowRight makes it `2 / 2`. Escape detaches `.show`, and the store's `presenting` is `null`.

- **Slide numbers.** `drive slide-numbers` checks `.show .slide-number` in the slideshow; see `slide-numbers.md`.
- Starting a show waits up to 1.5 s for the document's fonts (`startPresentation` in `src/store/presentation.ts`).

## Gotchas

- Headless Chrome cannot enter real fullscreen. The show still renders, and the journey proves navigation, not fullscreen.
- The presenter view opens its audience window with `window.open`. Headless popups need a `page.waitForEvent('popup')` handler, which no journey has yet, so the presenter view is not covered.
