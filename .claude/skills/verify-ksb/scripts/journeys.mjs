// User journeys for the ksb verification harness. Each journey starts from the sample document
// in a fresh browser context, drives the UI with mouse and keyboard, and checks the stored document.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { unzipSync, strFromU8 } from 'fflate'

const MOD = process.platform === 'darwin' ? 'Meta' : 'Control'

/** Read-only view of the editor store (the stored value a user action produced). */
export const state = (page) =>
  page.evaluate(async () => {
    const url = performance.getEntriesByType('resource').map((e) => e.name).find((n) => n.includes('/src/store/store.ts'))
    const s = (await import(url)).useEditor.getState()
    return { doc: s.doc, slideId: s.slideId, selection: s.selection, editingId: s.editing?.id ?? null, tool: s.tool, presenting: s.presenting }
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

const drag = async (page, from, to, { steps = 12, hold = [] } = {}) => {
  for (const k of hold) await page.keyboard.down(k)
  await page.mouse.move(...(await toScreen(page, ...from)))
  await page.mouse.down()
  await page.mouse.move(...(await toScreen(page, ...to)), { steps })
  await page.mouse.up()
  for (const k of hold) await page.keyboard.up(k)
}

const goSlide = (page, n) => page.locator('.film .thumb').nth(n - 1).click()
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
      await page.getByTitle('表', { exact: true }).click()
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
      await page.getByTitle('グラフ', { exact: true }).click()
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
      await page.getByTitle('コード', { exact: true }).click()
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
      await page.getByTitle('表', { exact: true }).click()
      await page.keyboard.press('Escape')
      const before = (await state(page)).doc
      await page.getByTitle('ファイル', { exact: true }).click()
      const [download] = await Promise.all([page.waitForEvent('download'), page.locator('.menu-item', { hasText: '名前を付けて保存' }).click()])
      const file = join(dir, 'saved.ksb')
      await download.saveAs(file)
      const zip = unzipSync(new Uint8Array(readFileSync(file)))
      const manifest = JSON.parse(strFromU8(zip['manifest.json']))
      expect(manifest.format === 'ksb' && !!zip['document.json'], `zip has manifest (${manifest.format} v${manifest.version}) and document.json`)
      await page.getByTitle('ファイル', { exact: true }).click()
      await page.locator('.menu-item', { hasText: '新規作成' }).click()
      const blank = (await state(page)).doc
      expect(blank.slides.length === 1 && blank.slides[0].objects.length === 0, 'new document is blank')
      await page.getByTitle('ファイル', { exact: true }).click()
      const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator('.menu-item', { hasText: '開く' }).click()])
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
      await page.getByTitle('ファイル', { exact: true }).click()
      await page.locator('.menu-item', { hasText: '新規作成' }).click()
      expect((await state(page)).doc.slides[0].objects.length === 0, 'untouched sample is replaced by a blank document with no prompt')
      await page.getByTitle('表', { exact: true }).click()
      await page.keyboard.press('Escape')
      const edited = (await state(page)).doc
      // The harness fails any journey that meets a dialog; this one expects exactly one.
      page.removeAllListeners('dialog')
      const prompts = []
      page.on('dialog', (d) => {
        prompts.push(d.message())
        d.dismiss()
      })
      await page.getByTitle('ファイル', { exact: true }).click()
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
      const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.keyboard.press('i')])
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
}
