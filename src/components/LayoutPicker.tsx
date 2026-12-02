import { useEffect, useMemo } from 'react'
import { SLIDE_W } from '../model/types'
import { LAYOUTS } from '../model/templates'
import { useEditor } from '../store/store'
import { addSlide } from '../store/actions'
import { SlideView } from './SlideView'

const THUMB_W = 176
const close = () => useEditor.setState({ layoutPicker: false })

/** スライドを追加するときに選ぶレイアウトの一覧 */
export function LayoutPicker() {
  const open = useEditor((s) => s.layoutPicker)
  // 見本は開くたびに作る（IDは追加するときに作り直す）
  const previews = useMemo(() => (open ? LAYOUTS.map((l) => ({ ...l, slide: l.make() })) : []), [open])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  if (!open) return null
  return (
    <div className="picker-back" onPointerDown={(e) => e.target === e.currentTarget && close()}>
      <div className="float layout-picker" role="dialog" aria-label="レイアウトを選ぶ">
        <h4>レイアウトを選んで追加</h4>
        <div className="layout-grid">
          {previews.map((l) => (
            <button
              key={l.id}
              className="layout-item"
              onClick={() => {
                addSlide(l.make())
                close()
              }}
            >
              <SlideView slide={l.slide} scale={THUMB_W / SLIDE_W} />
              <span>{l.name}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
