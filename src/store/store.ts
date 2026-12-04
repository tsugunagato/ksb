import { create } from 'zustand'
import { produce, type Draft } from 'immer'
import type { Asset, KsbDocument, Slide } from '../model/types'
import { sampleDocument } from '../model/templates'
import { syncConnectors } from '../lib/connectors'

export type Tool = 'select' | 'text' | 'rect' | 'ellipse' | 'line'
/** ツールを選ぶキー。ツールバーにも出す */
export const TOOL_KEYS: Record<Tool, string> = { select: 'v', text: 't', rect: 'r', ellipse: 'o', line: 'l' }
export type DrawTool = Exclude<Tool, 'select'>
type Mutator = (d: Draft<KsbDocument>) => void

interface FileInfo {
  handle: FileSystemFileHandle | null
  name: string | null
  /** 失っても困らない時点の文書（最後に保存・読み込み・新規作成したとき）。現在の文書と違えば未保存 */
  savedDoc: KsbDocument | null
}

interface EditorState {
  doc: KsbDocument
  assets: Record<string, Asset>
  past: KsbDocument[]
  future: KsbDocument[]
  slideId: string
  selection: string[]
  tool: Tool
  /** 中身を編集中のオブジェクト。表なら編集中のセル [行, 列] も持つ */
  editing: { id: string; cell: [number, number] | null } | null
  /** 開いているダイアログ。テンプレートの一覧、PowerPoint の書き出しのフォント選び、グラフのデータの編集 */
  modal: { kind: 'layouts' } | { kind: 'pptx' } | { kind: 'chart'; id: string } | null
  file: FileInfo
  presenting: null | 'fullscreen' | 'presenter'
  presentIndex: number
  toast: { id: number; text: string } | null
  /** null ならウィンドウに合わせる */
  zoom: number | null
  /** ウィンドウに合わせたときの倍率。Stage が画面の大きさから決める */
  fitScale: number
  printing: boolean
}

/** 表示倍率の下限と上限 */
export const clampZoom = (z: number) => Math.min(4, Math.max(0.1, z))

const HISTORY_LIMIT = 200
const initialDoc = sampleDocument()

export const useEditor = create<EditorState>(() => ({
  doc: initialDoc,
  assets: {},
  past: [],
  future: [],
  slideId: initialDoc.slides[0].id,
  selection: [],
  tool: 'select',
  editing: null,
  modal: null,
  file: { handle: null, name: null, savedDoc: initialDoc },
  presenting: null,
  presentIndex: 0,
  toast: null,
  zoom: null,
  fitScale: 0.5,
  printing: false,
}))

const get = useEditor.getState
const set = useEditor.setState

export const currentSlide = (s: EditorState = get()): Slide =>
  s.doc.slides.find((sl) => sl.id === s.slideId) ?? s.doc.slides[0]

/** 選択中・編集中のIDが文書から消えていたら外す */
const reconcile = (doc: KsbDocument): Partial<EditorState> => {
  const s = get()
  const slide = doc.slides.find((sl) => sl.id === s.slideId) ?? doc.slides[0]
  const ids = new Set(slide.objects.map((o) => o.id))
  return {
    slideId: slide.id,
    selection: s.selection.filter((id) => ids.has(id)),
    editing: s.editing && ids.has(s.editing.id) ? s.editing : null,
    modal: s.modal?.kind === 'chart' && !ids.has(s.modal.id) ? null : s.modal,
  }
}

/** 変更を当てたあと、図形につながった線を追いかけさせる */
const apply = (doc: KsbDocument, fn: Mutator, moved?: ReadonlySet<string>) =>
  produce(doc, (d) => {
    fn(d)
    syncConnectors(d, doc, moved)
  })

/** joinTx の中だけ、commit を開いているドラッグ（beginTx〜endTx）に足す */
let joining = false
export const joinTx = (run: () => void) => {
  joining = true
  try {
    run()
  } finally {
    joining = false
  }
}

/** 1回の操作として履歴に積む */
export const commit = (fn: Mutator) => {
  if (joining) return liveTx(fn)
  const { doc, past } = get()
  const next = apply(doc, fn)
  if (next === doc) return
  set({ doc: next, past: [...past, doc].slice(-HISTORY_LIMIT), future: [], ...reconcile(next) })
}

/** 履歴に積まない書き換え（文字の高さの自動計測など、操作の結果として決まる値）。保存済みの文書を「未保存」にはしない */
export const patchSilently = (fn: Mutator) => {
  const { doc, file } = get()
  const next = apply(doc, fn)
  if (next === doc) return
  set(file.savedDoc === doc ? { doc: next, file: { ...file, savedDoc: next } } : { doc: next })
}

// ドラッグなど、連続した変更を1回の操作にまとめる
let txBase: KsbDocument | null = null
/** このドラッグで位置や大きさが変わったオブジェクト */
let txMoved = new Set<string>()
export const beginTx = () => {
  txBase = get().doc
  txMoved = new Set()
}
export const liveTx = (fn: Mutator) => {
  const { doc } = get()
  const next = apply(doc, fn, txMoved)
  noteMoved(doc, next, txMoved)
  set({ doc: next })
}
const noteMoved = (prev: KsbDocument, next: KsbDocument, into: Set<string>) => {
  for (const slide of next.slides) {
    const before = prev.slides.find((s) => s.id === slide.id)
    if (!before || before === slide) continue
    const old = new Map(before.objects.map((o) => [o.id, o]))
    for (const o of slide.objects) {
      const p = old.get(o.id)
      if (p && p !== o && (p.x !== o.x || p.y !== o.y || p.w !== o.w || p.h !== o.h)) into.add(o.id)
    }
  }
}
export const endTx = () => {
  const { doc, past } = get()
  if (txBase && txBase !== doc) set({ past: [...past, txBase].slice(-HISTORY_LIMIT), future: [] })
  txBase = null
}

export const undo = () => {
  const { doc, past, future } = get()
  const prev = past.at(-1)
  if (!prev) return
  set({ doc: prev, past: past.slice(0, -1), future: [doc, ...future], ...reconcile(prev) })
}

export const redo = () => {
  const { doc, past, future } = get()
  const next = future[0]
  if (!next) return
  set({ doc: next, past: [...past, doc], future: future.slice(1), ...reconcile(next) })
}

export const loadDocument = (doc: KsbDocument, assets: Record<string, Asset>, file: FileInfo) => {
  Object.values(get().assets).forEach((a) => URL.revokeObjectURL(a.url))
  set({
    doc,
    assets,
    file,
    past: [],
    future: [],
    slideId: doc.slides[0].id,
    selection: [],
    editing: null,
    modal: get().modal?.kind === 'chart' ? null : get().modal,
    tool: 'select',
  })
}

export const addAsset = (blob: Blob): Asset => {
  const id = crypto.randomUUID()
  const asset: Asset = { id, blob, url: URL.createObjectURL(blob) }
  set({ assets: { ...get().assets, [id]: asset } })
  return asset
}

let toastSeq = 0
let toastTimer: number | undefined
export const showToast = (text: string) => {
  window.clearTimeout(toastTimer)
  set({ toast: { id: ++toastSeq, text } })
  toastTimer = window.setTimeout(() => set({ toast: null }), 2400)
}

export const isDirty = (s: EditorState) => s.file.savedDoc !== s.doc
