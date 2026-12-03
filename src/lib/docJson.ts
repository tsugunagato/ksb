import type { Anchor, KsbDocument, RawAsset, Rect, SlideObject } from '../model/types'
import { ANCHORS, CHART_KINDS, CODE_THEMES, IMAGE_FITS, LINE_ENDS, SLIDE_W, TEXT_ALIGNS, V_ALIGNS, hasStyle, lineBox } from '../model/types'
import {
  chartColor, createChart, createCode, createImage, createLine, createShape, createSlide, createTable, createText,
  emptyDocument, textStyle, uid,
} from '../model/factory'
import { parseFontFamily } from '../model/fonts'
import { MARGIN, TOP } from '../model/templates'
import { resolveEnds } from './connectors'

/**
 * 文書の JSON の入口と出口。.ksb・自動保存・JSON ファイル・#doc= のリンク・window.ksb の読み込みはすべて parseDocument を通す。
 * 省いた項目はユーザーが作ったときと同じ既定値で埋め、直せる誤りは直して warnings に書く。
 */

export class KsbFormatError extends Error {}

export interface ParsedDocument {
  doc: KsbDocument
  assets: RawAsset[]
  warnings: string[]
}

/** 種類ごとの既定のオブジェクト。省いた項目はここから埋め、書き出すときはこれと同じ値の項目を省く */
export const OBJECT_DEFAULTS: Record<SlideObject['type'], () => SlideObject> = {
  text: () => createText(0, 0),
  rect: () => createShape('rect', 0, 0),
  ellipse: () => createShape('ellipse', 0, 0),
  image: () => createImage('', 0, 0, 800, 600),
  code: () => createCode(0, 0),
  table: () => createTable(0, 0),
  chart: () => createChart(0, 0),
  line: () => createLine(0, 0, 400, 0),
}

/** 文書から実際に参照されている画像のIDだけを集める */
export const usedAssetIds = (doc: KsbDocument) =>
  new Set(doc.slides.flatMap((s) => s.objects.flatMap((o) => (o.type === 'image' ? [o.assetId] : []))))

/** 決まった値から選ぶ項目 */
export const FIELD_VALUES: Record<string, readonly string[]> = {
  align: TEXT_ALIGNS, vAlign: V_ALIGNS, fit: IMAGE_FITS, theme: CODE_THEMES, kind: CHART_KINDS, start: LINE_ENDS, end: LINE_ENDS,
}
export const STYLE_KEYS = Object.keys(textStyle())
/** 既定のオブジェクトにはないが書ける項目 */
export const EXTRA_KEYS: Partial<Record<SlideObject['type'], string[]>> = {
  image: ['src'],
  line: ['x1', 'y1', 'x2', 'y2', 'startBind', 'endBind'],
}
/** y を省いたオブジェクトは、直前のオブジェクトの下にこれだけ空けて置く */
export const FLOW_GAP = 40

type Rec = Record<string, unknown>
type Warn = (m: string) => void
const isRec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v)
const show = (v: unknown) => (JSON.stringify(v) ?? String(v)).slice(0, 40)
const strings = (v: unknown[]) => v.map((x) => String(x ?? ''))

/** target と同じ種類の値だけを取り込み、知らない項目は知らせる。配列・オブジェクトの項目は呼び出し側で扱う */
const merge = (target: object, src: Rec, warn: Warn, extra: string[] = []) => {
  const t = target as Rec
  for (const [k, v] of Object.entries(src)) {
    const d = t[k]
    if (!(k in t)) {
      if (!extra.includes(k)) warn(`項目 ${k} は使えないため無視しました`)
    } else if (k === 'id' || k === 'type' || k === 'fontFamily' || (typeof d === 'object' && d !== null)) continue
    else if (
      typeof d === 'number' ? typeof v === 'number' && Number.isFinite(v) && (v >= 0 || k === 'x' || k === 'y')
      : d === null ? v === null || typeof v === 'string'
      : typeof v === typeof d && (!FIELD_VALUES[k] || FIELD_VALUES[k].includes(v as string))
    ) t[k] = v
    else warn(`${k} に ${show(v)} は使えないため ${show(d)} にしました`)
  }
}

/** 折り返しを含めた行数から、文字の高さを見積もる（編集画面に出たときに測り直す） */
const textHeight = (text: string, size: number, lineHeight: number, w: number) => {
  const width = (l: string) => [...l].reduce((s, ch) => s + (ch.charCodeAt(0) >= 0x2e80 ? size : size * 0.6), 0)
  return Math.round(text.split('\n').reduce((n, l) => n + Math.max(1, Math.ceil(width(l) / w)), 0) * size * lineHeight)
}

const fetchImage = async (id: string, src: string): Promise<RawAsset> => {
  if (!/^(data|https?):/i.test(src)) throw new Error('data: か http(s): の URL ではありません')
  const blob = await (await fetch(src)).blob()
  if (!blob.type.startsWith('image/')) throw new Error('画像ではありません')
  return { id, blob }
}

interface Ctx {
  ids: Set<string>
  assets: Map<string, Promise<RawAsset | string>>
  nextY: number
}

const freshId = (raw: unknown, c: Ctx, warn: Warn) => {
  const dup = typeof raw === 'string' && c.ids.has(raw)
  if (dup) warn(`id ${raw} が重なっているため付け直しました`)
  const id = typeof raw === 'string' && raw && !dup ? raw : uid()
  c.ids.add(id)
  return id
}

const parseObject = (input: unknown, c: Ctx, slideWarn: Warn): SlideObject | null => {
  if (!isRec(input) || typeof input.type !== 'string' || !Object.hasOwn(OBJECT_DEFAULTS, input.type)) {
    slideWarn(`種類 ${show(isRec(input) ? input.type : input)} のオブジェクトは使えないため省きました`)
    return null
  }
  const o = OBJECT_DEFAULTS[input.type as SlideObject['type']]()
  const warn: Warn = (m) => slideWarn(`${o.type}: ${m}`)
  // 幅・高さが 0 になれるのは線（水平・垂直の線）だけ。ほかは書かなかったものとして既定の大きさにする
  const zero = o.type === 'line' ? [] : ['w', 'h'].filter((k) => input[k] === 0)
  for (const k of zero) warn(`${k} に 0 は使えないため省きました`)
  const raw: Rec = Object.fromEntries(Object.entries(input).filter(([k]) => !zero.includes(k)))
  // 文字の見た目は style の中にもオブジェクトの直下にも書ける
  const flat = Object.fromEntries(Object.entries(raw).filter(([k]) => hasStyle(o) && STYLE_KEYS.includes(k)))
  merge(o, raw, warn, ['groupId', ...(EXTRA_KEYS[o.type] ?? []), ...Object.keys(flat)])
  if (hasStyle(o)) {
    const style = { ...flat, ...(isRec(raw.style) ? raw.style : {}) }
    merge(o.style, style, warn)
    if (style.fontFamily !== undefined) {
      const f = parseFontFamily(style.fontFamily)
      if (f) o.style.fontFamily = f
      else warn(`書体 ${show(style.fontFamily)} はないため ${o.style.fontFamily} にしました`)
    }
  }
  const has = (k: string) => raw[k] !== undefined
  if (o.type === 'table' && has('rows')) {
    if (Array.isArray(raw.rows) && raw.rows.length && raw.rows.every(Array.isArray)) {
      const n = Math.max(...raw.rows.map((r: unknown[]) => r.length), 1)
      o.rows = raw.rows.map((r: unknown[]) => strings([...r, ...Array(n - r.length).fill('')]))
      o.cols = o.rows[0].map(() => 1 / n)
    } else warn('rows は文字の配列の配列にしてください')
  }
  if (o.type === 'table' && has('cols')) {
    const cols = raw.cols
    if (Array.isArray(cols) && cols.length === o.cols.length && cols.every((v) => typeof v === 'number' && v > 0)) {
      const sum = cols.reduce((a, b) => a + b, 0)
      o.cols = cols.map((v) => v / sum)
    } else warn(`cols は列の数（${o.cols.length}）だけの正の数にしてください`)
  }
  if (o.type === 'chart') {
    if (Array.isArray(raw.labels)) o.labels = strings(raw.labels)
    if (Array.isArray(raw.series)) {
      o.series = raw.series.filter(isRec).map((s, i) => {
        const values = o.labels.map((_, j) => Number(Array.isArray(s.values) ? s.values[j] : NaN))
        if (!Array.isArray(s.values) || s.values.length !== values.length || values.some(isNaN)) {
          warn(`series[${i}].values を labels の数（${values.length}）の数にそろえました`)
        }
        return { name: String(s.name ?? `系列${i + 1}`), color: String(s.color ?? chartColor(i)), values: values.map((v) => v || 0) }
      })
    }
  }
  if (o.type === 'line') {
    const ends = [raw.x1, raw.y1, raw.x2, raw.y2]
    if (ends.every((v) => typeof v === 'number' && Number.isFinite(v))) {
      Object.assign(o, lineBox({ x: ends[0] as number, y: ends[1] as number }, { x: ends[2] as number, y: ends[3] as number }))
    } else if (ends.some((v) => v !== undefined)) warn('x1, y1, x2, y2 は4つとも数で書いてください')
    for (const key of ['startBind', 'endBind'] as const) {
      const b = raw[key]
      const anchor = (isRec(b) && b.anchor) || 'auto'
      if (isRec(b) && typeof b.id === 'string' && ANCHORS.includes(anchor as Anchor)) o[key] = { id: b.id, anchor: anchor as Anchor }
      else if (b !== undefined) warn(`${key} は { "id": つなぐ相手の id, "anchor": "${ANCHORS.join('|')}" } にしてください`)
    }
  }
  if (o.type === 'image') {
    const id = typeof raw.assetId === 'string' && raw.assetId ? raw.assetId : crypto.randomUUID()
    if (typeof raw.src === 'string' && !c.assets.has(id)) {
      c.assets.set(id, fetchImage(id, raw.src).catch((e) => `画像 ${show(raw.src)} を読み込めません（${e.message}）`))
    }
    if (!c.assets.has(id)) return warn('src がないか、assetId の画像がないため省きました'), null
    o.assetId = id
  }
  o.id = freshId(raw.id, c, warn)
  if (typeof raw.groupId === 'string') o.groupId = raw.groupId
  const placed = o.type === 'line' && (has('x1') || has('startBind') || has('endBind'))
  if (!has('x') && !placed) o.x = MARGIN
  if (!has('y') && !placed) o.y = c.nextY
  if (o.type === 'text' && !has('w')) o.w = Math.max(100, SLIDE_W - MARGIN - o.x)
  if (o.type === 'text' && !has('h')) o.h = textHeight(o.text, o.style.fontSize, o.style.lineHeight, o.w)
  if (!placed) c.nextY = o.y + o.h + FLOW_GAP
  return o
}

/**
 * known は入力の外にある画像（.ksb の assets/、自動保存、いま開いている文書）。
 * 入力の中の画像は、オブジェクトの src（data: か http(s): の URL）か、文書の assets（id → data: URL）に書く
 */
export const parseDocument = async (input: unknown, known: RawAsset[] = []): Promise<ParsedDocument> => {
  const root = Array.isArray(input) ? { slides: input } : input
  if (!isRec(root) || !Array.isArray(root.slides)) throw new KsbFormatError('スライドの一覧（slides）がありません')
  const warnings: string[] = []
  const doc = emptyDocument()
  const { version: _v, width: _w, height: _h, ...head } = root
  merge(doc, head, (m) => warnings.push(m), ['$schema', 'assets'])
  const c: Ctx = { ids: new Set(), assets: new Map(known.map((a) => [a.id, Promise.resolve(a)])), nextY: TOP }
  for (const [id, src] of Object.entries(isRec(root.assets) ? root.assets : {})) {
    c.assets.set(id, fetchImage(id, String(src)).catch((e) => `画像 ${id} を読み込めません（${e.message}）`))
  }
  doc.slides = root.slides.flatMap((raw, i) => {
    const warn: Warn = (m) => warnings.push(`スライド${i + 1}: ${m}`)
    if (!isRec(raw)) return warn(`スライドでない値 ${show(raw)} を省きました`), []
    const slide = createSlide()
    merge(slide, raw, warn)
    slide.id = freshId(raw.id, c, warn)
    c.nextY = TOP
    slide.objects = (Array.isArray(raw.objects) ? raw.objects : []).flatMap((o) => parseObject(o, c, warn) ?? [])
    return [slide]
  })
  if (!doc.slides.length) throw new KsbFormatError('読み込めるスライドがありません')

  const assets = new Map<string, RawAsset>()
  for (const [i, slide] of doc.slides.entries()) {
    const warn: Warn = (m) => warnings.push(`スライド${i + 1}: ${m}`)
    const byId = new Map<string, Rect>(slide.objects.filter((o) => o.type !== 'line').map((o) => [o.id, o]))
    const kept: SlideObject[] = []
    for (const o of slide.objects) {
      if (o.type === 'image') {
        const a = await c.assets.get(o.assetId)!
        if (typeof a === 'string') {
          warn(`${a}。省きました`)
          continue
        }
        assets.set(a.id, a)
      }
      if (o.type === 'line' && (o.startBind || o.endBind)) {
        for (const key of ['startBind', 'endBind'] as const) {
          const b = o[key]
          if (b && !byId.has(b.id)) {
            warn(`line: ${key} の相手 ${b.id} がこのスライドにないため外しました`)
            delete o[key]
          }
        }
        const { p1, p2 } = resolveEnds(o, (id) => byId.get(id))
        Object.assign(o, lineBox(p1, p2))
      }
      kept.push(o)
    }
    slide.objects = kept
  }
  return { doc, assets: [...assets.values()], warnings }
}

// ── 書き出し（AI が読んで書き直しやすいように、既定値と同じ項目は省く） ──

const omitDefaults = (o: object, base: object, keep: string[] = []) =>
  Object.fromEntries(Object.entries(o).filter(([k, v]) => keep.includes(k) || JSON.stringify(v) !== JSON.stringify((base as Rec)[k])))

/** images（id → data: URL）を渡すと、文書に入れる（ファイルだけで完結する） */
export const toJson = (doc: KsbDocument, images?: Record<string, string>) => {
  const json: Rec = omitDefaults(doc, emptyDocument(), ['title'])
  json.slides = doc.slides.map((s) => ({
    ...omitDefaults(s, createSlide(), ['id', 'objects']),
    objects: s.objects.map((o) => {
      const base = OBJECT_DEFAULTS[o.type]()
      const out = omitDefaults(o, base, ['id', 'type', 'x', 'y', 'w', 'h'])
      if ('style' in out && hasStyle(o) && hasStyle(base)) out.style = omitDefaults(o.style, base.style)
      if ('series' in out && o.type === 'chart') out.series = o.series.map((x, i) => omitDefaults(x, { color: chartColor(i) }))
      return out
    }),
  }))
  if (images) json.assets = images
  return json
}

/** 1行に1オブジェクト（id で始まるスライドとオブジェクトの前で改行する） */
export const stringifyJson = (json: object) => `${JSON.stringify(json).replace(/([[,])(\{"id":)/g, '$1\n$2')}\n`

/** #doc= の中身（deflate-raw で圧縮した JSON か、JSON そのものの base64url） */
export const decodeDocLink = async (payload: string): Promise<unknown> => {
  const b64 = decodeURIComponent(payload).replace(/\s/g, '').replace(/-/g, '+').replace(/_/g, '/')
  const bytes = Uint8Array.from(atob(b64.padEnd(Math.ceil(b64.length / 4) * 4, '=')), (ch) => ch.charCodeAt(0))
  const inflate = () => new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text()
  for (const read of [inflate, async () => new TextDecoder().decode(bytes)]) {
    try {
      return JSON.parse(await read())
    } catch {}
  }
  throw new KsbFormatError('リンクからスライドを読み取れませんでした')
}
