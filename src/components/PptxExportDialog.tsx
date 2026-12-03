import { useEffect, useState } from 'react'
import type { PptxFonts } from '../lib/pptx'
import { useEditor } from '../store/store'
import { exportPptx } from '../store/fileActions'
import { Icon } from './Icon'

/** 関数を毎回作り直すと、描き直すたびにフォーカスが戻ってしまう */
const focusOnMount = (el: HTMLElement | null) => el?.focus()

const KEY = 'ksb:pptx-fonts'

const OPTIONS: { value: PptxFonts; title: string; about: string }[] = [
  {
    value: 'system',
    title: 'どのPCでも同じに見えるフォント',
    about: 'ゴシック体は游ゴシック、明朝体は游明朝、コードは Consolas に置き換えます。渡す相手のPCにフォントがなくても崩れません。',
  },
  {
    value: 'ksb',
    title: 'ksb と同じフォント',
    about: 'ksb で選んだフォントのままです。開くPCに入っていないと、別のフォント（多くは明朝体）で表示されます。',
  },
]

/** 前回選んだもの。はじめては 'system' */
const remembered = (): PptxFonts => {
  try {
    return localStorage.getItem(KEY) === 'ksb' ? 'ksb' : 'system'
  } catch {
    return 'system'
  }
}

const close = () => useEditor.setState({ pptxDialog: false })

function Dialog() {
  const [fonts, setFonts] = useState(remembered)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const run = () => {
    try {
      localStorage.setItem(KEY, fonts)
    } catch {
      // 覚えられなくても書き出しはできる
    }
    close()
    exportPptx(fonts)
  }

  return (
    <div className="modal-back" onPointerDown={(e) => e.target === e.currentTarget && close()}>
      <div className="modal pptx-dialog" role="dialog" aria-label="PowerPointに書き出し">
        <header>
          <b>PowerPointに書き出し</b>
          <button className="ibtn" onClick={close} title="閉じる（Esc）">
            <Icon name="close" size={16} />
          </button>
        </header>
        <div className="choice-list" role="radiogroup" aria-label="フォント">
          {OPTIONS.map((o) => (
            <button
              key={o.value}
              role="radio"
              aria-checked={fonts === o.value}
              className={`choice${fonts === o.value ? ' is-on' : ''}`}
              onClick={() => setFonts(o.value)}
              onDoubleClick={run}
            >
              <i aria-hidden="true" />
              <span>
                <b>{o.title}</b>
                <small>{o.about}</small>
              </span>
            </button>
          ))}
        </div>
        <footer>
          <button className="btn" onClick={close}>
            キャンセル
          </button>
          <button className="btn primary" onClick={run} ref={focusOnMount}>
            書き出す
          </button>
        </footer>
      </div>
    </div>
  )
}

/** PowerPoint に書き出す前に、フォントの扱いを選ぶ */
export function PptxExportDialog() {
  const open = useEditor((s) => s.pptxDialog)
  return open ? <Dialog /> : null
}
