import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as RPointerEvent } from 'react'
import type { Rect, SlideObject } from '../model/types'
import { SLIDE_H, SLIDE_W, isAutoHeight, isEditable, lineBox, lineEnds } from '../model/types'
import { createLine, createShape, createText } from '../model/factory'
import { boundsOf, intersects, normalizeRect } from '../lib/geometry'
import { snapMove, snapPoint, snapResize, type Edges, type Guide } from '../lib/snap'
import { bindPoint, findBind, type BindHit } from '../lib/connectors'
import { beginTx, currentSlide, endTx, liveTx, useEditor, type DrawTool } from '../store/store'
import {
  addImageFiles, addObjects, clearSelection, expandGroup, select, setTool, startEditing, toggleSelect,
} from '../store/actions'
import { moveCell } from '../store/editing'
import { SlideView } from './SlideView'
import { Overlay, type Draft } from './Overlay'

/** スライドの周りに空けておく余白（浮かぶUIと重ならないように） */
const PAD = { top: 76, right: 292, bottom: 128, left: 88 }
const SNAP_PX = 6
const DRAG_START_PX = 3

type Handle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'p1' | 'p2'
type Point = { x: number; y: number }

/** Shift を押しながら線を引くと、45°刻みにそろえる */
const snapAngle = (o: Point, p: Point): Point => {
  const step = Math.PI / 4
  const a = Math.round(Math.atan2(p.y - o.y, p.x - o.x) / step) * step
  const len = Math.hypot(p.x - o.x, p.y - o.y)
  return { x: Math.round(o.x + Math.cos(a) * len), y: Math.round(o.y + Math.sin(a) * len) }
}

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
  const editingId = useEditor((s) => s.editingId)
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

  const frame = { w: SLIDE_W, h: SLIDE_H }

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
        let dx = Math.round(p.x - p0.x)
        let dy = Math.round(p.y - p0.y)
        if (!started) {
          if (Math.hypot(dx, dy) * scaleRef.current < DRAG_START_PX) return
          started = true
          beginTx()
          setGesture('move')
        }
        const lockX = e.shiftKey && Math.abs(dy) > Math.abs(dx)
        const lockY = e.shiftKey && !lockX
        if (lockX) dx = 0
        if (lockY) dy = 0
        let found: Guide[] = []
        if (!e.metaKey && !e.ctrlKey) {
          const r = snapMove({ ...box0, x: box0.x + dx, y: box0.y + dy }, others, frame, SNAP_PX / scaleRef.current)
          if (!lockX) dx += r.dx
          if (!lockY) dy += r.dy
          found = r.guides.filter((g) => !(lockX && g.axis === 'x') && !(lockY && g.axis === 'y'))
        }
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
        setGuides(found)
      },
      () => {
        if (started) endTx()
        setGuides([])
        setGesture(null)
      },
    )
  }

  // ── リサイズ（1つ選択時のみ） ──
  const startResize = (handle: Handle, e0: RPointerEvent) => {
    const id = get().selection[0]
    const obj = currentSlide().objects.find((o) => o.id === id)
    if (!obj) return
    const p0 = toSlide(e0)
    const r0: Rect = { x: obj.x, y: obj.y, w: obj.w, h: obj.h }
    const others = currentSlide().objects.filter((o) => o.id !== id)
    const edges: Edges = {
      left: handle.includes('w'),
      right: handle.includes('e'),
      top: handle.startsWith('n'),
      bottom: handle.startsWith('s'),
    }
    const corner = handle.length === 2
    beginTx()
    setGesture('resize')

    onWindowDrag(
      (e) => {
        const p = toSlide(e)
        const dx = Math.round(p.x - p0.x)
        const dy = Math.round(p.y - p0.y)
        let r: Rect = { ...r0 }
        if (edges.left) { r.x = r0.x + dx; r.w = r0.w - dx }
        if (edges.right) r.w = r0.w + dx
        if (edges.top) { r.y = r0.y + dy; r.h = r0.h - dy }
        if (edges.bottom) r.h = r0.h + dy

        const keepRatio = corner && (e.shiftKey || obj.type === 'image')
        let found: Guide[] = []
        if (keepRatio) {
          const ratio = r0.w / r0.h
          if (Math.abs(r.w - r0.w) / r0.w > Math.abs(r.h - r0.h) / r0.h) r.h = r.w / ratio
          else r.w = r.h * ratio
          if (edges.left) r.x = r0.x + r0.w - r.w
          if (edges.top) r.y = r0.y + r0.h - r.h
        } else if (!e.metaKey && !e.ctrlKey) {
          const s = snapResize(r, edges, others, frame, SNAP_PX / scaleRef.current)
          r = s.rect
          found = s.guides
        }
        // 最小サイズ
        const MIN = 8
        if (r.w < MIN) { if (edges.left) r.x -= MIN - r.w; r.w = MIN }
        if (r.h < MIN) { if (edges.top) r.y -= MIN - r.h; r.h = MIN }

        liveTx((d) => {
          const o = d.slides.find((x) => x.id === get().slideId)!.objects.find((x) => x.id === id)!
          o.x = Math.round(r.x)
          o.w = Math.round(r.w)
          if (!isAutoHeight(o)) {
            o.y = Math.round(r.y)
            o.h = Math.round(r.h)
          }
        })
        setGuides(found)
      },
      () => {
        endTx()
        setGuides([])
        setGesture(null)
      },
    )
  }

  /** 線の端を、Shift なら角度に、⌘ を押していなければほかのオブジェクトに吸い付ける */
  const snapEnd = (from: Point | null, p: Point, e: { shiftKey: boolean; metaKey: boolean; ctrlKey: boolean }, others: SlideObject[]) => {
    if (from && e.shiftKey) return { ...snapAngle(from, p), guides: [] as Guide[] }
    if (e.metaKey || e.ctrlKey) return { x: Math.round(p.x), y: Math.round(p.y), guides: [] as Guide[] }
    const r = snapPoint(p, others, frame, SNAP_PX / scaleRef.current)
    return { x: Math.round(r.x), y: Math.round(r.y), guides: r.guides }
  }

  /** 線の端の行き先：図形の上ならつなぐ、そうでなければ吸い付けるだけ */
  const placeEnd = (from: Point, raw: Point, e: PointerEvent | RPointerEvent, exclude: Set<string>) => {
    const objs = currentSlide().objects
    const hit = e.metaKey || e.ctrlKey ? null : findBind(raw, objs, exclude, from, scaleRef.current)
    if (hit) return { point: hit.point, hit, guides: [] as Guide[] }
    const p = snapEnd(from, raw, e, objs.filter((o) => !exclude.has(o.id)))
    return { point: { x: p.x, y: p.y }, hit: null, guides: p.guides }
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
        const ends = lineEnds(line)
        const other = which === 'p1' ? { x: ends.x2, y: ends.y2 } : { x: ends.x1, y: ends.y1 }
        const otherBind = which === 'p1' ? line.endBind : line.startBind
        const exclude = new Set([id, ...(otherBind ? [otherBind.id] : [])])
        const { point, hit, guides } = placeEnd(other, toSlide(e), e, exclude)
        const box = which === 'p1' ? lineBox(point, other) : lineBox(other, point)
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
    const first = placeEnd(raw0, raw0, e0, new Set())
    const startHit = first.hit
    let start = first.point
    let end: Point | null = null
    let endHit: BindHit | null = null
    onWindowDrag(
      (e) => {
        const exclude = new Set(startHit ? [startHit.id] : [])
        const r = placeEnd(start, toSlide(e), e, exclude)
        end = r.point
        endHit = r.hit
        // 始点が「自動」なら、終点の向きに合わせて辺を選び直す
        if (startHit) start = bindPoint(startHit.rect, startHit.anchor, end)
        setDraft({ rect: normalizeRect(start.x, start.y, end.x, end.y), type: 'line', flipX: end.x < start.x, flipY: end.y < start.y })
        setConnect(endHit)
        setGuides(r.guides)
      },
      () => {
        setDraft(null)
        setGuides([])
        setConnect(null)
        const b = end as Point | null
        const small = !b || Math.hypot(b.x - start.x, b.y - start.y) * scaleRef.current < 6
        const to = small ? { x: start.x + 400, y: start.y } : b
        const hitB = small ? null : (endHit as BindHit | null)
        addObjects([
          createLine(start.x, start.y, to.x, to.y, {
            ...(startHit && { startBind: { id: startHit.id, anchor: startHit.anchor } }),
            ...(hitB && { endBind: { id: hitB.id, anchor: hitB.anchor } }),
          }),
        ])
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
    if (id === get().editingId) {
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
    if (isEditable(obj) || obj.type === 'chart') startEditing(id, cellOf(e.target as HTMLElement))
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
