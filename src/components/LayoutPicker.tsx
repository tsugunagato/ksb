import { useEffect, useMemo, useState } from 'react'
import { SLIDE_H, SLIDE_W } from '../model/types'
import { LAYOUTS } from '../model/templates'
import { useEditor } from '../store/store'
import { addSlide, closeModal } from '../store/actions'
import { SlideView } from './SlideView'

const COLS = 4
const ROWS = Math.ceil(LAYOUTS.length / COLS)
const MAX_THUMB = 176
const MIN_THUMB = 140
const OUTSIDE_H = 32
const CHROME_H = 64
const ITEM_H = 36
const ROW_GAP = 14
const SIDE_W = 28
const ITEM_W = 8
const COL_GAP = 12

const thumbWidth = () => {
  const byHeight = (innerHeight - OUTSIDE_H - CHROME_H - ROWS * ITEM_H - (ROWS - 1) * ROW_GAP) / ROWS / (SLIDE_H / SLIDE_W)
  const byWidth = (Math.min(820, innerWidth - 32) - SIDE_W - COLS * ITEM_W - (COLS - 1) * COL_GAP) / COLS
  return Math.floor(Math.max(MIN_THUMB, Math.min(MAX_THUMB, byHeight, byWidth)))
}

export function LayoutPicker() {
  const open = useEditor((s) => s.modal?.kind === 'layouts')
  const previews = useMemo(() => (open ? LAYOUTS.map((l) => ({ ...l, slide: l.make() })) : []), [open])
  const [thumb, setThumb] = useState(thumbWidth)
  useEffect(() => {
    if (!open) return
    const update = () => setThumb(thumbWidth())
    update()
    addEventListener('resize', update)
    return () => removeEventListener('resize', update)
  }, [open])

  if (!open) return null
  return (
    <div className="picker-back" onPointerDown={(e) => e.target === e.currentTarget && closeModal()}>
      <div className="float layout-picker" role="dialog" aria-label="テンプレート">
        <h4>テンプレート</h4>
        <div className="layout-grid">
          {previews.map((l) => (
            <button
              key={l.id}
              className="layout-item"
              onClick={() => {
                addSlide(l.make())
                closeModal()
              }}
            >
              <SlideView slide={l.slide} scale={thumb / SLIDE_W} />
              <span>{l.name}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
