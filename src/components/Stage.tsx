import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as RPointerEvent } from 'react'
import type { Rect, SlideObject } from '../model/types'
import { SLIDE_H, SLIDE_W, isAutoHeight, isEditable } from '../model/types'
import { createShape, createText } from '../model/factory'
import { boundsOf, intersects, normalizeRect } from '../lib/geometry'
import type { Guide } from '../lib/snap'
import { findBind, type BindHit, type Point } from '../lib/connectors'
import { drawFrame, endpointFrame, finishLine, moveFrame, placeEnd, resizeFrame, type ResizeHandle } from '../lib/gestures'
import { beginTx, currentSlide, endTx, liveTx, useEditor, type DrawTool } from '../store/store'
import {
  addImageFiles, addObjects, clearSelection, expandGroup, select, setTool, startEditing, toggleSelect,
} from '../store/actions'
import { moveCell } from '../store/editing'
import { SlideView } from './SlideView'
import { Overlay, type Draft } from './Overlay'

/** スライドの周りに空けておく余白（浮かぶUIと重ならないように） */
const PAD = { top: 76, right: 292, bottom: 128, left: 88 }
const DRAG_START_PX = 3

type Handle = ResizeHandle | 'p1' | 'p2'

const keysOf = (e: { shiftKey: boolean; metaKey: boolean; ctrlKey: boolean }) => ({ shift: e.shiftKey, free: e.metaKey || e.ctrlKey })

const cellOf = (el: HTMLElement) => {
  const v = el.closest<HTMLElement>('[data-cell]')?.dataset.cell
  return v ? (v.split(',').map(Number) as [number, number]) : null
}

const get = useEditor.getState

const onWindowDrag = (move: (e: PointerEvent) => void, up: (e: PointerEvent) => void) => {
  const onUp = (e: PointerEvent) => {
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', onUp)
    up(e)
  }
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', onUp)
}

export function Stage() {
  const slide = useEditor((s) => currentSlide(s))
  const selection = useEditor((s) => s.selection)
  const editingId = useEditor((s) => s.editing?.id ?? null)
  const tool = useEditor((s) => s.tool)
  const zoom = useEditor((s) => s.zoom)

  const wrapRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLDivElement>(null)
  const [fit, setFit] = useState(0.5)
  const [guides, setGuides] = useState<Guide[]>([])
  const [marquee, setMarquee] = useState<Rect | null>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [hoverId, setHoverId] = useState<string | null>(null)
  const [gesture, setGesture] = useState<'move' | 'resize' | null>(null)
  /** 線の端をつなごうとしている相手 */
  const [connect, setConnect] = useState<BindHit | null>(null)

  const scale = zoom ?? fit
  const scaleRef = useRef(scale)
  scaleRef.current = scale

  useLayoutEffect(() => {
    const el = wrapRef.current!
    const update = () => {
      const w = el.clientWidth - PAD.left - PAD.right
      const h = el.clientHeight - PAD.top - PAD.bottom
      setFit(Math.max(0.1, Math.min(w / SLIDE_W, h / SLIDE_H)))
    }
    update()
    const ro = new ResizeObserver(update)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // Ctrl/⌘ + ホイール（トラックパッドのピンチ）で拡大縮小
  useEffect(() => {
    const el = wrapRef.current!
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return
      e.preventDefault()
      const next = Math.min(4, Math.max(0.1, scaleRef.current * Math.exp(-e.deltaY * 0.01)))
      useEditor.setState({ zoom: next })
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  const toSlide = (e: { clientX: number; clientY: number }) => {
    const r = canvasRef.current!.getBoundingClientRect()
    return { x: (e.clientX - r.left) / scaleRef.current, y: (e.clientY - r.top) / scaleRef.current }
  }

  // ── 移動 ──
  const startMove = (e0: RPointerEvent) => {
    const p0 = toSlide(e0)
    const sel = new Set(get().selection)
    const objs = currentSlide().objects
    const moving = objs.filter((o) => sel.has(o.id))
    if (!moving.length) return
    const start = new Map(moving.map((o) => [o.id, { x: o.x, y: o.y }]))
    const box0 = boundsOf(moving)
    const others = objs.filter((o) => !sel.has(o.id))
    let started = false

    onWindowDrag(
      (e) => {
        const p = toSlide(e)
        const px = Math.round(p.x - p0.x)
        const py = Math.round(p.y - p0.y)
        if (!started) {
          if (Math.hypot(px, py) * scaleRef.current < DRAG_START_PX) return
          started = true
          beginTx()
          setGesture('move')
        }
        const { dx, dy, guides } = moveFrame(box0, others, px, py, keysOf(e), scaleRef.current)
        liveTx((d) => {
          const s = d.slides.find((x) => x.id === get().slideId)!
          for (const o of s.objects) {
            const st = start.get(o.id)
            if (st) {
              o.x = st.x + dx
              o.y = st.y + dy
            }
          }
        })
        setGuides(guides)
      },
      () => {
        if (started) endTx()
        setGuides([])
        setGesture(null)
      },
    )
  }

  // ── リサイズ（1つ選択時のみ） ──
  const startResize = (handle: ResizeHandle, e0: RPointerEvent) => {
    const id = get().selection[0]
    const obj = currentSlide().objects.find((o) => o.id === id)
    if (!obj) return
    const p0 = toSlide(e0)
    const r0: Rect = { x: obj.x, y: obj.y, w: obj.w, h: obj.h }
    const others = currentSlide().objects.filter((o) => o.id !== id)
    beginTx()
    setGesture('resize')

    onWindowDrag(
      (e) => {
        const p = toSlide(e)
        const dx = Math.round(p.x - p0.x)
        const dy = Math.round(p.y - p0.y)
        const { rect, guides } = resizeFrame(r0, handle, obj.type === 'image', others, dx, dy, keysOf(e), scaleRef.current)
        liveTx((d) => {
          const o = d.slides.find((x) => x.id === get().slideId)!.objects.find((x) => x.id === id)!
          o.x = rect.x
          o.w = rect.w
          if (!isAutoHeight(o)) {
            o.y = rect.y
            o.h = rect.h
          }
        })
        setGuides(guides)
      },
      () => {
        endTx()
        setGuides([])
        setGesture(null)
      },
    )
  }

  // ── 線の端をつかんで動かす ──
  const startEndpoint = (which: 'p1' | 'p2') => {
    const id = get().selection[0]
    if (currentSlide().objects.find((o) => o.id === id)?.type !== 'line') return
    const key = which === 'p1' ? 'startBind' : 'endBind'
    beginTx()
    setGesture('resize')
    onWindowDrag(
      (e) => {
        // もう一方の端は、相手の図形に合わせて動くことがあるので、毎回いまの位置を読む
        const line = currentSlide().objects.find((o) => o.id === id)
        if (line?.type !== 'line') return
        const { box, hit, guides } = endpointFrame(line, which, toSlide(e), currentSlide().objects, keysOf(e), scaleRef.current)
        liveTx((d) => {
          const o = d.slides.find((x) => x.id === get().slideId)!.objects.find((x) => x.id === id)
          if (o?.type !== 'line') return
          Object.assign(o, box)
          if (hit) o[key] = { id: hit.id, anchor: hit.anchor }
          else delete o[key]
        })
        setConnect(hit)
        setGuides(guides)
      },
      () => {
        endTx()
        setGuides([])
        setConnect(null)
        setGesture(null)
      },
    )
  }

  // ── 表の列幅 ──
  const startColResize = (i: number, e0: RPointerEvent) => {
    const id = get().selection[0]
    const t = currentSlide().objects.find((o) => o.id === id)
    if (t?.type !== 'table') return
    const p0 = toSlide(e0)
    const cols0 = [...t.cols]
    const pair = cols0[i] + cols0[i + 1]
    const MIN = 0.04
    beginTx()
    onWindowDrag(
      (e) => {
        const dx = (toSlide(e).x - p0.x) / t.w
        const a = Math.min(pair - MIN, Math.max(MIN, cols0[i] + dx))
        liveTx((d) => {
          const o = d.slides.find((x) => x.id === get().slideId)!.objects.find((x) => x.id === id)
          if (o?.type !== 'table') return
          o.cols[i] = a
          o.cols[i + 1] = pair - a
        })
      },
      () => endTx(),
    )
  }

  // ── 線を引く（始点・終点が図形の上なら、その図形につなぐ） ──
  const startLine = (e0: RPointerEvent) => {
    const raw0 = toSlide(e0)
    const first = placeEnd(raw0, raw0, currentSlide().objects, new Set(), keysOf(e0), scaleRef.current)
    const startHit = first.hit
    let start = first.point
    let end: Point | null = null
    let endHit: BindHit | null = null
    onWindowDrag(
      (e) => {
        const r = drawFrame(start, startHit, toSlide(e), currentSlide().objects, keysOf(e), scaleRef.current)
        start = r.start
        end = r.end
        endHit = r.hit
        setDraft({ type: 'line', from: start, to: end })
        setConnect(endHit)
        setGuides(r.guides)
      },
      () => {
        setDraft(null)
        setGuides([])
        setConnect(null)
        addObjects([finishLine(start, end, startHit, endHit, scaleRef.current)])
        setTool('select')
      },
    )
  }

  // ── 新規作成 ──
  const startCreate = (type: DrawTool, e0: RPointerEvent) => {
    if (type === 'line') return startLine(e0)
    const p0 = toSlide(e0)
    let rect: Rect | null = null
    onWindowDrag(
      (e) => {
        const p = toSlide(e)
        let r = normalizeRect(p0.x, p0.y, p.x, p.y)
        if (e.shiftKey && type !== 'text') {
          const s = Math.max(r.w, r.h)
          r = { x: p.x < p0.x ? p0.x - s : p0.x, y: p.y < p0.y ? p0.y - s : p0.y, w: s, h: s }
        }
        rect = r
        setDraft({ rect: r, type })
      },
      () => {
        setDraft(null)
        const r = rect as Rect | null
        const small = !r || r.w * scaleRef.current < 6 || r.h * scaleRef.current < 6
        let obj: SlideObject
        if (type === 'text') {
          obj = small
            ? createText(Math.round(p0.x), Math.round(p0.y - 30), { w: 800 })
            : createText(Math.round(r.x), Math.round(r.y), { w: Math.round(r.w) })
        } else {
          const b = small ? { x: p0.x - 200, y: p0.y - 150, w: 400, h: 300 } : r
          obj = createShape(type, Math.round(b.x), Math.round(b.y), Math.round(b.w), Math.round(b.h))
        }
        addObjects([obj])
        setTool('select')
        if (type === 'text') startEditing(obj.id)
      },
    )
  }

  // ── 範囲選択 ──
  const startMarquee = (e0: RPointerEvent) => {
    const p0 = toSlide(e0)
    const base = e0.shiftKey ? get().selection : []
    onWindowDrag(
      (e) => {
        const p = toSlide(e)
        const r = normalizeRect(p0.x, p0.y, p.x, p.y)
        setMarquee(r)
        const slide = currentSlide()
        const hit = slide.objects.filter((o) => intersects(r, o)).flatMap((o) => expandGroup(o.id, slide))
        select([...new Set([...base, ...hit])])
      },
      () => setMarquee(null),
    )
  }

  const onPointerDown = (e: RPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    const target = e.target as HTMLElement
    const colHandle = target.closest<HTMLElement>('[data-colhandle]')?.dataset.colhandle
    if (colHandle) return startColResize(Number(colHandle), e)
    const handle = target.closest<HTMLElement>('[data-handle]')?.dataset.handle as Handle | undefined
    if (handle === 'p1' || handle === 'p2') return startEndpoint(handle)
    if (handle) return startResize(handle, e)

    const { tool } = get()
    if (tool !== 'select') return startCreate(tool, e)

    const id = target.closest<HTMLElement>('[data-obj]')?.dataset.obj
    if (!id) {
      if (!e.shiftKey) clearSelection()
      return startMarquee(e)
    }
    // 編集中の表やコードの中をクリックしたときは、編集を続ける（表なら別のセルへ）
    if (id === get().editing?.id) {
      const cell = cellOf(target)
      if (cell) moveCell(...cell)
      return
    }
    if (e.shiftKey) return toggleSelect(id)
    if (!get().selection.includes(id)) select(expandGroup(id))
    startMove(e)
  }

  const onDoubleClick = (e: React.MouseEvent) => {
    const id = (e.target as HTMLElement).closest<HTMLElement>('[data-obj]')?.dataset.obj
    if (!id) return
    const obj = currentSlide().objects.find((o) => o.id === id)
    if (!obj) return
    const sel = get().selection
    // グループ選択中なら、まず中の1つを選ぶ。もう一度で文字編集
    if (obj.groupId && sel.length > 1) return select([id])
    if (isEditable(obj)) startEditing(id, cellOf(e.target as HTMLElement))
  }

  const onPointerMove = (e: RPointerEvent) => {
    const id = (e.target as HTMLElement).closest<HTMLElement>('[data-obj]')?.dataset.obj ?? null
    if (id !== hoverId) setHoverId(id)
    // 線ツールで図形に乗ったら、つなげる位置を見せる
    if (get().tool === 'line' && e.buttons === 0) {
      const p = toSlide(e)
      const hit = findBind(p, currentSlide().objects, new Set(), p, scaleRef.current)
      if (hit?.id !== connect?.id || hit?.anchor !== connect?.anchor) setConnect(hit)
    } else if (connect && !gesture && e.buttons === 0) setConnect(null)
  }

  return (
    <div
      ref={wrapRef}
      className={`stage tool-${tool}`}
      onPointerDown={onPointerDown}
      onDoubleClick={onDoubleClick}
      onPointerMove={onPointerMove}
      onPointerLeave={() => {
        setHoverId(null)
        if (!gesture) setConnect(null)
      }}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) e.preventDefault()
      }}
      onDrop={(e) => {
        const files = [...e.dataTransfer.files].filter((f) => f.type.startsWith('image/'))
        if (!files.length) return
        e.preventDefault()
        e.stopPropagation()
        addImageFiles(files, toSlide(e))
      }}
    >
      <div className="stage-inner" style={{ padding: `${PAD.top}px ${PAD.right}px ${PAD.bottom}px ${PAD.left}px` }}>
        <div ref={canvasRef} className="canvas" style={{ width: SLIDE_W * scale, height: SLIDE_H * scale }}>
          <SlideView slide={slide} scale={scale} interactive editingId={editingId} className="canvas-slide" />
          <Overlay
            slide={slide}
            scale={scale}
            selection={selection}
            editingId={editingId}
            hoverId={gesture || tool !== 'select' ? null : hoverId}
            guides={guides}
            marquee={marquee}
            draft={draft}
            gesture={gesture}
            connect={connect}
          />
        </div>
      </div>
    </div>
  )
}
