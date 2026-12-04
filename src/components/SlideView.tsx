import { memo, useLayoutEffect, useRef, type CSSProperties } from 'react'
import type { Asset, CodeTheme, Slide, SlideObject, TextStyle } from '../model/types'
import { SLIDE_H, SLIDE_W, findObject, isAutoHeight } from '../model/types'
import { fontCss } from '../model/fonts'
import { CODE_PALETTES, SLIDE_NUMBER } from '../model/factory'
import { patchSilently, useEditor } from '../store/store'
import { finishEditing } from '../store/editing'
import { focusAll, focusEnd } from '../lib/focus'
import { CodeView } from './objects/CodeView'
import { TableView } from './objects/TableView'
import { ChartView } from './objects/ChartView'
import { LineView } from './objects/LineView'

const textCss = (s: TextStyle): CSSProperties => ({
  fontFamily: fontCss(s.fontFamily),
  fontSize: s.fontSize,
  fontWeight: s.fontWeight,
  fontStyle: s.italic ? 'italic' : undefined,
  textDecorationLine: s.strike ? 'line-through' : undefined,
  color: s.color,
  textAlign: s.align,
  lineHeight: s.lineHeight,
})

const V_ALIGN = { top: 'flex-start', middle: 'center', bottom: 'flex-end' } as const

const codeCss = (theme: CodeTheme): CSSProperties => {
  const p = CODE_PALETTES[theme]
  const vars = { background: p.background, text: p.text, ln: p.lineNumber, ...p.tokens }
  return {
    ...Object.fromEntries(Object.entries(vars).map(([k, c]) => [`--code-${k}`, c])),
    boxShadow: p.border ? `inset 0 0 0 2px ${p.border}` : undefined,
  }
}

function EditableText({ id, initial, onResize }: { id: string; initial: string; onResize?: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const latest = useRef(initial)
  const fromPanel = useRef(false)
  useLayoutEffect(() => {
    const el = ref.current!
    el.textContent = initial
    focusAll(el)
    const inPanel = (t: EventTarget | null) => t instanceof Element && t.closest('.ctx') !== null
    const isField = (t: EventTarget | null) => t instanceof Element && t.closest('input, textarea, select') !== null
    const refocus = () => setTimeout(() => el.isConnected && document.activeElement !== el && focusEnd(el))
    const onPointerDown = (e: PointerEvent) => (fromPanel.current = inPanel(e.target))
    const onClick = (e: MouseEvent) => inPanel(e.target) && !isField(e.target) && !isField(document.activeElement) && refocus()
    const onChange = (e: Event) => inPanel(e.target) && e.target instanceof Element && e.target.matches('select, input[type=color]') && refocus()
    const onFocusOut = (e: FocusEvent) => inPanel(e.target) && e.relatedTarget === null && refocus()
    const listeners = [['pointerdown', onPointerDown], ['click', onClick], ['change', onChange], ['focusout', onFocusOut]] as const
    for (const [type, fn] of listeners) addEventListener(type, fn as EventListener, true)
    return () => {
      for (const [type, fn] of listeners) removeEventListener(type, fn as EventListener, true)
      finishEditing(id, latest.current)
    }
  }, [])
  return (
    <div
      ref={ref}
      className="editable"
      contentEditable="plaintext-only"
      suppressContentEditableWarning
      spellCheck={false}
      onPointerDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onInput={() => {
        latest.current = ref.current!.innerText.replace(/\n$/, '')
        onResize?.()
      }}
      onKeyDown={(e) => {
        e.stopPropagation()
        fromPanel.current = false
        if (e.key === 'Escape') finishEditing(id, latest.current)
      }}
      onBlur={(e) => {
        const to = e.relatedTarget
        const intoPanel = (to instanceof Element && to.closest('.ctx') !== null) || fromPanel.current
        fromPanel.current = false
        if (!intoPanel || !document.hasFocus()) finishEditing(id, latest.current)
      }}
    />
  )
}

interface ObjectProps {
  obj: SlideObject
  asset?: Asset
  editing: boolean
  interactive: boolean
}

const contentKey = (o: SlideObject) => JSON.stringify({ ...o, x: 0, y: 0, h: 0 })

const ObjectView = memo(function ObjectView({ obj, asset, editing, interactive }: ObjectProps) {
  const ref = useRef<HTMLDivElement>(null)
  const auto = isAutoHeight(obj)

  const key = auto && interactive ? contentKey(obj) : ''
  const measure = () => {
    const el = ref.current
    if (el && Math.abs(el.offsetHeight - obj.h) > 0.5) setHeight(obj.id, el.offsetHeight)
  }
  useLayoutEffect(() => {
    if (interactive && auto) measure()
  }, [interactive, auto, key, editing, obj.h])

  const box: CSSProperties = {
    left: obj.x,
    top: obj.y,
    width: obj.w,
    height: auto ? undefined : obj.h,
  }

  switch (obj.type) {
    case 'image':
      return (
        <div className="obj obj-image" data-obj={obj.id} style={{ ...box, borderRadius: obj.radius }}>
          {asset && <img src={asset.url} alt="" draggable={false} style={{ objectFit: obj.fit }} />}
        </div>
      )
    case 'code':
      return (
        <div
          ref={ref}
          className={`obj obj-code code-${obj.theme}`}
          data-obj={obj.id}
          style={{ ...box, ...codeCss(obj.theme), fontSize: obj.fontSize, borderRadius: obj.radius, padding: Math.round(obj.fontSize * 1.2) }}
        >
          <CodeView obj={obj} editing={editing} onResize={measure} />
        </div>
      )
    case 'table':
      return (
        <div ref={ref} className="obj obj-table" data-obj={obj.id} style={{ ...box, ...textCss(obj.style) }}>
          <TableView obj={obj} editing={editing} onResize={measure} />
        </div>
      )
    case 'chart':
      return (
        <div className="obj obj-chart" data-obj={obj.id} style={{ ...box, ...textCss(obj.style) }}>
          <ChartView obj={obj} />
        </div>
      )
    case 'line':
      return (
        <div className="obj obj-line" data-obj={obj.id} style={box}>
          <LineView obj={obj} />
        </div>
      )
  }

  const content = editing ? (
    <EditableText id={obj.id} initial={obj.text} onResize={obj.type === 'text' ? measure : undefined} />
  ) : obj.text ? (
    obj.text
  ) : interactive && obj.type === 'text' ? (
    <span className="placeholder">テキスト</span>
  ) : null

  if (obj.type === 'text') {
    return (
      <div ref={ref} className="obj obj-text" data-obj={obj.id} style={{ ...box, ...textCss(obj.style) }}>
        {content}
      </div>
    )
  }

  return (
    <div
      className="obj obj-shape"
      data-obj={obj.id}
      style={{
        ...box,
        background: obj.fill,
        borderRadius: obj.type === 'ellipse' ? '50%' : obj.radius,
        boxShadow: obj.stroke && obj.strokeWidth ? `inset 0 0 0 ${obj.strokeWidth}px ${obj.stroke}` : undefined,
        justifyContent: V_ALIGN[obj.style.vAlign],
        ...textCss(obj.style),
      }}
    >
      {(obj.text || editing) && <div className="shape-text">{content}</div>}
    </div>
  )
})

const setHeight = (id: string, h: number) =>
  patchSilently((d) => {
    const o = findObject(d.slides, id)
    if (o) o.h = Math.round(h)
  })

interface SlideViewProps {
  slide: Slide
  scale: number
  interactive?: boolean
  editingId?: string | null
  className?: string
}

const slideNumberCss: CSSProperties = {
  left: SLIDE_NUMBER.x,
  top: SLIDE_NUMBER.y,
  width: SLIDE_NUMBER.w,
  height: SLIDE_NUMBER.h,
  lineHeight: `${SLIDE_NUMBER.h}px`,
  fontFamily: fontCss(SLIDE_NUMBER.fontFamily),
  fontSize: SLIDE_NUMBER.fontSize,
  fontWeight: SLIDE_NUMBER.fontWeight,
  color: SLIDE_NUMBER.color,
}

export const SlideView = memo(function SlideView({ slide, scale, interactive = false, editingId = null, className }: SlideViewProps) {
  const assets = useEditor((s) => s.assets)
  const number = useEditor((s) => (s.doc.slideNumbers && !slide.hideNumber ? s.doc.slides.findIndex((x) => x.id === slide.id) + 1 : 0))
  return (
    <div className={className ? `slide-frame ${className}` : 'slide-frame'} style={{ width: SLIDE_W * scale, height: SLIDE_H * scale }}>
      <div className="slide-surface" style={{ width: SLIDE_W, height: SLIDE_H, transform: `scale(${scale})`, background: slide.background }}>
        {slide.objects.map((o) => (
          <ObjectView
            key={o.id}
            obj={o}
            asset={o.type === 'image' ? assets[o.assetId] : undefined}
            editing={editingId === o.id}
            interactive={interactive}
          />
        ))}
        {number > 0 && (
          <div className="slide-number" style={slideNumberCss}>
            {number}
          </div>
        )}
      </div>
    </div>
  )
})
