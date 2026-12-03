import type { Rect } from '../model/types'
import { SLIDE_H, SLIDE_W } from '../model/types'

/**
 * スナップの計算。
 * x軸とy軸は同じ処理なので、矩形を「主軸」と「交差軸」の区間に置き換えて1本のコードで扱う。
 */

type Axis = 'x' | 'y'

/** axis='x' なら x=pos の縦線（交差軸 from〜to の範囲に引く） */
interface LineGuide {
  kind: 'line'
  axis: Axis
  pos: number
  from: number
  to: number
}

/** axis='x' なら x=from〜to の横向きの間隔表示（交差軸 at の位置） */
interface GapGuide {
  kind: 'gap'
  axis: Axis
  from: number
  to: number
  at: number
}

export type Guide = LineGuide | GapGuide

interface Span {
  a: number // 主軸の開始
  s: number // 主軸の長さ
  b: number // 交差軸の開始
  t: number // 交差軸の長さ
}

const EPS = 0.5

/** スライドの主軸の長さと交差軸の長さ */
const frameOf = (axis: Axis) => (axis === 'x' ? { size: SLIDE_W, cross: SLIDE_H } : { size: SLIDE_H, cross: SLIDE_W })

/** しきい値以内でいちばん近いずれ。同じ近さなら先に見つけたもの */
const closest = (offsets: number[], th: number): number | null => {
  let best: number | null = null
  for (const off of offsets) if (Math.abs(off) <= th && (best === null || Math.abs(off) < Math.abs(best))) best = off
  return best
}

const toSpan = (r: Rect, axis: Axis): Span =>
  axis === 'x' ? { a: r.x, s: r.w, b: r.y, t: r.h } : { a: r.y, s: r.h, b: r.x, t: r.w }

const end = (p: Span) => p.a + p.s
const mid = (p: Span) => p.a + p.s / 2
const points = (p: Span) => [p.a, mid(p), end(p)]
const crossOverlap = (p: Span, q: Span) => p.b < q.b + q.t && p.b + p.t > q.b

/** 主軸方向で、m の手前と奥にあるいちばん近いオブジェクト */
const neighbors = (m: Span, row: Span[], tol: number) => {
  let L: Span | undefined
  let R: Span | undefined
  for (const o of row) {
    if (end(o) <= m.a + tol && mid(o) < mid(m) && (!L || end(o) > end(L))) L = o
    if (o.a >= end(m) - tol && mid(o) > mid(m) && (!R || o.a < R.a)) R = o
  }
  return { L, R }
}

/** 既存のオブジェクト同士の間隔（隣り合う組だけ） */
const pairGaps = (row: Span[]) => {
  const sorted = [...row].sort((p, q) => p.a - q.a)
  const gaps: { p: Span; q: Span; size: number }[] = []
  for (const p of sorted) {
    const q = sorted.find((o) => o !== p && o.a >= end(p) && crossOverlap(o, p))
    if (q && q.a - end(p) > EPS) gaps.push({ p, q, size: q.a - end(p) })
  }
  return gaps
}

const bestOffset = (m: Span, others: Span[], axis: Axis, th: number): number | null => {
  const { size } = frameOf(axis)
  // 端・中央
  const targets = [0, size / 2, size, ...others.flatMap(points)]
  const offsets = targets.flatMap((t) => points(m).map((p) => t - p))

  // 等間隔
  const row = others.filter((o) => crossOverlap(o, m))
  const { L, R } = neighbors(m, row, th)
  if (L && R) {
    const free = R.a - end(L) - m.s
    if (free >= 0) offsets.push(end(L) + free / 2 - m.a)
  }
  for (const g of pairGaps(row)) {
    if (L) offsets.push(end(L) + g.size - m.a)
    if (R) offsets.push(R.a - g.size - m.s - m.a)
  }
  return closest(offsets, th)
}

const gapBetween = (p: Span, q: Span, axis: Axis): GapGuide => ({
  kind: 'gap',
  axis,
  from: end(p),
  to: q.a,
  at: (Math.max(p.b, q.b) + Math.min(p.b + p.t, q.b + q.t)) / 2,
})

/** 確定した位置で、実際に揃っている線と間隔を拾う */
const guidesAt = (m: Span, others: Span[], axis: Axis, withGaps: boolean): Guide[] => {
  const frame = frameOf(axis)
  const lines = new Map<number, LineGuide>()
  const addLine = (pos: number, from: number, to: number) => {
    const key = Math.round(pos * 2) / 2
    const cur = lines.get(key)
    if (cur) {
      cur.from = Math.min(cur.from, from)
      cur.to = Math.max(cur.to, to)
    } else lines.set(key, { kind: 'line', axis, pos, from, to })
  }
  for (const t of [0, frame.size / 2, frame.size]) {
    if (points(m).some((p) => Math.abs(p - t) < EPS)) addLine(t, 0, frame.cross)
  }
  for (const o of others) {
    for (const t of points(o)) {
      if (points(m).some((p) => Math.abs(p - t) < EPS)) {
        addLine(t, Math.min(m.b, o.b), Math.max(m.b + m.t, o.b + o.t))
      }
    }
  }
  const guides: Guide[] = [...lines.values()]
  if (!withGaps) return guides

  const row = others.filter((o) => crossOverlap(o, m))
  const { L, R } = neighbors(m, row, EPS)
  const gl = L ? m.a - end(L) : NaN
  const gr = R ? R.a - end(m) : NaN
  if (L && R && Math.abs(gl - gr) < EPS && gl > EPS) {
    guides.push(gapBetween(L, m, axis), gapBetween(m, R, axis))
  } else {
    for (const g of pairGaps(row)) {
      if (L && gl > EPS && Math.abs(gl - g.size) < EPS) {
        guides.push(gapBetween(L, m, axis), gapBetween(g.p, g.q, axis))
        break
      }
      if (R && gr > EPS && Math.abs(gr - g.size) < EPS) {
        guides.push(gapBetween(m, R, axis), gapBetween(g.p, g.q, axis))
        break
      }
    }
  }
  return guides
}

export const snapMove = (moving: Rect, others: Rect[], threshold: number) => {
  const ox = others.map((o) => toSpan(o, 'x'))
  const oy = others.map((o) => toSpan(o, 'y'))
  const dx = bestOffset(toSpan(moving, 'x'), ox, 'x', threshold) ?? 0
  const dy = bestOffset(toSpan(moving, 'y'), oy, 'y', threshold) ?? 0
  const final = { ...moving, x: moving.x + dx, y: moving.y + dy }
  const guides = [
    ...guidesAt(toSpan(final, 'x'), ox, 'x', true),
    ...guidesAt(toSpan(final, 'y'), oy, 'y', true),
  ]
  return { dx, dy, guides }
}

export interface Edges {
  left?: boolean
  right?: boolean
  top?: boolean
  bottom?: boolean
}

/** リサイズ中は、動かしている辺だけを吸い付ける */
export const snapResize = (rect: Rect, edges: Edges, others: Rect[], threshold: number) => {
  const snapValue = (v: number, targets: number[]) => v + (closest(targets.map((t) => t - v), threshold) ?? 0)
  const tx = [0, SLIDE_W / 2, SLIDE_W, ...others.flatMap((o) => [o.x, o.x + o.w / 2, o.x + o.w])]
  const ty = [0, SLIDE_H / 2, SLIDE_H, ...others.flatMap((o) => [o.y, o.y + o.h / 2, o.y + o.h])]
  let { x, y, w, h } = rect
  if (edges.left) {
    const nx = snapValue(x, tx)
    w += x - nx
    x = nx
  }
  if (edges.right) w = snapValue(x + w, tx) - x
  if (edges.top) {
    const ny = snapValue(y, ty)
    h += y - ny
    y = ny
  }
  if (edges.bottom) h = snapValue(y + h, ty) - y
  const final = { x, y, w, h }
  const moved = [
    ...(edges.left ? [{ axis: 'x', v: x }] : []),
    ...(edges.right ? [{ axis: 'x', v: x + w }] : []),
    ...(edges.top ? [{ axis: 'y', v: y }] : []),
    ...(edges.bottom ? [{ axis: 'y', v: y + h }] : []),
  ]
  const guides = [
    ...guidesAt(toSpan(final, 'x'), others.map((o) => toSpan(o, 'x')), 'x', false),
    ...guidesAt(toSpan(final, 'y'), others.map((o) => toSpan(o, 'y')), 'y', false),
  ].filter((g) => g.kind === 'line' && moved.some((m) => m.axis === g.axis && Math.abs(m.v - g.pos) < EPS))
  return { rect: final, guides }
}

/** 1点（線の端など）を、ほかのオブジェクトやスライドの端・中央に吸い付ける */
export const snapPoint = (p: { x: number; y: number }, others: Rect[], threshold: number) => {
  const { rect, guides } = snapResize({ x: p.x, y: p.y, w: 0, h: 0 }, { right: true, bottom: true }, others, threshold)
  return { x: rect.x + rect.w, y: rect.y + rect.h, guides }
}
