# Tables

A table is an object with rows of text cells and column widths stored as fractions. It is edited directly on the slide.

## Sub-features

- `insert` adds a table of 4 rows × 3 columns (row 0 is the header) from the toolbar button `表`.
- `cell-edit`: double-click a cell, then type. Tab and Shift+Tab move across, Enter moves down. Tab past the last cell adds a row.
- `col-resize`: drag a border between columns.
- `auto-height`: the stored height follows the rendered rows.

## How to get to it (user POV)

- Toolbar → `表`. The table appears selected on the current slide.
- Double-click a cell to edit it. Esc leaves editing.
- Hover a column border inside the selected table and drag it.

## Driving it with ksb.mjs

- **Insert and type.** `drive table` clicks `getByTitle('表', { exact: true })`, double-clicks `.canvas td[data-cell="1,0"]`, types `A1`, Tab, `B1`, eight more Tabs, `new`, then Esc. Proof: `rows.length === 5`, `rows[1]` starts `A1, B1`, and `rows[4][0] === 'new'`.
- **Height.** Proof: `.canvas .obj-table` `offsetHeight` equals the stored `h` within 1px.
- **Resize.** Drag from the first border (`x + cols[0]*w`) +100 slide px. Proof: the first column's width grew by 100 (±3).

## Gotchas

- Cell coordinates in `data-cell` are `row,col`, with row 0 the header.
- The table must be selected before a border drag resizes it. Right after insert it already is.
