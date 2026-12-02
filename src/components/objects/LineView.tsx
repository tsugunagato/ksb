import type { LineEnd, LineObject } from '../../model/types'
import { lineEnds } from '../../model/types'

/** 端の飾りの大きさ（線の太さに比例） */
const arrowSize = (sw: number) => Math.max(14, sw * 3.2)

/** 端の飾りのぶんだけ線を縮める量 */
const inset = (end: LineEnd, sw: number) => (end === 'arrow' ? arrowSize(sw) * 0.8 : 0)

function EndMark({ kind, x, y, angle, sw, color }: { kind: LineEnd; x: number; y: number; angle: number; sw: number; color: string }) {
  if (kind === 'none') return null
  if (kind === 'dot') return <circle cx={x} cy={y} r={sw * 1.6} fill={color} />
  const s = arrowSize(sw)
  const a = angle + Math.PI
  const p = (da: number, len: number) => `${x + Math.cos(a + da) * len},${y + Math.sin(a + da) * len}`
  return <polygon points={`${x},${y} ${p(0.45, s)} ${p(-0.45, s)}`} fill={color} stroke={color} strokeWidth={sw * 0.5} strokeLinejoin="round" />
}

/** 線・矢印。座標はオブジェクトの左上を原点にして描く */
export function LineView({ obj }: { obj: LineObject }) {
  const { x1, y1, x2, y2 } = lineEnds(obj)
  const ax = x1 - obj.x
  const ay = y1 - obj.y
  const bx = x2 - obj.x
  const by = y2 - obj.y
  const angle = Math.atan2(by - ay, bx - ax)
  const len = Math.hypot(bx - ax, by - ay)
  const sw = obj.strokeWidth
  const cut = (d: number) => (len > 0 ? Math.min(d, len / 2) / len : 0)
  const s0 = cut(inset(obj.start, sw))
  const s1 = cut(inset(obj.end, sw))
  const lx0 = ax + (bx - ax) * s0
  const ly0 = ay + (by - ay) * s0
  const lx1 = bx - (bx - ax) * s1
  const ly1 = by - (by - ay) * s1
  return (
    <svg className="line-svg" width={Math.max(1, obj.w)} height={Math.max(1, obj.h)}>
      <line className="line-hit" x1={ax} y1={ay} x2={bx} y2={by} strokeWidth={Math.max(sw, 24)} />
      <line
        x1={lx0}
        y1={ly0}
        x2={lx1}
        y2={ly1}
        stroke={obj.stroke}
        strokeWidth={sw}
        strokeLinecap={obj.dashed ? 'butt' : 'round'}
        strokeDasharray={obj.dashed ? `${sw * 3} ${sw * 2.2}` : undefined}
      />
      <EndMark kind={obj.start} x={ax} y={ay} angle={angle + Math.PI} sw={sw} color={obj.stroke} />
      <EndMark kind={obj.end} x={bx} y={by} angle={angle} sw={sw} color={obj.stroke} />
    </svg>
  )
}
