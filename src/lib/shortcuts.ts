import { currentSlide, redo, TOOL_KEYS, undo, useEditor, type Tool } from '../store/store'
import {
  addImageFiles, clearSelection, closeModal, copySelection, cutSelection, deleteSelection, duplicateSelection, goToSlide,
  groupSelection, moveLayer, nudge, pasteClipboard, pickImages, selectAll, setTool, startEditing, ungroupSelection,
} from '../store/actions'
import { openWithPicker, save, saveAs } from '../store/fileActions'
import { exportPdf, startPresentation } from '../store/presentation'
import { isEditable } from '../model/types'

const get = useEditor.getState

/** 矢印キーの向き。選択があれば動かし、なければ前後のスライドへ */
const ARROWS = new Map<string, [number, number]>([['ArrowLeft', [-1, 0]], ['ArrowRight', [1, 0]], ['ArrowUp', [0, -1]], ['ArrowDown', [0, 1]]])

/** 文字の入力中や、一覧（select）を操作中。Esc や矢印はそちらに任せる */
const isTyping = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.closest('select') !== null)

const stepSlide = (delta: number) => {
  const { doc, slideId } = get()
  const i = doc.slides.findIndex((s) => s.id === slideId)
  const target = doc.slides[i + delta]
  if (target) goToSlide(target.id)
}

/** ダイアログ・発表・印刷のあいだは、後ろのスライドに効くキーも貼り付けも受けない */
const slideBlocked = (s: ReturnType<typeof get>) => s.modal !== null || s.presenting !== null || s.printing

const onKeyDown = (e: KeyboardEvent) => {
  const s = get()
  if (slideBlocked(s)) {
    // ダイアログは Esc で閉じるだけ（変換中の Esc は変換の取り消し。Safari は変換を確定した Esc を keyCode 229 で送る）
    if (s.modal && e.key === 'Escape' && !e.isComposing && e.keyCode !== 229) closeModal()
    return
  }
  const mod = e.metaKey || e.ctrlKey
  const k = e.key.toLowerCase()

  // 入力中でも効かせるもの
  if (mod && k === 's') {
    e.preventDefault()
    return e.shiftKey ? saveAs() : save()
  }
  if (isTyping(e.target)) return

  const run = (fn: () => unknown) => {
    e.preventDefault()
    fn()
  }

  if (mod) {
    switch (k) {
      case 'z': return run(e.shiftKey ? redo : undo)
      case 'y': return run(redo)
      case 'o': return run(openWithPicker)
      case 'p': return run(exportPdf)
      case 'enter': return run(() => startPresentation('fullscreen', e.shiftKey))
      case 'd': return run(duplicateSelection)
      case 'c': return s.selection.length ? run(copySelection) : undefined
      case 'x': return s.selection.length ? run(cutSelection) : undefined
      case 'a': return run(selectAll)
      case 'g': return run(e.shiftKey ? ungroupSelection : groupSelection)
      case ']': return run(() => moveLayer(e.shiftKey ? 'front' : 'forward'))
      case '[': return run(() => moveLayer(e.shiftKey ? 'back' : 'backward'))
    }
    return
  }

  const arrow = ARROWS.get(e.key)
  if (arrow) {
    const [x, y] = arrow
    const step = e.shiftKey ? 10 : 1
    return run(() => (s.selection.length ? nudge(x * step, y * step) : stepSlide(x + y)))
  }
  switch (e.key) {
    case 'Delete':
    case 'Backspace':
      return run(deleteSelection)
    case 'Escape':
      return run(() => (s.tool !== 'select' ? setTool('select') : clearSelection()))
    case 'Enter': {
      const only = s.selection.length === 1 && currentSlide().objects.find((o) => o.id === s.selection[0])
      return only && isEditable(only) ? run(() => startEditing(only.id)) : undefined
    }
    case 'F5':
      return run(() => startPresentation('fullscreen', !e.shiftKey))
  }
  const tool = (Object.keys(TOOL_KEYS) as Tool[]).find((t) => TOOL_KEYS[t] === k)
  if (tool) return run(() => setTool(tool))
  if (k === 'i') return run(pickImages)
}

/** 画像の貼り付けはシステムのクリップボードから、それ以外はアプリ内のコピーから */
const onPaste = (e: ClipboardEvent) => {
  if (slideBlocked(get()) || isTyping(e.target)) return
  const images = [...(e.clipboardData?.files ?? [])].filter((f) => f.type.startsWith('image/'))
  if (images.length) {
    e.preventDefault()
    addImageFiles(images)
    return
  }
  if (pasteClipboard()) e.preventDefault()
}

export const installShortcuts = () => {
  window.addEventListener('keydown', onKeyDown)
  window.addEventListener('paste', onPaste)
}
