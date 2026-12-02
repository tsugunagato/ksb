# Charts

Bar, line, pie, and donut charts are drawn as SVG from a small data table that is edited in a spreadsheet-like dialog.

## Sub-features

- `insert` adds a sample bar chart from the toolbar button `グラフ`.
- `data-edit` opens the data editor (double-click the chart, Enter, or `データを編集`): type into cells, paste tab-separated blocks, close with `完了`.
- `kind`: the context panel buttons `棒 / 折れ線 / 円 / ドーナツ`.

## How to get to it (user POV)

- Toolbar → `グラフ`, then use the panel on the right (`.ctx`) while the chart is selected.

## Driving it with ksb.mjs

- **Open by double-click.** `drive chart` inserts and double-clicks the chart's centre. Proof: the `完了` button is visible. It closes the editor again.
- **Edit data.** It then clicks `データを編集`, fills `[data-grid="1,1"]` with `99`, clicks `[data-grid="2,0"]`, puts `Q\t1\t2\nR\t3\t4` on the clipboard, and presses ⌘V, then `完了`. Proof: `series[0].values[0] === 99`, `labels[1..2]` are `Q`, `R`, and `series[1].values[2] === 4`.
- **Kinds.** Click each kind button inside `.ctx`. Proof: the stored `kind` follows, with one screenshot per kind.

## Gotchas

- Clipboard access needs the `clipboard-read`/`clipboard-write` permissions that `newPage` grants. A paste journey in a context without them reads nothing.
- Grid row 0 holds series names and column 0 holds labels, so data cells start at `1,1`.
- Use `exact: true` for the kind buttons. Role-name matching is a substring match by default.
