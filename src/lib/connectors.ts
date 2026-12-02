import { isDraft, original, type Draft } from 'immer'
import type { Anchor, KsbDocument, LineBind, LineObject, Rect, SlideObject } from '../model/types'
import { lineBox, lineEnds } from '../model/types'

/**
 * 線の端を図形につなぐ処理。
 * つながった端の座標は文書を変えるたびに計算し直し、線の外接矩形として保存する。
 * こうしておくと、選択・スナップ・書き出しなどは普通の線と同じに扱える。
 */

export type Point = { x: number; y: number }
export type Side = Exclude<Anchor, 'auto'>

export const SIDES: Side[] = ['n', 'e', 's', 'w']

export const canBind = (o: SlideObject) => o.type !== 'line'

const center = (r: Rect): Point => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 })

export const anchorPoint = (r: Rect, side: Side): Point => {
  switch (side) {
    case 'n': return { x: r.x + r.w / 2, y: r.y }
    case 's': return { x: r.x + r.w / 2, y: r.y + r.h }
    case 'w': return { x: r.x, y: r.y + r.h / 2 }
    case 'e': return { x: r.x + r.w, y: r.y + r.h / 2 }
  }
}

/** 相手の点に向いている辺を選ぶ（縦横比を考えて、どちらの方向にはみ出しているかで決める） */
export const facingSide = (r: Rect, toward: Point): Side => {
  const c = center(r)
  const dx = (toward.x - c.x) / Math.max(1, r.w)
  const dy = (toward.y - c.y) / Math.max(1, r.h)
  if (Math.abs(dx) >= Math.abs(dy)) return dx >= 0 ? 'e' : 'w'
  return dy >= 0 ? 's' : 'n'
}

export const bindPoint = (r: Rect, anchor: Anchor, toward: Point): Point =>
  anchorPoint(r, anchor === 'auto' ? facingSide(r, toward) : anchor)

const round = (p: Point): Point => ({ x: Math.round(p.x), y: Math.round(p.y) })

/** つながりを反映した、線の始点と終点 */
export const resolveEnds = (line: LineObject, find: (id: string) => Rect | undefined) => {
  const raw = lineEnds(line)
  const a = line.startBind && find(line.startBind.id)
  const b = line.endBind && find(line.endBind.id)
  // 自動の端は「もう一方の端」を目印にする。もう一方も自動なら相手の中心
  const refOf = (bind: LineBind | undefined, r: Rect | undefined, free: Point): Point =>
    bind && r ? (bind.anchor === 'auto' ? center(r) : anchorPoint(r, bind.anchor)) : free
  const refA = refOf(line.startBind, a, { x: raw.x1, y: raw.y1 })
  const refB = refOf(line.endBind, b, { x: raw.x2, y: raw.y2 })
  const p1 = a ? bindPoint(a, line.startBind!.anchor, refB) : { x: raw.x1, y: raw.y1 }
  const p2 = b ? bindPoint(b, line.endBind!.anchor, refA) : { x: raw.x2, y: raw.y2 }
  return { p1: round(p1), p2: round(p2), a, b }
}

const sameRect = (r: Rect, q: Rect) => r.x === q.x && r.y === q.y && r.w === q.w && r.h === q.h

/**
 * 文書の変更のあとに呼ぶ。base は変更前の文書。
 * - 線そのものを動かした（端の位置が変わり、相手は動いていない）なら、その端のつながりを外す
 * - 相手が消えていたら、つながりを外す
 * - つながっている端を相手の位置に合わせる
 *
 * dragged はドラッグ中に、それまでのフレームで動いたオブジェクト。線と図形を一緒にドラッグすると、
 * あるフレームでは図形が動かない（同じ位置に留まる・開始位置を通る）ことがあるが、
 * それを「線だけ動かした」と取り違えないようにする。
 */
export const syncConnectors = (d: Draft<KsbDocument>, base: KsbDocument, dragged?: ReadonlySet<string>) => {
  for (const slide of d.slides) {
    const lines = slide.objects.filter(
      (o): o is Draft<LineObject> => o.type === 'line' && !!(o.startBind || o.endBind),
    )
    if (!lines.length) continue
    const byId = new Map<string, Rect>(slide.objects.map((o) => [o.id, o]))
    const baseSlide = base.slides.find((s) => s.id === slide.id)
    const baseById = new Map<string, SlideObject>(baseSlide?.objects.map((o) => [o.id, o]) ?? [])

    for (const line of lines) {
      const before = baseById.get(line.id)
      const now = lineEnds(line)
      const prev = before?.type === 'line' ? lineEnds(before) : null
      const ends = [
        { key: 'startBind', moved: prev && (prev.x1 !== now.x1 || prev.y1 !== now.y1) },
        { key: 'endBind', moved: prev && (prev.x2 !== now.x2 || prev.y2 !== now.y2) },
      ] as const
      for (const { key, moved } of ends) {
        const bind = line[key]
        if (!bind) continue
        const target = byId.get(bind.id)
        const targetBefore = baseById.get(bind.id)
        // 触っていないつながりは draft（元の値の代理）なので、元の値と比べる
        const freshlySet = before?.type === 'line' && before[key] !== (isDraft(bind) ? original(bind) : bind)
        const targetStill = target && targetBefore && sameRect(target, targetBefore) && !dragged?.has(bind.id)
        if (!target || (moved && !freshlySet && targetStill)) delete line[key]
      }
      if (!line.startBind && !line.endBind) continue
      const { p1, p2 } = resolveEnds(line, (id) => byId.get(id))
      Object.assign(line, lineBox(p1, p2))
    }
  }
}

export interface BindHit {
  id: string
  anchor: Anchor
  point: Point
  rect: Rect
}

/**
 * 点の下にある、つなげられるオブジェクトを探す（上に重なっているものを優先）。
 * 辺の中点の近くなら、その辺に固定。それ以外は向きに合わせて自動。
 */
export const findBind = (
  p: Point,
  objects: SlideObject[],
  exclude: Set<string>,
  toward: Point,
  scale: number,
): BindHit | null => {
  const margin = 10 / scale
  const snap = 16 / scale
  const inside = (o: SlideObject) =>
    canBind(o) && !exclude.has(o.id) &&
    p.x >= o.x - margin && p.x <= o.x + o.w + margin && p.y >= o.y - margin && p.y <= o.y + o.h + margin
  for (let i = objects.length - 1; i >= 0; i--) {
    let o = objects[i]
    if (!inside(o)) continue
    // グループ（カードなど）の中の文字に当たったときは、いちばん大きい部品（土台の図形）につなぐ
    if (o.groupId) {
      const gid = o.groupId
      o = objects.filter((x) => x.groupId === gid && inside(x)).reduce((a, b) => (b.w * b.h > a.w * a.h ? b : a))
    }
    let best: Side | null = null
    let bestD = snap
    for (const side of SIDES) {
      const a = anchorPoint(o, side)
      const dist = Math.hypot(a.x - p.x, a.y - p.y)
      if (dist <= bestD) {
        best = side
        bestD = dist
      }
    }
    const anchor: Anchor = best ?? 'auto'
    return { id: o.id, anchor, point: round(bindPoint(o, anchor, toward)), rect: { x: o.x, y: o.y, w: o.w, h: o.h } }
  }
  return null
}
