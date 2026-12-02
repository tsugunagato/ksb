import { useLayoutEffect, useRef } from 'react'
import type { TableObject } from '../../model/types'
import { useEditor } from '../../store/store'
import { moveCell, setCell } from '../../store/editing'
import { addTableRow } from '../../store/actions'

interface CellEditorProps {
  id: string
  row: number
  col: number
  initial: string
  onResize?: () => void
}

/** 編集中のセル。Tab で右へ、Enter で下へ、Esc で終了 */
function CellEditor({ id, row, col, initial, onResize }: CellEditorProps) {
  const ref = useRef<HTMLDivElement>(null)
  const latest = useRef(initial)

  useLayoutEffect(() => {
    const el = ref.current!
    el.textContent = initial
    el.focus()
    const range = document.createRange()
    range.selectNodeContents(el)
    const sel = window.getSelection()
    sel?.removeAllRanges()
    sel?.addRange(range)
    // ほかのセルへ移ったときや編集を終えたときに確定する
    return () => setCell(id, row, col, latest.current)
  }, [])

  const go = (r: number, c: number) => {
    setCell(id, row, col, latest.current)
    moveCell(r, c)
  }

  return (
    <div
      ref={ref}
      className="editable cell-editor"
      contentEditable="plaintext-only"
      suppressContentEditableWarning
      spellCheck={false}
      onPointerDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onInput={() => {
        latest.current = ref.current!.innerText.replace(/\n$/, '')
        onResize?.()
      }}
      onBlur={() => setCell(id, row, col, latest.current)}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.nativeEvent.isComposing) return
        const table = useEditor.getState().doc.slides.flatMap((s) => s.objects).find((o) => o.id === id)
        if (table?.type !== 'table') return
        const rows = table.rows.length
        const cols = table.cols.length
        if (e.key === 'Escape') {
          e.preventDefault()
          return go(-1, -1)
        }
        if (e.key === 'Tab') {
          e.preventDefault()
          const i = row * cols + col + (e.shiftKey ? -1 : 1)
          // 最後のセルで Tab を押したら行を足す
          if (i >= rows * cols) {
            setCell(id, row, col, latest.current)
            addTableRow(id)
            return moveCell(rows, 0)
          }
          return go(Math.floor(i / cols), i % cols)
        }
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault()
          return go(row + 1 < rows ? row + 1 : -1, col)
        }
      }}
    />
  )
}

interface Props {
  obj: TableObject
  editing: boolean
  onResize?: () => void
}

export function TableView({ obj, editing, onResize }: Props) {
  const cell = useEditor((s) => (editing ? s.editingCell : null))
  const s = obj.style
  const padY = Math.round(s.fontSize * 0.5)
  const padX = Math.round(s.fontSize * 0.7)
  return (
    <table className="tbl" style={{ ['--tbl-line' as string]: obj.lineColor }}>
      <colgroup>
        {obj.cols.map((w, i) => (
          <col key={i} style={{ width: `${w * 100}%` }} />
        ))}
      </colgroup>
      <tbody>
        {obj.rows.map((row, r) => (
          <tr key={r} className={r === 0 && obj.header ? 'is-head' : undefined}>
            {row.map((text, c) => {
              const active = cell && cell[0] === r && cell[1] === c
              return (
                <td
                  key={c}
                  data-cell={`${r},${c}`}
                  className={active ? 'is-editing' : undefined}
                  style={{
                    padding: `${padY}px ${padX}px`,
                    background: r === 0 && obj.header ? obj.headerFill : undefined,
                  }}
                >
                  {active ? (
                    <CellEditor key={`${r},${c}`} id={obj.id} row={r} col={c} initial={text} onResize={onResize} />
                  ) : (
                    text || '​'
                  )}
                </td>
              )
            })}
          </tr>
        ))}
      </tbody>
    </table>
  )
}
