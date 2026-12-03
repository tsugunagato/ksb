import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { SLIDE_H, SLIDE_W } from '../model/types'
import { showToast, useEditor } from '../store/store'
import { handlePresentationKey, next, prev, stopPresentation } from '../store/presentation'
import { documentFontsReady } from '../lib/webFonts'
import { SlideView } from './SlideView'
import { Icon } from './Icon'

const fitScale = (w: number, h: number) => Math.min(w / SLIDE_W, h / SLIDE_H)

const useViewport = (win: Window) => {
  const [size, setSize] = useState({ w: win.innerWidth, h: win.innerHeight })
  useEffect(() => {
    const update = () => setSize({ w: win.innerWidth, h: win.innerHeight })
    win.addEventListener('resize', update)
    return () => win.removeEventListener('resize', update)
  }, [win])
  return size
}

const useElementSize = () => {
  const ref = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  useLayoutEffect(() => {
    const el = ref.current!
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return [ref, size] as const
}

// 描いた時点でキーを受け付ける（Preact の useEffect は描画の後まで遅れ、その間の ← → を取りこぼす）
const useKeys = (win: Window) =>
  useLayoutEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (handlePresentationKey(e)) e.preventDefault()
    }
    win.addEventListener('keydown', onKey)
    return () => win.removeEventListener('keydown', onKey)
  }, [win])

/** 動きが止まって2秒でカーソルを隠す */
const useIdle = (win: Window) => {
  const [idle, setIdle] = useState(false)
  useEffect(() => {
    let t: number
    const wake = () => {
      setIdle(false)
      win.clearTimeout(t)
      t = win.setTimeout(() => setIdle(true), 2000)
    }
    wake()
    win.addEventListener('pointermove', wake)
    return () => {
      win.clearTimeout(t)
      win.removeEventListener('pointermove', wake)
    }
  }, [win])
  return idle
}

/** 観客に見せる画面。全画面発表と、発表者ビューの別ウィンドウで共通 */
function Show({ win, onClick }: { win: Window; onClick?: () => void }) {
  const slides = useEditor((s) => s.doc.slides)
  const index = useEditor((s) => s.presentIndex)
  const { w, h } = useViewport(win)
  const idle = useIdle(win)
  const slide = slides[index]
  return (
    <div className={`show${idle ? ' is-idle' : ''}`} onClick={onClick ?? next}>
      <div key={slide.id} className="show-slide">
        <SlideView slide={slide} scale={fitScale(w, h)} />
      </div>
      <div className="show-counter">
        {index + 1} / {slides.length}
      </div>
    </div>
  )
}

function FullscreenShow() {
  useKeys(window)
  useEffect(() => {
    document.documentElement.requestFullscreen?.().catch(() => {})
    // ブラウザの Esc で全画面が解除されたら発表も終える
    const onChange = () => {
      if (!document.fullscreenElement) stopPresentation()
    }
    document.addEventListener('fullscreenchange', onChange)
    return () => document.removeEventListener('fullscreenchange', onChange)
  }, [])
  return <Show win={window} />
}

// ── 発表者ビュー ──

const formatTime = (ms: number) => {
  const s = Math.floor(ms / 1000)
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}

function Clock() {
  const [start, setStart] = useState(() => Date.now())
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(t)
  }, [])
  return (
    <div className="pv-clock">
      <b>{formatTime(now - start)}</b>
      <button className="ibtn" title="タイマーをリセット" onClick={() => setStart(Date.now())}>
        <Icon name="undo" size={15} />
      </button>
      <span>{new Date(now).toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' })}</span>
    </div>
  )
}

function Audience({ win }: { win: Window }) {
  const [full, setFull] = useState(false)
  useKeys(win)
  useEffect(() => {
    const onChange = () => setFull(!!win.document.fullscreenElement)
    win.document.addEventListener('fullscreenchange', onChange)
    return () => win.document.removeEventListener('fullscreenchange', onChange)
  }, [win])
  return (
    <>
      <Show
        win={win}
        onClick={() => (win.document.fullscreenElement ? next() : win.document.documentElement.requestFullscreen().catch(() => {}))}
      />
      {!full && <div className="audience-hint">このウィンドウをスクリーンに移して、クリックで全画面</div>}
    </>
  )
}

/** 観客用の別ウィンドウを開き、同じ React ツリーから描画する */
const useAudienceWindow = () => {
  const [target, setTarget] = useState<{ win: Window; root: HTMLElement } | null>(null)
  useEffect(() => {
    const win = window.open('', 'ksb-audience', 'popup,width=1280,height=720')
    if (!win) {
      showToast('ポップアップがブロックされたため、全画面で発表します')
      useEditor.setState({ presenting: 'fullscreen' })
      return
    }
    win.document.title = `${useEditor.getState().doc.title} — 発表`
    win.document.head.querySelectorAll('[data-ksb]').forEach((n) => n.remove())
    document.querySelectorAll<HTMLElement>('link[rel="stylesheet"], style').forEach((n) => {
      const c = n.cloneNode(true) as HTMLElement
      if (c instanceof HTMLLinkElement) c.href = (n as HTMLLinkElement).href
      c.dataset.ksb = ''
      win.document.head.appendChild(c)
    })
    win.document.body.className = 'audience-body'
    win.document.body.replaceChildren()
    const root = win.document.createElement('div')
    win.document.body.appendChild(root)
    const onClose = () => stopPresentation()
    win.addEventListener('pagehide', onClose)
    setTarget({ win, root })
    return () => {
      win.removeEventListener('pagehide', onClose)
      win.close()
    }
  }, [])
  return target
}

function PresenterView() {
  const slides = useEditor((s) => s.doc.slides)
  const index = useEditor((s) => s.presentIndex)
  const audience = useAudienceWindow()
  const [mainRef, mainSize] = useElementSize()
  const [nextRef, nextSize] = useElementSize()
  useKeys(window)

  const slide = slides[index]
  const upcoming = slides[index + 1]

  return (
    <div className="presenter">
      <header className="pv-head">
        <Clock />
        <span className="pv-count">
          {index + 1} / {slides.length}
        </span>
        <button className="pv-end" onClick={stopPresentation}>
          発表を終了
        </button>
      </header>
      <div className="pv-main" ref={mainRef}>
        {mainSize.w > 0 && <SlideView slide={slide} scale={fitScale(mainSize.w, mainSize.h)} />}
      </div>
      <aside className="pv-side">
        <h5>次のスライド</h5>
        <div className="pv-next" ref={nextRef}>
          {upcoming && nextSize.w > 0 ? <SlideView slide={upcoming} scale={fitScale(nextSize.w, nextSize.h)} /> : <span className="pv-end-mark">最後のスライドです</span>}
        </div>
        <h5>ノート</h5>
        <div className="pv-notes">{slide.notes || <span className="dim">ノートはありません</span>}</div>
      </aside>
      <footer className="pv-foot">
        <button className="ibtn" onClick={prev} disabled={index === 0} title="前へ（←）">
          <Icon name="left" />
        </button>
        <button className="ibtn" onClick={next} disabled={index === slides.length - 1} title="次へ（→）">
          <Icon name="right" />
        </button>
      </footer>
      {audience && createPortal(<Audience win={audience.win} />, audience.root)}
    </div>
  )
}

export function Presentation() {
  const mode = useEditor((s) => s.presenting)
  if (mode === 'fullscreen') return <FullscreenShow />
  if (mode === 'presenter') return <PresenterView />
  return null
}

// ── PDF 書き出し（印刷） ──

export function PrintView() {
  const slides = useEditor((s) => s.doc.slides)
  const title = useEditor((s) => s.doc.title)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let cancelled = false
    const prevTitle = document.title
    const done = () => {
      document.title = prevTitle
      useEditor.setState({ printing: false })
    }
    ;(async () => {
      await documentFontsReady(useEditor.getState().doc)
      await document.fonts.ready
      await Promise.all([...ref.current!.querySelectorAll('img')].map((img) => img.decode().catch(() => {})))
      if (cancelled) return
      document.title = title // 保存されるPDFのファイル名になる
      window.addEventListener('afterprint', done, { once: true })
      window.print()
    })()
    return () => {
      cancelled = true
    }
  }, [title])

  return (
    <div className="print-root" ref={ref}>
      {slides.map((s) => (
        <div key={s.id} className="print-page">
          <SlideView slide={s} scale={1} />
        </div>
      ))}
    </div>
  )
}
