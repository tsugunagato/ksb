# Canvas editing

Objects on the 1920×1080 slide can be selected, dragged with smart guides, and edited in place. Every change is one undo step.

## Sub-features

- `snap` shows alignment and equal-gap guides while dragging, and snaps to them.
- `free-move` turns snapping off while ⌘ (Ctrl) is held.
- `text-edit` edits text in place: double-click, type, then Esc or click away to commit.
- `undo` and `redo` use ⌘Z / ⇧⌘Z or the top-bar buttons `元に戻す` / `やり直し`.

## How to get to it (user POV)

- Open slide 2 of the sample (filmstrip, second thumb). It has three cards in a row, 48px apart.
- Drag a card. Hold ⌘ to drag without snapping.
- Double-click any text, such as the sample subtitle `ダブルクリックで文字を編集できます` on slide 1.

## Driving it with ksb.mjs

- **Snap.** `drive snapping` presses on the middle card at slide (960,900), moves +60 and back to +3, and reads `.guide-gap span` during the drag. Proof: at least two labels read `48`, and after release the card is back at x=700,y=560 in the stored doc.
- **Free move.** The same journey ⌘-drags +150. Proof: the card's x is 850 exactly.
- **Undo.** ⌘Z. Proof: x is 700 again.
- **Text edit.** `drive text-undo` double-clicks the subtitle, types `検証テキスト`, and presses Esc. Proof: the stored text changed. ⌘Z restores the original and ⇧⌘Z reapplies it.
- **Font size by drag and − ＋.** `drive font-size-scrub` selects the subtitle, drags 40px right across the pt field, then 20px back. Proof: the stored size rises by 20 mid-drag and ends 10 up, the drag is one undo step (one ⌘Z restores it), and focus does not stay in the field. ＋ twice and − once leave it 1 up. A click without dragging focuses the field with its value selected, and typing 48 stores 48. Last, a drag is cut short by Esc (the field goes away mid-drag). Proof: the next ＋ is its own undo step, and ⌘Z undoes only that.
- **Empty text box.** `drive text-empty-esc` clicks once with the text tool and presses Esc without typing. Proof: the new box is gone from the stored slide and editing ended; ⌘Z brings the empty box back.
- **Style an empty text box.** `drive text-empty-style` clicks once with the text tool, then sets the size to 72 pt, picks the last font, clicks a color swatch, and clicks 左寄せ (already on, so nothing changes) before typing. Proof: after each change the box is still in the stored slide and still the one being edited; focus is back in the box, and typing `Hello` right away stores that text with the size and font. A second empty box is resized, then the panel's 文字 heading is clicked: editing goes on and focus comes back to the box. Clicking the slide then removes it.
- **Align.** `drive align` shift-selects the sample's `KSB` label and subtitle, clicks 左右中央 then 左揃え, then aligns the label alone (左右中央, 下揃え). Proof: stored x/y equal the selection's (or, for one object, the slide's) center and edges.
- **Text align.** `drive text-align` clicks 中央寄せ / 右寄せ on the subtitle and 下 / 上 on a freshly drawn rect. Proof: `style.align` and `style.vAlign` in the stored doc, and the pressed state of 中央寄せ.
- **Keys.** `drive editor-keys` presses `r o v l t` (tool in the store), nudges the label with ← → ↑ ↓ (1, Shift 10), Esc with a draw tool (back to select, selection kept), Esc again (selection cleared), and ↓ / ↑ with nothing selected (slide changes, stops at the last).
- **Dialogs block keys.** `drive dialogs` opens the chart data editor, the PowerPoint dialog and the template picker in turn with a chart selected, presses `r o Delete →`, then Esc. Proof: the document, tool and selection are unchanged, and Esc closes each dialog.
- **Esc during an IME conversion.** `drive dialog-ime-esc` opens a composition in a chart data editor cell with CDP `Input.imeSetComposition` and presses Esc. Proof: the keydown has `isComposing`, the dialog stays; after `Input.insertText` commits, Esc closes it.
- **Paste behind a dialog.** `drive paste-under-dialog` copies the `KSB` label, then presses ⌘V with the template picker and then the PowerPoint dialog open. Proof: the slide's object count is unchanged; with no dialog ⌘V adds one.
- **Number fields.** `drive number-field-clamp` types 8 and then 3 into the subtitle's `pt`. Proof: stored 8 and the field reads `8`, not the rejected `3`. `drive insert-then-place` inserts a table and a chart 15 times on a blank slide and types X/Y right after each insert. Proof: the chart lands at 1000,80 every round (the old field showed the previous selection for a frame and the typed text got merged with it).
- **Reorder slides.** `drive filmstrip-reorder` drags thumbnail 1 past the middle of thumbnail 2 (the drop mark shows) and lets go on the canvas. Proof: the slide order is unchanged and no drag marks remain. Dropping on the filmstrip swaps the two slides.
- **Zoom.** `drive zoom` ⌘+wheels far in and out over the stage and clicks 拡大 / 縮小 at the limits. Proof: the zoom readout stops at `400%` and `10%`; 画面に合わせる restores the first readout.

## Gotchas

- A short drag back near the start snaps to the start (within 6 screen px, `SNAP_PX` in `Stage.tsx`), so the snap proof moves away first and then back.
- Shift locks a move to one axis, and while drawing or dragging a line end it snaps the angle. Don't hold Shift by accident in a journey.
- Text objects have auto height. Their stored `h` comes from measurement after render, so read state after the commit, not during typing.
