import type {
  ChartKind, ChartObject, CodeObject, ImageObject, KsbDocument, LineObject, ShapeObject, Slide, SlideObject, TableObject,
  TextObject, TextStyle,
} from './types'
import { SLIDE_H, SLIDE_W, lineBox } from './types'
import { DEFAULT_FONT, NUMBER_FONT } from './fonts'

export const uid = () => crypto.randomUUID().slice(0, 8)

export const PALETTE = {
  ink: '#1D1B26',
  muted: '#7B7887',
  accent: '#6E56CF',
  soft: '#F3F0FF',
  pink: '#F0457A',
  white: '#FFFFFF',
}

export const SWATCHES = [
  '#1D1B26', '#7B7887', '#D9D7E0', '#FFFFFF',
  '#6E56CF', '#F3F0FF', '#F0457A', '#FFE4EC',
  '#F5B94E', '#4FC48B', '#3B82F6', 'transparent',
]

/** グラフの系列に順番に使う色 */
export const CHART_COLORS = ['#6E56CF', '#F0457A', '#F5B94E', '#4FC48B', '#3B82F6', '#A99BEB', '#7B7887']
/** i 番目の系列（円グラフなら項目）の既定の色。色が足りなければ最初から繰り返す */
export const chartColor = (i: number) => CHART_COLORS[i % CHART_COLORS.length]

/** ページ番号を置く枠（右下）と文字。編集画面・発表・PDF・PowerPoint で共通 */
export const SLIDE_NUMBER = {
  x: SLIDE_W - 64 - 240,
  y: SLIDE_H - 40 - 36,
  w: 240,
  h: 36,
  fontFamily: NUMBER_FONT,
  fontSize: 24,
  fontWeight: 500,
  color: PALETTE.muted,
} as const

export const textStyle = (patch: Partial<TextStyle> = {}): TextStyle => ({
  fontFamily: DEFAULT_FONT,
  fontSize: 40,
  fontWeight: 500,
  italic: false,
  strike: false,
  color: PALETTE.ink,
  align: 'left',
  vAlign: 'top',
  lineHeight: 1.5,
  ...patch,
})

export const createText = (x: number, y: number, patch: Partial<TextObject> = {}): TextObject => ({
  id: uid(),
  type: 'text',
  x,
  y,
  w: 800,
  h: 60,
  text: '',
  style: textStyle(),
  ...patch,
})

export const createShape = (
  type: 'rect' | 'ellipse',
  x: number,
  y: number,
  w = 400,
  h = 300,
  patch: Partial<ShapeObject> = {},
): ShapeObject => ({
  id: uid(),
  type,
  x,
  y,
  w,
  h,
  fill: PALETTE.soft,
  stroke: null,
  strokeWidth: 0,
  radius: type === 'rect' ? 24 : 0,
  text: '',
  style: textStyle({ align: 'center', vAlign: 'middle', fontSize: 36, fontWeight: 700 }),
  ...patch,
})

export const createImage = (assetId: string, x: number, y: number, w: number, h: number): ImageObject => ({
  id: uid(),
  type: 'image',
  assetId,
  x,
  y,
  w,
  h,
  fit: 'cover',
  radius: 0,
})

export const createCode = (x: number, y: number, patch: Partial<CodeObject> = {}): CodeObject => ({
  id: uid(),
  type: 'code',
  x,
  y,
  w: 1100,
  h: 300,
  code: 'function greet(name) {\n  return `こんにちは、${name}`\n}',
  language: 'javascript',
  theme: 'dark',
  fontSize: 30,
  lineNumbers: false,
  radius: 20,
  ...patch,
})

export const createTable = (x: number, y: number, rows = 4, cols = 3, patch: Partial<TableObject> = {}): TableObject => ({
  id: uid(),
  type: 'table',
  x,
  y,
  w: 1200,
  h: 320,
  rows: Array.from({ length: rows }, (_, r) =>
    Array.from({ length: cols }, (_, c) => (r === 0 ? `見出し${c + 1}` : '')),
  ),
  cols: Array.from({ length: cols }, () => 1 / cols),
  header: true,
  headerFill: PALETTE.soft,
  lineColor: '#D9D7E0',
  style: textStyle({ fontSize: 30 }),
  ...patch,
})

export const createChart = (x: number, y: number, kind: ChartKind = 'bar', patch: Partial<ChartObject> = {}): ChartObject => ({
  id: uid(),
  type: 'chart',
  kind,
  x,
  y,
  w: 1200,
  h: 640,
  labels: ['1月', '2月', '3月', '4月'],
  series: [
    { name: '今年', color: chartColor(0), values: [32, 45, 41, 58] },
    { name: '昨年', color: chartColor(1), values: [24, 30, 36, 40] },
  ],
  legend: true,
  values: false,
  style: textStyle({ fontSize: 26, color: PALETTE.muted, fontFamily: NUMBER_FONT }),
  ...patch,
})

export const createLine = (x1: number, y1: number, x2: number, y2: number, patch: Partial<LineObject> = {}): LineObject => ({
  id: uid(),
  type: 'line',
  ...lineBox({ x: x1, y: y1 }, { x: x2, y: y2 }),
  stroke: PALETTE.ink,
  strokeWidth: 6,
  dashed: false,
  start: 'none',
  end: 'arrow',
  ...patch,
})

export const createSlide = (objects: SlideObject[] = []): Slide => ({
  id: uid(),
  background: PALETTE.white,
  objects,
  notes: '',
})

export const cloneObject = (o: SlideObject, dx: number, dy: number): SlideObject => ({
  ...structuredClone(o),
  id: uid(),
  x: o.x + dx,
  y: o.y + dy,
})

/** 題名のない文書の題名 */
export const UNTITLED = '無題のスライド'

export const emptyDocument = (): KsbDocument => ({
  version: 1,
  title: UNTITLED,
  width: SLIDE_W,
  height: SLIDE_H,
  slides: [createSlide()],
  slideNumbers: false,
})
