import type { CSSProperties } from 'react'
import type { Rect, Slide } from '../model/types'
import { isAutoHeight, lineEnds } from '../model/types'
import { boundsOf } from '../lib/geometry'
import type { Guide } from '../lib/snap'
import type { DrawTool } from '../store/store'
import { SIDES, anchorPoint, type BindHit } from '../lib/connectors'

const HANDLES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'] as const

export interface Draft {
  rect: Rect
  type: DrawTool
  flipX?: boolean
  flipY?: boolean
}

interface Props {
  slide: Slide
  scale: number
  selection: string[]
  editingId: string | null
  hoverId: string | null
  guides: Guide[]
  marquee: Rect | null
  draft: Draft | null
  gesture: 'move' | 'resize' | null
  connect: BindHit | null
}

const px = (r: Rect, s: number): CSSProperties => ({ left: r.x * s, top: r.y * s, width: r.w * s, height: r.h * s })

function GuideView({ g, s }: { g: Guide; s: number }) {
  if (g.kind === 'line') {
    const style: CSSProperties =
      g.axis === 'x'
        ? { left: g.pos * s, top: g.from * s, height: (g.to - g.from) * s }
        : { top: g.pos * s, left: g.from * s, width: (g.to - g.from) * s }
    return <div className={`guide-line guide-${g.axis}`} style={style} />
  }
  const size = Math.round(g.to - g.from)
  const style: CSSProperties =
    g.axis === 'x'
      ? { left: g.from * s, top: g.at * s, width: (g.to - g.from) * s }
      : { top: g.from * s, left: g.at * s, height: (g.to - g.from) * s }
  return (
    <div className={`guide-gap gap-${g.axis}`} style={style}>
      <span>{size}</span>
    </div>
  )
}

function DraftView({ draft, s }: { draft: Draft; s: number }) {
  const r = draft.rect
  if (draft.type !== 'line') return <div className={`draft draft-${draft.type}`} style={px(r, s)} />
  const x1 = (draft.flipX ? r.x + r.w : r.x) * s
  const y1 = (draft.flipY ? r.y + r.h : r.y) * s
  const x2 = (draft.flipX ? r.x : r.x + r.w) * s
  const y2 = (draft.flipY ? r.y : r.y + r.h) * s
  return (
    <svg className="draft-line" width="1" height="1">
      <line x1={x1} y1={y1} x2={x2} y2={y2} />
    </svg>
  )
}

/** つなごうとしている図形：枠と、辺の中点4つ（つながる点は塗りつぶす） */
function ConnectView({ hit, s }: { hit: BindHit; s: number }) {
  return (
    <>
      <div className={`connect-outline${hit.anchor === 'auto' ? ' is-auto' : ''}`} style={px(hit.rect, s)} />
      {SIDES.map((side) => {
        const p = anchorPoint(hit.rect, side)
        return <i key={side} className={`connect-dot${hit.anchor === side ? ' is-on' : ''}`} style={{ left: p.x * s, top: p.y * s }} />
      })}
    </>
  )
}

export function Overlay({ slide, scale: s, selection, editingId, hoverId, guides, marquee, draft, gesture, connect }: Props) {
  const selected = slide.objects.filter((o) => selection.includes(o.id))
  const hover = hoverId && !selection.includes(hoverId) ? slide.objects.find((o) => o.id === hoverId) : undefined
  const single = selected.length === 1 ? selected[0] : null
  const box = selected.length ? boundsOf(selected) : null
  const line = single?.type === 'line' ? single : null
  const table = single?.type === 'table' ? single : null
  const handles = single && !editingId && !line ? (isAutoHeight(single) ? (['e', 'w'] as const) : HANDLES) : []
  // 1つのグループだけを選んでいるときは、1つの物として枠を出す
  const oneGroup = selected.length > 1 && selected.every((o) => o.groupId && o.groupId === selected[0].groupId)
  const multi = selected.length > 1 && !oneGroup
  const ends = line ? lineEnds(line) : null

  // 表の列の境目（左端と右端を除く）
  const colEdges = table
    ? table.cols.slice(0, -1).reduce<number[]>((acc, w) => [...acc, (acc.at(-1) ?? 0) + w * table.w], [])
    : []

  return (
    <div className="overlay">
      {hover && hover.type !== 'line' && <div className="hover-outline" style={px(hover, s)} />}
      {multi && selected.map((o) => <div key={o.id} className="sel-item" style={px(o, s)} />)}
      {box && !line && (
        <div className={`sel-box${multi ? ' is-multi' : ''}${editingId ? ' is-editing' : ''}`} style={px(box, s)}>
          {handles.map((h) => (
            <i key={h} className={`handle h-${h}`} data-handle={h} />
          ))}
          {table &&
            colEdges.map((x, i) => <i key={i} className="col-handle" data-colhandle={i} style={{ left: x * s }} />)}
          {!editingId && (
            <span className={`size-tag${gesture ? ' is-active' : ''}`}>
              {Math.round(box.w)} × {Math.round(box.h)}
            </span>
          )}
        </div>
      )}
      {ends && (
        <>
          <i className={`line-handle${line!.startBind ? ' is-bound' : ''}`} data-handle="p1" style={{ left: ends.x1 * s, top: ends.y1 * s }} />
          <i className={`line-handle${line!.endBind ? ' is-bound' : ''}`} data-handle="p2" style={{ left: ends.x2 * s, top: ends.y2 * s }} />
        </>
      )}
      {guides.map((g, i) => (
        <GuideView key={i} g={g} s={s} />
      ))}
      {connect && <ConnectView hit={connect} s={s} />}
      {marquee && <div className="marquee" style={px(marquee, s)} />}
      {draft && <DraftView draft={draft} s={s} />}
    </div>
  )
}
