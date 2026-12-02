import type { ReactNode } from 'react'
import type { ChartObject } from '../../model/types'
import { CHART_COLORS } from '../../model/factory'

/** 目盛りをきりのいい数にする */
const niceScale = (lo: number, hi: number, count = 5) => {
  if (hi === lo) hi = lo + 1
  const raw = (hi - lo) / count
  const mag = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? 10 * mag
  const min = Math.floor(lo / step) * step
  const max = Math.ceil(hi / step) * step
  const ticks: number[] = []
  for (let v = min; v <= max + step / 2; v += step) ticks.push(Math.round(v * 1e6) / 1e6)
  return { min, max, ticks }
}

const fmt = (v: number) => (Math.abs(v) >= 1e4 ? v.toLocaleString('ja-JP') : String(Math.round(v * 100) / 100))

/** 文字幅のおおよその見積もり（全角は1文字ぶん、半角は0.6文字ぶん） */
const textWidth = (s: string, fs: number) => [...s].reduce((w, ch) => w + (ch.charCodeAt(0) > 0xff ? fs : fs * 0.6), 0)

/** 先端（y1 の側）だけ角を丸めた棒。y0 は基準線 */
const barPath = (x: number, y0: number, w: number, y1: number, r: number) => {
  const dir = y1 < y0 ? 1 : -1
  r = Math.min(r, w / 2, Math.abs(y1 - y0))
  const yr = y1 + dir * r
  return `M${x},${y0} V${yr} Q${x},${y1} ${x + r},${y1} H${x + w - r} Q${x + w},${y1} ${x + w},${yr} V${y0} Z`
}

function Legend({ items, fs }: { items: { name: string; color: string }[]; fs: number }) {
  return (
    <div className="chart-legend" style={{ height: fs * 1.8, gap: fs * 1.1 }}>
      {items.map((it, i) => (
        <span key={i} style={{ gap: fs * 0.4 }}>
          <i style={{ width: fs * 0.55, height: fs * 0.55, background: it.color }} />
          {it.name}
        </span>
      ))}
    </div>
  )
}

function Cartesian({ obj, w, h }: { obj: ChartObject; w: number; h: number }) {
  const fs = obj.style.fontSize
  const all = obj.series.flatMap((s) => s.values.slice(0, obj.labels.length))
  const { min, max, ticks } = niceScale(Math.min(0, ...all), Math.max(0, ...all))
  const left = Math.max(...ticks.map((t) => textWidth(fmt(t), fs))) + fs * 0.8
  const top = obj.values ? fs * 1.4 : fs * 0.6
  const bottom = fs * 1.9
  const right = fs * 0.4
  const pw = Math.max(1, w - left - right)
  const ph = Math.max(1, h - top - bottom)
  const y = (v: number) => top + ph - ((v - min) / (max - min)) * ph
  const n = Math.max(1, obj.labels.length)
  const band = pw / n
  const cx = (i: number) => left + band * (i + 0.5)
  const sc = Math.max(1, obj.series.length)
  const marks: ReactNode[] = []

  if (obj.kind === 'bar') {
    const inner = band * 0.72
    const gap = sc > 1 ? Math.min(inner * 0.04, fs * 0.3) : 0
    const bw = (inner - gap * (sc - 1)) / sc
    obj.series.forEach((s, si) =>
      obj.labels.forEach((_, i) => {
        const v = s.values[i] ?? 0
        const x = left + band * i + (band - inner) / 2 + si * (bw + gap)
        marks.push(<path key={`b${si}-${i}`} d={barPath(x, y(0), bw, y(v), Math.min(8, bw / 4))} fill={s.color} />)
        if (obj.values)
          marks.push(
            <text key={`v${si}-${i}`} x={x + bw / 2} y={v >= 0 ? y(v) - fs * 0.35 : y(v) + fs * 1.05} textAnchor="middle" className="chart-val">
              {fmt(v)}
            </text>,
          )
      }),
    )
  } else {
    const sw = Math.max(3, fs * 0.16)
    obj.series.forEach((s, si) => {
      const pts = obj.labels.map((_, i) => `${cx(i)},${y(s.values[i] ?? 0)}`).join(' ')
      marks.push(<polyline key={`l${si}`} points={pts} fill="none" stroke={s.color} strokeWidth={sw} strokeLinejoin="round" strokeLinecap="round" />)
      obj.labels.forEach((_, i) => {
        const v = s.values[i] ?? 0
        marks.push(<circle key={`d${si}-${i}`} cx={cx(i)} cy={y(v)} r={sw * 1.4} fill="#fff" stroke={s.color} strokeWidth={sw} />)
        if (obj.values)
          marks.push(
            <text key={`v${si}-${i}`} x={cx(i)} y={y(v) - fs * 0.6} textAnchor="middle" className="chart-val">
              {fmt(v)}
            </text>,
          )
      })
    })
  }

  return (
    <svg width={w} height={h} className="chart-svg">
      {ticks.map((t) => (
        <g key={t}>
          <line x1={left} x2={left + pw} y1={y(t)} y2={y(t)} className={t === 0 ? 'chart-base' : 'chart-grid'} />
          <text x={left - fs * 0.5} y={y(t)} dy="0.35em" textAnchor="end">
            {fmt(t)}
          </text>
        </g>
      ))}
      {obj.labels.map((l, i) => (
        <text key={i} x={cx(i)} y={top + ph + fs * 1.3} textAnchor="middle">
          {l}
        </text>
      ))}
      {marks}
    </svg>
  )
}

function Pie({ obj, w, h }: { obj: ChartObject; w: number; h: number }) {
  const fs = obj.style.fontSize
  const values = obj.labels.map((_, i) => Math.max(0, obj.series[0]?.values[i] ?? 0))
  const total = values.reduce((a, b) => a + b, 0) || 1
  const r = Math.max(1, Math.min(w, h) / 2 - fs * 0.4)
  const ir = obj.kind === 'donut' ? r * 0.58 : 0
  const cx = w / 2
  const cy = h / 2
  let a0 = -Math.PI / 2
  const at = (a: number, rad: number) => [cx + Math.cos(a) * rad, cy + Math.sin(a) * rad]
  return (
    <svg width={w} height={h} className="chart-svg">
      {values.map((v, i) => {
        const a1 = a0 + (v / total) * Math.PI * 2
        const start = a0
        a0 = a1
        if (v <= 0) return null
        const color = CHART_COLORS[i % CHART_COLORS.length]
        const large = a1 - start > Math.PI ? 1 : 0
        const full = v / total > 0.9999
        const [x0, y0] = at(start, r)
        const [x1, y1] = at(a1, r)
        const [ix0, iy0] = at(a1, ir)
        const [ix1, iy1] = at(start, ir)
        const d = full
          ? `M${cx - r},${cy} a${r},${r} 0 1,0 ${r * 2},0 a${r},${r} 0 1,0 ${-r * 2},0` +
            (ir ? ` M${cx - ir},${cy} a${ir},${ir} 0 1,1 ${ir * 2},0 a${ir},${ir} 0 1,1 ${-ir * 2},0` : '')
          : ir
            ? `M${x0},${y0} A${r},${r} 0 ${large} 1 ${x1},${y1} L${ix0},${iy0} A${ir},${ir} 0 ${large} 0 ${ix1},${iy1} Z`
            : `M${cx},${cy} L${x0},${y0} A${r},${r} 0 ${large} 1 ${x1},${y1} Z`
        const mid = (start + a1) / 2
        const [lx, ly] = at(mid, ir ? (r + ir) / 2 : r * 0.62)
        return (
          <g key={i}>
            <path d={d} fill={color} fillRule="evenodd" stroke="#fff" strokeWidth={Math.max(2, fs * 0.1)} />
            {obj.values && v / total > 0.04 && (
              <text x={lx} y={ly} dy="0.35em" textAnchor="middle" className="chart-pie-val">
                {Math.round((v / total) * 100)}%
              </text>
            )}
          </g>
        )
      })}
    </svg>
  )
}

export function ChartView({ obj }: { obj: ChartObject }) {
  const fs = obj.style.fontSize
  const pie = obj.kind === 'pie' || obj.kind === 'donut'
  const legendItems = pie
    ? obj.labels.map((name, i) => ({ name, color: CHART_COLORS[i % CHART_COLORS.length] }))
    : obj.series.map((s) => ({ name: s.name, color: s.color }))
  const showLegend = obj.legend && legendItems.length > 0
  const lh = showLegend ? fs * 1.8 : 0
  const h = Math.max(1, obj.h - lh)
  return (
    <>
      {showLegend && <Legend items={legendItems} fs={fs} />}
      {pie ? <Pie obj={obj} w={obj.w} h={h} /> : <Cartesian obj={obj} w={obj.w} h={h} />}
    </>
  )
}
