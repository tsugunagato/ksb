import { findObject, hasText } from '../model/types'
import { commit, currentSlide, useEditor } from './store'

/** 編集中の文字を文書に書く。編集は続ける。空の文字ボックスはそのまま残し、消すのは編集を終えるとき */
export const saveText = (id: string, text: string) =>
  commit((d) => {
    const o = findObject(d.slides, id)
    if (o && hasText(o) && o.text !== text && (o.type !== 'text' || text.trim())) o.text = text
  })

/** 文字編集の確定。空になった文字ボックスは消す */
export const finishEditing = (id: string, text: string) => {
  commit((d) => {
    const slide = d.slides.find((s) => s.objects.some((o) => o.id === id))
    const o = slide?.objects.find((x) => x.id === id)
    if (!slide || !o || !hasText(o)) return
    if (o.type === 'text' && !text.trim()) slide.objects = slide.objects.filter((x) => x.id !== id)
    else if (o.text !== text) o.text = text
  })
  if (useEditor.getState().editing?.id === id) useEditor.setState({ editing: null })
}

/** コードの編集を確定 */
export const finishCode = (id: string, code: string) => {
  commit((d) => {
    const o = findObject(d.slides, id)
    if (o?.type === 'code' && o.code !== code) o.code = code
  })
  if (useEditor.getState().editing?.id === id) useEditor.setState({ editing: null })
}

/** 表のセルの文字を確定 */
export const setCell = (id: string, row: number, col: number, text: string) =>
  commit((d) => {
    const o = findObject(d.slides, id)
    if (o?.type === 'table' && o.rows[row] && o.rows[row][col] !== text) o.rows[row][col] = text
  })

/** 編集するセルを移す。範囲外なら表の編集を終える */
export const moveCell = (row: number, col: number) => {
  const { editing } = useEditor.getState()
  const t = editing && currentSlide().objects.find((o) => o.id === editing.id)
  if (t?.type !== 'table') return
  if (row < 0 || row >= t.rows.length || col < 0 || col >= t.cols.length) {
    useEditor.setState({ editing: null })
    return
  }
  useEditor.setState({ editing: { id: t.id, cell: [row, col] } })
}
