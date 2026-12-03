import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import type { CodeObject } from '../../model/types'
import { highlight, loadLanguage } from '../../lib/highlight'
import { finishCode } from '../../store/editing'

const OPEN_TAG = /<span[^>]*>/g

/**
 * 色分け済みの HTML を行ごとに分ける。
 * 複数行にまたがる span（コメントなど）は、行末で閉じて次の行で開き直す。
 */
const splitLines = (html: string): string[] => {
  const lines: string[] = []
  const open: string[] = []
  let cur = ''
  const re = /(<span[^>]*>)|(<\/span>)|(\n)|([^<\n]+)/g
  for (const m of html.matchAll(re)) {
    if (m[1]) {
      open.push(m[1])
      cur += m[1]
    } else if (m[2]) {
      open.pop()
      cur += m[2]
    } else if (m[3]) {
      lines.push(cur + '</span>'.repeat(open.length))
      cur = open.join('')
    } else cur += m[4]
  }
  lines.push(cur)
  return lines
}

const isBlank = (line: string) => line.replace(OPEN_TAG, '').replace(/<\/span>/g, '') === ''

const TAB = '  '

interface Props {
  obj: CodeObject
  editing: boolean
  onResize: () => void
}

/** コードブロック。編集中は、色分けした行の上に透明な textarea を重ねる */
export function CodeView({ obj, editing, onResize }: Props) {
  const [draft, setDraft] = useState(obj.code)
  const latest = useRef(obj.code)
  const areaRef = useRef<HTMLTextAreaElement>(null)

  useLayoutEffect(() => {
    if (!editing) return
    setDraft(obj.code)
    latest.current = obj.code
    const el = areaRef.current!
    el.value = obj.code
    el.focus()
    // 全選択だと、うっかり打った文字でコード全体が消えるので、末尾にカーソルを置く
    el.setSelectionRange(el.value.length, el.value.length)
    // 編集をやめた（ほかをクリックした等）ときに確定する
    return () => finishCode(obj.id, latest.current)
    // 編集開始時の内容だけを使う
  }, [editing])

  const code = editing ? draft : obj.code
  // 言語が読み込まれたら色分けし直す。読み込めなければ色なしのまま
  const [loaded, setLoaded] = useState<string | null>(null)
  useEffect(() => void loadLanguage(obj.language).then(() => setLoaded(obj.language), () => {}), [obj.language])
  const lines = useMemo(() => splitLines(highlight(code, obj.language)), [code, obj.language, loaded])

  const digits = String(lines.length).length
  const gutter = obj.lineNumbers ? `calc(${digits}ch + 1.2em)` : '0px'
  const style = { '--gutter': gutter } as CSSProperties

  const update = (v: string) => {
    latest.current = v
    setDraft(v)
    requestAnimationFrame(() => onResize())
  }

  return (
    <div className="code-body" style={style}>
      {lines.map((html, i) => (
        <div className="code-line" key={i}>
          {obj.lineNumbers && <span className="code-ln">{i + 1}</span>}
          <span className="code-lc" dangerouslySetInnerHTML={{ __html: isBlank(html) ? '​' : html }} />
        </div>
      ))}
      {editing && (
        <textarea
          ref={areaRef}
          className="code-input"
          spellCheck={false}
          autoCapitalize="off"
          autoComplete="off"
          onChange={(e) => update(e.target.value)}
          onPointerDown={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => {
            e.stopPropagation()
            const el = e.currentTarget
            if (e.key === 'Escape') return el.blur()
            if (e.key === 'Tab' && !e.nativeEvent.isComposing) {
              e.preventDefault()
              const { selectionStart: a, selectionEnd: b, value } = el
              if (e.shiftKey) {
                // 行頭の字下げを1段戻す
                const lineStart = value.lastIndexOf('\n', a - 1) + 1
                if (value.startsWith(TAB, lineStart)) {
                  el.setRangeText('', lineStart, lineStart + TAB.length, 'preserve')
                  update(el.value)
                }
                return
              }
              el.setRangeText(TAB, a, b, 'end')
              update(el.value)
            }
          }}
          onBlur={() => finishCode(obj.id, latest.current)}
        />
      )}
    </div>
  )
}
