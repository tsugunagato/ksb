import { useEffect, useRef, useState } from 'react'
import { isDirty, redo, undo, useEditor } from '../store/store'
import { setTitle } from '../store/actions'
import { exportJson, newDocument, openWithPicker, save, saveAs } from '../store/fileActions'
import { exportPdf, startPresentation } from '../store/presentation'
import { currentTheme, toggleTheme } from '../lib/theme'
import { Icon, type IconName } from './Icon'
import { focusOnMount } from '../lib/focus'

const MOD = navigator.platform.includes('Mac') ? '⌘' : 'Ctrl+'

function FilePill() {
  const title = useEditor((s) => s.doc.title)
  const fileName = useEditor((s) => s.file.name)
  const dirty = useEditor(isDirty)
  const [editing, setEditing] = useState(false)

  const status = fileName ? `${fileName} ・ ${dirty ? '未保存の変更あり' : '保存済み'}` : ''

  return (
    <div className="float file-pill">
      <div className="file-meta">
        {editing ? (
          <input
            className="title-input"
            defaultValue={title}
            ref={focusOnMount}
            onFocus={(e) => e.target.select()}
            onBlur={(e) => {
              setTitle(e.target.value)
              setEditing(false)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur()
              if (e.key === 'Escape') setEditing(false)
            }}
          />
        ) : (
          <button className="title" onClick={() => setEditing(true)} title="名前を変更">
            {title}
          </button>
        )}
        {status && <small className={dirty ? 'is-dirty' : undefined}>{status}</small>}
      </div>
    </div>
  )
}

function FileMenu({ onClose }: { onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) onClose()
    }
    window.addEventListener('pointerdown', onDown)
    return () => window.removeEventListener('pointerdown', onDown)
  }, [onClose])

  const item = (label: string, icon: IconName, run: () => void, key?: string) => (
    <button
      className="menu-item"
      onClick={() => {
        onClose()
        run()
      }}
    >
      <Icon name={icon} size={16} />
      <span>{label}</span>
      {key && <kbd>{key}</kbd>}
    </button>
  )

  return (
    <div ref={ref} className="float menu" role="menu">
      {item('新規作成', 'file', newDocument)}
      {item('開く…', 'open', openWithPicker, `${MOD}O`)}
      <div className="menu-sep" />
      {item('保存', 'save', save, `${MOD}S`)}
      {item('名前を付けて保存…', 'save', saveAs, `⇧${MOD}S`)}
      <div className="menu-sep" />
      {item('PDFに書き出し', 'pdf', exportPdf, `${MOD}P`)}
      {item('PowerPointに書き出し…', 'pptx', () => useEditor.setState({ modal: { kind: 'pptx' } }))}
      {item('JSONに書き出し（AI用）', 'code', exportJson)}
    </div>
  )
}

export function TopBar() {
  const canUndo = useEditor((s) => s.past.length > 0)
  const canRedo = useEditor((s) => s.future.length > 0)
  const [menu, setMenu] = useState(false)
  const closeTimer = useRef(0)
  const openMenu = () => {
    clearTimeout(closeTimer.current)
    setMenu(true)
  }
  const closeSoon = () => {
    clearTimeout(closeTimer.current)
    closeTimer.current = window.setTimeout(() => setMenu(false), 200)
  }
  useEffect(() => () => clearTimeout(closeTimer.current), [])

  return (
    <>
      <FilePill />
      <div className="top-right">
        <div className="float actions">
          <button className="ibtn" onClick={undo} disabled={!canUndo} title={`元に戻す（${MOD}Z）`}>
            <Icon name="undo" />
          </button>
          <button className="ibtn" onClick={redo} disabled={!canRedo} title={`やり直し（⇧${MOD}Z）`}>
            <Icon name="redo" />
          </button>
          <span className="sep" />
          <div className="file-menu" onPointerEnter={openMenu} onPointerLeave={closeSoon}>
            <button
              className={menu ? 'ibtn is-open' : 'ibtn'}
              aria-label="ファイル"
              aria-haspopup="menu"
              aria-expanded={menu}
              onClick={openMenu}
            >
              <Icon name="menu" />
            </button>
            {menu && <FileMenu onClose={() => setMenu(false)} />}
          </div>
        </div>
        <div className="float present">
          <button className="play" onClick={() => startPresentation('fullscreen')} title={`発表（${MOD}Enter）`}>
            <Icon name="play" size={12} />
            発表
          </button>
          <button className="play-sub" onClick={() => startPresentation('presenter')} title="発表者ビューで発表">
            <Icon name="presenter" />
          </button>
        </div>
      </div>
    </>
  )
}

export function ThemeToggle() {
  const [theme, setTheme] = useState(currentTheme)
  return (
    <div className="float theme-toggle">
      <button className="ibtn" onClick={() => setTheme(toggleTheme())} title="ライト／ダーク切替">
        <Icon name={theme === 'dark' ? 'moon' : 'sun'} />
      </button>
    </div>
  )
}
