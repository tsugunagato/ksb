import { useEditor, type Tool } from '../store/store'
import { addImageFiles, insertChart, insertCode, insertTable, setTool } from '../store/actions'
import { pickFiles } from '../lib/pickFiles'
import { Icon, type IconName } from './Icon'

const TOOLS: { tool: Tool; icon: IconName; label: string; key: string }[] = [
  { tool: 'select', icon: 'cursor', label: '選択', key: 'V' },
  { tool: 'text', icon: 'text', label: 'テキスト', key: 'T' },
  { tool: 'rect', icon: 'rect', label: '四角形', key: 'R' },
  { tool: 'ellipse', icon: 'ellipse', label: '楕円', key: 'O' },
  { tool: 'line', icon: 'line', label: '線・矢印', key: 'L' },
]

export const pickImages = async () => addImageFiles(await pickFiles('image/*', true))

const INSERTS: { icon: IconName; label: string; run: () => unknown }[] = [
  { icon: 'image', label: '画像（I）', run: pickImages },
  { icon: 'table', label: '表', run: insertTable },
  { icon: 'chart', label: 'グラフ', run: insertChart },
  { icon: 'code', label: 'コード', run: insertCode },
]

export function Toolbar() {
  const current = useEditor((s) => s.tool)
  return (
    <nav className="float tools" aria-label="ツール" onPointerDown={(e) => e.stopPropagation()}>
      {TOOLS.map((t) => (
        <button
          key={t.tool}
          className={current === t.tool ? 'is-on' : undefined}
          onClick={() => setTool(t.tool)}
          title={`${t.label}（${t.key}）`}
          aria-pressed={current === t.tool}
        >
          <Icon name={t.icon} />
        </button>
      ))}
      <div className="sep" />
      {INSERTS.map((t) => (
        <button key={t.label} onClick={t.run} title={t.label}>
          <Icon name={t.icon} />
        </button>
      ))}
    </nav>
  )
}
