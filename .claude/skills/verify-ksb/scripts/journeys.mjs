// User journeys for the ksb verification harness. Each journey starts from the sample document
// in a fresh browser context, drives the UI with mouse and keyboard, and checks the stored document.
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate'

const MOD = process.platform === 'darwin' ? 'Meta' : 'Control'

/** Read-only view of the editor store (the stored value a user action produced). */
export const state = (page) =>
  page.evaluate(async () => {
    const url = performance.getEntriesByType('resource').map((e) => e.name).find((n) => n.includes('/src/store/store.ts'))
    const s = (await import(url)).useEditor.getState()
    return { doc: s.doc, slideId: s.slideId, selection: s.selection, editingId: s.editing?.id ?? null, tool: s.tool, presenting: s.presenting, pastLength: s.past.length }
  })

const objectsOf = (st) => st.doc.slides.find((s) => s.id === st.slideId).objects

/** Slide coordinates (1920×1080) → screen pixels. */
const toScreen = async (page, x, y) => {
  const f = await page.evaluate(() => {
    const r = document.querySelector('.canvas').getBoundingClientRect()
    return { x: r.left, y: r.top, s: r.width / 1920 }
  })
  return [f.x + x * f.s, f.y + y * f.s]
}

// ファイル選択の横取りは、Playwright がブラウザに頼んでから効く。頼み終わる前にアプリが選択画面を開くと
// イベントが来ないので、往復を1回はさんで横取りが効いてから操作する
const fileChooser = async (page, action) => {
  const chooser = page.waitForEvent('filechooser')
  await page.evaluate(() => 0)
  await action()
  return chooser
}

const drag = async (page, from, to, { steps = 12, hold = [] } = {}) => {
  for (const k of hold) await page.keyboard.down(k)
  await page.mouse.move(...(await toScreen(page, ...from)))
  await page.mouse.down()
  await page.mouse.move(...(await toScreen(page, ...to)), { steps })
  await page.mouse.up()
  for (const k of hold) await page.keyboard.up(k)
}

/** Type into the selection's X / Y / W / H fields in the context panel. */
const place = async (page, fields) => {
  for (const [label, v] of Object.entries(fields)) {
    const input = page.locator('.ctx label.num').filter({ has: page.locator('span', { hasText: new RegExp(`^${label}$`) }) }).first().locator('input')
    await input.fill(String(v))
    await input.press('Enter')
  }
}

/** The ImageInfo map the app's PowerPoint export builds: data URL plus natural size of every asset. */
const imageInfos = (page) =>
  page.evaluate(async () => {
    const url = performance.getEntriesByType('resource').map((e) => e.name).find((n) => n.includes('/src/store/store.ts'))
    const { assets } = (await import(url)).useEditor.getState()
    const out = {}
    for (const a of Object.values(assets)) {
      const data = await new Promise((resolve) => {
        const r = new FileReader()
        r.onload = () => resolve(r.result)
        r.readAsDataURL(a.blob)
      })
      const img = new Image()
      img.src = a.url
      await img.decode()
      out[a.id] = { data, w: img.naturalWidth, h: img.naturalHeight }
    }
    return out
  })

const PPTX_CHECK = fileURLToPath(new URL('./pptx-check.mjs', import.meta.url))

const goSlide = (page, n) => page.locator('.film .thumb').nth(n - 1).click()
/** Click an object on the canvas to select it (slide coordinates). */
const clickAt = async (page, x, y) => page.mouse.click(...(await toScreen(page, x, y)))
/** Computed text style of the rendered object. */
const renderedStyle = (page, id) =>
  page.locator(`.canvas [data-obj="${id}"]`).evaluate((el) => {
    const c = getComputedStyle(el)
    return { fontStyle: c.fontStyle, decoration: c.textDecorationLine, lineHeight: c.lineHeight, fontFamily: c.fontFamily, h: el.offsetHeight }
  })
const SHIPPORI_TEXT = 'シンプルなスライド。'
/** A pre-change .ksb: no slideNumbers, no italic/strike, font families stored as CSS stacks. */
const legacyKsb = () => {
  const style = (fontFamily, extra = {}) => ({ fontFamily, fontSize: 40, fontWeight: 500, color: '#1D1B26', align: 'left', vAlign: 'top', lineHeight: 1.5, ...extra })
  const doc = {
    version: 1, title: '古い文書', width: 1920, height: 1080,
    slides: [{
      id: 'old00001', background: '#FFFFFF', notes: '',
      objects: [
        { id: 'oldtext1', type: 'text', x: 132, y: 200, w: 1200, h: 60, text: '本文（Zen Kaku の並び）', style: style('"Zen Kaku Gothic New", "Inter", sans-serif') },
        { id: 'oldtext2', type: 'text', x: 132, y: 400, w: 1200, h: 60, text: 'KSB 2024', style: style('"Inter", sans-serif', { fontWeight: 700 }) },
        { id: 'oldchart', type: 'chart', kind: 'bar', x: 132, y: 520, w: 800, h: 400, labels: ['A', 'B'], series: [{ name: 'x', color: '#6E56CF', values: [1, 2] }], legend: true, values: false, style: style('"Inter", "Zen Kaku Gothic New", sans-serif') },
      ],
    }],
  }
  const manifest = { format: 'ksb', version: 1, assets: [] }
  return { doc, bytes: zipSync({ 'manifest.json': strToU8(JSON.stringify(manifest)), 'document.json': strToU8(JSON.stringify(doc)) }) }
}
// ── AI が書く JSON ──
const AI_DECK = fileURLToPath(new URL('../fixtures/ai-deck.json', import.meta.url))
const LLMS = fileURLToPath(new URL('../../../../public/llms.txt', import.meta.url))
const SITE = 'https://tsugunagato.github.io/ksb/'
/** Key-order-independent JSON, for "same document" checks. */
const canon = (v) => JSON.stringify(v, (_, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x))
/** Build a #doc= link with the exact snippet llms.txt gives to AIs (js or python), pointed at the harness origin. */
const docLink = async (page, deck, lang = 'js') => {
  const code = readFileSync(LLMS, 'utf8').match(new RegExp('```' + lang + '\\n([\\s\\S]*?)```'))[1]
  const url = lang === 'js'
    ? await new (async () => {}).constructor('deck', `${code}\nreturn url`)(deck)
    : execFileSync('python3', ['-c', `import json, sys\ndeck = json.load(sys.stdin)\n${code}\nprint(url)`], { input: JSON.stringify(deck) }).toString().trim()
  return url.replace(SITE, new URL('/', page.url()).href)
}
/** Drop a JSON file on the canvas, as a user dragging it in from the Finder. */
const dropJson = async (page, name, text) => {
  const dt = await page.evaluateHandle(([name, text]) => {
    const d = new DataTransfer()
    d.items.add(new File([text], name, { type: 'application/json' }))
    return d
  }, [name, text])
  await page.locator('.canvas').dispatchEvent('drop', { dataTransfer: dt })
}
const toastText = (page) => page.locator('.toast').textContent()
const openMenu = async (page, label) => {
  await page.getByRole('button', { name: 'ファイル', exact: true }).click()
  return page.locator('.menu-item', { hasText: label })
}
/** Check the fixture deck as the parser should lay it out. */
const checkAiDeck = (expect, doc, where) => {
  const [s1, s2, s3, s4] = doc.slides
  expect(doc.slides.length === 5 && doc.title === 'チームの開発体制を見直す' && doc.slideNumbers === true, `${where}: 5 slides, title and slide numbers from the JSON`)
  const kicker = s1.objects[0]
  expect(kicker.x === 132 && kicker.y === 120 && kicker.w === 1656 && kicker.style.fontFamily === 'Inter' && kicker.style.lineHeight === 1.5, `${where}: omitted x/y/w/lineHeight take the defaults (${kicker.x},${kicker.y} w${kicker.w})`)
  expect(s1.background === '#F3F0FF' && s2.background === '#FFFFFF' && s1.notes === '自己紹介は短く。', `${where}: background and notes, defaults where omitted`)
  const [, title, body] = s2.objects
  expect(title.y === 120 + Math.round(26 * 1.5) + 40 && body.y === 420, `${where}: y omitted → below the previous object, 40 apart (title y ${title.y})`)
  const shape = s4.objects.find((o) => o.id === 'small')
  expect(shape.style.align === 'center' && shape.style.fontWeight === 700 && shape.radius === 24, `${where}: a rect gets the rect defaults (centered bold text, radius 24)`)
  const arrows = s4.objects.filter((o) => o.type === 'line')
  const pair = s4.objects.find((o) => o.id === 'pair')
  expect(arrows.length === 2 && arrows.every((l) => l.startBind && l.endBind) && onSideMid(ends(arrows[0]).x1, ends(arrows[0]).y1, shape) && onSideMid(ends(arrows[0]).x2, ends(arrows[0]).y2, pair), `${where}: arrows bound by id start and end on the shapes' sides`)
  const chart = s3.objects.find((o) => o.type === 'chart')
  expect(chart.series[1].color === '#F0457A' && chart.style.fontFamily === 'Inter', `${where}: chart series colors and style from the chart defaults`)
  const table = s4.objects.find((o) => o.type === 'table')
  expect(Math.abs(table.cols[0] - 0.5) < 1e-9 && table.header === true, `${where}: table cols 2:1:1 normalized to ${table.cols.map((c) => c.toFixed(2))}`)
}
const shotAll = async (page, shot, n, prefix) => {
  for (let i = 1; i <= n; i++) {
    await goSlide(page, i)
    // the notes panel syncs to the slide one frame late (useEffect); let it settle before the picture
    await page.evaluate(() => document.fonts.ready.then(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))))
    await shot(`${prefix}-${i}`)
  }
}

const cards = (st) => objectsOf(st).filter((o) => o.type === 'rect' && o.w === 520)
const ends = (l) => ({
  x1: l.flipX ? l.x + l.w : l.x,
  y1: l.flipY ? l.y + l.h : l.y,
  x2: l.flipX ? l.x : l.x + l.w,
  y2: l.flipY ? l.y : l.y + l.h,
})
const sideMids = (r) => [
  [r.x + r.w / 2, r.y],
  [r.x + r.w, r.y + r.h / 2],
  [r.x + r.w / 2, r.y + r.h],
  [r.x, r.y + r.h / 2],
]
const onSideMid = (x, y, r) => sideMids(r).some(([mx, my]) => Math.abs(mx - x) <= 1 && Math.abs(my - y) <= 1)

export const JOURNEYS = {
  snapping: {
    about: 'drag a card: equal-gap guides show 48/48 and it snaps back; ⌘-drag moves freely; undo restores',
    async run({ page, expect, shot }) {
      await goSlide(page, 2)
      const card = cards(await state(page)).find((c) => c.x === 700)
      expect(!!card, 'middle card starts at x=700')
      const grab = [960, 900]
      await page.mouse.move(...(await toScreen(page, ...grab)))
      await page.mouse.down()
      await page.mouse.move(...(await toScreen(page, grab[0] + 60, grab[1])), { steps: 6 })
      await page.mouse.move(...(await toScreen(page, grab[0] + 3, grab[1])), { steps: 3 })
      const gaps = await page.locator('.guide-gap span').allTextContents()
      await shot('snap-guides')
      await page.mouse.up()
      expect(gaps.filter((g) => g === '48').length >= 2, `equal-gap labels during drag: ${JSON.stringify(gaps)}`)
      const snapped = cards(await state(page)).find((c) => c.id === card.id)
      expect(snapped.x === 700 && snapped.y === 560, `card snapped back to 700,560 (got ${snapped.x},${snapped.y})`)

      await drag(page, grab, [grab[0] + 150, grab[1]], { hold: [MOD] })
      const moved = cards(await state(page)).find((c) => c.id === card.id)
      expect(moved.x === 850, `⌘-drag moves exactly +150 (x=${moved.x})`)
      await shot('moved')
      await page.keyboard.press(`${MOD}+z`)
      const back = cards(await state(page)).find((c) => c.id === card.id)
      expect(back.x === 700, `undo restores x=700 (x=${back.x})`)
    },
  },

  'text-undo': {
    about: 'double-click a text box, retype it, Esc commits; undo and redo swap the text',
    async run({ page, expect, shot }) {
      const original = 'ダブルクリックで文字を編集できます'
      const target = objectsOf(await state(page)).find((o) => o.text === original)
      expect(!!target, 'sample subtitle exists')
      await page.mouse.dblclick(...(await toScreen(page, target.x + 100, target.y + 20)))
      await page.keyboard.type('検証テキスト')
      await page.keyboard.press('Escape')
      const after = objectsOf(await state(page)).find((o) => o.id === target.id)
      expect(after.text === '検証テキスト', `text committed (${after.text})`)
      await shot('edited')
      await page.keyboard.press(`${MOD}+z`)
      expect(objectsOf(await state(page)).find((o) => o.id === target.id).text === original, 'undo restores text')
      await page.keyboard.press(`${MOD}+Shift+z`)
      expect(objectsOf(await state(page)).find((o) => o.id === target.id).text === '検証テキスト', 'redo reapplies text')
    },
  },

  table: {
    about: 'insert a table, type cells with Tab, Tab past the end adds a row, drag a column border',
    async run({ page, expect, shot }) {
      await page.getByRole('button', { name: '表を挿入', exact: true }).click()
      await page.locator('.canvas td[data-cell="1,0"]').dblclick()
      await page.keyboard.type('A1')
      await page.keyboard.press('Tab')
      await page.keyboard.type('B1')
      for (let i = 0; i < 8; i++) await page.keyboard.press('Tab')
      await page.keyboard.type('new')
      await page.keyboard.press('Escape')
      let t = objectsOf(await state(page)).find((o) => o.type === 'table')
      expect(t.rows.length === 5, `Tab past the last cell adds a row (${t.rows.length} rows)`)
      expect(t.rows[1][0] === 'A1' && t.rows[1][1] === 'B1' && t.rows[4][0] === 'new', `cells hold typed text ${JSON.stringify(t.rows)}`)
      const dom = await page.locator('.canvas .obj-table').evaluate((el) => el.offsetHeight)
      expect(Math.abs(dom - t.h) <= 1, `stored height ${t.h} matches rendered ${dom}`)
      const border = t.x + t.cols[0] * t.w
      await drag(page, [border, t.y + 40], [border + 100, t.y + 40])
      t = objectsOf(await state(page)).find((o) => o.type === 'table')
      expect(Math.abs(t.cols[0] * t.w - (border - t.x + 100)) < 3, `first column widened by 100 (cols ${t.cols.map((c) => c.toFixed(3))})`)
      await shot('table')
    },
  },

  chart: {
    about: 'insert a chart, double-click opens its data editor, edit and paste data, switch bar/line/pie/donut',
    async run({ page, expect, shot }) {
      await page.getByRole('button', { name: 'グラフを挿入', exact: true }).click()
      const inserted = objectsOf(await state(page)).find((o) => o.type === 'chart')
      await page.mouse.dblclick(...(await toScreen(page, inserted.x + inserted.w / 2, inserted.y + inserted.h / 2)))
      expect(await page.getByRole('button', { name: '完了' }).isVisible(), 'double-clicking the chart opens its data editor')
      await page.getByRole('button', { name: '完了' }).click()
      await page.getByRole('button', { name: 'データを編集' }).click()
      await page.locator('[data-grid="1,1"]').fill('99')
      await page.locator('[data-grid="2,0"]').click()
      await page.evaluate(() => navigator.clipboard.writeText('Q\t1\t2\nR\t3\t4\n'))
      await page.keyboard.press(`${MOD}+v`)
      await shot('data-editor')
      await page.getByRole('button', { name: '完了' }).click()
      let c = objectsOf(await state(page)).find((o) => o.type === 'chart')
      expect(c.series[0].values[0] === 99, `typed value stored (${c.series[0].values})`)
      expect(c.labels[1] === 'Q' && c.labels[2] === 'R' && c.series[1].values[2] === 4, `pasted block stored ${JSON.stringify(c.labels)} ${JSON.stringify(c.series.map((s) => s.values))}`)
      for (const [label, kind] of [['折れ線', 'line'], ['円', 'pie'], ['ドーナツ', 'donut'], ['棒', 'bar']]) {
        await page.locator('.ctx').getByRole('button', { name: label, exact: true }).click()
        c = objectsOf(await state(page)).find((o) => o.type === 'chart')
        expect(c.kind === kind, `kind ${kind}`)
        await shot(`chart-${kind}`)
      }
    },
  },

  connectors: {
    about: 'draw an arrow card→card, it attaches; moving a card drags the end along; moving the arrow detaches it',
    async run({ page, expect, shot }) {
      await goSlide(page, 2)
      const [c1, c2] = cards(await state(page)).sort((a, b) => a.x - b.x)
      await page.keyboard.press('l')
      await drag(page, [c1.x + 260, c1.y + 180], [c2.x + 260, c2.y + 180])
      let line = objectsOf(await state(page)).find((o) => o.type === 'line')
      expect(line?.startBind?.id === c1.id && line?.endBind?.id === c2.id, `both ends attach to the card bases ${JSON.stringify([line?.startBind, line?.endBind])}`)
      await page.keyboard.press('Escape')
      await drag(page, [c2.x + 260, c2.y + 340], [c2.x + 260, c2.y + 440], { hold: [MOD] })
      const st = await state(page)
      const moved = objectsOf(st).find((o) => o.id === c2.id)
      line = objectsOf(st).find((o) => o.type === 'line')
      const e = ends(line)
      expect(moved.y === c2.y + 100, `card moved down 100 (y=${moved.y})`)
      expect(onSideMid(e.x2, e.y2, moved) && onSideMid(e.x1, e.y1, c1), `ends sit on side midpoints ${JSON.stringify(e)}`)
      await shot('followed')
      const mid = [(e.x1 + e.x2) / 2, (e.y1 + e.y2) / 2]
      await page.keyboard.press('Escape')
      await drag(page, mid, [mid[0], mid[1] - 150])
      line = objectsOf(await state(page)).find((o) => o.type === 'line')
      expect(!line.startBind && !line.endBind, 'dragging the arrow itself detaches both ends')
      await shot('detached')
    },
  },

  'code-block': {
    about: 'insert a code block, type into it, click away commits, keywords highlighted, change language',
    async run({ page, expect, shot }) {
      await page.getByRole('button', { name: 'コードブロックを挿入', exact: true }).click()
      await page.keyboard.type('\nconst verified = true')
      await page.mouse.click(...(await toScreen(page, 60, 60)))
      let code = objectsOf(await state(page)).find((o) => o.type === 'code')
      expect(code.code.endsWith('\nconst verified = true'), 'typed line committed on click-away')
      expect((await page.locator('.canvas .obj-code .hljs-keyword').count()) > 0, 'keywords are highlighted')
      const dom = await page.locator('.canvas .obj-code').evaluate((el) => el.offsetHeight)
      expect(Math.abs(dom - code.h) <= 1, `stored height ${code.h} matches rendered ${dom}`)
      await page.mouse.click(...(await toScreen(page, code.x + 40, code.y + 20)))
      await page.locator('.ctx select').selectOption('python')
      code = objectsOf(await state(page)).find((o) => o.type === 'code')
      expect(code.language === 'python', `language switched (${code.language})`)
      await shot('code')
    },
  },

  'file-save-open': {
    about: 'save as .ksb (download path), start a new document, reopen the file: identical document',
    options: { noFsAccess: true },
    async run({ page, expect, shot, dir }) {
      await page.getByRole('button', { name: '表を挿入', exact: true }).click()
      await page.keyboard.press('Escape')
      const before = (await state(page)).doc
      await page.getByRole('button', { name: 'ファイル', exact: true }).click()
      const [download] = await Promise.all([page.waitForEvent('download'), page.locator('.menu-item', { hasText: '名前を付けて保存' }).click()])
      const file = join(dir, 'saved.ksb')
      await download.saveAs(file)
      const zip = unzipSync(new Uint8Array(readFileSync(file)))
      const manifest = JSON.parse(strFromU8(zip['manifest.json']))
      expect(manifest.format === 'ksb' && !!zip['document.json'], `zip has manifest (${manifest.format} v${manifest.version}) and document.json`)
      await page.getByRole('button', { name: 'ファイル', exact: true }).click()
      await page.locator('.menu-item', { hasText: '新規作成' }).click()
      const blank = (await state(page)).doc
      expect(blank.slides.length === 1 && blank.slides[0].objects.length === 0, 'new document is blank')
      await page.getByRole('button', { name: 'ファイル', exact: true }).click()
      const chooser = await fileChooser(page, () => page.locator('.menu-item', { hasText: '開く' }).click())
      await chooser.setFiles(file)
      await page.waitForFunction(() => document.querySelectorAll('.film .thumb').length === 2)
      const after = (await state(page)).doc
      expect(JSON.stringify(after) === JSON.stringify(before), 'reopened document equals the saved one')
      await shot('reopened')
    },
  },

  'discard-guard': {
    about: 'an untouched document is replaced without asking; an edited one asks first, and Cancel keeps it',
    async run({ page, expect }) {
      await page.getByRole('button', { name: 'ファイル', exact: true }).click()
      await page.locator('.menu-item', { hasText: '新規作成' }).click()
      expect((await state(page)).doc.slides[0].objects.length === 0, 'untouched sample is replaced by a blank document with no prompt')
      await page.getByRole('button', { name: '表を挿入', exact: true }).click()
      await page.keyboard.press('Escape')
      const edited = (await state(page)).doc
      // The harness fails any journey that meets a dialog; this one expects exactly one.
      page.removeAllListeners('dialog')
      const prompts = []
      page.on('dialog', (d) => {
        prompts.push(d.message())
        d.dismiss()
      })
      await page.getByRole('button', { name: 'ファイル', exact: true }).click()
      await page.locator('.menu-item', { hasText: '新規作成' }).click()
      expect(prompts.length === 1 && prompts[0].includes('保存していない変更'), `edited document asks before discarding (${JSON.stringify(prompts)})`)
      expect(JSON.stringify((await state(page)).doc) === JSON.stringify(edited), 'Cancel keeps the edited document')
    },
  },

  image: {
    about: 'press I, pick a PNG in the file chooser: an image object appears, sized from the picture',
    async run({ page, expect, shot, dir }) {
      // 3×2 red PNG
      const file = join(dir, 'pixel.png')
      writeFileSync(file, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAIAAAASFvFNAAAAEElEQVR4nGP4z8AAQQxwFgBB0gX7h/C5SAAAAABJRU5ErkJggg==', 'base64'))
      await page.mouse.click(...(await toScreen(page, 60, 60)))
      const chooser = await fileChooser(page, () => page.keyboard.press('i'))
      await chooser.setFiles(file)
      await page.waitForFunction(() => document.querySelector('.canvas img') !== null)
      const img = objectsOf(await state(page)).find((o) => o.type === 'image')
      expect(!!img?.assetId, `image object stored with an asset id (${img?.assetId})`)
      expect(img.w / img.h === 1.5, `aspect ratio kept from the 3×2 picture (${img.w}×${img.h})`)
      await page.locator('.ctx').getByRole('button', { name: '全体を表示', exact: true }).click()
      const fitted = objectsOf(await state(page)).find((o) => o.id === img.id)
      expect(fitted.fit === 'contain', `fit switched from ${img.fit} to ${fitted.fit}`)
      await shot('image')
    },
  },

  'text-style': {
    about: 'select the title, set font しっぽり明朝 from the picker, italic, strikethrough and 行間 2.0: stored, rendered (also while editing), font file loaded',
    async run({ page, expect, shot }) {
      const title = objectsOf(await state(page)).find((o) => o.text?.startsWith(SHIPPORI_TEXT))
      await clickAt(page, title.x + 200, title.y + 60)
      expect((await state(page)).selection.includes(title.id), 'title selected')
      const select = page.locator('.ctx .font-select select')
      expect((await select.inputValue()) === 'Zen Kaku Gothic New', `picker shows the stored font (${await select.inputValue()})`)
      // open the list once so the screenshot shows each name in its own face
      await select.click()
      await page.waitForTimeout(800)
      await shot('font-list')
      await page.keyboard.press('Escape')
      expect((await state(page)).selection.includes(title.id), 'Esc closes the font list and keeps the selection')
      await select.selectOption('Shippori Mincho')
      await page.getByRole('button', { name: '斜体' }).click()
      await page.getByRole('button', { name: '取り消し線' }).click()
      await place(page, { 行間: '2' })
      const o = objectsOf(await state(page)).find((x) => x.id === title.id)
      expect(o.style.fontFamily === 'Shippori Mincho', `font stored as the family name (${o.style.fontFamily})`)
      expect(o.style.italic === true && o.style.strike === true, `italic ${o.style.italic}, strike ${o.style.strike}`)
      expect(o.style.lineHeight === 2, `line height stored as 2 (${o.style.lineHeight})`)
      expect(await page.getByRole('button', { name: '斜体' }).getAttribute('aria-pressed') === 'true', 'italic button shows pressed')
      await page.evaluate(() => document.fonts.ready)
      const r = await renderedStyle(page, title.id)
      expect(r.fontStyle === 'italic' && r.decoration === 'line-through', `rendered ${r.fontStyle} / ${r.decoration}`)
      expect(r.lineHeight === `${o.style.fontSize * 2}px`, `rendered line height ${r.lineHeight}`)
      expect(r.fontFamily.startsWith('"Shippori Mincho"'), `rendered font ${r.fontFamily}`)
      expect(Math.abs(r.h - o.h) <= 1 && o.h > title.h, `auto height grew ${title.h} → ${o.h} (rendered ${r.h})`)
      const loaded = await page.evaluate((t) => document.fonts.check('900 120px "Shippori Mincho"', t), SHIPPORI_TEXT)
      expect(loaded, 'Shippori Mincho is loaded for the title text')
      const links = await page.evaluate(() => [...document.querySelectorAll('link[rel=stylesheet]')].map((l) => l.href).filter((h) => h.includes('family=Shippori+Mincho:wght')))
      expect(links.length === 1, `one stylesheet link added for the new font (${links.length})`)
      await page.keyboard.press('Escape')
      await shot('styled')
      await page.mouse.dblclick(...(await toScreen(page, o.x + 200, o.y + 60)))
      const editing = await page.locator('.canvas .editable').evaluate((el) => {
        const c = getComputedStyle(el)
        return { fontStyle: c.fontStyle, decoration: getComputedStyle(el.parentElement).textDecorationLine, family: c.fontFamily }
      })
      expect(editing.fontStyle === 'italic' && editing.decoration === 'line-through' && editing.family.startsWith('"Shippori Mincho"'), `while editing: ${JSON.stringify(editing)}`)
      await shot('editing')
      await page.keyboard.press('Escape')
      await page.keyboard.press(`${MOD}+z`)
      expect(objectsOf(await state(page)).find((x) => x.id === title.id).style.lineHeight === 1.2, 'undo restores the previous line height')
    },
  },

  'old-document': {
    about: 'open a pre-change .ksb (CSS font stacks, no italic/strike/slideNumbers) and restore an old autosave: both load with the fields filled in and the picker shows the font',
    options: { noFsAccess: true },
    async run({ page, expect, shot, dir }) {
      const { doc: legacy, bytes } = legacyKsb()
      const file = join(dir, 'legacy.ksb')
      writeFileSync(file, bytes)
      const check = (doc, where) => {
        const styles = doc.slides[0].objects.map((o) => o.style)
        expect(doc.slideNumbers === false, `${where}: slideNumbers loads as false`)
        expect(styles.every((s) => s.italic === false && s.strike === false), `${where}: italic and strike load as false`)
        expect(JSON.stringify(styles.map((s) => s.fontFamily)) === JSON.stringify(['Zen Kaku Gothic New', 'Inter', 'Inter']), `${where}: font stacks become family names ${JSON.stringify(styles.map((s) => s.fontFamily))}`)
      }
      await page.getByRole('button', { name: 'ファイル', exact: true }).click()
      const chooser = await fileChooser(page, () => page.locator('.menu-item', { hasText: '開く' }).click())
      await chooser.setFiles(file)
      await page.waitForFunction(() => document.querySelectorAll('.film .thumb').length === 1)
      check((await state(page)).doc, 'opened .ksb')
      await clickAt(page, 300, 425)
      expect((await page.locator('.ctx .font-select select').inputValue()) === 'Inter', 'picker shows Inter for the old "Inter", sans-serif text')
      expect(await page.locator('.ctx').getByRole('button', { name: '斜体' }).getAttribute('aria-pressed') === 'false', 'italic shows off')
      await shot('opened')

      // an autosave written by the previous version: put it in IndexedDB as-is and reload
      await page.waitForTimeout(800)
      await page.evaluate((doc) => new Promise((resolve, reject) => {
        const req = indexedDB.open('keyval-store')
        req.onsuccess = () => {
          const tx = req.result.transaction('keyval', 'readwrite')
          tx.objectStore('keyval').put({ doc, assets: [], fileName: 'old.ksb', handle: null, savedToFile: true }, 'ksb:autosave')
          tx.oncomplete = () => resolve()
          tx.onerror = () => reject(tx.error)
        }
        req.onerror = () => reject(req.error)
      }), { ...legacy, title: '古い自動保存' })
      await page.reload()
      await page.waitForFunction(() => document.querySelector('.file-meta')?.textContent?.includes('古い自動保存'))
      const st = await state(page)
      check(st.doc, 'restored autosave')
      expect(!(await page.locator('.file-meta').textContent()).includes('未保存'), 'the restored document still counts as saved')
      await shot('restored')
    },
  },

  'slide-numbers': {
    about: 'turn on すべてのスライドに付ける with nothing selected: numbers on the canvas, every thumbnail, the slideshow and the print (PDF) pages; off again removes them',
    async run({ page, expect, shot }) {
      await page.keyboard.press('Escape')
      const toggle = page.locator('.ctx').getByRole('switch', { name: 'すべてのスライドに付ける' })
      expect(await toggle.getAttribute('aria-checked') === 'false', 'off by default')
      await toggle.click()
      expect((await state(page)).doc.slideNumbers === true, 'stored on the document')
      expect((await page.locator('.canvas .slide-number').textContent()) === '1', 'canvas shows 1')
      expect(JSON.stringify(await page.locator('.film .thumb .slide-number').allTextContents()) === '["1","2"]', 'thumbnails show 1 and 2')
      const box = await page.locator('.canvas .slide-number').boundingBox()
      const canvas = await page.locator('.canvas').boundingBox()
      expect(box.x + box.width > canvas.x + canvas.width * 0.9 && box.y > canvas.y + canvas.height * 0.9, 'sits at the bottom right')
      await shot('canvas')
      await goSlide(page, 2)
      expect((await page.locator('.canvas .slide-number').textContent()) === '2', 'slide 2 shows 2')

      await page.locator('.play').click()
      await page.locator('.show').waitFor()
      expect((await page.locator('.show .slide-number').textContent()) === '2', 'slideshow shows 2')
      await page.keyboard.press('ArrowLeft')
      await page.waitForFunction(() => document.querySelector('.show .slide-number')?.textContent === '1')
      await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)))
      await shot('slideshow')
      await page.keyboard.press('Escape')
      await page.locator('.show').waitFor({ state: 'detached' })

      // headless Chrome has no print dialog: stand in for it and read the pages the PDF would get
      await page.evaluate(() => {
        window.print = () => {
          window.__printed = [...document.querySelectorAll('.print-page .slide-number')].map((e) => e.textContent)
          window.dispatchEvent(new Event('afterprint'))
        }
      })
      await page.keyboard.press(`${MOD}+p`)
      await page.waitForFunction(() => window.__printed)
      expect(JSON.stringify(await page.evaluate(() => window.__printed)) === '["1","2"]', 'print pages carry 1 and 2')

      await page.keyboard.press('Escape')
      await page.locator('.ctx').getByRole('switch', { name: 'すべてのスライドに付ける' }).click()
      expect((await page.locator('.slide-number').count()) === 0, 'turning it off removes every number')
    },
  },

  'slide-number-hide': {
    about: 'with slide numbers on, このスライドでは隠す on the cover removes its number but keeps the count (slide 2 still shows 2) on the canvas, thumbnails and print pages; it is saved with the slide and ⌘Z brings the number back',
    async run({ page, expect, shot }) {
      await page.keyboard.press('Escape')
      const hide = page.locator('.ctx').getByRole('switch', { name: 'このスライドでは隠す' })
      expect((await hide.count()) === 0, 'no hide switch while numbers are off')
      await page.locator('.ctx').getByRole('switch', { name: 'すべてのスライドに付ける' }).click()
      expect((await hide.getAttribute('aria-checked')) === 'false', 'the hide switch appears, off')
      await hide.click()
      const doc = (await state(page)).doc
      expect(doc.slides[0].hideNumber === true && doc.slides[1].hideNumber === false, 'stored on the cover only')
      expect((await page.locator('.canvas .slide-number').count()) === 0, 'the cover shows no number')
      expect(JSON.stringify(await page.locator('.film .thumb .slide-number').allTextContents()) === '["2"]', 'thumbnails: none on the cover, 2 on slide 2')
      expect((await hide.getAttribute('aria-checked')) === 'true', 'the switch reads on')
      await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)))
      await shot('cover-hidden')
      await goSlide(page, 2)
      expect((await page.locator('.canvas .slide-number').textContent()) === '2', 'slide 2 still shows 2')
      expect((await hide.getAttribute('aria-checked')) === 'false', 'slide 2 has its own switch, off')

      await page.evaluate(() => {
        window.print = () => {
          window.__printed = [...document.querySelectorAll('.print-page .slide-number')].map((e) => e.textContent)
          window.dispatchEvent(new Event('afterprint'))
        }
      })
      await page.keyboard.press(`${MOD}+p`)
      await page.waitForFunction(() => window.__printed)
      expect(JSON.stringify(await page.evaluate(() => window.__printed)) === '["2"]', 'print pages: none on the cover, 2 on slide 2')

      const json = await page.evaluate(() => window.ksb.getDocument())
      expect(json.slides[0].hideNumber === true && !('hideNumber' in json.slides[1]), 'the AI JSON writes hideNumber only where it is on')

      await page.keyboard.press(`${MOD}+z`)
      expect(JSON.stringify(await page.locator('.film .thumb .slide-number').allTextContents()) === '["1","2"]', '⌘Z brings the cover number back')
    },
  },

  templates: {
    about: 'the テンプレート picker inserts お品書き, インパクト, 自己紹介 and シネスコ with their layouts',
    async run({ page, expect, shot }) {
      const add = async (name) => {
        await page.getByTitle('スライドを追加').click()
        const dialog = page.getByRole('dialog', { name: 'テンプレート' })
        await dialog.waitFor()
        expect((await dialog.locator('h4').textContent()) === 'テンプレート', 'picker heading reads テンプレート')
        if (name === 'お品書き') {
          await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)))
          await shot('picker')
        }
        await dialog.locator('.layout-item', { hasText: name }).click()
        await page.keyboard.press('Escape')
        await page.mouse.move(0, 0)
        return objectsOf(await state(page))
      }
      let objs = await add('お品書き')
      const texts = objs.map((o) => o.text)
      expect(texts.includes('お品書き') && ['01', '02', '03', '04'].every((n) => texts.includes(n)), `title and items 01–04 (${texts})`)
      await shot('toc')
      objs = await add('インパクト')
      const big = objs.find((o) => o.type === 'text')
      expect(objs.length === 1 && big.text === '夢は\nでっかく' && big.style.fontSize === 300 && big.style.align === 'center', `one centered 300px text ${JSON.stringify(big?.text)}`)
      const mid = big.y + big.h / 2
      expect(Math.abs(mid - 540) < 40, `vertically centered (middle at ${mid})`)
      await shot('impact')
      objs = await add('自己紹介')
      const labels = objs.map((o) => o.text)
      expect(['所属', '肩書き', '好きな技術', 'GitHub', 'Twitter'].every((l) => labels.includes(l)), `profile fields ${labels}`)
      expect(objs.every((o) => o.x >= 960), 'everything sits on the right half (left half free for a photo)')
      await shot('profile')
      objs = await add('シネスコ')
      const bands = objs.filter((o) => o.type === 'rect').map(({ x, y, w, h, fill }) => ({ x, y, w, h, fill }))
      expect(bands.length === 2 && bands[0].y === 0 && bands[0].h === 162 && bands[1].y === 972 && bands[1].h === 108 && bands.every((b) => b.x === 0 && b.w === 1920), `bands ${JSON.stringify(bands)}`)
      expect(bands.every((b) => b.fill !== '#000000' && b.fill === bands[0].fill), `soft solid color ${bands[0].fill}`)
      await shot('cinema')
      expect((await state(page)).doc.slides.length === 6, 'four slides added after the sample')
    },
  },

  'pptx-export': {
    about: 'add a slide with table, bar and pie charts, code, arrow and image; export to PowerPoint with the default system fonts and again with ksb fonts; each download matches the document and its font choice, and the dialog remembers the last choice',
    async run({ page, expect, shot, dir, log }) {
      await goSlide(page, 2)
      await page.getByTitle('スライドを追加').click()
      await page.locator('.layout-item', { hasText: '白紙' }).click()
      expect((await state(page)).doc.slides.length === 3, 'blank slide added as slide 3')

      await page.getByRole('button', { name: '表を挿入', exact: true }).click()
      await place(page, { X: 120, Y: 120, W: 820 })
      await page.locator('.canvas td[data-cell="1,0"]').dblclick()
      await page.keyboard.type('項目A')
      await page.keyboard.press('Tab')
      await page.keyboard.type('12')
      await page.keyboard.press('Escape')

      await page.getByRole('button', { name: 'グラフを挿入', exact: true }).click()
      await place(page, { X: 1000, Y: 80, W: 820, H: 440 })
      await page.locator('.ctx').getByRole('switch', { name: '数値を表示' }).click()

      await page.getByRole('button', { name: 'グラフを挿入', exact: true }).click()
      await page.locator('.ctx').getByRole('button', { name: '円', exact: true }).click()
      await place(page, { X: 1000, Y: 560, W: 420, H: 420 })
      await page.locator('.ctx').getByRole('switch', { name: '割合を表示' }).click()

      await page.getByRole('button', { name: 'コードブロックを挿入', exact: true }).click()
      await page.keyboard.type('\n// 書き出し')
      await page.mouse.click(...(await toScreen(page, 60, 1040)))
      const code = objectsOf(await state(page)).find((o) => o.type === 'code')
      await page.mouse.click(...(await toScreen(page, code.x + 40, code.y + 20)))
      await place(page, { X: 120, Y: 440, W: 820 })
      await page.locator('.ctx').getByRole('switch', { name: '行番号' }).click()

      await page.keyboard.press('l')
      await drag(page, [560, 1000], [940, 820], { hold: [MOD] })
      await page.keyboard.press('Escape')

      // a Mincho text in italic and strikethrough, and slide numbers on every slide
      await page.keyboard.press('t')
      await clickAt(page, 1000, 1000)
      await page.keyboard.type('明朝の斜体')
      await page.keyboard.press('Escape')
      await page.locator('.ctx .font-select select').selectOption('Shippori Mincho')
      await page.getByRole('button', { name: '斜体' }).click()
      await page.getByRole('button', { name: '取り消し線' }).click()
      await page.keyboard.press('Escape')
      await page.locator('.ctx').getByRole('switch', { name: 'すべてのスライドに付ける' }).click()

      const png = join(dir, 'pixel.png')
      writeFileSync(png, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAIAAAASFvFNAAAAEElEQVR4nGP4z8AAQQxwFgBB0gX7h/C5SAAAAABJRU5ErkJggg==', 'base64'))
      // The I key is covered by the image journey; the toolbar button is the deterministic path here.
      const chooser = await fileChooser(page, () => page.getByRole('button', { name: '画像を挿入', exact: true }).click())
      await chooser.setFiles(png)
      await page.waitForFunction(() => document.querySelector('.canvas img') !== null)
      await place(page, { X: 1460, Y: 640, W: 360, H: 240 })
      await page.keyboard.press('Escape')

      const st = await state(page)
      const kinds = objectsOf(st).map((o) => (o.type === 'chart' ? `chart:${o.kind}` : o.type)).sort()
      expect(JSON.stringify(kinds) === JSON.stringify(['chart:bar', 'chart:pie', 'code', 'image', 'line', 'table', 'text']), `slide 3 holds ${kinds}`)
      const mincho = objectsOf(st).find((o) => o.type === 'text')
      expect(mincho.style.fontFamily === 'Shippori Mincho' && mincho.style.italic && mincho.style.strike && st.doc.slideNumbers, `styled text ${JSON.stringify(mincho.style)} and slide numbers ${st.doc.slideNumbers}`)
      // before the first save there is no status line at all
      const fileStatus = () => page.locator('.file-meta').evaluate((el) => el.querySelector('small')?.textContent ?? '')
      const status = await fileStatus()

      const SYSTEM = 'どのPCでも同じに見えるフォント'
      const KSB = 'ksb と同じフォント'
      const dialog = page.getByRole('dialog', { name: 'PowerPointに書き出し' })
      const openDialog = async () => {
        await page.getByRole('button', { name: 'ファイル', exact: true }).click()
        await page.locator('.menu-item', { hasText: 'PowerPointに書き出し' }).click()
        await dialog.waitFor()
        // let the fade-in finish so the screenshot shows the dialog as the user sees it
        await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)))
      }
      const checked = async () => dialog.getByRole('radio', { checked: true }).textContent()
      const exportAs = async (name) => {
        const [download] = await Promise.all([page.waitForEvent('download'), dialog.getByRole('button', { name: '書き出す' }).click()])
        expect(download.suggestedFilename() === `${st.doc.title}.pptx`, `download named ${download.suggestedFilename()}`)
        const file = join(dir, name)
        await download.saveAs(file)
        await page.getByText('PowerPointに書き出しました').first().waitFor()
        expect(!(await dialog.isVisible()), 'the dialog closes on export')
        return file
      }

      await openDialog()
      expect((await checked()).startsWith(SYSTEM), `first export offers system fonts (${await checked()})`)
      await shot('font-choice')
      const file = await exportAs('export.pptx')
      expect((await fileStatus()) === status, `export leaves the file status as it was (${JSON.stringify(status)})`)

      await openDialog()
      await dialog.getByRole('radio', { name: KSB }).click()
      const ksbFile = await exportAs('export-ksb.pptx')

      await openDialog()
      expect((await checked()).startsWith(KSB), `the dialog remembers the last choice (${await checked()})`)
      await page.keyboard.press('Escape')
      await dialog.waitFor({ state: 'hidden' })

      // ksb's own rendering of each slide, next to the PowerPoint thumbnails the check renders
      const thumbs = join(dir, 'thumbs')
      mkdirSync(thumbs, { recursive: true })
      await page.mouse.move(0, 0)
      for (let n = 1; n <= st.doc.slides.length; n++) {
        await goSlide(page, n)
        await page.keyboard.press('Escape')
        await page.locator('.canvas').screenshot({ path: join(thumbs, `ksb-slide-${n}.png`) })
      }
      await shot('exported')

      const doc = (await state(page)).doc
      writeFileSync(join(dir, 'doc.json'), JSON.stringify(doc, null, 2))
      writeFileSync(join(dir, 'images.json'), JSON.stringify(await imageInfos(page)))
      const check = (pptx, fonts, ...extra) => {
        let out
        let ok = true
        try {
          out = execFileSync(process.execPath, [PPTX_CHECK, `--doc=${join(dir, 'doc.json')}`, `--images=${join(dir, 'images.json')}`, `--pptx=${pptx}`, `--fonts=${fonts}`, ...extra], { encoding: 'utf8' })
        } catch (e) {
          ok = false
          out = `${e.stdout ?? ''}${e.stderr ?? ''}`
        }
        for (const line of out.trim().split('\n')) log(line)
        expect(ok, `pptx-check: the ${fonts}-font download matches the document`)
      }
      check(file, 'system', `--thumbs=${thumbs}`)
      check(ksbFile, 'ksb')
    },
  },

  'ai-json-open': {
    about: 'open an AI-written JSON (few fields, no ids) through 開く: five slides laid out with the defaults, no corrections, not marked unsaved',
    options: { noFsAccess: true },
    async run({ page, expect, shot }) {
      const chooser = await fileChooser(page, async () => (await openMenu(page, '開く')).click())
      await chooser.setFiles(AI_DECK)
      await page.waitForFunction(() => document.querySelectorAll('.film .thumb').length === 5)
      checkAiDeck(expect, (await state(page)).doc, 'opened JSON')
      const toast = await toastText(page)
      expect(toast.includes('を開きました') && !toast.includes('直しました'), `toast: ${toast}`)
      expect(!(await page.locator('.file-meta').textContent()).includes('未保存'), 'a freshly opened JSON is not unsaved')
      await shotAll(page, shot, 5, 'ai-deck')
    },
  },

  'ai-json-drop': {
    about: 'drop a tiny hand-written JSON (with mistakes) on the canvas: it opens, the mistakes are fixed and reported in the toast',
    async run({ page, expect, shot }) {
      const json = JSON.stringify({ slides: [{ objects: [
        { type: 'text', text: '落としたJSON', fontSize: 96, fontWeight: 900 },
        { type: 'text', text: '本文', fontFamily: 'Comic Sans' },
        { type: 'star' },
        { type: 'chart', labels: ['A', 'B', 'C'], series: [{ name: '売上', values: [3, 5] }] },
      ] }] })
      await dropJson(page, 'メモ.json', json)
      await page.waitForFunction(() => document.querySelectorAll('.film .thumb').length === 1)
      const { doc } = await state(page)
      const [title, body, chart] = doc.slides[0].objects
      expect(doc.title === 'メモ' && doc.slides[0].objects.length === 3, `title from the file name, the unknown type dropped (${doc.title}, ${doc.slides[0].objects.length} objects)`)
      expect(title.y === 120 && body.y === 120 + 96 * 1.5 + 40 && body.style.fontFamily === 'Zen Kaku Gothic New', `flowed below the title (y ${body.y}); unknown font replaced by the default`)
      expect(JSON.stringify(chart.series[0].values) === '[3,5,0]', `chart values padded to the labels (${chart.series[0].values})`)
      const toast = await toastText(page)
      expect(toast.includes('3件を直しました'), `toast reports the fixes: ${toast}`)
      await shot('dropped')
    },
  },

  'doc-link': {
    about: 'open a #doc= link built with the llms.txt JS snippet: deck appears, hash cleared, survives reload; a Python-built link pasted over unsaved edits asks first',
    async run({ page, expect, shot }) {
      const deck = JSON.parse(readFileSync(AI_DECK, 'utf8'))
      const link = await docLink(page, deck)
      await page.goto('about:blank')
      await page.goto(link)
      await page.waitForFunction(() => document.querySelectorAll('.film .thumb').length === 5)
      checkAiDeck(expect, (await state(page)).doc, 'link')
      expect((await page.evaluate(() => location.hash)) === '', 'the hash is cleared after loading')
      await shot('from-link')
      await page.waitForTimeout(800)
      await page.reload()
      await page.locator('.canvas').waitFor()
      expect((await state(page)).doc.slides.length === 5, 'reload keeps the linked deck (autosaved, not reloaded from the link)')

      await page.getByRole('button', { name: '表を挿入', exact: true }).click()
      await page.keyboard.press('Escape')
      page.removeAllListeners('dialog')
      const prompts = []
      page.on('dialog', (d) => {
        prompts.push(d.message())
        d.accept()
      })
      const pyLink = await docLink(page, { title: 'Python で作った', slides: [{ objects: [{ type: 'text', text: 'pythonから' }] }] }, 'python')
      await page.evaluate((h) => (location.hash = h), new URL(pyLink).hash)
      await page.waitForFunction(() => document.querySelectorAll('.film .thumb').length === 1)
      expect(prompts.length === 1 && prompts[0].includes('保存していない変更'), `unsaved edits ask before the link replaces them (${JSON.stringify(prompts)})`)
      expect((await state(page)).doc.title === 'Python で作った' && (await page.evaluate(() => location.hash)) === '', 'the pasted link (hashchange) opened and was cleared')
    },
  },

  'json-roundtrip': {
    about: 'add a picture, export with JSONに書き出し（AI用）, start a new document, open the JSON: the same document and picture come back',
    options: { noFsAccess: true },
    async run({ page, expect, shot, dir }) {
      const png = join(dir, 'pixel.png')
      writeFileSync(png, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAIAAAASFvFNAAAAEElEQVR4nGP4z8AAQQxwFgBB0gX7h/C5SAAAAABJRU5ErkJggg==', 'base64'))
      await page.mouse.click(...(await toScreen(page, 60, 60)))
      await (await fileChooser(page, () => page.keyboard.press('i'))).setFiles(png)
      await page.waitForFunction(() => document.querySelector('.canvas img') !== null)
      await page.getByRole('button', { name: 'グラフを挿入', exact: true }).click()
      await page.keyboard.press('Escape')
      const before = (await state(page)).doc
      const item = await openMenu(page, 'JSONに書き出し')
      const [download] = await Promise.all([page.waitForEvent('download'), item.click()])
      const file = join(dir, download.suggestedFilename())
      await download.saveAs(file)
      const text = readFileSync(file, 'utf8')
      const json = JSON.parse(text)
      const img = before.slides[0].objects.find((o) => o.type === 'image')
      expect(file.endsWith(`${before.title}.json`) && json.$schema.endsWith('/ksb.schema.json'), `downloaded ${download.suggestedFilename()} with $schema`)
      expect(json.assets?.[img.assetId]?.startsWith('data:image/png;base64,'), 'the picture is inside as a data: URL')
      expect(text.split('\n').length > before.slides.reduce((n, s) => n + s.objects.length, 0), 'one object per line')
      expect(!JSON.stringify(json.slides[1].objects[0]).includes('lineHeight'), 'default values are left out')
      page.removeAllListeners('dialog')
      page.on('dialog', (d) => d.accept())
      await (await openMenu(page, '新規作成')).click()
      await (await fileChooser(page, async () => (await openMenu(page, '開く')).click())).setFiles(file)
      await page.waitForFunction(() => document.querySelectorAll('.film .thumb').length === 2)
      const after = (await state(page)).doc
      expect(canon(after) === canon(before), 'reopened document equals the exported one')
      await page.waitForFunction(() => document.querySelector('.canvas img')?.complete)
      expect(await page.locator('.canvas img').evaluate((el) => el.naturalWidth === 3 && el.naturalHeight === 2), 'the picture shows again (3×2)')
      await shot('reopened')
    },
  },

  'ksb-api': {
    about: 'window.ksb: getDocument returns the short JSON, loadDocument replaces the deck as one undoable edit and returns warnings, bad input throws',
    async run({ page, expect, shot }) {
      const before = (await state(page)).doc
      const result = await page.evaluate(async () => {
        const doc = window.ksb.getDocument()
        doc.slides.push({ objects: [{ type: 'text', text: 'AI が足したスライド', fontSize: 72 }, { type: 'rect', rotation: 45 }] })
        const { warnings } = await window.ksb.loadDocument(doc)
        const err = await window.ksb.loadDocument({ slides: 'none' }).then(() => '', (e) => e.message)
        return { docs: window.ksb.docs, keys: Object.keys(window.ksb), warnings, err }
      })
      expect(result.docs.endsWith('/llms.txt') && result.keys.join() === 'docs,getDocument,loadDocument', `API surface: ${result.keys}`)
      const { doc } = await state(page)
      expect(doc.slides.length === 3 && canon(doc.slides.slice(0, 2)) === canon(before.slides), 'loadDocument added the slide and kept the rest identical (ids too)')
      expect(result.warnings.length === 1 && result.warnings[0].includes('rotation'), `warnings returned: ${JSON.stringify(result.warnings)}`)
      expect(result.err.includes('slides'), `nothing usable throws: ${result.err}`)
      await goSlide(page, 3)
      await shot('loaded')
      await page.keyboard.press(`${MOD}+z`)
      expect(canon((await state(page)).doc) === canon(before), '⌘Z restores the previous deck')
    },
  },

  present: {
    about: 'start the slideshow, advance with →, leave with Esc',
    async run({ page, expect, shot }) {
      await page.locator('.play').click()
      await page.locator('.show').waitFor()
      expect((await page.locator('.show-counter').textContent()).includes('1 / 2'), 'starts on slide 1 of 2')
      await page.keyboard.press('ArrowRight')
      await page.waitForFunction(() => document.querySelector('.show-counter')?.textContent?.includes('2 / 2'))
      await shot('slide-2')
      await page.keyboard.press('Escape')
      await page.locator('.show').waitFor({ state: 'detached' })
      expect((await state(page)).presenting === null, 'presentation ended')
    },
  },

  'text-empty-esc': {
    about: 'click with the text tool, press Esc without typing: the empty box is removed; ⌘Z brings it back',
    async run({ page, expect, shot }) {
      const before = objectsOf(await state(page)).length
      await page.keyboard.press('t')
      await clickAt(page, 1700, 950)
      let st = await state(page)
      const made = objectsOf(st).find((o) => o.id === st.editingId)
      expect(made?.type === 'text' && made.text === '' && objectsOf(st).length === before + 1, `a click adds an empty text box in edit mode (${objectsOf(st).length} objects)`)
      await page.keyboard.press('Escape')
      st = await state(page)
      expect(objectsOf(st).length === before && !objectsOf(st).some((o) => o.id === made.id) && st.editingId === null, 'Esc with no text removes the box and ends editing')
      await page.keyboard.press(`${MOD}+z`)
      st = await state(page)
      const back = objectsOf(st).find((o) => o.id === made.id)
      expect(back?.type === 'text' && back.text === '' && objectsOf(st).length === before + 1, '⌘Z restores the empty box')
      await shot('restored')
    },
  },

  'text-empty-style': {
    about: 'insert a text box, change its size, font and color before typing: the box stays in edit mode, then typing goes straight into it; an empty box still goes when you click away',
    async run({ page, expect, shot }) {
      const before = objectsOf(await state(page)).length
      await page.keyboard.press('t')
      await clickAt(page, 1700, 950)
      let st = await state(page)
      const id = st.editingId
      const box = () => state(page).then((s) => ({ s, o: objectsOf(s).find((o) => o.id === id) }))
      const ctx = page.locator('.ctx')
      const size = ctx.locator('label.num', { hasText: 'pt' }).locator('input')
      await size.fill('72')
      await size.press('Enter')
      let { s, o } = await box()
      expect(o?.style.fontSize === 72 && s.editingId === id, `size change keeps the empty box in edit mode (${o ? o.style.fontSize : 'removed'}, editing ${s.editingId})`)
      const font = ctx.locator('.font-select select')
      const picked = await font.evaluate((el) => el.options[el.options.length - 1].value)
      await font.selectOption(picked)
      ;({ s, o } = await box())
      expect(o?.style.fontFamily === picked && s.editingId === id, `font change keeps it (${o?.style.fontFamily})`)
      await ctx.locator('.swatch').nth(2).click()
      ;({ s, o } = await box())
      expect(!!o && s.editingId === id, 'a color swatch keeps it too')
      // already on, so nothing in the document changes
      await ctx.getByRole('button', { name: '左寄せ', exact: true }).click()
      await page.waitForFunction(() => document.activeElement?.classList.contains('editable'))
      expect((await state(page)).editingId === id, 'focus is back in the text box after the panel clicks, even one that changed nothing')
      await page.keyboard.type('Hello')
      await page.keyboard.press('Escape')
      ;({ s, o } = await box())
      expect(o?.text === 'Hello' && o.style.fontSize === 72 && o.style.fontFamily === picked && s.editingId === null, `typing after the changes fills the styled box (${o?.text})`)
      await shot('styled-text')

      await page.keyboard.press('t')
      await clickAt(page, 300, 950)
      const empty = (await state(page)).editingId
      await size.fill('60')
      await size.press('Enter')
      await ctx.getByText('文字', { exact: true }).click()
      await page.waitForFunction(() => document.activeElement?.classList.contains('editable'))
      expect((await state(page)).editingId === empty, 'clicking a blank part of the panel keeps editing and returns focus to the box')
      await clickAt(page, 960, 1040)
      st = await state(page)
      expect(!objectsOf(st).some((x) => x.id === empty) && objectsOf(st).length === before + 1 && st.editingId === null, 'an empty box is still removed when you click away')
    },
  },

  dialogs: {
    about: 'with the chart data editor, the PowerPoint dialog or the template picker open, tool keys and Delete do nothing; Esc closes it and keeps the document and selection',
    async run({ page, expect, shot }) {
      await page.getByRole('button', { name: 'グラフを挿入', exact: true }).click()
      const dialogs = [
        ['グラフのデータ', () => page.locator('.ctx').getByRole('button', { name: 'データを編集' }).click()],
        ['PowerPointに書き出し', async () => (await openMenu(page, 'PowerPointに書き出し…')).click()],
        ['テンプレート', () => page.getByTitle('スライドを追加').click()],
      ]
      for (const [name, open] of dialogs) {
        const before = await state(page)
        expect(before.selection.length === 1 && before.tool === 'select', `${name}: the chart is selected before opening (${before.selection})`)
        await open()
        const dialog = page.getByRole('dialog', { name, exact: true })
        await dialog.waitFor()
        await shot(`open-${name}`)
        for (const key of ['r', 'o', 'Delete', 'ArrowRight']) await page.keyboard.press(key)
        let st = await state(page)
        expect(canon(st.doc) === canon(before.doc) && st.tool === 'select' && st.selection.join() === before.selection.join(), `${name}: r, o, Delete and → change nothing (tool ${st.tool})`)
        await page.keyboard.press('Escape')
        await dialog.waitFor({ state: 'detached' })
        st = await state(page)
        expect(canon(st.doc) === canon(before.doc) && st.selection.join() === before.selection.join() && st.slideId === before.slideId, `${name}: Esc closes it, document and selection unchanged`)
      }
    },
  },

  align: {
    about: 'align two objects to each other (左右中央, then 左揃え) and one object to the slide (左右中央, 下揃え)',
    async run({ page, expect, shot }) {
      const objs = objectsOf(await state(page))
      const kicker = objs.find((o) => o.text === 'KSB')
      const sub = objs.find((o) => o.text === 'ダブルクリックで文字を編集できます')
      await clickAt(page, kicker.x + 40, kicker.y + 20)
      await page.keyboard.down('Shift')
      await clickAt(page, sub.x + 40, sub.y + 30)
      await page.keyboard.up('Shift')
      expect((await state(page)).selection.length === 2, 'two objects selected')
      const ctx = page.locator('.ctx')
      const get = async () => {
        const o = objectsOf(await state(page))
        return [o.find((x) => x.id === kicker.id), o.find((x) => x.id === sub.id)]
      }
      const left = Math.min(kicker.x, sub.x)
      const right = Math.max(kicker.x + kicker.w, sub.x + sub.w)
      await ctx.getByRole('button', { name: '左右中央', exact: true }).click()
      let [k, s] = await get()
      const mid = (left + right) / 2
      expect(k.x === Math.round(mid - kicker.w / 2) && s.x === Math.round(mid - sub.w / 2) && k.y === kicker.y && s.y === sub.y, `左右中央 centers both on the selection (${k.x}, ${s.x})`)
      await ctx.getByRole('button', { name: '左揃え', exact: true }).click()
      ;[k, s] = await get()
      expect(k.x === left && s.x === left, `左揃え puts both at x=${left} (${k.x}, ${s.x})`)
      await shot('two')

      await page.keyboard.press('Escape')
      await clickAt(page, k.x + 40, k.y + 20)
      expect((await state(page)).selection.join() === kicker.id, 'one object selected')
      await ctx.getByRole('button', { name: '左右中央', exact: true }).click()
      await ctx.getByRole('button', { name: '下揃え', exact: true }).click()
      ;[k] = await get()
      expect(k.x === Math.round(960 - k.w / 2) && k.y === 1080 - k.h, `one object aligns to the slide (${k.x},${k.y} ${k.w}×${k.h})`)
      await shot('one')
    },
  },

  zoom: {
    about: '⌘+wheel far in and far out stops at 400% and 10%; the zoom buttons stop there too; fit returns to the window',
    async run({ page, expect }) {
      const value = () => page.locator('.zoom-value').textContent()
      const fit = await value()
      const wheel = async (dy) => {
        // the middle of the window stays over the stage at any zoom (the slide itself may be scrolled away)
        const { width, height } = page.viewportSize()
        await page.mouse.move(width / 2, height / 2)
        await page.keyboard.down(MOD)
        for (let i = 0; i < 12; i++) await page.mouse.wheel(0, dy)
        await page.keyboard.up(MOD)
      }
      await wheel(-400)
      expect((await value()) === '400%', `wheel in stops at 400% (${await value()})`)
      await page.getByTitle('拡大', { exact: true }).click()
      expect((await value()) === '400%', '拡大 at the limit stays at 400%')
      await wheel(400)
      expect((await value()) === '10%', `wheel out stops at 10% (${await value()})`)
      await page.getByTitle('縮小', { exact: true }).click()
      expect((await value()) === '10%', '縮小 at the limit stays at 10%')
      await page.getByTitle('画面に合わせる').click()
      expect((await value()) === fit, `fit returns to ${fit}`)
    },
  },

  'text-align': {
    about: 'the 文字 section: 中央寄せ / 右寄せ set a text box\'s align; 下 / 上 set a shape\'s vertical position',
    async run({ page, expect, shot }) {
      const sub = objectsOf(await state(page)).find((o) => o.text === 'ダブルクリックで文字を編集できます')
      await clickAt(page, sub.x + 40, sub.y + 30)
      const ctx = page.locator('.ctx')
      const styleOf = async (id) => objectsOf(await state(page)).find((o) => o.id === id).style
      expect(!(await ctx.getByRole('button', { name: '下', exact: true }).count()), 'no vertical buttons for a text box')
      await ctx.getByRole('button', { name: '中央寄せ', exact: true }).click()
      expect((await styleOf(sub.id)).align === 'center', '中央寄せ → align center')
      expect((await ctx.getByRole('button', { name: '中央寄せ', exact: true }).getAttribute('aria-pressed')) === 'true', '中央寄せ shows pressed')
      await ctx.getByRole('button', { name: '右寄せ', exact: true }).click()
      expect((await styleOf(sub.id)).align === 'right', '右寄せ → align right')

      await page.keyboard.press('r')
      await drag(page, [1500, 860], [1800, 1040])
      const rect = objectsOf(await state(page)).find((o) => o.type === 'rect' && o.x === 1500)
      expect(!!rect && (await state(page)).selection.join() === rect.id, 'a new rect is drawn and selected')
      await ctx.getByRole('button', { name: '下', exact: true }).click()
      expect((await styleOf(rect.id)).vAlign === 'bottom', '下 → vAlign bottom')
      await ctx.getByRole('button', { name: '上', exact: true }).click()
      let st = await styleOf(rect.id)
      expect(st.vAlign === 'top' && st.align === 'center', `上 → vAlign top, align untouched (${st.align})`)
      await shot('styled')
    },
  },

  'editor-keys': {
    about: 'v / r / o pick tools and Esc returns to select; arrows nudge the selection by 1 (Shift 10); with nothing selected ← → ↑ ↓ change slides',
    async run({ page, expect }) {
      for (const [key, tool] of [['r', 'rect'], ['o', 'ellipse'], ['v', 'select'], ['l', 'line'], ['t', 'text']]) {
        await page.keyboard.press(key)
        expect((await state(page)).tool === tool, `${key} → ${tool}`)
      }
      await page.keyboard.press('v')
      const kicker = objectsOf(await state(page)).find((o) => o.text === 'KSB')
      await clickAt(page, kicker.x + 40, kicker.y + 20)
      const at = async () => objectsOf(await state(page)).find((o) => o.id === kicker.id)
      await page.keyboard.press('ArrowRight')
      expect((await at()).x === kicker.x + 1, 'ArrowRight nudges x by 1')
      await page.keyboard.press('Shift+ArrowRight')
      expect((await at()).x === kicker.x + 11, 'Shift+ArrowRight nudges x by 10')
      await page.keyboard.press('ArrowLeft')
      expect((await at()).x === kicker.x + 10, 'ArrowLeft nudges x by −1')
      await page.keyboard.press('ArrowDown')
      await page.keyboard.press('Shift+ArrowUp')
      expect((await at()).y === kicker.y - 9, 'ArrowDown +1 then Shift+ArrowUp −10')
      await page.keyboard.press('r')
      await page.keyboard.press('Escape')
      let st = await state(page)
      expect(st.tool === 'select' && st.selection.join() === kicker.id, 'Esc with a draw tool returns to select and keeps the selection')
      await page.keyboard.press('Escape')
      st = await state(page)
      expect(st.selection.length === 0, 'second Esc clears the selection')
      const [s1, s2] = st.doc.slides.map((s) => s.id)
      await page.keyboard.press('ArrowDown')
      expect((await state(page)).slideId === s2, 'ArrowDown with nothing selected moves to slide 2')
      await page.keyboard.press('ArrowDown')
      expect((await state(page)).slideId === s2, 'ArrowDown on the last slide stays')
      await page.keyboard.press('ArrowUp')
      expect((await state(page)).slideId === s1, 'ArrowUp moves back to slide 1')
      await page.keyboard.press('ArrowRight')
      expect((await state(page)).slideId === s2, 'ArrowRight with nothing selected moves to slide 2')
      await page.keyboard.press('ArrowLeft')
      expect((await state(page)).slideId === s1, 'ArrowLeft moves back to slide 1')
    },
  },

  'ai-json-zero-size': {
    about: 'drop a JSON whose text box has w 0 and no h, followed by a second text: every object gets a finite position and size, and the second flows below the first',
    async run({ page, expect, shot }) {
      await dropJson(page, 'ゼロ幅.json', JSON.stringify({ slides: [{ objects: [{ type: 'text', text: 'a', w: 0 }, { type: 'text', text: 'b' }] }] }))
      await page.waitForFunction(() => document.querySelectorAll('.film .thumb').length === 1)
      const [a, b] = (await state(page)).doc.slides[0].objects
      const boxes = JSON.stringify([a, b].map((o) => o && [o.x, o.y, o.w, o.h].map(String)))
      expect([a, b].every((o) => o && [o.x, o.y, o.w, o.h].every(Number.isFinite)), `every x/y/w/h is finite (${boxes})`)
      expect(a.w > 0 && b.y === a.y + a.h + 40, `w 0 is dropped like an omitted width, and the second text flows 40 below the first (w ${a.w}, ${a.y}+${a.h} → ${b.y})`)
      await shot('dropped')
    },
  },

  'number-field-clamp': {
    about: 'font size at its minimum 8: typing 3 and Enter is clamped, and the field shows 8 again, not the rejected 3',
    async run({ page, expect, shot }) {
      const sub = objectsOf(await state(page)).find((o) => o.text === 'ダブルクリックで文字を編集できます')
      await clickAt(page, sub.x + 40, sub.y + 30)
      const pt = page.locator('.ctx label.num').filter({ has: page.locator('span', { hasText: /^pt$/ }) }).first().locator('input')
      const size = async () => objectsOf(await state(page)).find((o) => o.id === sub.id).style.fontSize
      await place(page, { pt: 8 })
      expect((await size()) === 8 && (await pt.inputValue()) === '8', `8 is stored and shown (${await size()}, field ${await pt.inputValue()})`)
      await place(page, { pt: 3 })
      expect((await size()) === 8, `3 is clamped to the minimum (stored ${await size()})`)
      expect((await pt.inputValue()) === '8', `the field shows the stored 8, not the rejected text (field ${await pt.inputValue()})`)
      await shot('clamped')
    },
  },

  'layout-picker-fit': {
    about: 'at laptop browser sizes (1280×680, 1366×625) the テンプレート picker shows all 16 templates without scrolling; a smaller window keeps readable thumbnails and scrolls',
    async run({ page, expect, shot }) {
      for (const [w, h, fits] of [[1280, 680, true], [1366, 625, true], [1000, 520, false]]) {
        await page.setViewportSize({ width: w, height: h })
        await page.getByTitle('スライドを追加').click()
        const dialog = page.getByRole('dialog', { name: 'テンプレート' })
        await dialog.waitFor()
        await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'))
        const r = await dialog.evaluate((d) => {
          const box = d.getBoundingClientRect()
          const items = [...d.querySelectorAll('.layout-item')].map((i) => i.getBoundingClientRect())
          return { n: items.length, seen: items.filter((i) => i.top >= Math.max(0, box.top) - 0.5 && i.bottom <= Math.min(innerHeight, box.bottom) + 0.5).length, scrolls: d.scrollHeight > d.clientHeight + 1, thumb: d.querySelector('.slide-frame').getBoundingClientRect().width }
        })
        if (fits) expect(r.n === 16 && r.seen === 16 && !r.scrolls, `${w}×${h}: ${r.seen}/${r.n} templates in view${r.scrolls ? ', dialog scrolls' : ''}`)
        else expect(r.scrolls && r.thumb >= 140, `${w}×${h}: thumbnails stay ${Math.round(r.thumb)}px wide and the dialog scrolls`)
        await shot(`picker-${w}x${h}`)
        await page.keyboard.press('Escape')
        await dialog.waitFor({ state: 'detached' })
      }
    },
  },

  'font-size-scrub': {
    about: 'drag across the pt field to change the font size (one undo step), use its − / ＋ buttons, and a click without dragging still lets you type',
    async run({ page, expect, shot }) {
      const sub = objectsOf(await state(page)).find((o) => o.text === 'ダブルクリックで文字を編集できます')
      await clickAt(page, sub.x + 40, sub.y + 30)
      const field = page.locator('.ctx label.num').filter({ has: page.locator('span', { hasText: /^pt$/ }) }).first()
      const input = field.locator('input')
      const size = async () => objectsOf(await state(page)).find((o) => o.id === sub.id).style.fontSize
      const start = await size()
      const pastBefore = (await state(page)).pastLength
      const b = await field.boundingBox()
      await page.mouse.move(b.x + 12, b.y + b.height / 2)
      await page.mouse.down()
      await page.mouse.move(b.x + 52, b.y + b.height / 2, { steps: 10 })
      expect((await size()) === start + 20 && (await input.inputValue()) === String(start + 20), `dragging 40px right raises the size by 20 while dragging (${start} → ${await size()})`)
      await page.mouse.move(b.x + 32, b.y + b.height / 2, { steps: 5 })
      await page.mouse.up()
      expect((await size()) === start + 10, `moving back 20px lowers it to ${start + 10} (${await size()})`)
      expect((await state(page)).pastLength === pastBefore + 1, 'the whole drag is one undo step')
      expect(await page.evaluate(() => !document.activeElement?.closest('.ctx')), 'a drag does not leave the field in typing mode')
      await shot('dragged')
      await page.keyboard.press(`${MOD}+z`)
      expect((await size()) === start, `one ⌘Z restores ${start} (${await size()})`)

      await field.getByRole('button', { name: 'ptを上げる' }).click()
      await field.getByRole('button', { name: 'ptを上げる' }).click()
      expect((await size()) === start + 2, `＋ twice raises it by 2 (${await size()})`)
      await field.getByRole('button', { name: 'ptを下げる' }).click()
      expect((await size()) === start + 1, `− lowers it by 1 (${await size()})`)

      await input.click()
      expect(await input.evaluate((el) => document.activeElement === el && el.selectionStart === 0 && el.selectionEnd === el.value.length), 'a click without dragging focuses the field with its value selected')
      await page.keyboard.type('48')
      await page.keyboard.press('Enter')
      expect((await size()) === 48, `typing still works (${await size()})`)
      await shot('typed')

      // Esc mid-drag clears the selection, so the field goes away before the button is released
      const b2 = await field.boundingBox()
      await page.mouse.move(b2.x + 12, b2.y + b2.height / 2)
      await page.mouse.down()
      await page.mouse.move(b2.x + 40, b2.y + b2.height / 2, { steps: 5 })
      await page.keyboard.press('Escape')
      await page.mouse.up()
      const dragged = await size()
      await clickAt(page, sub.x + 40, sub.y + 30)
      const pastAfterDrag = (await state(page)).pastLength
      await field.getByRole('button', { name: 'ptを上げる' }).click()
      expect((await state(page)).pastLength === pastAfterDrag + 1, 'after a drag cut short, the next change is its own undo step')
      await page.keyboard.press(`${MOD}+z`)
      expect((await size()) === dragged, `⌘Z undoes only that change (${await size()}, expected ${dragged})`)
    },
  },

  'filmstrip-reorder': {
    about: 'drag a slide thumbnail over the next one and let go outside the filmstrip: the order stays; drop it on the filmstrip: the slides swap',
    async run({ page, expect, shot }) {
      const order = async () => (await state(page)).doc.slides.map((s) => s.id)
      const before = await order()
      const thumbs = page.locator('.film .thumb')
      const center = (b, fx = 0.5) => [b.x + b.width * fx, b.y + b.height / 2]
      const dragOverSecond = async () => {
        await page.mouse.move(...center(await thumbs.nth(0).boundingBox()))
        await page.mouse.down()
        await page.mouse.move(...center(await thumbs.nth(1).boundingBox(), 0.75), { steps: 8 })
        expect((await page.locator('.film .drop-mark').count()) === 1, 'the drop mark shows past slide 2')
      }
      await dragOverSecond()
      await page.mouse.move(...(await toScreen(page, 960, 540)), { steps: 8 })
      await page.mouse.up()
      expect((await order()).join() === before.join(), `let go outside the filmstrip: order unchanged (${(await order()).join()})`)
      expect((await page.locator('.film .drop-mark, .film .is-dragging').count()) === 0, 'no drag marks left behind')
      await dragOverSecond()
      await page.mouse.up()
      expect((await order()).join() === [before[1], before[0]].join(), `dropped past slide 2: the slides swapped (${(await order()).join()})`)
      await shot('reordered')
    },
  },

  'dialog-ime-esc': {
    about: 'in the chart data editor, Esc while an IME composition is open cancels the composition and keeps the dialog; Esc after it closes the dialog',
    async run({ page, expect }) {
      await page.getByRole('button', { name: 'グラフを挿入', exact: true }).click()
      await page.locator('.ctx').getByRole('button', { name: 'データを編集' }).click()
      const dialog = page.getByRole('dialog', { name: 'グラフのデータ', exact: true })
      await page.locator('[data-grid="1,0"]').click()
      const cdp = await page.context().newCDPSession(page)
      await cdp.send('Input.imeSetComposition', { text: 'か', selectionStart: 1, selectionEnd: 1 })
      // listen before pressing, so the keydown cannot arrive first
      await page.evaluate(() => addEventListener('keydown', (e) => (window.__escComposing = e.isComposing), { once: true, capture: true }))
      await page.keyboard.press('Escape')
      expect((await page.evaluate(() => window.__escComposing)) === true, 'the Esc keydown arrives with isComposing')
      expect(await dialog.isVisible(), 'Esc during the composition keeps the dialog open')
      await cdp.send('Input.insertText', { text: 'か' })
      await page.keyboard.press('Escape')
      await dialog.waitFor({ state: 'detached' })
      expect(true, 'Esc after the composition closes the dialog')
    },
  },

  'paste-under-dialog': {
    about: 'copy an object, then ⌘V with the template picker or the PowerPoint dialog open pastes nothing onto the slide behind; with the dialog closed ⌘V pastes',
    async run({ page, expect }) {
      const kicker = objectsOf(await state(page)).find((o) => o.text === 'KSB')
      await clickAt(page, kicker.x + 40, kicker.y + 20)
      await page.keyboard.press(`${MOD}+c`)
      const count = async () => objectsOf(await state(page)).length
      const before = await count()
      const dialogs = [
        ['テンプレート', () => page.getByTitle('スライドを追加').click()],
        ['PowerPointに書き出し', async () => (await openMenu(page, 'PowerPointに書き出し…')).click()],
      ]
      for (const [name, open] of dialogs) {
        await open()
        const dialog = page.getByRole('dialog', { name, exact: true })
        await dialog.waitFor()
        await page.keyboard.press(`${MOD}+v`)
        expect((await count()) === before, `${name}: ⌘V pastes nothing behind the dialog (${await count()} objects, was ${before})`)
        await page.keyboard.press('Escape')
        await dialog.waitFor({ state: 'detached' })
      }
      await page.keyboard.press(`${MOD}+v`)
      expect((await count()) === before + 1, `with no dialog ⌘V pastes the copy (${await count()} objects)`)
    },
  },

  'code-language-retry': {
    about: 'a highlighting language that fails to download is tried again the next time it is picked, and the failure raises no page error',
    // the aborted download itself is logged by Chrome; anything else (an unhandled rejection) still fails the journey
    options: { allowErrors: [/^Failed to load resource: net::ERR_FAILED$/] },
    async run({ page, expect, shot }) {
      const python = /languages[_/]python\b/
      let failed = 0
      await page.route(python, (route) => (failed++, route.abort()))
      await page.getByRole('button', { name: 'コードブロックを挿入', exact: true }).click()
      await page.keyboard.type('\ndef f():\n    return 1')
      await page.mouse.click(...(await toScreen(page, 60, 60)))
      const code = objectsOf(await state(page)).find((o) => o.type === 'code')
      await page.mouse.click(...(await toScreen(page, code.x + 40, code.y + 20)))
      await page.locator('.ctx select').selectOption('python')
      await page.waitForTimeout(500)
      expect(failed > 0 && (await page.locator('.canvas .obj-code .hljs-keyword').count()) === 0, `offline: python failed to load (${failed} aborted) and the code shows uncolored`)
      await page.unroute(python)
      await page.locator('.ctx select').selectOption('javascript')
      await page.locator('.ctx select').selectOption('python')
      await page.locator('.canvas .obj-code .hljs-keyword').first().waitFor({ timeout: 3000 }).catch(() => {})
      expect((await page.locator('.canvas .obj-code .hljs-keyword').count()) > 0, 'back online: picking python again downloads it and colors the keywords')
      await shot('python')
    },
  },

  'insert-then-place': {
    about: "insert a table and then a chart, and type each one's X and Y right after the insert, 15 times: the fields never mix the previous selection's value into what was typed",
    async run({ page, expect }) {
      await page.getByTitle('スライドを追加').click()
      await page.locator('.layout-item', { hasText: '白紙' }).click()
      for (let i = 0; i < 15; i++) {
        await page.getByRole('button', { name: '表を挿入', exact: true }).click()
        await place(page, { X: 120, Y: 120 })
        await page.getByRole('button', { name: 'グラフを挿入', exact: true }).click()
        await place(page, { X: 1000, Y: 80 })
        const st = await state(page)
        const chart = objectsOf(st).find((o) => o.id === st.selection[0])
        expect(chart.type === 'chart' && chart.x === 1000 && chart.y === 80, `round ${i + 1}: the chart is at 1000,80 (${chart.x},${chart.y})`)
      }
    },
  },
}
