import type { Draft } from 'immer'
import type { KsbDocument, Rect, Slide, SlideObject } from '../model/types'
import { cloneObject, createChart, createCode, createImage, createSlide, createTable, uid } from '../model/factory'
import { boundsOf } from '../lib/geometry'
import { pickFiles } from '../lib/pickFiles'
import { addAsset, commit, currentSlide, showToast, useEditor, type Tool } from './store'

const get = useEditor.getState
const set = useEditor.setState

const draftSlide = (d: Draft<KsbDocument>, id = get().slideId) => d.slides.find((s) => s.id === id)!

const selectedObjects = (): SlideObject[] => {
  const sel = new Set(get().selection)
  return currentSlide().objects.filter((o) => sel.has(o.id))
}

// ── 選択 ──

/** グループに属していれば、グループ全体のIDを返す */
export const expandGroup = (id: string, slide: Slide = currentSlide()): string[] => {
  const o = slide.objects.find((x) => x.id === id)
  if (!o?.groupId) return [id]
  return slide.objects.filter((x) => x.groupId === o.groupId).map((x) => x.id)
}

export const select = (ids: string[]) => set({ selection: ids, editing: null })

export const toggleSelect = (id: string) => {
  const group = expandGroup(id)
  const sel = get().selection
  const on = group.every((g) => sel.includes(g))
  select(on ? sel.filter((s) => !group.includes(s)) : [...new Set([...sel, ...group])])
}

export const selectAll = () => select(currentSlide().objects.map((o) => o.id))
export const clearSelection = () => set({ selection: [], editing: null })
export const setTool = (tool: Tool) => set({ tool, editing: null })
export const startEditing = (id: string, cell: [number, number] | null = null) => {
  const obj = currentSlide().objects.find((o) => o.id === id)
  if (obj?.type === 'chart') return set({ dataEditorId: id, selection: [id] })
  set({ editing: { id, cell: obj?.type === 'table' ? (cell ?? [0, 0]) : null }, selection: [id] })
}

// ── オブジェクト ──

export const addObjects = (objs: SlideObject[]) => {
  commit((d) => {
    draftSlide(d).objects.push(...objs)
  })
  select(objs.map((o) => o.id))
}

export const updateObjects = (ids: string[], fn: (o: Draft<SlideObject>) => void) => {
  const targets = new Set(ids)
  commit((d) => {
    draftSlide(d).objects.forEach((o) => targets.has(o.id) && fn(o))
  })
}

/** 種類を確かめてから、1つのオブジェクトを書き換える */
export const updateOne = <K extends SlideObject['type']>(id: string, type: K, fn: (o: Draft<Extract<SlideObject, { type: K }>>) => void) =>
  updateObjects([id], (o) => {
    if (o.type === type) fn(o as Draft<Extract<SlideObject, { type: K }>>)
  })

export const updateSelected = (fn: (o: Draft<SlideObject>) => void) => updateObjects(get().selection, fn)

export const deleteSelection = () => {
  const sel = new Set(get().selection)
  if (!sel.size) return
  commit((d) => {
    const s = draftSlide(d)
    s.objects = s.objects.filter((o) => !sel.has(o.id))
  })
  clearSelection()
}

/**
 * 複製時に groupId を付け替えて、元のグループと混ざらないようにする。
 * 線のつながりは、相手も一緒に複製したときだけ複製先へ付け替える
 */
const cloneAll = (objs: SlideObject[], dx: number, dy: number) => {
  const groupMap = new Map<string, string>()
  const idMap = new Map<string, string>()
  const clones = objs.map((o) => {
    const c = cloneObject(o, dx, dy)
    idMap.set(o.id, c.id)
    if (o.groupId) {
      if (!groupMap.has(o.groupId)) groupMap.set(o.groupId, uid())
      c.groupId = groupMap.get(o.groupId)
    }
    return c
  })
  for (const c of clones) {
    if (c.type !== 'line') continue
    for (const key of ['startBind', 'endBind'] as const) {
      const bind = c[key]
      if (!bind) continue
      const to = idMap.get(bind.id)
      if (to) c[key] = { ...bind, id: to }
      else delete c[key]
    }
  }
  return clones
}

export const duplicateSelection = () => {
  const objs = selectedObjects()
  if (objs.length) addObjects(cloneAll(objs, 24, 24))
}

let clipboard: SlideObject[] = []
let pasteCount = 0

export const copySelection = () => {
  clipboard = structuredClone(selectedObjects())
  pasteCount = 0
}

export const cutSelection = () => {
  copySelection()
  deleteSelection()
}

export const pasteClipboard = () => {
  if (!clipboard.length) return false
  pasteCount++
  addObjects(cloneAll(clipboard, 24 * pasteCount, 24 * pasteCount))
  return true
}

export const nudge = (dx: number, dy: number) =>
  updateSelected((o) => {
    o.x += dx
    o.y += dy
  })

// ── 整列・配置 ──

export type AlignKind = 'left' | 'hcenter' | 'right' | 'top' | 'vcenter' | 'bottom'

export const align = (kind: AlignKind) => {
  const objs = selectedObjects()
  if (!objs.length) return
  const { doc } = get()
  // 1つ（または1グループ）ならスライドに、複数なら選択範囲に揃える
  const groups = new Set(objs.map((o) => o.groupId ?? o.id))
  const target: Rect = groups.size === 1 ? { x: 0, y: 0, w: doc.width, h: doc.height } : boundsOf(objs)
  const box = boundsOf(objs)
  const moveAsOne = groups.size === 1
  const shift = (r: Rect) => {
    switch (kind) {
      case 'left': return { dx: target.x - r.x, dy: 0 }
      case 'hcenter': return { dx: target.x + target.w / 2 - (r.x + r.w / 2), dy: 0 }
      case 'right': return { dx: target.x + target.w - (r.x + r.w), dy: 0 }
      case 'top': return { dx: 0, dy: target.y - r.y }
      case 'vcenter': return { dx: 0, dy: target.y + target.h / 2 - (r.y + r.h / 2) }
      case 'bottom': return { dx: 0, dy: target.y + target.h - (r.y + r.h) }
    }
  }
  updateSelected((o) => {
    const { dx, dy } = shift(moveAsOne ? box : o)
    o.x = Math.round(o.x + dx)
    o.y = Math.round(o.y + dy)
  })
}

export const distribute = (axis: 'x' | 'y') => {
  const objs = selectedObjects()
  if (objs.length < 3) {
    showToast('等間隔に並べるには、3つ以上選んでください')
    return
  }
  const pos = (o: Rect) => (axis === 'x' ? o.x : o.y)
  const size = (o: Rect) => (axis === 'x' ? o.w : o.h)
  const sorted = [...objs].sort((a, b) => pos(a) - pos(b))
  const first = sorted[0]
  const last = sorted.at(-1)!
  const span = pos(last) + size(last) - pos(first)
  const total = sorted.reduce((sum, o) => sum + size(o), 0)
  const gap = (span - total) / (sorted.length - 1)
  const next = new Map<string, number>()
  let cursor = pos(first)
  for (const o of sorted) {
    next.set(o.id, Math.round(cursor))
    cursor += size(o) + gap
  }
  updateSelected((o) => {
    const v = next.get(o.id)!
    if (axis === 'x') o.x = v
    else o.y = v
  })
}

// ── グループ・重なり順 ──

export const groupSelection = () => {
  if (get().selection.length < 2) return
  const groupId = uid()
  updateSelected((o) => {
    o.groupId = groupId
  })
}

export const ungroupSelection = () =>
  updateSelected((o) => {
    delete o.groupId
  })

export type LayerMove = 'front' | 'forward' | 'backward' | 'back'

export const moveLayer = (kind: LayerMove) => {
  const sel = new Set(get().selection)
  if (!sel.size) return
  commit((d) => {
    const s = draftSlide(d)
    const objs = s.objects
    const picked = objs.filter((o) => sel.has(o.id))
    const rest = objs.filter((o) => !sel.has(o.id))
    if (kind === 'front') s.objects = [...rest, ...picked]
    else if (kind === 'back') s.objects = [...picked, ...rest]
    else {
      // 1段ずつ：選択の外側にある隣の1つと入れ替える
      const idx = objs.map((o, i) => (sel.has(o.id) ? i : -1)).filter((i) => i >= 0)
      const arr = [...objs]
      if (kind === 'forward') {
        const top = idx.at(-1)!
        if (top >= arr.length - 1) return
        const [over] = arr.splice(top + 1, 1)
        arr.splice(idx[0], 0, over)
      } else {
        const bottom = idx[0]
        if (bottom <= 0) return
        const [under] = arr.splice(bottom - 1, 1)
        arr.splice(idx.at(-1)!, 0, under)
      }
      s.objects = arr
    }
  })
}

// ── スライド ──

export const goToSlide = (id: string) => set({ slideId: id, selection: [], editing: null })

export const addSlide = (slide: Slide = createSlide()) => {
  const idx = get().doc.slides.findIndex((s) => s.id === get().slideId)
  commit((d) => {
    d.slides.splice(idx + 1, 0, slide)
  })
  goToSlide(slide.id)
}

export const duplicateSlide = (id: string) => {
  const { doc } = get()
  const idx = doc.slides.findIndex((s) => s.id === id)
  const src = doc.slides[idx]
  const copy: Slide = { ...structuredClone(src), id: uid(), objects: cloneAll(src.objects, 0, 0) }
  commit((d) => {
    d.slides.splice(idx + 1, 0, copy)
  })
  goToSlide(copy.id)
}

export const deleteSlide = (id: string) => {
  const { doc } = get()
  if (doc.slides.length <= 1) {
    showToast('最後の1枚は削除できません')
    return
  }
  const idx = doc.slides.findIndex((s) => s.id === id)
  const neighbor = doc.slides[idx + 1] ?? doc.slides[idx - 1]
  commit((d) => {
    d.slides.splice(idx, 1)
  })
  goToSlide(neighbor.id)
}

export const moveSlide = (from: number, to: number) => {
  if (from === to) return
  commit((d) => {
    const [s] = d.slides.splice(from, 1)
    d.slides.splice(to, 0, s)
  })
}

export const updateSlide = (fn: (s: Draft<Slide>) => void, id = get().slideId) =>
  commit((d) => {
    fn(draftSlide(d, id))
  })

export const setTitle = (title: string) =>
  commit((d) => {
    d.title = title.trim() || '無題のスライド'
  })

export const setSlideNumbers = (on: boolean) =>
  commit((d) => {
    d.slideNumbers = on
  })

// ── 画像 ──

export const readImageSize = (url: string) =>
  new Promise<{ w: number; h: number }>((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve({ w: img.naturalWidth, h: img.naturalHeight })
    img.onerror = reject
    img.src = url
  })

export const addImageFiles = async (files: File[], at?: { x: number; y: number }) => {
  const images = files.filter((f) => f.type.startsWith('image/'))
  if (!images.length) return
  const { doc } = get()
  const objs: SlideObject[] = []
  for (const [i, file] of images.entries()) {
    const bytes = new Uint8Array(await file.arrayBuffer())
    const asset = addAsset(bytes, file.type)
    const size = await readImageSize(asset.url).catch(() => ({ w: 800, h: 600 }))
    const scale = Math.min(1, (doc.width * 0.6) / size.w, (doc.height * 0.6) / size.h)
    const w = Math.round(size.w * scale)
    const h = Math.round(size.h * scale)
    const cx = at?.x ?? doc.width / 2
    const cy = at?.y ?? doc.height / 2
    objs.push(createImage(asset.id, Math.round(cx - w / 2 + i * 24), Math.round(cy - h / 2 + i * 24), w, h))
  }
  addObjects(objs)
}

export const pickImages = async () => addImageFiles(await pickFiles('image/*', true))

// ── 表・グラフ・コードの挿入 ──

/** スライドの中央に置く */
const placeCenter = <T extends SlideObject>(obj: T): T => {
  const { doc } = get()
  return { ...obj, x: Math.round((doc.width - obj.w) / 2), y: Math.round((doc.height - obj.h) / 2) }
}

export const insertTable = () => addObjects([placeCenter(createTable(0, 0))])
export const insertChart = () => addObjects([placeCenter(createChart(0, 0))])
export const insertCode = () => {
  const obj = placeCenter(createCode(0, 0))
  addObjects([obj])
  startEditing(obj.id)
}

// ── 表の行と列 ──

export const addTableRow = (id: string, at?: number) =>
  updateOne(id, 'table', (t) => {
    const i = at ?? t.rows.length
    t.rows.splice(i, 0, t.cols.map(() => ''))
  })

export const removeTableRow = (id: string, at?: number) =>
  updateOne(id, 'table', (t) => {
    if (t.rows.length <= 1) return
    t.rows.splice(at ?? t.rows.length - 1, 1)
  })

export const addTableCol = (id: string, at?: number) =>
  updateOne(id, 'table', (t) => {
    const i = at ?? t.cols.length
    const n = t.cols.length + 1
    // 既存の列を少しずつ狭めて、新しい列に平均の幅を割り当てる
    t.cols = t.cols.map((c) => (c * (n - 1)) / n)
    t.cols.splice(i, 0, 1 / n)
    t.rows.forEach((r, ri) => r.splice(i, 0, ri === 0 && t.header ? `見出し${n}` : ''))
  })

export const removeTableCol = (id: string, at?: number) =>
  updateOne(id, 'table', (t) => {
    if (t.cols.length <= 1) return
    const i = at ?? t.cols.length - 1
    const [gone] = t.cols.splice(i, 1)
    t.cols = t.cols.map((c) => c / (1 - gone))
    t.rows.forEach((r) => r.splice(i, 1))
  })
