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

/** コードの配色を CSS 変数で渡す（色分けのクラスとの対応は app.css） */
const codeCss = (theme: CodeTheme): CSSProperties => {
  const p = CODE_PALETTES[theme]
  const vars = { background: p.background, text: p.text, ln: p.lineNumber, ...p.tokens }
  return {
    ...Object.fromEntries(Object.entries(vars).map(([k, c]) => [`--code-${k}`, c])),
    boxShadow: p.border ? `inset 0 0 0 2px ${p.border}` : undefined,
  }
}

/** 編集中の文字。中身は DOM に任せ、React には触らせない（入力中に書き戻されないように） */
function EditableText({ id, initial, onResize }: { id: string; initial: string; onResize?: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const latest = useRef(initial)
  const fromPanel = useRef(false)
  useLayoutEffect(() => {
    const el = ref.current!
    el.textContent = initial
    focusAll(el)
    // 設定パネルから押したかどうか。フォーカスを取らない所（Safari のボタンなど）を押すと blur の移り先が null になるので、押した場所で見る
    const onPointerDown = (e: PointerEvent) => (fromPanel.current = e.target instanceof Element && e.target.closest('.ctx') !== null)
    addEventListener('pointerdown', onPointerDown, true)
    // パネルで書体や色を変えたら、続けて打てるようにフォーカスを戻す（数値欄に打っている途中は戻さない）。
    // 数値欄の Enter で変わったときにすぐ戻すと、その Enter が改行として入るので、キー操作が終わってから戻す
    const unsubscribe = useEditor.subscribe((s, prev) => {
      if (s.doc !== prev.doc) setTimeout(() => {
        const active = document.activeElement
        if (el.isConnected && active !== el && !(active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement)) focusEnd(el)
      })
    })
    return () => {
      removeEventListener('pointerdown', onPointerDown, true)
      unsubscribe()
      // ほかをクリックして編集が終わったとき（blur が来ない場合がある）にも確定する
      finishEditing(id, latest.current)
    }
    // 初期値は編集開始時の1回だけ使う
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
        if (e.key === 'Escape') finishEditing(id, latest.current)
      }}
      onBlur={(e) => {
        // 設定パネルを触っただけなら編集を続ける。何も打っていない文字ボックスでも、先に書体や大きさを変えられるように
        const to = e.relatedTarget
        const intoPanel = (to instanceof Element && to.closest('.ctx') !== null) || fromPanel.current
        fromPanel.current = false
        if (!intoPanel || !document.hasFocus()) finishEditing(id, latest.current)
        // パネルの余白など、フォーカスを取らない所を押したときは、すぐ文字ボックスに戻す
        else if (to === null) setTimeout(() => ref.current && focusEnd(ref.current))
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

/** 高さの自動計測に使う、中身が変わったかどうかの目印 */
const contentKey = (o: SlideObject) => JSON.stringify({ ...o, x: 0, y: 0, h: 0 })

/** 変わっていないオブジェクト（同じ obj）は描き直さない */
const ObjectView = memo(function ObjectView({ obj, asset, editing, interactive }: ObjectProps) {
  const ref = useRef<HTMLDivElement>(null)
  const auto = isAutoHeight(obj)

  // 文字・コード・表は高さを中身から決める（編集画面でだけ計測して文書に反映）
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
  /** 表示倍率。1 で 1920×1080 */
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

/** 変わっていないスライド（同じ slide）は描き直さない。一覧のサムネイルはドラッグ中も動かない */
export const SlideView = memo(function SlideView({ slide, scale, interactive = false, editingId = null, className }: SlideViewProps) {
  const assets = useEditor((s) => s.assets)
  // 文書の中のスライドだけに番号を出す（テンプレートの見本と、隠したスライドには出さない）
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
