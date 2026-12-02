// The property: an attached line end stays true to its shape.
//   1. Every attached end sits on a side midpoint (whole pixels) of an object on the same slide
//      that can take attachments (anything but a line); a fixed anchor sits on its own side.
//   2. An attachment comes loose only when its target is deleted, the user drags that end
//      elsewhere, or the user moves the line while its target stays where it was.
// Each run builds a slide of shapes and replays a random sequence of real store actions.
// Pointer gestures (move, resize, endpoint drag, drawing a line) are mirrored from
// src/components/Stage.tsx, frame by frame, through the same liveTx / snap / findBind calls.
import fc from 'fast-check'
import { beginTx, currentSlide, endTx, liveTx, loadDocument, patchSilently, redo, undo, useEditor } from '../../../../src/store/store.ts'
import * as A from '../../../../src/store/actions.ts'
import { createLine, createShape, createText, emptyDocument } from '../../../../src/model/factory.ts'
import { SLIDE_H, SLIDE_W, isAutoHeight, lineBox, lineEnds } from '../../../../src/model/types.ts'
import { boundsOf } from '../../../../src/lib/geometry.ts'
import { snapMove, snapPoint, snapResize } from '../../../../src/lib/snap.ts'
import { bindPoint, findBind } from '../../../../src/lib/connectors.ts'

const get = useEditor.getState
const SNAP_PX = 6 // Stage.tsx
const frame = { w: SLIDE_W, h: SLIDE_H }

// ── mirrors of Stage.tsx ──

/** Stage.tsx snapAngle */
const snapAngle = (o, p) => {
  const step = Math.PI / 4
  const a = Math.round(Math.atan2(p.y - o.y, p.x - o.x) / step) * step
  const len = Math.hypot(p.x - o.x, p.y - o.y)
  return { x: Math.round(o.x + Math.cos(a) * len), y: Math.round(o.y + Math.sin(a) * len) }
}

/** Stage.tsx snapEnd */
const snapEnd = (from, p, keys, others, scale) => {
  if (from && keys.shift) return snapAngle(from, p)
  if (keys.meta) return { x: Math.round(p.x), y: Math.round(p.y) }
  const r = snapPoint(p, others, frame, SNAP_PX / scale)
  return { x: Math.round(r.x), y: Math.round(r.y) }
}

/** Stage.tsx placeEnd */
const placeEnd = (from, raw, keys, exclude, scale) => {
  const objs = currentSlide().objects
  const hit = keys.meta ? null : findBind(raw, objs, exclude, from, scale)
  if (hit) return { point: hit.point, hit }
  const p = snapEnd(from, raw, keys, objs.filter((o) => !exclude.has(o.id)), scale)
  return { point: { x: p.x, y: p.y }, hit: null }
}

/** Stage.tsx startMove: offsets are whole pixels from the pointer, then snapping may add a fraction */
const moveGesture = ({ frames, keys, scale }) => {
  const sel = new Set(get().selection)
  const objs = currentSlide().objects
  const moving = objs.filter((o) => sel.has(o.id))
  if (!moving.length) return
  const start = new Map(moving.map((o) => [o.id, { x: o.x, y: o.y }]))
  const box0 = boundsOf(moving)
  const others = objs.filter((o) => !sel.has(o.id))
  beginTx()
  for (const f of frames) {
    let { dx, dy } = f
    const lockX = keys.shift && Math.abs(dy) > Math.abs(dx)
    const lockY = keys.shift && !lockX
    if (lockX) dx = 0
    if (lockY) dy = 0
    if (!keys.meta) {
      const r = snapMove({ ...box0, x: box0.x + dx, y: box0.y + dy }, others, frame, SNAP_PX / scale)
      if (!lockX) dx += r.dx
      if (!lockY) dy += r.dy
    }
    liveTx((d) => {
      const s = d.slides.find((x) => x.id === get().slideId)
      for (const o of s.objects) {
        const st = start.get(o.id)
        if (st) {
          o.x = st.x + dx
          o.y = st.y + dy
        }
      }
    })
    checkPlacement('during a move')
  }
  endTx()
}

/** Stage.tsx startResize (single non-line selection) */
const resizeGesture = ({ handle, frames, keys, scale }) => {
  const id = get().selection[0]
  const obj = currentSlide().objects.find((o) => o.id === id)
  if (!obj || obj.type === 'line' || get().selection.length !== 1) return
  const r0 = { x: obj.x, y: obj.y, w: obj.w, h: obj.h }
  const others = currentSlide().objects.filter((o) => o.id !== id)
  const edges = { left: handle.includes('w'), right: handle.includes('e'), top: handle.startsWith('n'), bottom: handle.startsWith('s') }
  const corner = handle.length === 2
  beginTx()
  for (const { dx, dy } of frames) {
    let r = { ...r0 }
    if (edges.left) { r.x = r0.x + dx; r.w = r0.w - dx }
    if (edges.right) r.w = r0.w + dx
    if (edges.top) { r.y = r0.y + dy; r.h = r0.h - dy }
    if (edges.bottom) r.h = r0.h + dy
    const keepRatio = corner && (keys.shift || obj.type === 'image')
    if (keepRatio) {
      const ratio = r0.w / r0.h
      if (Math.abs(r.w - r0.w) / r0.w > Math.abs(r.h - r0.h) / r0.h) r.h = r.w / ratio
      else r.w = r.h * ratio
      if (edges.left) r.x = r0.x + r0.w - r.w
      if (edges.top) r.y = r0.y + r0.h - r.h
    } else if (!keys.meta) {
      r = snapResize(r, edges, others, frame, SNAP_PX / scale).rect
    }
    const MIN = 8
    if (r.w < MIN) { if (edges.left) r.x -= MIN - r.w; r.w = MIN }
    if (r.h < MIN) { if (edges.top) r.y -= MIN - r.h; r.h = MIN }
    liveTx((d) => {
      const o = d.slides.find((x) => x.id === get().slideId).objects.find((x) => x.id === id)
      o.x = Math.round(r.x)
      o.w = Math.round(r.w)
      if (!isAutoHeight(o)) {
        o.y = Math.round(r.y)
        o.h = Math.round(r.h)
      }
    })
    checkPlacement('during a resize')
  }
  endTx()
}

/** Stage.tsx startEndpoint */
const endpointGesture = ({ which, frames, keys, scale }, acted) => {
  const id = get().selection[0]
  if (currentSlide().objects.find((o) => o.id === id)?.type !== 'line') return
  const key = which === 'p1' ? 'startBind' : 'endBind'
  acted.endpoint = { lineId: id, key }
  beginTx()
  for (const ptr of frames) {
    const line = currentSlide().objects.find((o) => o.id === id)
    if (line?.type !== 'line') break
    const ends = lineEnds(line)
    const other = which === 'p1' ? { x: ends.x2, y: ends.y2 } : { x: ends.x1, y: ends.y1 }
    const otherBind = which === 'p1' ? line.endBind : line.startBind
    const exclude = new Set([id, ...(otherBind ? [otherBind.id] : [])])
    const { point, hit } = placeEnd(other, pointAt(ptr), keys, exclude, scale)
    const box = which === 'p1' ? lineBox(point, other) : lineBox(other, point)
    liveTx((d) => {
      const o = d.slides.find((x) => x.id === get().slideId).objects.find((x) => x.id === id)
      if (o?.type !== 'line') return
      Object.assign(o, box)
      if (hit) o[key] = { id: hit.id, anchor: hit.anchor }
      else delete o[key]
    })
    checkPlacement('while dragging a line end')
  }
  endTx()
}

/** Stage.tsx startLine */
const drawGesture = ({ from, frames, keys, scale }) => {
  const raw0 = pointAt(from)
  const first = placeEnd(raw0, raw0, keys, new Set(), scale)
  const startHit = first.hit
  let start = first.point
  let end = null
  let endHit = null
  for (const ptr of frames) {
    const exclude = new Set(startHit ? [startHit.id] : [])
    const r = placeEnd(start, pointAt(ptr), keys, exclude, scale)
    end = r.point
    endHit = r.hit
    if (startHit) start = bindPoint(startHit.rect, startHit.anchor, end)
  }
  const small = !end || Math.hypot(end.x - start.x, end.y - start.y) * scale < 6
  const to = small ? { x: start.x + 400, y: start.y } : end
  const hitB = small ? null : endHit
  A.addObjects([
    createLine(start.x, start.y, to.x, to.y, {
      ...(startHit && { startBind: { id: startHit.id, anchor: startHit.anchor } }),
      ...(hitB && { endBind: { id: hitB.id, anchor: hitB.anchor } }),
    }),
  ])
  A.setTool('select')
}

/** A pointer position: a spot inside the n-th object (fractions of its box), or a free point. */
const pointAt = (ptr) => {
  const objs = currentSlide().objects
  if (ptr.free || !objs.length) return ptr.free ?? { x: 100, y: 100 }
  const o = objs[ptr.obj % objs.length]
  return { x: o.x + o.w * ptr.fx, y: o.y + o.h * ptr.fy }
}

// ── the property ──

class Broken extends Error {}

const midpoint = (r, side) =>
  side === 'n' ? { x: r.x + r.w / 2, y: r.y }
  : side === 's' ? { x: r.x + r.w / 2, y: r.y + r.h }
  : side === 'w' ? { x: r.x, y: r.y + r.h / 2 }
  : { x: r.x + r.w, y: r.y + r.h / 2 }

/** Part 1, checked after every frame and every action */
function checkPlacement(when) {
  for (const slide of get().doc.slides) {
    const byId = new Map(slide.objects.map((o) => [o.id, o]))
    for (const line of slide.objects) {
      if (line.type !== 'line') continue
      const e = lineEnds(line)
      for (const [key, x, y] of [['startBind', e.x1, e.y1], ['endBind', e.x2, e.y2]]) {
        const bind = line[key]
        if (!bind) continue
        const t = byId.get(bind.id)
        const name = `line ${line.id} ${key === 'startBind' ? 'start' : 'end'}`
        if (!t) throw new Broken(`${when}: ${name} is attached to ${bind.id}, which is not on this slide`)
        if (t.type === 'line') throw new Broken(`${when}: ${name} is attached to another line`)
        const sides = bind.anchor === 'auto' ? ['n', 'e', 's', 'w'] : [bind.anchor]
        const side = sides.find((s) => {
          const m = midpoint(t, s)
          return Math.round(m.x) === x && Math.round(m.y) === y
        })
        const box = JSON.stringify({ x: t.x, y: t.y, w: t.w, h: t.h })
        if (!side) throw new Broken(`${when}: ${name} is at (${x}, ${y}) but its target ${t.type} ${t.id} is at ${box} (anchor ${bind.anchor})`)
        if (bind.anchor !== 'auto') continue
        // An automatic end faces what the line points at: the other end's shape (its centre, or its
        // fixed side) or the free other end. Facing means no farther from it than the opposite side.
        const otherKey = key === 'startBind' ? 'endBind' : 'startBind'
        const otherBind = line[otherKey]
        const otherT = otherBind && byId.get(otherBind.id)
        const q = otherT
          ? otherBind.anchor === 'auto' ? { x: otherT.x + otherT.w / 2, y: otherT.y + otherT.h / 2 } : midpoint(otherT, otherBind.anchor)
          : key === 'startBind' ? { x: e.x2, y: e.y2 } : { x: e.x1, y: e.y1 }
        const opposite = { n: 's', s: 'n', e: 'w', w: 'e' }[side]
        const dist = (s) => {
          const m = midpoint(t, s)
          return Math.hypot(m.x - q.x, m.y - q.y)
        }
        const facing = (s) => (s === 'n' || s === 's' ? Math.abs(q.y - (t.y + t.h / 2)) / Math.max(1, t.h) : Math.abs(q.x - (t.x + t.w / 2)) / Math.max(1, t.w))
        // A free other end is stored rounded to whole pixels, after this end was placed: allow half a pixel.
        const slack = 0.5 / Math.max(1, Math.min(t.w, t.h))
        if (dist(side) > dist(opposite) + 1) throw new Broken(`${when}: ${name} sits on the ${side} side of ${t.type} ${t.id} ${box}, facing away from (${q.x}, ${q.y})`)
        if (facing(side) + slack < Math.max(...['n', 'e'].map(facing))) throw new Broken(`${when}: ${name} sits on the ${side} side of ${t.type} ${t.id} ${box}, though (${q.x}, ${q.y}) lies more toward another side`)
      }
    }
  }
}

const bindsOf = (doc) =>
  doc.slides.flatMap((s) =>
    s.objects.flatMap((l) =>
      l.type !== 'line' ? [] : ['startBind', 'endBind'].flatMap((key) => (l[key] ? [{ slide: s.id, line: l.id, key, target: l[key].id }] : [])),
    ),
  )

const find = (doc, slideId, id) => doc.slides.find((s) => s.id === slideId)?.objects.find((o) => o.id === id)
const sameRect = (a, b) => a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h
const MOVES_SELECTION = new Set(['move', 'nudge', 'align', 'distribute', 'setX', 'setW'])

/** Part 2, checked across each action */
function checkKept(cmd, before, after, acted) {
  if (cmd.t === 'undo' || cmd.t === 'redo') return // history restores earlier, already-checked documents
  for (const b of bindsOf(before)) {
    const line = find(after, b.slide, b.line)
    const target = find(after, b.slide, b.target)
    if (!line || !target) continue
    if (line[b.key]?.id === b.target) continue
    if (acted.endpoint?.lineId === b.line && acted.endpoint.key === b.key) continue
    const targetBefore = find(before, b.slide, b.target)
    if (MOVES_SELECTION.has(cmd.t) && acted.selection.includes(b.line) && sameRect(target, targetBefore)) continue
    const why = acted.selection.includes(b.target) && acted.selection.includes(b.line) ? ' though the line and its target were moved together' : ''
    throw new Broken(`${describe(cmd)}: line ${b.line} ${b.key === 'startBind' ? 'start' : 'end'} came loose from ${target.type} ${b.target}${why}`)
  }
}

// ── actions ──

const run = (cmd) => {
  const acted = { selection: [...get().selection], endpoint: null }
  switch (cmd.t) {
    case 'select': {
      const objs = currentSlide().objects
      const ids = [...new Set(cmd.picks.map((i) => objs[i % Math.max(1, objs.length)]?.id).filter(Boolean))]
      // a click selects the whole group (Stage.tsx → expandGroup)
      A.select([...new Set(ids.flatMap((id) => A.expandGroup(id)))])
      break
    }
    case 'move': moveGesture(cmd); break
    case 'resize': resizeGesture(cmd); break
    case 'endpoint': endpointGesture(cmd, acted); break
    case 'draw': drawGesture(cmd); break
    case 'addShape': A.addObjects([createShape(cmd.kind, cmd.x, cmd.y, cmd.w, cmd.h)]); break
    case 'nudge': A.nudge(cmd.dx, cmd.dy); break
    case 'align': A.align(cmd.kind); break
    case 'distribute': A.distribute(cmd.axis); break
    case 'delete': A.deleteSelection(); break
    case 'duplicate': A.duplicateSelection(); break
    case 'copy': A.copySelection(); break
    case 'cut': A.cutSelection(); break
    case 'paste': A.pasteClipboard(); break
    case 'group': A.groupSelection(); break
    case 'ungroup': A.ungroupSelection(); break
    case 'layer': A.moveLayer(cmd.kind); break
    case 'fill': A.updateSelected((o) => { if ('fill' in o) o.fill = '#6E56CF' }); break
    // ContextPanel.tsx: X field moves the selection's box; W field sets the width of one object
    case 'setX': {
      const objs = currentSlide().objects.filter((o) => get().selection.includes(o.id))
      if (!objs.length) break
      const box = boundsOf(objs)
      A.updateSelected((o) => { o.x += cmd.v - box.x })
      break
    }
    case 'setW': if (get().selection.length === 1) A.updateSelected((o) => { o.w = Math.max(8, cmd.v) }); break
    // SlideView.tsx setHeight: auto-height objects report their measured height
    case 'measure': {
      const objs = currentSlide().objects.filter(isAutoHeight)
      const o = objs[cmd.pick % Math.max(1, objs.length)]
      if (o) patchSilently((d) => { for (const s of d.slides) { const x = s.objects.find((y) => y.id === o.id); if (x) x.h = Math.round(cmd.h) } })
      break
    }
    case 'undo': undo(); break
    case 'redo': redo(); break
  }
  return acted
}

function describe(cmd) {
  switch (cmd.t) {
    case 'select': return `select objects #${cmd.picks.join(', #')}`
    case 'move': return `drag the selection${cmd.keys.meta ? ' with ⌘' : ''}${cmd.keys.shift ? ' with Shift' : ''} through ${cmd.frames.map((f) => `(${f.dx},${f.dy})`).join(' → ')} at zoom ${cmd.scale}`
    case 'resize': return `resize by the ${cmd.handle} handle through ${cmd.frames.map((f) => `(${f.dx},${f.dy})`).join(' → ')}`
    case 'endpoint': return `drag the line's ${cmd.which === 'p1' ? 'start' : 'end'} through ${cmd.frames.map(ptrText).join(' → ')}`
    case 'draw': return `draw a line from ${ptrText(cmd.from)} through ${cmd.frames.map(ptrText).join(' → ')}${cmd.keys.meta ? ' with ⌘' : ''}`
    case 'addShape': return `add a ${cmd.kind} at ${cmd.x},${cmd.y} size ${cmd.w}×${cmd.h}`
    case 'nudge': return `arrow-key nudge (${cmd.dx},${cmd.dy})`
    case 'align': return `align ${cmd.kind}`
    case 'distribute': return `distribute along ${cmd.axis}`
    case 'layer': return `move layer ${cmd.kind}`
    case 'setX': return `type X = ${cmd.v} in the panel`
    case 'setW': return `type W = ${cmd.v} in the panel`
    case 'measure': return `auto-height object #${cmd.pick} measures ${cmd.h}px`
    default: return cmd.t
  }
}
const ptrText = (p) => (p.free ? `(${p.free.x},${p.free.y})` : `object #${p.obj} at ${p.fx},${p.fy}`)

// ── generators ──

const keys = fc.record({ meta: fc.oneof({ weight: 4, arbitrary: fc.constant(false) }, { weight: 1, arbitrary: fc.constant(true) }), shift: fc.oneof({ weight: 4, arbitrary: fc.constant(false) }, { weight: 1, arbitrary: fc.constant(true) }) })
const scale = fc.constantFrom(0.5, 0.75, 1)
const offset = fc.oneof(fc.integer({ min: -12, max: 12 }), fc.integer({ min: -400, max: 400 }))
const frames = fc
  .array(fc.oneof({ weight: 3, arbitrary: fc.record({ dx: offset, dy: offset }) }, { weight: 1, arbitrary: fc.constant('same') }), { minLength: 1, maxLength: 5 })
  .map((fs) => fs.reduce((out, f) => [...out, f === 'same' ? (out.at(-1) ?? { dx: 0, dy: 0 }) : f], []))
const frac = fc.constantFrom(0, 0.5, 1, 0.3, 0.7, 0.5)
const ptr = fc.oneof(
  { weight: 4, arbitrary: fc.record({ obj: fc.nat(8), fx: frac, fy: frac }) },
  { weight: 1, arbitrary: fc.record({ free: fc.record({ x: fc.integer({ min: 0, max: 1920 }), y: fc.integer({ min: 0, max: 1080 }) }) }) },
)
const size = fc.integer({ min: 41, max: 521 })

const command = fc.oneof(
  { weight: 6, arbitrary: fc.record({ t: fc.constant('select'), picks: fc.array(fc.nat(8), { minLength: 1, maxLength: 3 }) }) },
  { weight: 5, arbitrary: fc.record({ t: fc.constant('move'), frames, keys, scale }) },
  { weight: 2, arbitrary: fc.record({ t: fc.constant('resize'), handle: fc.constantFrom('nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'), frames, keys, scale }) },
  { weight: 3, arbitrary: fc.record({ t: fc.constant('endpoint'), which: fc.constantFrom('p1', 'p2'), frames: fc.array(ptr, { minLength: 1, maxLength: 3 }), keys, scale }) },
  { weight: 5, arbitrary: fc.record({ t: fc.constant('draw'), from: ptr, frames: fc.array(ptr, { minLength: 1, maxLength: 3 }), keys, scale }) },
  { weight: 1, arbitrary: fc.record({ t: fc.constant('addShape'), kind: fc.constantFrom('rect', 'ellipse'), x: fc.integer({ min: 0, max: 1600 }), y: fc.integer({ min: 0, max: 900 }), w: size, h: size }) },
  { weight: 2, arbitrary: fc.record({ t: fc.constant('nudge'), dx: fc.constantFrom(-10, -1, 0, 1, 10), dy: fc.constantFrom(-10, -1, 0, 1, 10) }) },
  { weight: 1, arbitrary: fc.record({ t: fc.constant('align'), kind: fc.constantFrom('left', 'hcenter', 'right', 'top', 'vcenter', 'bottom') }) },
  { weight: 1, arbitrary: fc.record({ t: fc.constant('distribute'), axis: fc.constantFrom('x', 'y') }) },
  { weight: 1, arbitrary: fc.constantFrom({ t: 'delete' }, { t: 'duplicate' }, { t: 'copy' }, { t: 'cut' }, { t: 'paste' }, { t: 'group' }, { t: 'ungroup' }) },
  { weight: 1, arbitrary: fc.record({ t: fc.constant('layer'), kind: fc.constantFrom('front', 'forward', 'backward', 'back') }) },
  { weight: 1, arbitrary: fc.constant({ t: 'fill' }) },
  { weight: 1, arbitrary: fc.record({ t: fc.constant('setX'), v: fc.integer({ min: -100, max: 1900 }) }) },
  { weight: 1, arbitrary: fc.record({ t: fc.constant('setW'), v: fc.integer({ min: 0, max: 900 }) }) },
  { weight: 1, arbitrary: fc.record({ t: fc.constant('measure'), pick: fc.nat(4), h: fc.integer({ min: 20, max: 400 }) }) },
  { weight: 2, arbitrary: fc.constantFrom({ t: 'undo' }, { t: 'redo' }) },
)

const shape = fc.record({
  kind: fc.constantFrom('rect', 'rect', 'ellipse', 'text'),
  x: fc.integer({ min: 0, max: 80 }).map((n) => n * 20),
  y: fc.integer({ min: 0, max: 45 }).map((n) => n * 20),
  w: size,
  h: size,
})

const scenario = fc.record({ shapes: fc.array(shape, { minLength: 2, maxLength: 5 }), steps: fc.array(command, { minLength: 1, maxLength: 40, size: 'max' }) })

function reset(shapes) {
  const doc = emptyDocument()
  for (const s of shapes) {
    doc.slides[0].objects.push(s.kind === 'text' ? createText(s.x, s.y, { w: s.w, h: s.h }) : createShape(s.kind, s.x, s.y, s.w, s.h))
  }
  loadDocument(doc, {}, { handle: null, name: null, savedDoc: doc })
  useEditor.setState({ past: [], future: [], slideId: doc.slides[0].id, tool: 'select' })
  A.select([])
  A.copySelection() // empties the module-level clipboard left by an earlier run
}

export const stats = { steps: 0, binds: 0, lines: 0 }
const property = fc.property(scenario, ({ shapes, steps }) => {
  reset(shapes)
  checkPlacement('at the start')
  for (const cmd of steps) {
    const before = get().doc
    const acted = run(cmd)
    checkPlacement(`after "${describe(cmd)}"`)
    checkKept(cmd, before, get().doc, acted)
    stats.steps++
    stats.binds += bindsOf(get().doc).length
    stats.lines += currentSlide().objects.filter((o) => o.type === 'line').length
  }
})

export async function check({ runs, seed, path }) {
  const t0 = Date.now()
  const result = fc.check(property, { numRuns: runs, seed, path, endOnFailure: false })
  const secs = ((Date.now() - t0) / 1000).toFixed(1)
  if (!result.failed) {
    console.log(`PASS ${result.numRuns} random scenarios (seed ${result.seed}) in ${secs}s`)
    console.log(`  ${stats.steps} actions; on average ${(stats.lines / stats.steps).toFixed(1)} lines and ${(stats.binds / stats.steps).toFixed(1)} attached ends per state`)
    return true
  }
  const [{ shapes, steps }] = result.counterexample
  console.log(`FAIL after ${result.numRuns} scenarios (seed ${result.seed}, path ${result.counterexamplePath}) in ${secs}s`)
  console.log(`\n${result.errorInstance instanceof Broken ? 'Broken promise' : 'Crash'}: ${result.errorInstance?.message ?? result.error}\n`)
  console.log('Shortest sequence found:')
  console.log(`  start: ${shapes.map((s, i) => `#${i} ${s.kind} ${s.x},${s.y} ${s.w}×${s.h}`).join('; ')}`)
  steps.forEach((s, i) => console.log(`  ${i + 1}. ${describe(s)}`))
  console.log(`\nReplay: node .claude/skills/verify-connectors/check/run.mjs --seed=${result.seed} --path="${result.counterexamplePath}"`)
  return false
}
