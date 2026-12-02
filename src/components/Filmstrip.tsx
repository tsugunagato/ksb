import { useEffect, useRef, useState } from 'react'
import { SLIDE_W } from '../model/types'
import { useEditor } from '../store/store'
import { deleteSlide, duplicateSlide, goToSlide, moveSlide } from '../store/actions'
import { SlideView } from './SlideView'
import { Icon } from './Icon'

const THUMB_W = 116

export function Filmstrip() {
  const slides = useEditor((s) => s.doc.slides)
  const currentId = useEditor((s) => s.slideId)
  const [dragFrom, setDragFrom] = useState<number | null>(null)
  const [dropAt, setDropAt] = useState<number | null>(null)
  const listRef = useRef<HTMLDivElement>(null)

  // 選択中のスライドが見えるようにスクロール
  useEffect(() => {
    listRef.current?.querySelector('.thumb.is-active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [currentId])

  const endDrag = () => {
    if (dragFrom !== null && dropAt !== null) moveSlide(dragFrom, dropAt > dragFrom ? dropAt - 1 : dropAt)
    setDragFrom(null)
    setDropAt(null)
  }

  return (
    <div className="float film" onPointerDown={(e) => e.stopPropagation()}>
      <div className="film-list" ref={listRef}>
        {slides.map((slide, i) => (
          <div
            key={slide.id}
            className={`thumb${slide.id === currentId ? ' is-active' : ''}${dragFrom === i ? ' is-dragging' : ''}`}
            draggable
            onClick={() => goToSlide(slide.id)}
            onDragStart={(e) => {
              e.dataTransfer.effectAllowed = 'move'
              setDragFrom(i)
            }}
            onDragOver={(e) => {
              if (dragFrom === null) return
              e.preventDefault()
              const r = e.currentTarget.getBoundingClientRect()
              setDropAt(e.clientX < r.left + r.width / 2 ? i : i + 1)
            }}
            onDrop={(e) => {
              e.preventDefault()
              endDrag()
            }}
            onDragEnd={endDrag}
          >
            {dropAt === i && dragFrom !== null && <span className="drop-mark before" />}
            {dropAt === i + 1 && dragFrom !== null && i === slides.length - 1 && <span className="drop-mark after" />}
            <SlideView slide={slide} scale={THUMB_W / SLIDE_W} />
            <span className="thumb-num">{i + 1}</span>
            <span className="thumb-actions">
              <button title="複製" onClick={(e) => { e.stopPropagation(); duplicateSlide(slide.id) }}>
                <Icon name="copy" size={12} />
              </button>
              <button title="削除" onClick={(e) => { e.stopPropagation(); deleteSlide(slide.id) }}>
                <Icon name="trash" size={12} />
              </button>
            </span>
          </div>
        ))}
      </div>
      <button className="add" onClick={() => useEditor.setState({ layoutPicker: true })} title="スライドを追加">
        <Icon name="plus" />
      </button>
    </div>
  )
}

export function ZoomControl() {
  const zoom = useEditor((s) => s.zoom)
  const set = (z: number | null) => useEditor.setState({ zoom: z })
  const current = () => {
    const el = document.querySelector<HTMLElement>('.canvas')
    return el ? el.offsetWidth / SLIDE_W : 1
  }
  return (
    <div className="float zoom">
      <button className="ibtn" title="縮小" onClick={() => set(Math.max(0.1, current() / 1.25))}>
        <Icon name="minus" size={15} />
      </button>
      <button className="zoom-value" title="ウィンドウに合わせる" onClick={() => set(null)}>
        {zoom === null ? '全体' : `${Math.round(zoom * 100)}%`}
      </button>
      <button className="ibtn" title="拡大" onClick={() => set(Math.min(4, current() * 1.25))}>
        <Icon name="plus" size={15} />
      </button>
    </div>
  )
}

export function Toast() {
  const toast = useEditor((s) => s.toast)
  if (!toast) return null
  return (
    <div key={toast.id} className="toast" role="status">
      {toast.text}
    </div>
  )
}
