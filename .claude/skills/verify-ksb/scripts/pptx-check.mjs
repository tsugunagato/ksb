#!/usr/bin/env node
// Structural check for the PowerPoint export (src/lib/pptx.ts). Run from the repo root.
//   node .claude/skills/verify-ksb/scripts/pptx-check.mjs --sample [--fonts=system|ksb] [--thumbs=<dir>]
//   node .claude/skills/verify-ksb/scripts/pptx-check.mjs --doc=doc.json [--images=images.json] [--pptx=file.pptx] [--fonts=system|ksb] [--thumbs=<dir>]
//
// --sample   checks the app's sample document plus one slide with every object type (built in Node)
// --doc      a ksb document JSON (the `doc` from the store)
// --images   { [assetId]: { data: "data:<mime>;base64,...", w, h } }, the same ImageInfo the app builds
// --pptx     check this file (e.g. the browser's download) instead of building one with buildPptx in Node
// --fonts    the export's font choice the file was (or is to be) built with; default `system`, the app's default
// --thumbs   also build one single-slide .pptx per slide and render each with `qlmanage -t` into <dir>.
//            Quick Look resolves only macOS font names, so the thumbnails' copies say YuGothic / Menlo where the
//            file says Yu Gothic / Consolas (the same designs Office uses). The checked file itself is untouched.
//
// It unzips the .pptx and asserts against the document: slide count, background colors, notes, and per object
// the element kind (sp / line sp / table graphicFrame / chart graphicFrame / pic), position and size (EMU, ±1 px),
// visible text, italic and strikethrough of text runs, table cells and cell fills, chart series, that every chart's embedded workbook has a
// well-formed table range (pptxgenjs 4.0.1 writes ref="A1:C5'", which makes Keynote drop the chart), the slide-number
// placeholder (present, bottom-right, exactly when the document turns slide numbers on and the slide does not hide its own), and the typeface of every
// text-bearing element (with --fonts=system, no typeface outside Yu Gothic / Yu Mincho / Consolas may appear anywhere).
// Prints a per-slide summary and exits 1 on any mismatch.
import { registerHooks } from 'node:module'
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate'

// The app is written for Vite (extensionless imports of .ts files). Node strips the types itself;
// this hook only fills in the extension (as in verify-connectors' run.mjs).
registerHooks({
  resolve(specifier, context, next) {
    try {
      return next(specifier, context)
    } catch (e) {
      if (!specifier.startsWith('.')) throw e
      for (const ext of ['.ts', '.tsx']) {
        try {
          return next(specifier + ext, context)
        } catch {}
      }
      throw e
    }
  },
})

const { default: Pptx } = await import('pptxgenjs')
const { buildPptx, containRect, writePptx } = await import('../../../../src/lib/pptx.ts')
const { FONTS } = await import('../../../../src/model/fonts.ts')
const { SLIDE_NUMBER } = await import('../../../../src/model/factory.ts')

const EMU_PER_PX = 6350 // 914400 EMU/in ÷ 144 px/in
const TOL = EMU_PER_PX // ±1 px

const arg = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3)
const readJson = (f) => JSON.parse(readFileSync(f, 'utf8'))

/** 3×2 red PNG, the same picture the `image` journey uses. */
const PIXEL_PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAIAAAASFvFNAAAAEElEQVR4nGP4z8AAQQxwFgBB0gX7h/C5SAAAAABJRU5ErkJggg=='

async function sample() {
  const f = await import('../../../../src/model/factory.ts')
  const doc = (await import('../../../../src/model/templates.ts')).sampleDocument()
  const table = f.createTable(120, 120, 3, 3, { w: 820 })
  table.rows = [['項目', '数', '備考'], ['A', '12', 'ひとつめ'], ['B', '7', '']]
  table.h = 230
  const img = { id: 'img00001', w: 3, h: 2 }
  doc.slides.push(
    f.createSlide([
      table,
      f.createChart(1000, 80, 'bar', { w: 820, h: 440, values: true }),
      f.createChart(1000, 560, 'pie', { w: 420, h: 420, values: true }),
      f.createChart(1460, 560, 'donut', { w: 380, h: 420, legend: false }),
      f.createCode(120, 420, { w: 820, h: 236, lineNumbers: true }),
      f.createCode(120, 690, { w: 400, h: 140, theme: 'light', code: '# 注釈\nx = 1', language: 'python', fontSize: 24 }),
      f.createLine(560, 760, 940, 900, { dashed: true, start: 'dot' }),
      f.createLine(940, 760, 560, 1000),
      f.createShape('ellipse', 120, 860, 300, 180, { stroke: '#6E56CF', strokeWidth: 8, text: '円' }),
      { ...f.createImage(img.id, 440, 900, 120, 120), fit: 'contain' },
      f.createImage(img.id, 580, 1010, 300, 60),
      f.createTable(1460, 160, 2, 2, { w: 400, h: 120, headerFill: 'transparent' }),
    ]),
  )
  doc.slides[2].objects.push(
    f.createText(1460, 40, { w: 400, h: 60, text: '斜体と取り消し', style: f.textStyle({ italic: true, strike: true }) }),
    f.createText(1460, 100, { w: 400, h: 60, text: 'しっぽり明朝', style: f.textStyle({ fontFamily: 'Shippori Mincho' }) }),
  )
  doc.slideNumbers = true
  doc.slides[0].hideNumber = true
  doc.slides[2].background = '#F3F0FF'
  doc.slides[2].notes = 'すべての種類\n二行目'
  return { doc, images: { [img.id]: { data: `data:image/png;base64,${PIXEL_PNG}`, w: img.w, h: img.h } } }
}

// ── reading the .pptx ──

const xmlText = (s) =>
  s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&')
/** Paragraph texts of an XML fragment, joined with \n. */
const paras = (xml) =>
  [...xml.matchAll(/<a:p(?:\s[^>]*)?>([\s\S]*?)<\/a:p>/g)]
    .map((p) => [...p[1].matchAll(/<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>/g)].map((t) => xmlText(t[1])).join(''))
    .join('\n')
// pptxgenjs always writes this series-level default into pie and doughnut labels. Every label also gets its own
// <c:dLbl> with the export's font, so the default never shows; leave it out of the typeface check.
const PIE_LABEL_DEFAULT = '<a:solidFill><a:srgbClr val="000000"/></a:solidFill><a:latin typeface="Arial"/>'
/** Every typeface an XML fragment names (a:latin / a:ea / a:cs and pptxgenjs's chart fonts). */
const faces = (xml) => [...new Set([...xml.matchAll(/typeface="([^"]*)"/g)].map((m) => m[1]))].sort()
const num = (re, s) => {
  const m = re.exec(s)
  return m ? m.slice(1).map(Number) : null
}

function readPptx(bytes) {
  const zip = unzipSync(bytes)
  const file = (p) => (zip[p] ? strFromU8(zip[p]) : null)
  const slides = []
  for (let i = 1; file(`ppt/slides/slide${i}.xml`); i++) {
    const xml = file(`ppt/slides/slide${i}.xml`)
    const rels = file(`ppt/slides/_rels/slide${i}.xml.rels`) ?? ''
    const tree = xml.slice(xml.indexOf('<p:spTree>'))
    const elements = [...tree.matchAll(/<p:(sp|pic|graphicFrame)>([\s\S]*?)<\/p:\1>/g)].map(([, tag, body]) => {
      const [x, y] = num(/<a:off x="(-?\d+)" y="(-?\d+)"/, body)
      const [w, h] = num(/<a:ext cx="(\d+)" cy="(\d+)"/, body)
      const el = { x, y, w, h, flipH: /<a:xfrm[^>]*flipH="1"/.test(body), flipV: /<a:xfrm[^>]*flipV="1"/.test(body) }
      if (tag === 'pic') return { ...el, kind: 'pic' }
      if (tag === 'sp') {
        const prst = /<a:prstGeom prst="(\w+)"/.exec(body)?.[1]
        const tx = body.slice(body.indexOf('<p:txBody>'))
        if (body.includes('<p:ph type="sldNum"')) return { ...el, kind: 'sldNum', align: /<a:pPr algn="(\w+)"/.exec(tx)?.[1], faces: faces(tx) }
        const runs = [...tx.matchAll(/<a:rPr\b[^>]*>/g)].map((m) => m[0])
        const style = { italic: runs.some((r) => /\bi="1"/.test(r)), strike: runs.some((r) => /strike="sngStrike"/.test(r)) }
        return { ...el, kind: prst === 'line' ? 'line' : 'sp', prst, text: paras(tx), faces: faces(tx), ...style }
      }
      if (body.includes('<a:tbl>')) {
        const cells = [...body.matchAll(/<a:tr\b[\s\S]*?<\/a:tr>/g)].map((r) => [...r[0].matchAll(/<a:tc\b[\s\S]*?<\/a:tc>/g)].map((c) => c[0]))
        const rows = cells.map((row) => row.map(paras))
        // the cell's own fill (a:tcPr), not the fills of its borders or its text runs
        const fills = cells.map((row) => row.map((c) => /<a:tcPr\b[\s\S]*?<\/a:tcPr>/.exec(c)?.[0].replace(/<a:ln[LRTB]\b[\s\S]*?<\/a:ln[LRTB]>/g, '').match(/<a:solidFill>\s*<a:srgbClr val="(\w{6})"/)?.[1] ?? null))
        return { ...el, kind: 'table', rows, fills, faces: faces(body) }
      }
      const rid = /<c:chart[^>]*r:id="(\w+)"/.exec(body)?.[1]
      const target = new RegExp(`Id="${rid}"[^>]*Target="([^"]+)"`).exec(rels)?.[1] ?? ''
      // pptxgenjs writes chart targets as /ppt/charts/chartN.xml, image targets as ../media/...
      const chart = file(target.startsWith('/') ? target.slice(1) : `ppt/${target.replace(/^\.\.\//, '')}`) ?? ''
      const series = [...chart.matchAll(/<c:ser>([\s\S]*?)<\/c:ser>/g)].map(([, s]) => ({
        name: xmlText(/<c:tx>[\s\S]*?<c:v>([\s\S]*?)<\/c:v>/.exec(s)?.[1] ?? ''),
        values: [.../<c:val>([\s\S]*?)<\/c:val>/.exec(s)?.[1].matchAll(/<c:v>([^<]*)<\/c:v>/g) ?? []].map((m) => Number(m[1])),
      }))
      return { ...el, kind: 'chart', chartType: /<c:(bar|line|pie|doughnut)Chart>/.exec(chart)?.[1], series, faces: faces(chart.replace(PIE_LABEL_DEFAULT, '')) }
    })
    // pptxgenjs keeps the notes in one run with CRLF line breaks
    const notes = paras(file(`ppt/notesSlides/notesSlide${i}.xml`) ?? '').replace(/\r\n/g, '\n')
    slides.push({ allFaces: faces(xml), background: /<p:bg>[\s\S]*?<a:srgbClr val="(\w{6})"/.exec(xml)?.[1], elements, notes })
  }
  // every chart's embedded workbook: the table range must be plain A1:<col><row>
  const workbookRefs = Object.keys(zip)
    .filter((p) => p.startsWith('ppt/embeddings/') && p.endsWith('.xlsx'))
    .flatMap((p) => {
      const book = unzipSync(zip[p])
      return Object.keys(book)
        .filter((t) => t.startsWith('xl/tables/') && t.endsWith('.xml'))
        .map((t) => ({ part: `${p} ${t}`, ref: /<table\b[^>]*\sref="([^"]*)"/.exec(strFromU8(book[t]))?.[1] }))
    })
  return { slides, workbookRefs }
}

// ── what the document says the .pptx must hold ──

const hex = (c) => {
  const m = /^#([0-9a-f]{6}|[0-9a-f]{3})/i.exec(c ?? '')
  if (!m) return undefined
  return (m[1].length === 3 ? [...m[1]].map((ch) => ch + ch).join('') : m[1]).toUpperCase()
}
// The export's font substitution, restated here so the check does not trust the converter's own table.
const SYSTEM_FACE = {
  'Zen Kaku Gothic New': 'Yu Gothic', 'Noto Sans JP': 'Yu Gothic', 'BIZ UDPGothic': 'Yu Gothic',
  'M PLUS Rounded 1c': 'Yu Gothic', 'Zen Maru Gothic': 'Yu Gothic',
  'Noto Serif JP': 'Yu Mincho', 'Shippori Mincho': 'Yu Mincho', 'Zen Old Mincho': 'Yu Mincho',
  'Dela Gothic One': 'Yu Gothic', 'RocknRoll One': 'Yu Gothic', 'Yusei Magic': 'Yu Gothic', DotGothic16: 'Yu Gothic',
  Inter: 'Yu Gothic', 'JetBrains Mono': 'Consolas',
}
const SYSTEM_FACES = new Set(Object.values(SYSTEM_FACE))
const unmapped = FONTS.map((f) => f.family).filter((f) => !SYSTEM_FACE[f])
if (unmapped.length) throw new Error(`pptx-check has no system typeface for ${unmapped.join(', ')}; add it to SYSTEM_FACE`)
const fonts = arg('fonts') ?? 'system'
if (fonts !== 'system' && fonts !== 'ksb') throw new Error(`--fonts must be system or ksb, not ${fonts}`)
// documents store the family name (src/model/fonts.ts)
const faceOf = (family) => (fonts === 'system' ? SYSTEM_FACE[family] : family)
const inset = (o, d) => ({ x: o.x + d / 2, y: o.y + d / 2, w: o.w - d, h: o.h - d })

/** One expected element per object that produces one (empty text and images without data produce none). */
function expected(o, images) {
  switch (o.type) {
    case 'text':
      return o.text ? { kind: 'sp', rect: o, text: o.text, face: faceOf(o.style.fontFamily), italic: o.style.italic, strike: o.style.strike } : null
    case 'rect':
    case 'ellipse': {
      const sw = o.stroke && o.strokeWidth && hex(o.stroke) ? o.strokeWidth : 0
      const prst = o.type === 'ellipse' ? 'ellipse' : Math.min(o.radius, o.w / 2, o.h / 2) - sw / 2 > 0 ? 'roundRect' : 'rect'
      return { kind: 'sp', prst, rect: inset(o, sw), text: o.text, face: o.text ? faceOf(o.style.fontFamily) : undefined, ...(o.text ? { italic: o.style.italic, strike: o.style.strike } : {}) }
    }
    case 'code': {
      const lines = o.code.split('\n')
      const digits = String(lines.length).length
      const text = lines.map((l, i) => (o.lineNumbers ? `${String(i + 1).padStart(digits)}  ` : '') + l).join('\n')
      return { kind: 'sp', rect: inset(o, o.theme === 'light' ? 2 : 0), text, face: faceOf('JetBrains Mono') }
    }
    case 'line':
      return { kind: 'line', rect: o, flipH: o.flipX, flipV: o.flipY }
    case 'table': {
      // the header row is filled with its color, or not at all when it is transparent; other rows are never filled
      const head = o.header ? (hex(o.headerFill) ?? null) : null
      return { kind: 'table', rect: o, rows: o.rows, fills: o.rows.map((row, r) => row.map(() => (r === 0 ? head : null))), face: faceOf(o.style.fontFamily) }
    }
    case 'chart': {
      const pie = o.kind === 'pie' || o.kind === 'donut'
      const series = (pie ? o.series.slice(0, 1) : o.series).map((s) => ({
        name: s.name,
        values: o.labels.map((_, i) => (pie ? Math.max(0, s.values[i] ?? 0) : (s.values[i] ?? 0))),
      }))
      return { kind: 'chart', rect: o, chartType: { bar: 'bar', line: 'line', pie: 'pie', donut: 'doughnut' }[o.kind], series, face: faceOf(o.style.fontFamily) }
    }
    case 'image': {
      const img = images[o.assetId]
      if (!img) return null
      return { kind: 'pic', rect: o.fit === 'contain' ? containRect(o, img) : o }
    }
  }
  throw new Error(`pptx-check does not know object type ${o.type}`)
}

function compare(doc, images, { slides, workbookRefs }) {
  const failures = []
  const fail = (where, msg) => failures.push(`${where}: ${msg}`)
  const charts = doc.slides.flatMap((s) => s.objects).filter((o) => o.type === 'chart').length
  if (workbookRefs.length !== charts) fail('document', `${workbookRefs.length} chart workbook tables, expected ${charts}`)
  for (const { part, ref } of workbookRefs) {
    if (!/^A1:[A-Z]+[0-9]+$/.test(ref ?? '')) fail(part, `table range ${JSON.stringify(ref)} is malformed (Keynote drops the chart)`)
  }
  if (slides.length !== doc.slides.length) fail('document', `${slides.length} slides, expected ${doc.slides.length}`)
  doc.slides.forEach((s, si) => {
    const got = slides[si]
    const at = `slide ${si + 1}`
    if (!got) return
    const bg = hex(s.background) ?? 'FFFFFF'
    if (got.background !== bg) fail(at, `background ${got.background}, expected ${bg}`)
    if (s.notes && !got.notes.includes(s.notes)) fail(at, `notes ${JSON.stringify(got.notes)} lack ${JSON.stringify(s.notes)}`)
    const pairs = s.objects.map((o) => [o, expected(o, images)]).filter(([, e]) => e)
    const numbers = got.elements.filter((el) => el.kind === 'sldNum')
    const elements = got.elements.filter((el) => el.kind !== 'sldNum')
    const wanted = doc.slideNumbers && !s.hideNumber ? 1 : 0
    if (numbers.length !== wanted) fail(at, `${numbers.length} slide-number placeholders, expected ${wanted}`)
    for (const n of numbers) {
      for (const [k, v] of [['x', SLIDE_NUMBER.x], ['y', SLIDE_NUMBER.y], ['w', SLIDE_NUMBER.w], ['h', SLIDE_NUMBER.h]]) {
        if (Math.abs(n[k] - v * EMU_PER_PX) > TOL) fail(`${at} slide number`, `${k} ${(n[k] / EMU_PER_PX).toFixed(1)}px, expected ${v}px`)
      }
      if (n.align !== 'r') fail(`${at} slide number`, `align ${n.align}, expected r`)
      if (JSON.stringify(n.faces) !== JSON.stringify([faceOf(SLIDE_NUMBER.fontFamily)])) fail(`${at} slide number`, `typefaces ${JSON.stringify(n.faces)}`)
    }
    if (elements.length !== pairs.length) fail(at, `${elements.length} elements, expected ${pairs.length}`)
    pairs.forEach(([o, e], i) => {
      const el = elements[i]
      const w = `${at} #${i + 1} ${o.type} ${o.id}`
      if (!el) return fail(w, 'missing')
      if (el.kind !== e.kind) return fail(w, `element ${el.kind}, expected ${e.kind}`)
      const r = e.rect
      for (const [k, v] of [['x', r.x], ['y', r.y], ['w', r.w], ['h', r.h]]) {
        if (Math.abs(el[k] - v * EMU_PER_PX) > TOL) fail(w, `${k} ${(el[k] / EMU_PER_PX).toFixed(1)}px, expected ${v.toFixed(1)}px`)
      }
      if (e.prst && el.prst !== e.prst) fail(w, `geometry ${el.prst}, expected ${e.prst}`)
      if ('text' in e && el.text !== e.text) fail(w, `text ${JSON.stringify(el.text)}, expected ${JSON.stringify(e.text)}`)
      for (const k of ['italic', 'strike']) if (k in e && el[k] !== e[k]) fail(w, `${k} ${el[k]}, expected ${e[k]}`)
      if (e.kind === 'line' && (el.flipH !== e.flipH || el.flipV !== e.flipV))
        fail(w, `flip ${el.flipH}/${el.flipV}, expected ${e.flipH}/${e.flipV}`)
      if (e.rows && JSON.stringify(el.rows) !== JSON.stringify(e.rows)) fail(w, `cells ${JSON.stringify(el.rows)}, expected ${JSON.stringify(e.rows)}`)
      if (e.fills && JSON.stringify(el.fills) !== JSON.stringify(e.fills)) fail(w, `cell fills ${JSON.stringify(el.fills)}, expected ${JSON.stringify(e.fills)}`)
      if (e.face && JSON.stringify(el.faces) !== JSON.stringify([e.face])) fail(w, `typefaces ${JSON.stringify(el.faces)}, expected ["${e.face}"]`)
      if (e.series) {
        if (el.chartType !== e.chartType) fail(w, `chart ${el.chartType}, expected ${e.chartType}`)
        if (JSON.stringify(el.series) !== JSON.stringify(e.series)) fail(w, `series ${JSON.stringify(el.series)}, expected ${JSON.stringify(e.series)}`)
      }
    })
    if (fonts === 'system') {
      const stray = got.allFaces.filter((f) => !SYSTEM_FACES.has(f))
      if (stray.length) fail(at, `typefaces ${JSON.stringify(stray)} left in a system-font export`)
    }
    const kinds = {}
    for (const el of got.elements) kinds[el.kind] = (kinds[el.kind] ?? 0) + 1
    const summary = Object.entries(kinds).map(([k, n]) => `${k}×${n}`).join(' ') || 'empty'
    console.log(`slide ${si + 1}: bg ${got.background}, ${summary}${s.notes ? ', notes' : ''}`)
  })
  return failures
}

// ── main ──

const { doc, images } = process.argv.includes('--sample')
  ? await sample()
  : { doc: readJson(arg('doc')), images: arg('images') ? readJson(arg('images')) : {} }
const build = async (d) => writePptx(buildPptx(Pptx, d, images, fonts))
/** Quick Look only knows macOS font names: render Office's Yu Gothic / Yu Mincho / Consolas with the Mac's YuGothic / YuMincho / Menlo. */
const forQuickLook = (bytes) => {
  const zip = unzipSync(bytes)
  for (const [p, data] of Object.entries(zip)) {
    if (p.endsWith('.xml')) zip[p] = strToU8(strFromU8(data).replace(/typeface="Yu Gothic"/g, 'typeface="YuGothic"').replace(/typeface="Yu Mincho"/g, 'typeface="YuMincho"').replace(/typeface="Consolas"/g, 'typeface="Menlo"'))
  }
  return zipSync(zip)
}
const pptxFile = arg('pptx')
const bytes = pptxFile ? new Uint8Array(readFileSync(pptxFile)) : await build(doc)
console.log(`checking ${pptxFile ?? 'buildPptx output'} (${bytes.length} bytes, fonts: ${fonts}) against "${doc.title}"`)
const failures = compare(doc, images, readPptx(bytes))

const thumbs = arg('thumbs')
if (thumbs) {
  const dir = resolve(thumbs)
  mkdirSync(dir, { recursive: true })
  for (const [i, s] of doc.slides.entries()) {
    const file = join(dir, `slide-${i + 1}.pptx`)
    writeFileSync(file, forQuickLook(await build({ ...doc, slides: [s] })))
    execFileSync('qlmanage', ['-t', '-s', '1920', '-o', dir, file], { stdio: 'ignore' })
    console.log(`thumbnail ${file}.png`)
  }
}

for (const f of failures) console.log(`FAIL ${f}`)
console.log(failures.length ? `${failures.length} mismatches` : 'pptx matches the document')
process.exit(failures.length ? 1 : 0)
