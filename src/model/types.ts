import type { FontFamily } from './fonts'

export const SLIDE_W = 1920
export const SLIDE_H = 1080

export const TEXT_ALIGNS = ['left', 'center', 'right'] as const
export const V_ALIGNS = ['top', 'middle', 'bottom'] as const
export const IMAGE_FITS = ['cover', 'contain'] as const
export const CODE_THEMES = ['dark', 'light'] as const
export const CHART_KINDS = ['bar', 'line', 'pie', 'donut'] as const
export const LINE_ENDS = ['none', 'arrow', 'dot'] as const
export const ANCHORS = ['n', 'e', 's', 'w', 'auto'] as const

export type TextAlign = (typeof TEXT_ALIGNS)[number]
export type VAlign = (typeof V_ALIGNS)[number]

export interface TextStyle {
  fontFamily: FontFamily
  fontSize: number
  fontWeight: number
  italic: boolean
  strike: boolean
  color: string
  align: TextAlign
  vAlign: VAlign
  lineHeight: number
}

interface ObjectBase extends Rect {
  id: string
  groupId?: string
}

export interface TextObject extends ObjectBase {
  type: 'text'
  text: string
  style: TextStyle
}

export interface ShapeObject extends ObjectBase {
  type: 'rect' | 'ellipse'
  fill: string
  stroke: string | null
  strokeWidth: number
  radius: number
  text: string
  style: TextStyle
}

export interface ImageObject extends ObjectBase {
  type: 'image'
  assetId: string
  fit: (typeof IMAGE_FITS)[number]
  radius: number
}

export type CodeTheme = (typeof CODE_THEMES)[number]

export interface CodeObject extends ObjectBase {
  type: 'code'
  code: string
  language: string
  theme: CodeTheme
  fontSize: number
  lineNumbers: boolean
  radius: number
}

export interface TableObject extends ObjectBase {
  type: 'table'
  rows: string[][]
  cols: number[]
  header: boolean
  headerFill: string
  lineColor: string
  style: TextStyle
}

export type ChartKind = (typeof CHART_KINDS)[number]
export const isPieKind = (k: ChartKind) => k === 'pie' || k === 'donut'

interface ChartSeries {
  name: string
  color: string
  values: number[]
}

export interface ChartObject extends ObjectBase {
  type: 'chart'
  kind: ChartKind
  labels: string[]
  series: ChartSeries[]
  legend: boolean
  values: boolean
  style: TextStyle
}

export type LineEnd = (typeof LINE_ENDS)[number]

export type Anchor = (typeof ANCHORS)[number]

export interface LineBind {
  id: string
  anchor: Anchor
}

export interface LineObject extends ObjectBase {
  type: 'line'
  flipX: boolean
  flipY: boolean
  stroke: string
  strokeWidth: number
  dashed: boolean
  start: LineEnd
  end: LineEnd
  startBind?: LineBind
  endBind?: LineBind
}

export type SlideObject = TextObject | ShapeObject | ImageObject | CodeObject | TableObject | ChartObject | LineObject

export interface Slide {
  id: string
  background: string
  objects: SlideObject[]
  notes: string
  hideNumber: boolean
}

export interface KsbDocument {
  version: 1
  title: string
  width: number
  height: number
  slides: Slide[]
  slideNumbers: boolean
}

export const findObject = <S extends { objects: { id: string }[] }>(slides: S[], id: string): S['objects'][number] | undefined => {
  for (const s of slides) {
    const o = s.objects.find((x) => x.id === id)
    if (o) return o
  }
}

export interface Asset {
  id: string
  blob: Blob
  url: string
}

export type RawAsset = Omit<Asset, 'url'>

export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

export const hasText = (o: SlideObject): o is TextObject | ShapeObject =>
  o.type === 'text' || o.type === 'rect' || o.type === 'ellipse'

export const isShape = (o: SlideObject): o is ShapeObject => o.type === 'rect' || o.type === 'ellipse'

export const hasStyle = (o: SlideObject): o is TextObject | ShapeObject | TableObject | ChartObject =>
  hasText(o) || o.type === 'table' || o.type === 'chart'

export const isEditable = (o: SlideObject): o is TextObject | ShapeObject | CodeObject | TableObject | ChartObject =>
  hasText(o) || o.type === 'code' || o.type === 'table' || o.type === 'chart'

export const isAutoHeight = (o: SlideObject) => o.type === 'text' || o.type === 'code' || o.type === 'table'

export const lineEnds = (o: LineObject) => {
  const x1 = o.flipX ? o.x + o.w : o.x
  const y1 = o.flipY ? o.y + o.h : o.y
  const x2 = o.flipX ? o.x : o.x + o.w
  const y2 = o.flipY ? o.y : o.y + o.h
  return { x1, y1, x2, y2 }
}

export const lineBox = (a: { x: number; y: number }, b: { x: number; y: number }) => ({
  x: Math.min(a.x, b.x),
  y: Math.min(a.y, b.y),
  w: Math.abs(b.x - a.x),
  h: Math.abs(b.y - a.y),
  flipX: b.x < a.x,
  flipY: b.y < a.y,
})
