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

## Gotchas

- A short drag back near the start snaps to the start (within 6 screen px, `SNAP_PX` in `Stage.tsx`), so the snap proof moves away first and then back.
- Shift locks a move to one axis, and while drawing or dragging a line end it snaps the angle. Don't hold Shift by accident in a journey.
- Text objects have auto height. Their stored `h` comes from measurement after render, so read state after the commit, not during typing.
