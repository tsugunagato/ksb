import { showToast, useEditor } from './store'
import { documentFontsReady } from '../lib/webFonts'

const get = useEditor.getState
const set = useEditor.setState

const currentIndex = () => Math.max(0, get().doc.slides.findIndex((s) => s.id === get().slideId))

/** 書体の読み込みを待つ上限。全画面や別ウィンドウは、クリックの直後でないと開けないため */
const FONT_WAIT_MS = 1500

export const startPresentation = async (mode: 'fullscreen' | 'presenter', fromStart = false) => {
  await Promise.race([documentFontsReady(get().doc), new Promise((r) => setTimeout(r, FONT_WAIT_MS))])
  set({ presenting: mode, presentIndex: fromStart ? 0 : currentIndex(), editing: null })
}

export const stopPresentation = () => {
  const { doc, presentIndex } = get()
  set({ presenting: null, slideId: doc.slides[presentIndex]?.id ?? get().slideId, selection: [] })
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {})
}

export const goTo = (index: number) => {
  const last = get().doc.slides.length - 1
  set({ presentIndex: Math.min(last, Math.max(0, index)) })
}

export const next = () => goTo(get().presentIndex + 1)
export const prev = () => goTo(get().presentIndex - 1)

/** 発表中の共通キー操作。処理したら true */
export const handlePresentationKey = (e: KeyboardEvent) => {
  switch (e.key) {
    case 'ArrowRight':
    case 'ArrowDown':
    case 'PageDown':
    case ' ':
    case 'Enter':
      next()
      return true
    case 'ArrowLeft':
    case 'ArrowUp':
    case 'PageUp':
    case 'Backspace':
      prev()
      return true
    case 'Home':
      goTo(0)
      return true
    case 'End':
      goTo(get().doc.slides.length - 1)
      return true
    case 'Escape':
      stopPresentation()
      return true
  }
  return false
}

export const exportPdf = () => {
  set({ printing: true, selection: [], editing: null })
  showToast('印刷画面で「PDFに保存」を選んでください')
}
