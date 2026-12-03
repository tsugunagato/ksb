import type PptxGenJS from 'pptxgenjs'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import type {
  ChartObject, CodeObject, CodeTheme, ImageObject, KsbDocument, LineEnd, LineObject, Rect, ShapeObject, SlideObject,
  TableObject, TextObject, TextStyle,
} from '../model/types'
import { isPieKind } from '../model/types'
import { SLIDE_NUMBER, chartColor } from '../model/factory'
import { CODE_FONT, FONT_KINDS, fontOf, type FontFamily } from '../model/fonts'
import { highlight } from './highlight'

/** 画像の中身と元の大きさ（px）。ブラウザ側で用意して渡す */
export interface ImageInfo {
  /** "data:<mime>;base64,..." */
  data: string
  w: number
  h: number
}

type Slide = PptxGenJS.Slide

// ── 単位 ──
// スライドの幅 1920px（SLIDE_W）を LAYOUT_WIDE の 13.333in に合わせる。1px = 1/144in = 0.5pt
const PX_PER_INCH = 144
/** 位置と大きさ（pptxgenjs はインチで受け取る） */
const inch = (px: number) => px / PX_PER_INCH
/** 文字の大きさ・線の太さ・余白（pptxgenjs はポイントで受け取る） */
const pt = (px: number) => (px * 72) / PX_PER_INCH

const box = (r: Rect) => ({ x: inch(r.x), y: inch(r.y), w: inch(r.w), h: inch(r.h) })

/** '#RRGGBB' / '#RGB' → 'RRGGBB'。透明（や読めない色）は undefined */
const hex = (c: string | null | undefined): string | undefined => {
  const m = /^#([0-9a-f]{6}|[0-9a-f]{3})/i.exec(c ?? '')
  if (!m) return undefined
  const h = m[1].length === 3 ? [...m[1]].map((ch) => ch + ch).join('') : m[1]
  return h.toUpperCase()
}

/**
 * 書き出すフォント。
 * - 'system': ksb の Web フォントを、Windows と Office にはじめから入っている書体に置き換える。渡した相手の PC でも崩れない
 * - 'ksb': ksb と同じ書体名のまま。相手の PC に入っていなければ PowerPoint が別の書体（日本語ではたいてい明朝体）で表示する
 */
export type PptxFonts = 'system' | 'ksb'

/** ksb の書体を PowerPoint の書体名にする。'system' では書体の種類（ゴシック・明朝・等幅など）ごとに決めた書体にする */
type Face = (family: FontFamily) => string

const faceFor = (fonts: PptxFonts): Face => (family) =>
  fonts === 'system' ? FONT_KINDS[fontOf(family).kind].system : family

/** 文字の見た目。行の高さは「固定値」で指定する（CSS の line-height と同じく、行の間隔を px で決める） */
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

// ── オブジェクトごとの変換 ──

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
  /** 枠の内側の余白（px） */
  padding: number
}

/**
 * 塗りと枠と文字を持つ箱（図形・コードブロック）。
 * ksb は枠線を箱の内側に描くが、PowerPoint は辺の中心に描くので、線の太さの半分だけ内側に寄せる。
 */
const addBox = (
  pptx: PptxGenJS,
  slide: Slide,
  r: Rect,
  b: BoxedText,
  text: string | PptxGenJS.TextProps[],
  props: PptxGenJS.TextPropsOptions,
) => {
  const sw = b.stroke ? b.strokeWidth : 0
  const inner = { x: r.x + sw / 2, y: r.y + sw / 2, w: r.w - sw, h: r.h - sw }
  const radius = Math.max(0, Math.min(b.radius, r.w / 2, r.h / 2) - sw / 2)
  const shape =
    b.shape === 'ellipse' ? pptx.ShapeType.ellipse : radius > 0 ? pptx.ShapeType.roundRect : pptx.ShapeType.rect
  slide.addText(text, {
    ...props,
    ...box(inner),
    shape,
    rectRadius: radius > 0 ? inch(radius) : undefined,
    fill: b.fill ? { color: b.fill } : undefined,
    line: sw ? { color: b.stroke, width: pt(sw) } : undefined,
    margin: pt(Math.max(0, b.padding - sw / 2)),
    wrap: true,
    fit: 'none',
  })
}

const addShape = (pptx: PptxGenJS, slide: Slide, o: ShapeObject, face: Face) =>
  addBox(
    pptx,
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

const addLine = (pptx: PptxGenJS, slide: Slide, o: LineObject) =>
  slide.addShape(pptx.ShapeType.line, {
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
  // TableView と同じ余白
  const padY = Math.round(s.fontSize * 0.5)
  const padX = Math.round(s.fontSize * 0.7)
  const border = 2
  const noBorder: PptxGenJS.BorderProps = { type: 'none' }
  // 行の高さは文字の行数から見積もり、合計が表の高さになるように伸縮する（折り返しの分も配る）
  const natural = o.rows.map((row) => Math.max(...row.map((t) => t.split('\n').length)) * s.fontSize * s.lineHeight + padY * 2 + border)
  const k = o.h / natural.reduce((a, b) => a + b, 0)
  const rows: PptxGenJS.TableRow[] = o.rows.map((row, r) => {
    const head = r === 0 && o.header
    return row.map((text) => ({
      text,
      options: {
        bold: head || s.fontWeight >= 600,
        fill: head ? { color: hex(o.headerFill) ?? 'FFFFFF' } : undefined,
        border: [noBorder, noBorder, head ? noBorder : { type: 'solid', pt: pt(border), color: hex(o.lineColor) }, noBorder],
      },
    }))
  })
  slide.addTable(rows, {
    ...box(o),
    colW: o.cols.map((c) => inch(c * o.w)),
    rowH: natural.map((h) => inch(h * k)),
    // セルの余白は上・右・下・左の順にインチで渡す（1in 以上だとポイントと見なされる）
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
  // ChartView: 棒は帯の 72%、線は fontSize×0.16（最低 3px）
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

// ── コードブロック ──

/** 色分けの種類。app.css の .hljs-* の組み合わせと同じ（クラスがすべてそろったら当たり） */
const TOKEN_CLASSES: [string[], keyof CodePalette['tokens']][] = [
  [['hljs-keyword'], 'keyword'], [['hljs-selector-tag'], 'keyword'], [['hljs-literal'], 'keyword'],
  [['hljs-string'], 'string'], [['hljs-regexp'], 'string'], [['hljs-addition'], 'string'],
  [['hljs-number'], 'number'], [['hljs-attr'], 'number'], [['hljs-attribute'], 'number'], [['hljs-symbol'], 'number'],
  [['hljs-comment'], 'comment'], [['hljs-quote'], 'comment'],
  [['hljs-title'], 'title'], [['hljs-section'], 'title'], [['hljs-selector-id'], 'title'], [['hljs-selector-class'], 'title'],
  [['hljs-built_in'], 'builtIn'], [['hljs-name'], 'builtIn'], [['hljs-deletion'], 'builtIn'], [['hljs-variable', 'language_'], 'builtIn'],
  [['hljs-type'], 'type'], [['hljs-params'], 'type'], [['hljs-meta'], 'type'],
]

interface CodePalette {
  background: string
  text: string
  lineNumber: string
  /** 枠線（内側に 2px） */
  border: string | undefined
  tokens: Record<'keyword' | 'string' | 'number' | 'comment' | 'title' | 'builtIn' | 'type', string>
}

/** app.css の .code-dark / .code-light の色をそのまま写したもの。あちらを変えたらこちらも変える */
const CODE_PALETTES: Record<CodeTheme, CodePalette> = {
  dark: {
    background: '#1D1B26',
    text: '#EEEDF3',
    lineNumber: '#5E5B6B',
    border: undefined,
    tokens: { keyword: '#B4A5FF', string: '#8BD5A6', number: '#F5B94E', comment: '#6E6A7C', title: '#7FB4FF', builtIn: '#FF8FB1', type: '#FFC48B' },
  },
  light: {
    background: '#F4F3F8',
    text: '#1D1B26',
    lineNumber: '#B0AEBA',
    border: '#E6E4EE',
    tokens: { keyword: '#6E56CF', string: '#1F8A5B', number: '#B8650A', comment: '#9A97A6', title: '#2563EB', builtIn: '#D1336A', type: '#A35A00' },
  },
}

interface CodeRun {
  text: string
  color: string
  italic: boolean
  bold: boolean
}

const unescapeHtml = (s: string) =>
  s.replace(/&(lt|gt|quot|#x27|#39|amp);/g, (_, e: string) => ({ lt: '<', gt: '>', quot: '"', '#x27': "'", '#39': "'", amp: '&' })[e]!)

/** 色分け済みの HTML を、行ごとの文字の並び（色・斜体・太字つき）にする */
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

const addCode = (pptx: PptxGenJS, slide: Slide, o: CodeObject, face: Face) => {
  const palette = CODE_PALETTES[o.theme]
  const lines = codeLines(o, palette)
  const digits = String(lines.length).length
  const runs: PptxGenJS.TextProps[] = lines.flatMap((line, i) => {
    // 行番号は右寄せ。CodeView の余白 1.2em は等幅で 2 文字ぶん
    const ln: CodeRun[] = o.lineNumbers
      ? [{ text: `${String(i + 1).padStart(digits)}  `, color: palette.lineNumber, italic: false, bold: false }]
      : []
    const all = [...ln, ...line]
    // 空の行も1行として残す
    const parts = all.length ? all : [{ text: '', color: palette.text, italic: false, bold: false }]
    return parts.map((r, j) => ({
      text: r.text,
      options: { color: hex(r.color), italic: r.italic, bold: r.bold, breakLine: j === parts.length - 1 && i < lines.length - 1 },
    }))
  })
  addBox(
    pptx,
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

// ── 画像 ──

/** contain で画像が実際に描かれる範囲 */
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
  // cover: pptxgenjs は w/h の縦横比を元画像の比として、sizing の箱に合わせて切り抜く。
  // 100 以上の数は EMU と見なされるので、比だけを保った小さなインチ値で渡す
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

const addObject = (pptx: PptxGenJS, slide: Slide, o: SlideObject, images: Record<string, ImageInfo>, face: Face) => {
  switch (o.type) {
    case 'text':
      return addText(slide, o, face)
    case 'rect':
    case 'ellipse':
      return addShape(pptx, slide, o, face)
    case 'line':
      return addLine(pptx, slide, o)
    case 'table':
      return addTable(slide, o, face)
    case 'chart':
      return addChart(slide, o, face)
    case 'code':
      return addCode(pptx, slide, o, face)
    case 'image':
      return addImage(slide, o, images[o.assetId])
    default: {
      const unhandled: never = o
      throw new Error(`未対応のオブジェクト: ${JSON.stringify(unhandled)}`)
    }
  }
}

/**
 * ksb の文書を PowerPoint の文書にする。グループはほどいて並べる（pptxgenjs にグループがないため）。
 * 線と図形のつながりは残らない（位置はそのまま）。
 */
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
    for (const o of s.objects) addObject(pptx, slide, o, images, face)
    if (doc.slideNumbers) {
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

// ── 書き出したファイルの手直し ──

/** pptxgenjs 4.0.1 は、グラフに埋め込む表計算の表の範囲を ref="A1:C5'" と書く（余計な '）。Keynote はこれを読めずにグラフを捨てる */
const BROKEN_TABLE_REF = /ref="(A1:[A-Z]+\d+)'"/g

const fixWorkbook = (xlsx: Uint8Array) => {
  const files = unzipSync(xlsx)
  for (const name of Object.keys(files)) {
    if (name.startsWith('xl/tables/') && name.endsWith('.xml')) files[name] = strToU8(strFromU8(files[name]).replace(BROKEN_TABLE_REF, 'ref="$1"'))
  }
  return zipSync(files)
}

/** PowerPoint のファイルにする。グラフの表計算は、Keynote でも開けるように直してから入れ直す */
export const writePptx = async (pptx: PptxGenJS): Promise<Uint8Array> => {
  const files = unzipSync((await pptx.write({ outputType: 'uint8array' })) as Uint8Array)
  for (const name of Object.keys(files)) {
    if (name.startsWith('ppt/embeddings/') && name.endsWith('.xlsx')) files[name] = fixWorkbook(files[name])
  }
  return zipSync(files)
}
