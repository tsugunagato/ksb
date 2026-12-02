import { useEffect, useState, type ClipboardEvent, type KeyboardEvent } from 'react'
import type { ChartObject } from '../model/types'
import { CHART_COLORS } from '../model/factory'
import { currentSlide, useEditor } from '../store/store'
import { updateObjects } from '../store/actions'
import { Icon } from './Icon'

/**
 * グラフのデータを表の形で編集する。
 * grid[0] は見出し行（[0][0] は空き、[0][1..] が系列名）、grid[1..][0] が項目名。
 */
type Grid = string[][]

const toGrid = (c: ChartObject): Grid => [
  ['', ...c.series.map((s) => s.name)],
  ...c.labels.map((l, i) => [l, ...c.series.map((s) => String(s.values[i] ?? ''))]),
]

const parseNum = (v: string) => {
  const n = Number(v.replace(/[,¥$%\s]/g, ''))
  return Number.isFinite(n) ? n : 0
}

const close = () => useEditor.setState({ dataEditorId: null })

function Editor({ chart }: { chart: ChartObject }) {
  const [grid, setGrid] = useState<Grid>(() => toGrid(chart))
  const [colors, setColors] = useState(() => chart.series.map((s) => s.color))
  const rows = grid.length
  const cols = grid[0].length
  const pie = chart.kind === 'pie' || chart.kind === 'donut'

  const setCell = (r: number, c: number, v: string) =>
    setGrid((g) => g.map((row, ri) => (ri === r ? row.map((x, ci) => (ci === c ? v : x)) : row)))

  const addRow = () => setGrid((g) => [...g, g[0].map(() => '')])
  const addCol = () => {
    setGrid((g) => g.map((row, ri) => [...row, ri === 0 ? `系列${row.length}` : '']))
    setColors((cs) => [...cs, CHART_COLORS[cs.length % CHART_COLORS.length]])
  }
  const removeRow = (r: number) => rows > 2 && setGrid((g) => g.filter((_, i) => i !== r))
  const removeCol = (c: number) => {
    if (cols <= 2) return
    setGrid((g) => g.map((row) => row.filter((_, i) => i !== c)))
    setColors((cs) => cs.filter((_, i) => i !== c - 1))
  }

  /** 表計算ソフトからのコピー（タブ区切り）を、そのセルを起点に流し込む */
  const onPaste = (r: number, c: number) => (e: ClipboardEvent<HTMLInputElement>) => {
    const text = e.clipboardData.getData('text/plain')
    if (!/[\t\n]/.test(text)) return
    e.preventDefault()
    const block = text.replace(/\r/g, '').replace(/\n$/, '').split('\n').map((l) => l.split('\t'))
    const width = Math.max(cols, c + Math.max(...block.map((b) => b.length)))
    const height = Math.max(rows, r + block.length)
    const next = Array.from({ length: height }, (_, ri) => Array.from({ length: width }, (_, ci) => grid[ri]?.[ci] ?? ''))
    block.forEach((line, dr) => line.forEach((v, dc) => (next[r + dr][c + dc] = v.trim())))
    setGrid(next)
    setColors((cs) => Array.from({ length: width - 1 }, (_, i) => cs[i] ?? CHART_COLORS[i % CHART_COLORS.length]))
  }

  const done = () => {
    const labels = grid.slice(1).map((row) => row[0])
    const series = grid[0].slice(1).map((name, j) => ({
      name: name || `系列${j + 1}`,
      color: colors[j] ?? CHART_COLORS[j % CHART_COLORS.length],
      values: grid.slice(1).map((row) => parseNum(row[j + 1] ?? '')),
    }))
    updateObjects([chart.id], (o) => {
      if (o.type !== 'chart') return
      o.labels = labels
      o.series = series
    })
    close()
  }

  const onKey = (r: number, c: number) => (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) return done()
    if (e.key === 'Enter') {
      e.preventDefault()
      if (r + 1 >= rows) addRow()
      requestAnimationFrame(() => document.querySelector<HTMLInputElement>(`[data-grid="${r + 1},${c}"]`)?.focus())
    }
  }

  useEffect(() => {
    const onEsc = (e: globalThis.KeyboardEvent) => e.key === 'Escape' && close()
    window.addEventListener('keydown', onEsc)
    return () => window.removeEventListener('keydown', onEsc)
  }, [])

  return (
    <div className="modal-back" onPointerDown={(e) => e.target === e.currentTarget && close()}>
      <div className="modal data-editor" role="dialog" aria-label="グラフのデータ">
        <header>
          <b>グラフのデータ</b>
          <span className="dim">{pie ? '円グラフは最初の系列だけを使います' : 'Excel やスプレッドシートから貼り付けられます'}</span>
          <button className="ibtn" onClick={close} title="閉じる（Esc）">
            <Icon name="close" size={16} />
          </button>
        </header>
        <div className="grid-wrap">
          <table className="grid">
            <thead>
              <tr>
                <th className="corner">項目</th>
                {grid[0].slice(1).map((name, j) => (
                  <th key={j}>
                    <div className="series-head">
                      <label className="dot" style={{ background: colors[j] }} title="色を変える">
                        <input type="color" value={colors[j]} onChange={(e) => setColors((cs) => cs.map((x, i) => (i === j ? e.target.value : x)))} />
                      </label>
                      <input data-grid={`0,${j + 1}`} value={name} placeholder={`系列${j + 1}`} onChange={(e) => setCell(0, j + 1, e.target.value)} onPaste={onPaste(0, j + 1)} onKeyDown={onKey(0, j + 1)} />
                      <button className="x" onClick={() => removeCol(j + 1)} disabled={cols <= 2} title="この系列を削除">
                        <Icon name="close" size={12} />
                      </button>
                    </div>
                  </th>
                ))}
                <th className="add-col">
                  <button onClick={addCol} title="系列を追加">
                    <Icon name="plus" size={14} />
                  </button>
                </th>
              </tr>
            </thead>
            <tbody>
              {grid.slice(1).map((row, i) => {
                const r = i + 1
                return (
                  <tr key={r}>
                    {row.map((v, c) => (
                      <td key={c} className={c === 0 ? 'label' : 'value'}>
                        <input
                          data-grid={`${r},${c}`}
                          value={v}
                          inputMode={c === 0 ? undefined : 'decimal'}
                          onChange={(e) => setCell(r, c, e.target.value)}
                          onPaste={onPaste(r, c)}
                          onKeyDown={onKey(r, c)}
                        />
                      </td>
                    ))}
                    <td className="row-x">
                      <button className="x" onClick={() => removeRow(r)} disabled={rows <= 2} title="この行を削除">
                        <Icon name="close" size={12} />
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          <button className="add-row" onClick={addRow}>
            <Icon name="plus" size={14} />
            項目を追加
          </button>
        </div>
        <footer>
          <button className="btn" onClick={close}>
            キャンセル
          </button>
          <button className="btn primary" onClick={done}>
            完了
          </button>
        </footer>
      </div>
    </div>
  )
}

export function ChartDataEditor() {
  const id = useEditor((s) => s.dataEditorId)
  const chart = useEditor((s) => (id ? currentSlide(s).objects.find((o) => o.id === id) : undefined))
  if (chart?.type !== 'chart') return null
  return <Editor key={chart.id} chart={chart} />
}
