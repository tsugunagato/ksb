import type { LineObject, Rect, SlideObject } from '../model/types'
import { SLIDE_H, SLIDE_W, lineBox, lineEnds } from '../model/types'
import { createLine } from '../model/factory'
import { snapMove, snapPoint, snapResize, type Edges, type Guide } from './snap'
import { bindPoint, findBind, type BindHit, type Point } from './connectors'

/**
 * ドラッグ1フレーム分の計算。ポインタの位置と修飾キーから、オブジェクトの行き先を決める。
 * イベントやストアには触らない（Stage がつなぐ）。
 */

export const SNAP_PX = 6
const frame = { w: SLIDE_W, h: SLIDE_H }

/** free: ⌘ / Ctrl を押している（吸い付けない） */
type Keys = { shift: boolean; free: boolean }
export const HANDLES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'] as const
export type ResizeHandle = (typeof HANDLES)[number]

/** 移動：Shift なら縦か横に固定、⌘ を押していなければほかのオブジェクトに吸い付ける */
export const moveFrame = (box0: Rect, others: Rect[], dx: number, dy: number, keys: Keys, scale: number) => {
  const lockX = keys.shift && Math.abs(dy) > Math.abs(dx)
  const lockY = keys.shift && !lockX
  if (lockX) dx = 0
  if (lockY) dy = 0
  let guides: Guide[] = []
  if (!keys.free) {
    const r = snapMove({ ...box0, x: box0.x + dx, y: box0.y + dy }, others, frame, SNAP_PX / scale)
    if (!lockX) dx += r.dx
    if (!lockY) dy += r.dy
    guides = r.guides.filter((g) => !(lockX && g.axis === 'x') && !(lockY && g.axis === 'y'))
  }
  return { dx, dy, guides }
}

/** リサイズ：角を Shift で（画像は常に）縦横比を保つ。そうでなければ吸い付ける。最小 8px、整数に丸める */
export const resizeFrame = (
  r0: Rect,
  handle: ResizeHandle,
  keepRatioAlways: boolean,
  others: Rect[],
  dx: number,
  dy: number,
  keys: Keys,
  scale: number,
) => {
  const edges: Edges = {
    left: handle.includes('w'),
    right: handle.includes('e'),
    top: handle.startsWith('n'),
    bottom: handle.startsWith('s'),
  }
  let r: Rect = { ...r0 }
  if (edges.left) { r.x = r0.x + dx; r.w = r0.w - dx }
  if (edges.right) r.w = r0.w + dx
  if (edges.top) { r.y = r0.y + dy; r.h = r0.h - dy }
  if (edges.bottom) r.h = r0.h + dy

  let guides: Guide[] = []
  if (handle.length === 2 && (keys.shift || keepRatioAlways)) {
    const ratio = r0.w / r0.h
    if (Math.abs(r.w - r0.w) / r0.w > Math.abs(r.h - r0.h) / r0.h) r.h = r.w / ratio
    else r.w = r.h * ratio
    if (edges.left) r.x = r0.x + r0.w - r.w
    if (edges.top) r.y = r0.y + r0.h - r.h
  } else if (!keys.free) {
    const s = snapResize(r, edges, others, frame, SNAP_PX / scale)
    r = s.rect
    guides = s.guides
  }
  const MIN = 8
  if (r.w < MIN) { if (edges.left) r.x -= MIN - r.w; r.w = MIN }
  if (r.h < MIN) { if (edges.top) r.y -= MIN - r.h; r.h = MIN }
  const rect = { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.w), h: Math.round(r.h) }
  return { rect, guides }
}

/** Shift を押しながら線を引くと、45°刻みにそろえる */
const snapAngle = (o: Point, p: Point): Point => {
  const step = Math.PI / 4
  const a = Math.round(Math.atan2(p.y - o.y, p.x - o.x) / step) * step
  const len = Math.hypot(p.x - o.x, p.y - o.y)
  return { x: Math.round(o.x + Math.cos(a) * len), y: Math.round(o.y + Math.sin(a) * len) }
}

/**
 * 線の端の行き先：⌘ を押していなくて図形の上ならつなぐ。
 * そうでなければ Shift で角度に、⌘ なしならほかのオブジェクトに吸い付ける。
 */
export const placeEnd = (from: Point, raw: Point, objects: SlideObject[], exclude: Set<string>, keys: Keys, scale: number) => {
  const hit = keys.free ? null : findBind(raw, objects, exclude, from, scale)
  if (hit) return { point: hit.point, hit, guides: [] as Guide[] }
  if (keys.shift) return { point: snapAngle(from, raw), hit: null, guides: [] as Guide[] }
  if (keys.free) return { point: { x: Math.round(raw.x), y: Math.round(raw.y) }, hit: null, guides: [] as Guide[] }
  const r = snapPoint(raw, objects.filter((o) => !exclude.has(o.id)), frame, SNAP_PX / scale)
  return { point: { x: Math.round(r.x), y: Math.round(r.y) }, hit: null, guides: r.guides }
}

/** 線の端をつかんで動かす。もう一方の端と、その端がつながっている図形にはつながない */
export const endpointFrame = (line: LineObject, which: 'p1' | 'p2', raw: Point, objects: SlideObject[], keys: Keys, scale: number) => {
  const ends = lineEnds(line)
  const other = which === 'p1' ? { x: ends.x2, y: ends.y2 } : { x: ends.x1, y: ends.y1 }
  const otherBind = which === 'p1' ? line.endBind : line.startBind
  const exclude = new Set([line.id, ...(otherBind ? [otherBind.id] : [])])
  const { point, hit, guides } = placeEnd(other, raw, objects, exclude, keys, scale)
  return { box: which === 'p1' ? lineBox(point, other) : lineBox(other, point), hit, guides }
}

/** 線を引いている途中の1フレーム。始点が「自動」なら、終点の向きに合わせて辺を選び直す */
export const drawFrame = (start: Point, startHit: BindHit | null, raw: Point, objects: SlideObject[], keys: Keys, scale: number) => {
  const r = placeEnd(start, raw, objects, new Set(startHit ? [startHit.id] : []), keys, scale)
  return { start: startHit ? bindPoint(startHit.rect, startHit.anchor, r.point) : start, end: r.point, hit: r.hit, guides: r.guides }
}

/** 線を引き終えたとき。ほとんど動かしていなければ、右へ 400px の線にする（終点はつながない） */
export const finishLine = (start: Point, end: Point | null, startHit: BindHit | null, endHit: BindHit | null, scale: number) => {
  const small = !end || Math.hypot(end.x - start.x, end.y - start.y) * scale < 6
  const to = small ? { x: start.x + 400, y: start.y } : end
  const hitB = small ? null : endHit
  return createLine(start.x, start.y, to.x, to.y, {
    ...(startHit && { startBind: { id: startHit.id, anchor: startHit.anchor } }),
    ...(hitB && { endBind: { id: hitB.id, anchor: hitB.anchor } }),
  })
}
