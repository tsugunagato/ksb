import { currentSlide, redo, undo, useEditor } from '../store/store'
import {
  addImageFiles, clearSelection, closeModal, copySelection, cutSelection, deleteSelection, duplicateSelection, goToSlide,
  groupSelection, moveLayer, nudge, pasteClipboard, pickImages, selectAll, setTool, startEditing, ungroupSelection,
} from '../store/actions'
import { openWithPicker, save, saveAs } from '../store/fileActions'
import { exportPdf, startPresentation } from '../store/presentation'
import { isEditable } from '../model/types'

const get = useEditor.getState

/** 文字の入力中や、一覧（select）を操作中。Esc や矢印はそちらに任せる */
const isTyping = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.closest('select') !== null)

const stepSlide = (delta: number) => {
  const { doc, slideId } = get()
  const i = doc.slides.findIndex((s) => s.id === slideId)
  const target = doc.slides[i + delta]
  if (target) goToSlide(target.id)
}

const onKeyDown = (e: KeyboardEvent) => {
  const s = get()
  // ダイアログを開いているあいだは Esc で閉じるだけ
  if (s.modal) {
    if (e.key === 'Escape') closeModal()
    return
  }
  if (s.presenting || s.printing) return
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

  const step = e.shiftKey ? 10 : 1
  switch (e.key) {
    case 'Delete':
    case 'Backspace':
      return run(deleteSelection)
    case 'Escape':
      return run(() => (s.tool !== 'select' ? setTool('select') : clearSelection()))
    case 'ArrowLeft':
      return run(() => (s.selection.length ? nudge(-step, 0) : stepSlide(-1)))
    case 'ArrowRight':
      return run(() => (s.selection.length ? nudge(step, 0) : stepSlide(1)))
    case 'ArrowUp':
      return run(() => (s.selection.length ? nudge(0, -step) : stepSlide(-1)))
    case 'ArrowDown':
      return run(() => (s.selection.length ? nudge(0, step) : stepSlide(1)))
    case 'Enter': {
      const only = s.selection.length === 1 && currentSlide().objects.find((o) => o.id === s.selection[0])
      return only && isEditable(only) ? run(() => startEditing(only.id)) : undefined
    }
    case 'F5':
      return run(() => startPresentation('fullscreen', !e.shiftKey))
  }
  switch (k) {
    case 'v': return run(() => setTool('select'))
    case 't': return run(() => setTool('text'))
    case 'r': return run(() => setTool('rect'))
    case 'o': return run(() => setTool('ellipse'))
    case 'l': return run(() => setTool('line'))
    case 'i': return run(pickImages)
  }
}

/** 画像の貼り付けはシステムのクリップボードから、それ以外はアプリ内のコピーから */
const onPaste = (e: ClipboardEvent) => {
  if (get().presenting || isTyping(e.target)) return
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
  return () => {
    window.removeEventListener('keydown', onKeyDown)
    window.removeEventListener('paste', onPaste)
  }
}
