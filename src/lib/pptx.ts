import type PptxGenJS from 'pptxgenjs'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import type {
  ChartObject, CodeObject, ImageObject, KsbDocument, LineEnd, LineObject, Rect, ShapeObject, SlideObject,
  TableObject, TextObject, TextStyle,
} from '../model/types'
import { isPieKind } from '../model/types'
import { CODE_PALETTES, SLIDE_NUMBER, chartColor, type CodePalette } from '../model/factory'
import { CODE_FONT, FONT_KINDS, fontOf, type FontFamily } from '../model/fonts'
import { highlight } from './highlight'

export interface ImageInfo {
  data: string
  w: number
  h: number
}

type Slide = PptxGenJS.Slide

const PX_PER_INCH = 144
const inch = (px: number) => px / PX_PER_INCH
const pt = (px: number) => (px * 72) / PX_PER_INCH

const box = (r: Rect) => ({ x: inch(r.x), y: inch(r.y), w: inch(r.w), h: inch(r.h) })

const hex = (c: string | null | undefined): string | undefined => {
  const m = /^#([0-9a-f]{6}|[0-9a-f]{3})/i.exec(c ?? '')
  if (!m) return undefined
  const h = m[1].length === 3 ? [...m[1]].map((ch) => ch + ch).join('') : m[1]
  return h.toUpperCase()
}

export type PptxFonts = 'system' | 'ksb'

type Face = (family: FontFamily) => string

const faceFor = (fonts: PptxFonts): Face => (family) =>
  fonts === 'system' ? FONT_KINDS[fontOf(family).kind].system : family

const textProps = (s: TextStyle, face: Face) => ({
  fontFace: face(s.fontFamily),
  fontSize: pt(s.fontSize),
  bold: s.fontWeight >= 600,
  italic: s.italic,
  strike: s.strike ? ('sngStrike' as const) : undefined,
  color: hex(s.color),
  align: s.align,
  valign: s.vAlign,
  lineSpacing: pt(s.fontSize * s.lineHeight),
})

const addText = (slide: Slide, o: TextObject, face: Face) => {
  if (!o.text) return
  slide.addText(o.text, { ...box(o), ...textProps(o.style, face), margin: 0, wrap: true, fit: 'none' })
}

interface BoxedText {
  shape: 'rect' | 'ellipse'
  fill: string | undefined
  stroke: string | undefined
  strokeWidth: number
  radius: number
  padding: number
}

const addBox = (slide: Slide, r: Rect, b: BoxedText, text: string | PptxGenJS.TextProps[], props: PptxGenJS.TextPropsOptions) => {
  const sw = b.stroke ? b.strokeWidth : 0
  const inner = { x: r.x + sw / 2, y: r.y + sw / 2, w: r.w - sw, h: r.h - sw }
  const radius = Math.max(0, Math.min(b.radius, r.w / 2, r.h / 2) - sw / 2)
  slide.addText(text, {
    ...props,
    ...box(inner),
    shape: b.shape === 'ellipse' ? 'ellipse' : radius > 0 ? 'roundRect' : 'rect',
    rectRadius: radius > 0 ? inch(radius) : undefined,
    fill: b.fill ? { color: b.fill } : undefined,
    line: sw ? { color: b.stroke, width: pt(sw) } : undefined,
    margin: pt(Math.max(0, b.padding - sw / 2)),
    wrap: true,
    fit: 'none',
  })
}

const addShape = (slide: Slide, o: ShapeObject, face: Face) =>
  addBox(
    slide,
    o,
    {
      shape: o.type,
      fill: hex(o.fill),
      stroke: o.strokeWidth ? hex(o.stroke) : undefined,
      strokeWidth: o.strokeWidth,
      radius: o.type === 'rect' ? o.radius : 0,
      padding: 24,
    },
    o.text,
    textProps(o.style, face),
  )

const LINE_END: Record<LineEnd, PptxGenJS.ShapeLineProps['endArrowType']> = {
  none: undefined,
  arrow: 'triangle',
  dot: 'oval',
}

const addLine = (slide: Slide, o: LineObject) =>
  slide.addShape('line', {
    ...box(o),
    flipH: o.flipX,
    flipV: o.flipY,
    line: {
      color: hex(o.stroke),
      width: pt(o.strokeWidth),
      dashType: o.dashed ? 'dash' : 'solid',
      beginArrowType: LINE_END[o.start],
      endArrowType: LINE_END[o.end],
    },
  })

const addTable = (slide: Slide, o: TableObject, face: Face) => {
  const s = o.style
  const padY = Math.round(s.fontSize * 0.5)
  const padX = Math.round(s.fontSize * 0.7)
  const border = 2
  const noBorder: PptxGenJS.BorderProps = { type: 'none' }
  const natural = o.rows.map((row) => Math.max(...row.map((t) => t.split('\n').length)) * s.fontSize * s.lineHeight + padY * 2 + border)
  const k = o.h / natural.reduce((a, b) => a + b, 0)
  const headFill = hex(o.headerFill)
  const rows: PptxGenJS.TableRow[] = o.rows.map((row, r) => {
    const head = r === 0 && o.header
    return row.map((text) => ({
      text,
      options: {
        bold: head || s.fontWeight >= 600,
        fill: head && headFill ? { color: headFill } : undefined,
        border: [noBorder, noBorder, head ? noBorder : { type: 'solid', pt: pt(border), color: hex(o.lineColor) }, noBorder],
      },
    }))
  })
  slide.addTable(rows, {
    ...box(o),
    colW: o.cols.map((c) => inch(c * o.w)),
    rowH: natural.map((h) => inch(h * k)),
    margin: [inch(padY), inch(padX), inch(padY), inch(padX)],
    ...textProps(s, face),
    valign: 'top',
  })
}

const KIND: Record<ChartObject['kind'], PptxGenJS.CHART_NAME> = { bar: 'bar', line: 'line', pie: 'pie', donut: 'doughnut' }

const addChart = (slide: Slide, o: ChartObject, face: Face) => {
  const s = o.style
  const pie = isPieKind(o.kind)
  const n = o.labels.length
  const series = pie ? o.series.slice(0, 1) : o.series
  const data = series.map((se) => ({
    name: se.name,
    labels: o.labels,
    values: o.labels.map((_, i) => (pie ? Math.max(0, se.values[i] ?? 0) : (se.values[i] ?? 0))),
  }))
  const type = KIND[o.kind]
  const color = hex(s.color)
  const font = face(s.fontFamily)
  const size = pt(s.fontSize)
  const lineW = Math.max(3, s.fontSize * 0.16)
  slide.addChart(type, data, {
    ...box(o),
    chartColors: pie ? o.labels.map((_, i) => hex(chartColor(i))!) : series.map((se) => hex(se.color) ?? '7B7887'),
    showLegend: o.legend && (pie ? n > 0 : series.length > 0),
    legendPos: 't',
    legendFontSize: size,
    legendFontFace: font,
    legendColor: color,
    showValue: o.values && !pie,
    showPercent: o.values && pie,
    dataLabelFormatCode: pie ? '0%' : undefined,
    dataLabelColor: pie ? 'FFFFFF' : color,
    dataLabelFontBold: true,
    dataLabelFontSize: size,
    dataLabelFontFace: font,
    dataLabelPosition: pie ? 'ctr' : o.kind === 'bar' ? 'outEnd' : 't',
    catAxisLabelColor: color,
    catAxisLabelFontSize: size,
    catAxisLabelFontFace: font,
    catAxisLineColor: color,
    catAxisMajorTickMark: 'none',
    valAxisLabelColor: color,
    valAxisLabelFontSize: size,
    valAxisLabelFontFace: font,
    valAxisLineShow: false,
    valAxisMajorTickMark: 'none',
    valGridLine: { color: 'E4E3E8', size: pt(1.5) },
    catGridLine: { style: 'none' },
    barDir: 'col',
    barGrouping: 'clustered',
    barGapWidthPct: Math.min(500, Math.round((28 / 72) * 100 * Math.max(1, series.length))),
    lineSize: pt(lineW),
    lineDataSymbol: 'circle',
    lineDataSymbolSize: Math.round(pt(lineW * 3.8)),
    holeSize: 58,
    firstSliceAng: 0,
    dataBorder: pie ? { pt: pt(Math.max(2, s.fontSize * 0.1)), color: 'FFFFFF' } : undefined,
  })
}

const TOKEN_CLASSES: [string[], keyof CodePalette['tokens']][] = [
  [['hljs-keyword'], 'keyword'], [['hljs-selector-tag'], 'keyword'], [['hljs-literal'], 'keyword'],
  [['hljs-string'], 'string'], [['hljs-regexp'], 'string'], [['hljs-addition'], 'string'],
  [['hljs-number'], 'number'], [['hljs-attr'], 'number'], [['hljs-attribute'], 'number'], [['hljs-symbol'], 'number'],
  [['hljs-comment'], 'comment'], [['hljs-quote'], 'comment'],
  [['hljs-title'], 'title'], [['hljs-section'], 'title'], [['hljs-selector-id'], 'title'], [['hljs-selector-class'], 'title'],
  [['hljs-built_in'], 'builtIn'], [['hljs-name'], 'builtIn'], [['hljs-deletion'], 'builtIn'], [['hljs-variable', 'language_'], 'builtIn'],
  [['hljs-type'], 'type'], [['hljs-params'], 'type'], [['hljs-meta'], 'type'],
]

interface CodeRun {
  text: string
  color: string
  italic: boolean
  bold: boolean
}

const unescapeHtml = (s: string) =>
  s.replace(/&(lt|gt|quot|#x27|#39|amp);/g, (_, e: string) => ({ lt: '<', gt: '>', quot: '"', '#x27': "'", '#39': "'", amp: '&' })[e]!)

const codeLines = (o: CodeObject, palette: CodePalette): CodeRun[][] => {
  const lines: CodeRun[][] = [[]]
  const stack: Omit<CodeRun, 'text'>[] = [{ color: palette.text, italic: false, bold: false }]
  const re = /<span class="([^"]*)">|(<\/span>)|([^<]+)/g
  for (const m of highlight(o.code, o.language).matchAll(re)) {
    const top = stack[stack.length - 1]
    if (m[1] !== undefined) {
      const classes = new Set(m[1].split(' '))
      const kind = TOKEN_CLASSES.find(([cs]) => cs.every((c) => classes.has(c)))?.[1]
      stack.push({
        color: kind ? palette.tokens[kind] : top.color,
        italic: top.italic || kind === 'comment' || classes.has('hljs-emphasis'),
        bold: top.bold || classes.has('hljs-strong'),
      })
    } else if (m[2]) {
      if (stack.length > 1) stack.pop()
    } else {
      unescapeHtml(m[3]).split('\n').forEach((part, i) => {
        if (i > 0) lines.push([])
        if (part) lines[lines.length - 1].push({ text: part, ...top })
      })
    }
  }
  return lines
}

const addCode = (slide: Slide, o: CodeObject, face: Face) => {
  const palette = CODE_PALETTES[o.theme]
  const lines = codeLines(o, palette)
  const digits = String(lines.length).length
  const runs: PptxGenJS.TextProps[] = lines.flatMap((line, i) => {
    const ln: CodeRun[] = o.lineNumbers
      ? [{ text: `${String(i + 1).padStart(digits)}  `, color: palette.lineNumber, italic: false, bold: false }]
      : []
    const all = [...ln, ...line]
    const parts = all.length ? all : [{ text: '', color: palette.text, italic: false, bold: false }]
    return parts.map((r, j) => ({
      text: r.text,
      options: { color: hex(r.color), italic: r.italic, bold: r.bold, breakLine: j === parts.length - 1 && i < lines.length - 1 },
    }))
  })
  addBox(
    slide,
    o,
    {
      shape: 'rect',
      fill: hex(palette.background),
      stroke: hex(palette.border),
      strokeWidth: palette.border ? 2 : 0,
      radius: o.radius,
      padding: Math.round(o.fontSize * 1.2),
    },
    runs,
    {
      fontFace: face(CODE_FONT),
      fontSize: pt(o.fontSize),
      color: hex(palette.text),
      align: 'left',
      valign: 'top',
      lineSpacing: pt(o.fontSize * 1.6),
    },
  )
}

export const containRect = (o: Rect, img: { w: number; h: number }): Rect => {
  const s = Math.min(o.w / img.w, o.h / img.h)
  const w = img.w * s
  const h = img.h * s
  return { x: o.x + (o.w - w) / 2, y: o.y + (o.h - h) / 2, w, h }
}

const addImage = (slide: Slide, o: ImageObject, img: ImageInfo | undefined) => {
  if (!img || !img.w || !img.h) return
  if (o.fit === 'contain') {
    slide.addImage({ data: img.data, ...box(containRect(o, img)) })
    return
  }
  const k = 10 / Math.max(img.w, img.h)
  slide.addImage({
    data: img.data,
    x: inch(o.x),
    y: inch(o.y),
    w: img.w * k,
    h: img.h * k,
    sizing: { type: 'cover', w: inch(o.w), h: inch(o.h) },
  })
}

const addObject = (slide: Slide, o: SlideObject, images: Record<string, ImageInfo>, face: Face) => {
  switch (o.type) {
    case 'text':
      return addText(slide, o, face)
    case 'rect':
    case 'ellipse':
      return addShape(slide, o, face)
    case 'line':
      return addLine(slide, o)
    case 'table':
      return addTable(slide, o, face)
    case 'chart':
      return addChart(slide, o, face)
    case 'code':
      return addCode(slide, o, face)
    case 'image':
      return addImage(slide, o, images[o.assetId])
    default: {
      const unhandled: never = o
      throw new Error(`未対応のオブジェクト: ${JSON.stringify(unhandled)}`)
    }
  }
}

export const buildPptx = (
  Pptx: typeof PptxGenJS,
  doc: KsbDocument,
  images: Record<string, ImageInfo>,
  fonts: PptxFonts,
): PptxGenJS => {
  const face = faceFor(fonts)
  const pptx = new Pptx()
  pptx.layout = 'LAYOUT_WIDE'
  pptx.title = doc.title
  for (const s of doc.slides) {
    const slide = pptx.addSlide()
    slide.background = { color: hex(s.background) ?? 'FFFFFF' }
    for (const o of s.objects) addObject(slide, o, images, face)
    if (doc.slideNumbers && !s.hideNumber) {
      slide.slideNumber = {
        ...box(SLIDE_NUMBER),
        fontFace: face(SLIDE_NUMBER.fontFamily),
        fontSize: pt(SLIDE_NUMBER.fontSize),
        color: hex(SLIDE_NUMBER.color),
        align: 'right',
        valign: 'middle',
        margin: 0,
      }
    }
    if (s.notes) slide.addNotes(s.notes)
  }
  return pptx
}

const BROKEN_TABLE_REF = /ref="(A1:[A-Z]+\d+)'"/g

const fixWorkbook = (xlsx: Uint8Array) => {
  const files = unzipSync(xlsx)
  for (const name of Object.keys(files)) {
    if (name.startsWith('xl/tables/') && name.endsWith('.xml')) files[name] = strToU8(strFromU8(files[name]).replace(BROKEN_TABLE_REF, 'ref="$1"'))
  }
  return zipSync(files)
}

export const writePptx = async (pptx: PptxGenJS): Promise<Uint8Array> => {
  const files = unzipSync((await pptx.write({ outputType: 'uint8array' })) as Uint8Array)
  for (const name of Object.keys(files)) {
    if (name.startsWith('ppt/embeddings/') && name.endsWith('.xlsx')) files[name] = fixWorkbook(files[name])
  }
  return zipSync(files)
}
