import type { FontFamily } from './fonts'

export const SLIDE_W = 1920
export const SLIDE_H = 1080

// 選べる値の一覧。型はここから作り、読み込み時の確認と AI 向けの説明にも使う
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
  /** 取り消し線 */
  strike: boolean
  color: string
  align: TextAlign
  vAlign: VAlign
  lineHeight: number
}

interface ObjectBase extends Rect {
  id: string
  /** 同じ値を持つオブジェクトは1つのグループとして扱う */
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
  /** highlight.js の言語名。'plaintext' なら色分けしない */
  language: string
  theme: CodeTheme
  fontSize: number
  lineNumbers: boolean
  radius: number
}

export interface TableObject extends ObjectBase {
  type: 'table'
  /** rows[行][列] */
  rows: string[][]
  /** 列の幅の比率（合計 1） */
  cols: number[]
  header: boolean
  headerFill: string
  lineColor: string
  style: TextStyle
}

export type ChartKind = (typeof CHART_KINDS)[number]
/** 項目ごとの割合を表すグラフ（系列ではなく項目に色を付ける） */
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

/** 線の端をつなぐ位置。辺の中点か、相手の向きに合わせて自動で選ぶか */
export type Anchor = (typeof ANCHORS)[number]

export interface LineBind {
  id: string
  anchor: Anchor
}

/**
 * 線・矢印。始点と終点は外接矩形の対角。
 * flipX なら始点が右側、flipY なら始点が下側にある。
 */
export interface LineObject extends ObjectBase {
  type: 'line'
  flipX: boolean
  flipY: boolean
  stroke: string
  strokeWidth: number
  dashed: boolean
  start: LineEnd
  end: LineEnd
  /** 端がつながっているオブジェクト。つながっている間は、相手が動くと線も追いかける */
  startBind?: LineBind
  endBind?: LineBind
}

export type SlideObject = TextObject | ShapeObject | ImageObject | CodeObject | TableObject | ChartObject | LineObject

export interface Slide {
  id: string
  background: string
  objects: SlideObject[]
  notes: string
  /** スライド番号をこのスライドだけ出さない（表紙など）。数には入れる */
  hideNumber: boolean
}

export interface KsbDocument {
  version: 1
  title: string
  width: number
  height: number
  slides: Slide[]
  /** すべてのスライドの右下にページ番号を出す（hideNumber のスライドを除く） */
  slideNumbers: boolean
}

/** どのスライドにあっても、IDでオブジェクトを探す（immer の下書きにもそのまま使える） */
export const findObject = <S extends { objects: { id: string }[] }>(slides: S[], id: string): S['objects'][number] | undefined => {
  for (const s of slides) {
    const o = s.objects.find((x) => x.id === id)
    if (o) return o
  }
}

/** 画像。文書本体とは別に持ち、.ksb の assets/ に入る。中身は Blob のまま持つ（JS のメモリに置かない） */
export interface Asset {
  id: string
  blob: Blob
  url: string
}

/** 保存・読み込みで扱う画像（表示用の URL を持たない） */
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

/** 文字の見た目（色・サイズ・揃え）を持つもの */
export const hasStyle = (o: SlideObject): o is TextObject | ShapeObject | TableObject | ChartObject =>
  hasText(o) || o.type === 'table' || o.type === 'chart'

/** ダブルクリックや Enter で中身を書き換えられるもの（グラフはデータの編集画面を開く） */
export const isEditable = (o: SlideObject): o is TextObject | ShapeObject | CodeObject | TableObject | ChartObject =>
  hasText(o) || o.type === 'code' || o.type === 'table' || o.type === 'chart'

/** 高さが中身で決まるもの（幅だけ変えられる） */
export const isAutoHeight = (o: SlideObject) => o.type === 'text' || o.type === 'code' || o.type === 'table'

/** 線の始点と終点 */
export const lineEnds = (o: LineObject) => {
  const x1 = o.flipX ? o.x + o.w : o.x
  const y1 = o.flipY ? o.y + o.h : o.y
  const x2 = o.flipX ? o.x : o.x + o.w
  const y2 = o.flipY ? o.y : o.y + o.h
  return { x1, y1, x2, y2 }
}

/** 始点と終点から、線の外接矩形と向きを求める */
export const lineBox = (a: { x: number; y: number }, b: { x: number; y: number }) => ({
  x: Math.min(a.x, b.x),
  y: Math.min(a.y, b.y),
  w: Math.abs(b.x - a.x),
  h: Math.abs(b.y - a.y),
  flipX: b.x < a.x,
  flipY: b.y < a.y,
})
