import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { Draft } from 'immer'
import type {
  ChartKind, ChartObject, CodeObject, ImageObject, LineEnd, LineObject, SlideObject, TableObject, TextAlign, TextStyle, VAlign,
} from '../model/types'
import { TEXT_ALIGNS, V_ALIGNS, hasStyle, isAutoHeight, isShape, isPieKind } from '../model/types'
import { SWATCHES } from '../model/factory'
import { FONT_KINDS, FONTS, fontCss, type FontFamily, type FontKind } from '../model/fonts'
import { loadFontPreviews } from '../lib/webFonts'
import { LANGUAGES } from '../lib/highlight'
import { boundsOf } from '../lib/geometry'
import { beginTx, currentSlide, endTx, joinTx, useEditor } from '../store/store'
import {
  addTableCol, addTableRow, align, deleteSelection, deleteSlide, distribute, duplicateSelection, duplicateSlide,
  groupSelection, moveLayer, removeTableCol, removeTableRow, setSlideNumbers, ungroupSelection, updateOne, updateSelected,
  updateSlide, type AlignKind,
} from '../store/actions'
import { Icon, type IconName } from './Icon'

// ── 小さな部品 ──

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="ctx-sec">
      <h4>{title}</h4>
      {children}
    </div>
  )
}

function IconButton({ icon, title, onClick, on }: { icon: IconName; title: string; onClick: () => void; on?: boolean }) {
  return (
    <button className={on ? 'is-on' : undefined} onClick={onClick} title={title} aria-pressed={on}>
      <Icon name={icon} size={16} />
    </button>
  )
}

/** Enter か フォーカスを外したときに確定。↑↓で step ずつ、Shift で10倍ずつ */
/** 押したまま横に動かすと値が変わる距離（px）。Shift で10倍 */
const SCRUB_PX = 2

function NumberField({ label, value, onCommit, disabled, step = 1, stepper = false }: {
  label: string
  value: number
  onCommit: (v: number) => void
  disabled?: boolean
  step?: number
  /** − と ＋ のボタンを付ける */
  stepper?: boolean
}) {
  // step の桁に丸める（0.1 なら小数1桁）
  const digits = step < 1 ? String(step).split('.')[1].length : 0
  const snap = (v: number) => Number((Math.round(v / step) * step).toFixed(digits))
  // 打ちかけの文字。確定したら捨てて、保存された値（丸めや下限を通った値）を見せる
  const [draft, setDraft] = useState<string | null>(null)
  const commit = (v: string) => {
    const n = Number(v)
    if (Number.isFinite(n) && snap(n) !== snap(value)) onCommit(snap(n))
    setDraft(null)
  }
  const nudge = (steps: number) => {
    setDraft(null)
    onCommit(snap(value + steps * step))
  }

  // 欄を押したまま横に動かすと値を変える。動かさずに離したら、ふつうに入力する
  const stopScrub = useRef<(() => void) | null>(null)
  // 動かしている途中で欄が消えても（選択が変わったなど）、ドラッグを閉じる
  useEffect(() => () => stopScrub.current?.(), [])
  const onPointerDown = (e: React.PointerEvent<HTMLLabelElement>) => {
    const input = e.currentTarget.querySelector('input')!
    if (disabled || e.button !== 0 || (e.target as Element).closest('button')) return
    if (document.activeElement === input) {
      // 入力中にラベルを押してもフォーカスを外さない（入力欄の中はふつうに選択できる）
      if (e.target !== input) e.preventDefault()
      return
    }
    e.preventDefault()
    const area = e.currentTarget
    area.setPointerCapture(e.pointerId)
    let originX = e.clientX
    let origin = value
    let shift = e.shiftKey
    let scrubbing = false
    let last = origin
    const move = (ev: PointerEvent) => {
      // Shift を押した・離したときは、そこを起点に測り直す（それまでの距離が10倍されて跳ばないように）
      if (ev.shiftKey !== shift) {
        shift = ev.shiftKey
        originX = ev.clientX
        origin = last
      }
      const dx = ev.clientX - originX
      if (!scrubbing && Math.abs(dx) < 3) return
      if (!scrubbing) beginTx()
      scrubbing = true
      const v = snap(origin + Math.round(dx / SCRUB_PX) * step * (shift ? 10 : 1))
      if (v !== last) joinTx(() => onCommit((last = v)))
    }
    const stop = () => {
      stopScrub.current = null
      area.removeEventListener('pointermove', move)
      area.removeEventListener('lostpointercapture', up)
      if (scrubbing) endTx()
    }
    const up = () => {
      const scrubbed = scrubbing
      stop()
      if (!scrubbed) {
        input.focus()
        input.select()
      }
    }
    stopScrub.current = stop
    area.addEventListener('pointermove', move)
    // 離したとき・取り消されたとき・捕まえが外れたときのどれでも1回だけ来る
    area.addEventListener('lostpointercapture', up)
  }

  return (
    <label className={`num${disabled ? ' is-disabled' : ''}${stepper ? ' has-stepper' : ''}`} onPointerDown={onPointerDown}
      // ラベルを押すと入力欄にフォーカスが移るが、それは押したまま動かさなかったときだけ自分で行う
      onClick={(e) => !(e.target as Element).closest('button') && e.preventDefault()}
    >
      <span>{label}</span>
      {stepper && <button type="button" className="step" aria-label={`${label}を下げる`} disabled={disabled} onClick={() => nudge(-1)}><Icon name="minus" size={12} /></button>}
      <input
        aria-label={label}
        value={draft ?? String(snap(value))}
        inputMode={step < 1 ? 'decimal' : 'numeric'}
        disabled={disabled}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={(e) => commit(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur()
          if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault()
            nudge((e.shiftKey ? 10 : 1) * (e.key === 'ArrowUp' ? 1 : -1))
          }
        }}
      />
      {stepper && <button type="button" className="step" aria-label={`${label}を上げる`} disabled={disabled} onClick={() => nudge(1)}><Icon name="plus" size={12} /></button>}
    </label>
  )
}

function Toggle({ label, on, onChange }: { label: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <button className={`toggle${on ? ' is-on' : ''}`} role="switch" aria-checked={on} onClick={() => onChange(!on)}>
      <span>{label}</span>
      <i />
    </button>
  )
}

function Seg<T extends string>({ value, options, onPick }: { value: T; options: { v: T; label: string }[]; onPick: (v: T) => void }) {
  return (
    <div className="seg">
      {options.map((o) => (
        <button key={o.v} className={value === o.v ? 'is-on' : undefined} onClick={() => onPick(o.v)}>
          {o.label}
        </button>
      ))}
    </div>
  )
}

function Swatches({ value, onPick, allowTransparent = true }: { value: string; onPick: (c: string) => void; allowTransparent?: boolean }) {
  const list = allowTransparent ? SWATCHES : SWATCHES.filter((c) => c !== 'transparent')
  return (
    <div className="colors">
      {list.map((c) => (
        <button
          key={c}
          className={`swatch${c.toLowerCase() === value.toLowerCase() ? ' on' : ''}${c === 'transparent' ? ' is-none' : ''}`}
          style={{ background: c }}
          title={c === 'transparent' ? 'なし' : c}
          onClick={() => onPick(c)}
        />
      ))}
      <label className="swatch more" title="ほかの色">
        <Icon name="plus" size={14} />
        <input type="color" aria-label="ほかの色" value={value.startsWith('#') ? value : '#000000'} onChange={(e) => onPick(e.target.value)} />
      </label>
    </div>
  )
}

const KIND_ORDER = Object.keys(FONT_KINDS) as FontKind[]

/** 書体の一覧。対応するブラウザでは、名前をそれぞれの書体で見せる */
function FontPicker({ value, onPick }: { value: FontFamily; onPick: (f: FontFamily) => void }) {
  return (
    <label className="select font-select">
      <span>書体</span>
      <select
        value={value}
        style={{ fontFamily: fontCss(value) }}
        onPointerDown={loadFontPreviews}
        onFocus={loadFontPreviews}
        onChange={(e) => onPick(e.target.value as FontFamily)}
      >
        {KIND_ORDER.map((kind) => (
          <optgroup key={kind} label={FONT_KINDS[kind].label}>
            {FONTS.filter((f) => f.kind === kind).map((f) => (
              <option key={f.family} value={f.family} style={{ fontFamily: fontCss(f.family) }}>
                {f.label}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
      <Icon name="chevron" size={14} />
    </label>
  )
}

// ── 選択中のオブジェクト ──

const ALIGNS: { kind: AlignKind; icon: IconName; label: string }[] = [
  { kind: 'left', icon: 'al-l', label: '左揃え' },
  { kind: 'hcenter', icon: 'al-c', label: '左右中央' },
  { kind: 'right', icon: 'al-r', label: '右揃え' },
  { kind: 'top', icon: 'al-t', label: '上揃え' },
  { kind: 'vcenter', icon: 'al-m', label: '上下中央' },
  { kind: 'bottom', icon: 'al-b', label: '下揃え' },
]

const TYPE_LABEL: Record<SlideObject['type'], { label: string; icon: IconName }> = {
  text: { label: 'テキスト', icon: 'text' },
  rect: { label: '四角形', icon: 'rect' },
  ellipse: { label: '楕円', icon: 'ellipse' },
  image: { label: '画像', icon: 'image' },
  code: { label: 'コード', icon: 'code' },
  table: { label: '表', icon: 'table' },
  chart: { label: 'グラフ', icon: 'chart' },
  line: { label: '線', icon: 'line' },
}

const TEXT_ALIGN_LABEL: Record<TextAlign, string> = { left: '左寄せ', center: '中央寄せ', right: '右寄せ' }
const V_ALIGN_LABEL: Record<VAlign, string> = { top: '上', middle: '上下中央', bottom: '下' }

const setTextStyle = (fn: (s: Draft<TextStyle>) => void) =>
  updateSelected((o) => {
    if (hasStyle(o)) fn(o.style)
  })

// ── 種類ごとの設定 ──

const FITS: { v: ImageObject['fit']; label: string }[] = [
  { v: 'cover', label: '枠いっぱい' },
  { v: 'contain', label: '全体を表示' },
]

const ENDS: { v: LineEnd; label: string }[] = [
  { v: 'none', label: 'なし' },
  { v: 'arrow', label: '矢印' },
  { v: 'dot', label: '点' },
]

function LineSection({ obj }: { obj: LineObject }) {
  return (
    <>
      <Section title="線">
        <Swatches value={obj.stroke} allowTransparent={false} onPick={(c) => updateOne(obj.id, obj.type, (o) => { o.stroke = c })} />
        <div className="text-row">
          <div className="nums one">
            <NumberField label="太さ" value={obj.strokeWidth} onCommit={(v) => updateOne(obj.id, obj.type, (o) => { o.strokeWidth = Math.max(1, v) })} />
          </div>
        </div>
        <Toggle label="破線" on={obj.dashed} onChange={(v) => updateOne(obj.id, obj.type, (o) => { o.dashed = v })} />
      </Section>
      <Section title="始点">
        <Seg value={obj.start} options={ENDS} onPick={(v) => updateOne(obj.id, obj.type, (o) => { o.start = v })} />
      </Section>
      <Section title="終点">
        <Seg value={obj.end} options={ENDS} onPick={(v) => updateOne(obj.id, obj.type, (o) => { o.end = v })} />
      </Section>
    </>
  )
}

function CodeSection({ obj }: { obj: CodeObject }) {
  return (
    <Section title="コード">
      <label className="select">
        <span>言語</span>
        <select value={obj.language} onChange={(e) => updateOne(obj.id, obj.type, (o) => { o.language = e.target.value })}>
          {LANGUAGES.map((l) => (
            <option key={l.id} value={l.id}>
              {l.label}
            </option>
          ))}
        </select>
        <Icon name="chevron" size={14} />
      </label>
      <Seg
        value={obj.theme}
        options={[{ v: 'dark', label: 'ダーク' }, { v: 'light', label: 'ライト' }]}
        onPick={(v) => updateOne(obj.id, obj.type, (o) => { o.theme = v })}
      />
      <div className="nums" style={{ marginTop: 8 }}>
        <NumberField label="pt" stepper value={obj.fontSize} onCommit={(v) => updateOne(obj.id, obj.type, (o) => { o.fontSize = Math.max(8, v) })} />
        <NumberField label="R" value={obj.radius} onCommit={(v) => updateOne(obj.id, obj.type, (o) => { o.radius = Math.max(0, v) })} />
      </div>
      <Toggle label="行番号" on={obj.lineNumbers} onChange={(v) => updateOne(obj.id, obj.type, (o) => { o.lineNumbers = v })} />
    </Section>
  )
}

function Stepper({ label, count, onAdd, onRemove }: { label: string; count: number; onAdd: () => void; onRemove: () => void }) {
  return (
    <div className="stepper">
      <span>{label}</span>
      <button onClick={onRemove} disabled={count <= 1} title={`${label}を減らす`}>
        <Icon name="minus" size={14} />
      </button>
      <b>{count}</b>
      <button onClick={onAdd} title={`${label}を増やす`}>
        <Icon name="plus" size={14} />
      </button>
    </div>
  )
}

function TableSection({ obj }: { obj: TableObject }) {
  return (
    <Section title="表">
      <div className="steppers">
        <Stepper label="行" count={obj.rows.length} onAdd={() => addTableRow(obj.id)} onRemove={() => removeTableRow(obj.id)} />
        <Stepper label="列" count={obj.cols.length} onAdd={() => addTableCol(obj.id)} onRemove={() => removeTableCol(obj.id)} />
      </div>
      <Toggle label="1行目を見出しにする" on={obj.header} onChange={(v) => updateOne(obj.id, obj.type, (o) => { o.header = v })} />
      {obj.header && (
        <div style={{ marginTop: 8 }}>
          <Swatches value={obj.headerFill} onPick={(c) => updateOne(obj.id, obj.type, (o) => { o.headerFill = c })} />
        </div>
      )}
      <p className="hint">ダブルクリックでセルを編集。Tab で次のセル、Enter で下のセル</p>
    </Section>
  )
}

const KINDS: { v: ChartKind; label: string }[] = [
  { v: 'bar', label: '棒' },
  { v: 'line', label: '折れ線' },
  { v: 'pie', label: '円' },
  { v: 'donut', label: 'ドーナツ' },
]

function ChartSection({ obj }: { obj: ChartObject }) {
  return (
    <Section title="グラフ">
      <Seg value={obj.kind} options={KINDS} onPick={(v) => updateOne(obj.id, obj.type, (o) => { o.kind = v })} />
      <button className="wide-btn" onClick={() => useEditor.setState({ modal: { kind: 'chart', id: obj.id } })}>
        <Icon name="table" size={15} />
        データを編集
      </button>
      <Toggle label="凡例" on={obj.legend} onChange={(v) => updateOne(obj.id, obj.type, (o) => { o.legend = v })} />
      <Toggle label={isPieKind(obj.kind) ? '割合を表示' : '数値を表示'} on={obj.values} onChange={(v) => updateOne(obj.id, obj.type, (o) => { o.values = v })} />
    </Section>
  )
}

function ObjectPanel({ objs }: { objs: SlideObject[] }) {
  const first = objs[0]
  const box = boundsOf(objs)
  const multi = objs.length > 1
  const grouped = objs.some((o) => o.groupId)
  const shapes = objs.filter(isShape)
  const textObj = objs.find(hasStyle)
  const oneGroup = multi && objs.every((o) => o.groupId && o.groupId === first.groupId)
  const head = !multi
    ? TYPE_LABEL[first.type]
    : { label: oneGroup ? 'グループ' : `${objs.length}個を選択中`, icon: 'group' as IconName }

  const moveTo = (axis: 'x' | 'y', v: number) =>
    updateSelected((o) => {
      o[axis] += v - box[axis]
    })

  return (
    <>
      <div className="ctx-head">
        <span className="badge">
          <Icon name={head.icon} size={14} />
        </span>
        <b>{head.label}</b>
        <span className="dim">
          {Math.round(box.w)} × {Math.round(box.h)}
        </span>
      </div>

      <Section title="揃える">
        <div className="icon-grid">
          {ALIGNS.slice(0, 3).map((a) => <IconButton key={a.kind} icon={a.icon} title={a.label} onClick={() => align(a.kind)} />)}
          <IconButton icon="dist-h" title="左右に等間隔（3つ以上）" onClick={() => distribute('x')} />
          {ALIGNS.slice(3).map((a) => <IconButton key={a.kind} icon={a.icon} title={a.label} onClick={() => align(a.kind)} />)}
          <IconButton icon="dist-v" title="上下に等間隔（3つ以上）" onClick={() => distribute('y')} />
        </div>
      </Section>

      <Section title="位置とサイズ">
        <div className="nums">
          <NumberField label="X" value={box.x} onCommit={(v) => moveTo('x', v)} />
          <NumberField label="Y" value={box.y} onCommit={(v) => moveTo('y', v)} />
          <NumberField label="W" value={box.w} disabled={multi} onCommit={(v) => updateSelected((o) => { o.w = Math.max(8, v) })} />
          <NumberField label="H" value={box.h} disabled={multi || isAutoHeight(first)} onCommit={(v) => updateSelected((o) => { o.h = Math.max(8, v) })} />
        </div>
      </Section>

      {shapes.length > 0 && (
        <Section title="塗り">
          <Swatches value={shapes[0].fill} onPick={(c) => updateSelected((o) => { if (isShape(o)) o.fill = c })} />
        </Section>
      )}

      {!multi && (first.type === 'rect' || first.type === 'image') && (
        <Section title="角丸">
          <div className="nums one">
            <NumberField label="R" value={first.radius} onCommit={(v) => updateSelected((o) => { if (o.type === 'rect' || o.type === 'image') o.radius = Math.max(0, v) })} />
          </div>
        </Section>
      )}

      {!multi && first.type === 'image' && (
        <Section title="画像の収め方">
          <Seg value={first.fit} options={FITS} onPick={(v) => updateOne(first.id, 'image', (o) => { o.fit = v })} />
        </Section>
      )}

      {!multi && first.type === 'line' && <LineSection obj={first} />}
      {!multi && first.type === 'code' && <CodeSection obj={first} />}
      {!multi && first.type === 'table' && <TableSection obj={first} />}
      {!multi && first.type === 'chart' && <ChartSection obj={first} />}

      {textObj && (
        <Section title="文字">
          <FontPicker value={textObj.style.fontFamily} onPick={(f) => setTextStyle((s) => { s.fontFamily = f })} />
          <div style={{ marginTop: 8 }}>
            <Swatches value={textObj.style.color} allowTransparent={false} onPick={(c) => setTextStyle((s) => { s.color = c })} />
          </div>
          <div className={textObj.type === 'chart' ? 'nums one' : 'nums size-row'} style={{ marginTop: 8 }}>
            <NumberField label="pt" stepper value={textObj.style.fontSize} onCommit={(v) => setTextStyle((s) => { s.fontSize = Math.max(8, v) })} />
            {textObj.type !== 'chart' && (
              <NumberField label="行間" step={0.1} value={textObj.style.lineHeight} onCommit={(v) => setTextStyle((s) => { s.lineHeight = Math.min(3, Math.max(0.8, v)) })} />
            )}
          </div>
          {textObj.type !== 'chart' && (
            <>
              <div className="seg">
                <IconButton icon="bold" title="太字" on={textObj.style.fontWeight >= 700} onClick={() => setTextStyle((s) => { s.fontWeight = textObj.style.fontWeight >= 700 ? 500 : 700 })} />
                <IconButton icon="italic" title="斜体" on={textObj.style.italic} onClick={() => setTextStyle((s) => { s.italic = !textObj.style.italic })} />
                <IconButton icon="strike" title="取り消し線" on={textObj.style.strike} onClick={() => setTextStyle((s) => { s.strike = !textObj.style.strike })} />
              </div>
              <div className="seg">
                {TEXT_ALIGNS.map((a) => (
                  <IconButton key={a} icon={`tx-${a[0]}` as IconName} title={TEXT_ALIGN_LABEL[a]} on={textObj.style.align === a} onClick={() => setTextStyle((s) => { s.align = a })} />
                ))}
                {shapes.length > 0 &&
                  V_ALIGNS.map((v) => (
                    <IconButton key={v} icon={`va-${v[0]}` as IconName} title={V_ALIGN_LABEL[v]} on={textObj.style.vAlign === v} onClick={() => setTextStyle((s) => { s.vAlign = v })} />
                  ))}
              </div>
            </>
          )}
        </Section>
      )}

      <Section title="重なりとグループ">
        <div className="icon-grid">
          <IconButton icon="front" title="最前面へ（⇧⌘]）" onClick={() => moveLayer('front')} />
          <IconButton icon="back" title="最背面へ（⇧⌘[）" onClick={() => moveLayer('back')} />
          {grouped ? (
            <IconButton icon="ungroup" title="グループ解除（⇧⌘G）" onClick={ungroupSelection} />
          ) : (
            <IconButton icon="group" title="グループ化（⌘G）" onClick={groupSelection} />
          )}
          <IconButton icon="copy" title="複製（⌘D）" onClick={duplicateSelection} />
          <IconButton icon="trash" title="削除（Delete）" onClick={deleteSelection} />
        </div>
      </Section>
    </>
  )
}

// ── 何も選んでいないとき：スライドの設定 ──

function SlidePanel() {
  const slide = useEditor((s) => currentSlide(s))
  const slideNumbers = useEditor((s) => s.doc.slideNumbers)
  const index = useEditor((s) => s.doc.slides.findIndex((x) => x.id === s.slideId))
  const total = useEditor((s) => s.doc.slides.length)

  return (
    <>
      <div className="ctx-head">
        <span className="badge">
          <Icon name="template" size={14} />
        </span>
        <b>スライド</b>
        <span className="dim">
          {index + 1} / {total}
        </span>
      </div>
      <Section title="背景">
        <Swatches value={slide.background} allowTransparent={false} onPick={(c) => updateSlide((s) => { s.background = c })} />
      </Section>
      <Section title="スライド番号">
        <Toggle label="すべてのスライドに付ける" on={slideNumbers} onChange={setSlideNumbers} />
        {slideNumbers && <Toggle label="このスライドでは隠す" on={slide.hideNumber} onChange={(v) => updateSlide((s) => { s.hideNumber = v })} />}
      </Section>
      <Section title="発表者ノート">
        {/* スライドか、元に戻すなどでノートが変わったら作り直す（前のスライドのノートを一瞬でも見せない） */}
        <textarea
          key={`${slide.id}:${slide.notes}`}
          className="notes"
          defaultValue={slide.notes}
          placeholder="話す内容のメモ。発表者ビューに表示されます"
          onBlur={(e) => {
            const notes = e.target.value
            if (notes !== slide.notes) updateSlide((s) => { s.notes = notes }, slide.id)
          }}
        />
      </Section>
      <Section title="スライドの操作">
        <div className="action-row">
          <button onClick={() => duplicateSlide(slide.id)}>
            <Icon name="copy" size={16} />
            複製
          </button>
          <button className="is-danger" onClick={() => deleteSlide(slide.id)}>
            <Icon name="trash" size={16} />
            削除
          </button>
        </div>
      </Section>
    </>
  )
}

export function ContextPanel() {
  const slide = useEditor((s) => currentSlide(s))
  const selection = useEditor((s) => s.selection)
  const objs = slide.objects.filter((o) => selection.includes(o.id))
  return (
    <aside className="float ctx" aria-label="設定" onPointerDown={(e) => e.stopPropagation()}>
      {objs.length ? <ObjectPanel objs={objs} /> : <SlidePanel />}
    </aside>
  )
}
