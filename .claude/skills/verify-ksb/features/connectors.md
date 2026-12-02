# Lines and arrows attached to shapes

A line's ends can attach to shapes. When a shape moves, the attached end follows it, landing on the side that faces the other end.

## Sub-features

- `draw-bind`: with the line tool (`L`), dragging from one shape to another attaches both ends.
- `follow`: moving an attached shape moves the line end, which sits on that side's midpoint.
- `detach`: dragging the line body (not an end handle) frees both ends.
- `delete-target`: deleting an attached shape leaves the line free where it was.

## How to get to it (user POV)

- Slide 2 of the sample has three cards. Press `L` and drag from the inside of one card to the inside of another.
- Select a card and drag it. Hold ⌘ so snapping doesn't move it.

## Driving it with ksb.mjs

- **Draw and attach.** `drive connectors` goes to slide 2, presses `l`, and drags between the centers of the left two cards. Proof: `startBind.id` and `endBind.id` are those cards' ids.
- **Follow.** Esc, then ⌘-drag the second card down 100. Proof: the card's y increased by 100, and both line ends sit on side midpoints of their cards (`onSideMid`).
- **Detach.** Esc, then drag the line's midpoint up 150. Proof: neither bind remains.

## Gotchas

- Each sample card is a group: a base `rect` (`w === 520`) with text on top. Ends attach to the largest group member under the pointer, which is the base rect, so compare against that id, not the text.
- Esc between steps: after drawing, the line is selected, and a drag that starts on the line would move the line, not the card.
- Delete and duplicate behavior (`delete-target`, id remapping on duplicate) is not in the journey yet.
