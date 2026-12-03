import { useEffect, useRef, useState } from 'react'
import { SLIDE_W } from '../model/types'
import { useEditor } from '../store/store'
import { deleteSlide, duplicateSlide, goToSlide, moveSlide } from '../store/actions'
import { SlideView } from './SlideView'
import { Icon } from './Icon'

/** 関数を毎回作り直すと、描き直すたびにフォーカスが戻ってしまう */
const focusOnMount = (el: HTMLElement | null) => el?.focus()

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
      <button className="add" onClick={() => useEditor.setState({ modal: { kind: 'layouts' } })} title="スライドを追加">
        <Icon name="plus" />
      </button>
    </div>
  )
}

const ZOOM_MIN = 0.1
const ZOOM_MAX = 4
const clampZoom = (z: number) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z))

/** 「120」「120%」「１２０％」などを倍率に。読めなければ null */
const parsePercent = (text: string) => {
  const n = Number.parseFloat(text.normalize('NFKC').replace(/[%\s]/g, ''))
  return Number.isFinite(n) ? clampZoom(n / 100) : null
}

export function ZoomControl() {
  const zoom = useEditor((s) => s.zoom)
  const scale = useEditor((s) => s.zoom ?? s.fitScale)
  const [editing, setEditing] = useState(false)
  const cancelled = useRef(false)
  const set = (z: number | null) => useEditor.setState({ zoom: z })
  const percent = `${Math.round(scale * 100)}%`

  return (
    <div className="float zoom">
      <button className="ibtn" title="縮小" onClick={() => set(clampZoom(scale / 1.25))}>
        <Icon name="minus" size={15} />
      </button>
      {editing ? (
        <input
          className="zoom-value zoom-input"
          aria-label="表示倍率（%）"
          defaultValue={String(Math.round(scale * 100))}
          ref={focusOnMount}
          onFocus={(e) => {
            cancelled.current = false
            e.target.select()
          }}
          onBlur={(e) => {
            const z = cancelled.current ? null : parsePercent(e.target.value)
            if (z !== null) set(z)
            setEditing(false)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur()
            if (e.key === 'Escape') {
              cancelled.current = true
              e.currentTarget.blur()
            }
          }}
        />
      ) : (
        <button className="zoom-value" title="倍率を入力" onClick={() => setEditing(true)}>
          {percent}
        </button>
      )}
      <button className="ibtn" title="拡大" onClick={() => set(clampZoom(scale * 1.25))}>
        <Icon name="plus" size={15} />
      </button>
      <span className="sep" />
      <button
        className={`ibtn${zoom === null ? ' is-on' : ''}`}
        title="画面に合わせる"
        aria-pressed={zoom === null}
        onClick={() => set(null)}
      >
        <Icon name="fit" size={16} />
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
