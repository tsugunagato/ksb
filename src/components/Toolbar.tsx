import { useEditor, type Tool } from '../store/store'
import { insertChart, insertCode, insertTable, pickImages, setTool } from '../store/actions'
import { Icon, type IconName } from './Icon'
import { PillButton } from './PillButton'

const TOOLS: { tool: Tool; icon: IconName; label: string; key: string }[] = [
  { tool: 'select', icon: 'cursor', label: '選択', key: 'V' },
  { tool: 'text', icon: 'text', label: 'テキストを挿入', key: 'T' },
  { tool: 'rect', icon: 'rect', label: '四角形を描く', key: 'R' },
  { tool: 'ellipse', icon: 'ellipse', label: '楕円を描く', key: 'O' },
  { tool: 'line', icon: 'line', label: '線・矢印を描く', key: 'L' },
]

const INSERTS: { icon: IconName; label: string; key?: string; run: () => unknown }[] = [
  { icon: 'image', label: '画像を挿入', key: 'I', run: pickImages },
  { icon: 'table', label: '表を挿入', run: insertTable },
  { icon: 'chart', label: 'グラフを挿入', run: insertChart },
  { icon: 'code', label: 'コードブロックを挿入', run: insertCode },
]

export function Toolbar() {
  const current = useEditor((s) => s.tool)
  return (
    <nav className="float tools" aria-label="ツール" onPointerDown={(e) => e.stopPropagation()}>
      {TOOLS.map((t) => (
        <PillButton
          key={t.tool}
          dir="right"
          label={t.label}
          kbd={t.key}
          on={current === t.tool}
          aria-pressed={current === t.tool}
          onClick={() => setTool(t.tool)}
        >
          <Icon name={t.icon} />
        </PillButton>
      ))}
      <div className="sep" />
      {INSERTS.map((t) => (
        <PillButton key={t.label} dir="right" label={t.label} kbd={t.key} onClick={t.run}>
          <Icon name={t.icon} />
        </PillButton>
      ))}
    </nav>
  )
}
