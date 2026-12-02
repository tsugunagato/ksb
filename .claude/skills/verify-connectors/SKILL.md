---
name: verify-connectors
description: Property check for ksb's arrows-attached-to-shapes logic (src/lib/connectors.ts and the store paths that call it). Replays thousands of random editing sessions through the real store actions and drag gestures and proves attached line ends stay on their shapes and only come loose when the user detaches them. Use after any change to connectors.ts, store.ts (apply / commit / liveTx / patchSilently / undo), actions.ts move/duplicate/paste/delete code, snapping, src/lib/gestures.ts, or the drag loops in Stage.tsx.
---

# verify-connectors

ksb lets a line's ends attach to shapes (`startBind` / `endBind` on a `LineObject`). `syncConnectors` runs after every edit to move attached ends onto their shapes and to decide when an attachment comes loose. A wrong decision is silent: arrows end up pointing at nothing, or come off a diagram the user just arranged. Tests and the browser harness only reach the few sequences someone thought of, so this check generates the sequences.

## The property

**Promise.** An attached line end stays true to its shape:

1. **Placement.** After every edit and every drag frame, each attached end sits on a side midpoint (rounded to whole pixels) of an object on the same slide. That object is never a line. A fixed anchor (`n/e/s/w`) sits on its own side. An `auto` end sits on the side that faces what the line points at, within half a pixel.
2. **Kept.** An attachment comes loose only when:
   - its shape is deleted (or the line is), or
   - the user drags that end somewhere else, or
   - the user moves the line while its shape ends the action where it started.

   Moving, resizing, restyling or re-measuring the shape, or moving the line together with the shape, never detaches it.

**Harm if broken.** Diagrams fall apart without any error: arrows come off boxes during an ordinary drag, or a saved file holds arrows attached to objects that no longer exist.

## Run it

```bash
node .claude/skills/verify-connectors/check/run.mjs
```

A run takes under a second for the default 1000 random scenarios. Use `--runs=30000` (about 15 s) before committing a change to the covered code. It needs only `fast-check` (pinned in `devDependencies`, so `npm ci` installs it) and Node ≥ 23.6, which runs the TypeScript sources directly. A small resolve hook in `run.mjs` supplies the `.ts` extensions that Vite normally adds.

- `PASS … N actions; on average L lines and B attached ends per state`: the property held. If `B` drops near 0, the generators stopped producing attachments and the pass means little. Fix the generators.
- `FAIL`: prints `Broken promise: <which part, in plain words>`, then the shortest action sequence fast-check could shrink to, in user terms ("draw a line from object #0 …", "drag the selection through (0,11) → (0,11) at zoom 0.5"), and a replay command with `--seed` and `--path`. Objects are numbered by their index on the slide at the time of the action, modulo the object count.
- `Crash: …`: an action threw. This is a modelling error or a real crash. Read the stack with the replay command.

### Real bug or modelling error?

Replay the counterexample, then ask whether a user could do those steps:

- **Gesture loops.** Move, resize, endpoint drag and line drawing call the real per-frame functions in `src/lib/gestures.ts` (`moveFrame`, `resizeFrame`, `endpointFrame`, `placeEnd`, `drawFrame`, `finishLine`), as Stage.tsx does. Only the thin loops around them are copied from `src/components/Stage.tsx` (`startMove`, `startResize`, `startEndpoint`, `startLine`): which objects a drag reads at its start, `beginTx` / `liveTx` / `endTx`, and the small `liveTx` mutator that writes each frame's result. If a loop in Stage.tsx changed and the copy did not, a failure may be the copy's fault. Diff the two first.
- **Frames.** Frame offsets are whole pixels, as Stage rounds `p.x - p0.x`. `same` repeats the last frame, which is what the pointer does while snapping holds a position. Both are real behaviour.
- **Rounding.** A failure that hinges on a half pixel in the *facing* rule should be judged against the half-pixel slack in `checkPlacement` before you call it a bug.

When the steps are reachable, it is a finding. Report it with the printed sequence. Do not loosen the property to make it pass.

## Prove the check still bites

Every property must be seen failing. `check/mutants.mjs` lists broken variants of the covered code. The hook swaps one line in memory, and no file on disk changes:

```bash
node .claude/skills/verify-connectors/check/run.mjs --list-mutants
node .claude/skills/verify-connectors/check/run.mjs --mutant=forget-dragged
```

Each must print `mutant <name> caught` (exit 0). `SURVIVED` means a blind spot; strengthen the property. `no longer matches` means the code moved; update that mutant's `find` text. After any edit to the check, run every mutant:

```bash
for m in $(node .claude/skills/verify-connectors/check/run.mjs --list-mutants | awk '{print $1}'); do node .claude/skills/verify-connectors/check/run.mjs --mutant=$m | tail -1; done
```

## Scope and bounds

What a pass covers:

- **Slide size.** One slide of 2–5 starting objects (rects, ellipses, auto-height text) with sizes 41–521 px, plus whatever the actions add.
- **Sequence length.** Up to 40 actions per scenario.
- **Zoom.** 0.5, 0.75 or 1, which changes snap and attach radii.
- **Actions:**
  - select (group-aware)
  - drag-move with optional ⌘ (no snap) and Shift (axis lock)
  - resize from all eight handles, including Shift keep-ratio
  - drag a line end, and draw a line
  - add shape
  - arrow-key nudge
  - align (six kinds), distribute x/y
  - delete, duplicate, copy / cut / paste
  - group / ungroup
  - layer front / forward / backward / back
  - fill change
  - panel X and W fields
  - auto-height re-measure (`patchSilently`)
  - undo / redo
- **Undo/redo.** These are checked for placement only. They restore documents that were already checked.

Not covered:

- Slide-level actions (`duplicateSlide`, `deleteSlide`, `moveSlide`, `addSlide` with layouts). Actions run on the first slide only.
- Documents loaded from a `.ksb` file or from autosave. `loadDocument` does not run `syncConnectors`, so a hand-edited file with a dangling bind is shown as stored.
- Text-cell editing, chart data, images.
- Rendering. That arrows *look* attached is the browser harness's job: `/verify-ksb`, journey `connectors`.
- The 3 px drag-start threshold and `DRAG_START_PX` are not modelled. Every gesture starts on its first frame.

## Coverage record

| Covered code | What the check relies on |
| --- | --- |
| `src/lib/connectors.ts`: `syncConnectors`, `resolveEnds`, `bindPoint`, `facingSide`, `anchorPoint`, `findBind`, `canBind` | all logic under test |
| `src/store/store.ts`: `apply`, `commit`, `patchSilently`, `beginTx` / `liveTx` / `endTx`, `noteMoved`, `undo`, `redo`, `loadDocument` | every edit funnels through `apply`; drags record moved objects in `txMoved` |
| `src/store/actions.ts`: `addObjects`, `updateObjects` / `updateSelected`, `deleteSelection`, `cloneAll`, `duplicateSelection`, `copySelection` / `cutSelection` / `pasteClipboard`, `nudge`, `align`, `distribute`, `groupSelection` / `ungroupSelection`, `moveLayer`, `select`, `expandGroup` | called directly |
| `src/lib/snap.ts`: `snapMove`, `snapResize`, `snapPoint` | called through `src/lib/gestures.ts` |
| `src/lib/gestures.ts`: `moveFrame`, `resizeFrame`, `endpointFrame`, `placeEnd`, `drawFrame`, `finishLine`, `SNAP_PX` | called directly by the gesture loops |
| `src/components/Stage.tsx`: the per-frame loops of `startMove`, `startResize`, `startEndpoint`, `startLine` (start-of-drag reads, `beginTx` / `liveTx` mutator / `endTx`) | **mirrored** in `check/property.mjs`; re-copy when these change |
| `src/components/ContextPanel.tsx`: `moveTo` (X field), W field; `src/components/SlideView.tsx`: `setHeight` | **mirrored** |

**Sync commit: `3f9d189`.** The check was last confirmed to describe the code above at this commit. When any covered file changed after it (`git diff --stat 3f9d189 -- <files>`), reread the change, update the mirrors or property if needed, run the full check and all mutants, and only then move this commit forward.

## Findings so far

- **Fixed in `e658802`:** an arrow came loose when dragged together with its shape. Reproduction:
  1. Draw an arrow from a shape.
  2. Select both the arrow and the shape.
  3. Drag them so snapping leaves a half-pixel offset, and let two drag frames land on the same pixel. The same happens when the drag passes back over its start.

  The cause: `liveTx` judged "the shape stayed put" frame by frame. The shape had not moved since the last frame, while the line's stored ends differed from their rounded positions, so `syncConnectors` treated it as "the user moved only the line". The fix keeps the set of objects the current drag has moved (`txMoved`), and `syncConnectors` treats them as moving for the whole drag. The mutant `forget-dragged` reintroduces the bug.

## Files

- `check/run.mjs`: entry point. Handles flags, the TypeScript resolve hook, mutant injection, and a `window` shim for the store's toast timer.
- `check/property.mjs`: generators, the gesture loops (mirrored from Stage.tsx, calling `src/lib/gestures.ts`), the two property checks (`checkPlacement`, `checkKept`) and plain-language reporting.
- `check/mutants.mjs`: broken variants that must be caught.
