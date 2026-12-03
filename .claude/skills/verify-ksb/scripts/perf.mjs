// ksb の軽さを測る。本番ビルドを静的に配信し、実際の Chrome で同じ操作を繰り返して数値を取る。
//
//   node .claude/skills/verify-ksb/scripts/perf.mjs                  いまの作業ツリーを測る
//   node .claude/skills/verify-ksb/scripts/perf.mjs main HEAD        2つの版を交互に測って比べる（git の ref）
//   --runs=5  --throttle=4（CPU を何倍遅くするか。1 で無効）  --runs=0 ならソースとバンドルの大きさだけ
//
// 結果は .verify/perf/<日時>.json と、中央値・最小〜最大の表。Google Fonts など外への通信は止める（揺れを除くため）。
import { execFileSync, spawnSync } from 'node:child_process'
import { createServer } from 'node:http'
import { existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync, statSync } from 'node:fs'
import { extname, join, resolve } from 'node:path'
import { gzipSync, brotliCompressSync, deflateSync, constants as Z } from 'node:zlib'
import { createRequire } from 'node:module'

const ROOT = resolve(import.meta.dirname, '../../../..')
const OUT = join(ROOT, '.verify/perf')
const args = process.argv.slice(2)
const opt = (name, def) => Number(args.find((a) => a.startsWith(`--${name}=`))?.split('=')[1] ?? def)
const RUNS = opt('runs', 5)
const THROTTLE = opt('throttle', 4)
const refs = args.filter((a) => !a.startsWith('--'))
const sides = refs.length ? refs : ['work']
const { chromium } = createRequire(join(ROOT, 'package.json'))('playwright-core')

// ── ビルド ──

const build = (ref) => {
  const dir = join(OUT, 'builds', ref.replace(/[^\w.-]/g, '_'))
  let src = ROOT
  if (ref !== 'work') {
    src = join(dir, 'src-tree')
    rmSync(src, { recursive: true, force: true })
    execFileSync('git', ['worktree', 'add', '--detach', '-f', src, ref], { cwd: ROOT, stdio: 'ignore' })
    // 依存が同じなら作業ツリーの node_modules を使い、違えばその版の依存を入れる
    const lock = (d) => readFileSync(join(d, 'package-lock.json'), 'utf8')
    if (lock(src) === lock(ROOT)) symlinkSync(join(ROOT, 'node_modules'), join(src, 'node_modules'))
    else execFileSync('npm', ['ci', '--no-audit', '--no-fund'], { cwd: src, stdio: 'ignore' })
  }
  const dist = join(dir, 'dist')
  const source = sourceSize(src)
  const r = spawnSync('npx', ['vite', 'build', '--outDir', dist, '--emptyOutDir', '--logLevel', 'error'], { cwd: src, encoding: 'utf8' })
  if (r.status !== 0) throw new Error(`build ${ref} failed\n${r.stderr}`)
  if (ref !== 'work') execFileSync('git', ['worktree', 'remove', '--force', src], { cwd: ROOT, stdio: 'ignore' })
  return { dist, source }
}

/** アプリのソース（src/ と index.html）の行数とバイト数。空行は数えない */
const sourceSize = (dir) => {
  const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', 'src', 'index.html'], { cwd: dir, encoding: 'utf8' }).trim().split('\n').filter((f) => existsSync(join(dir, f)))
  const text = files.map((f) => readFileSync(join(dir, f), 'utf8')).join('\n')
  return { files: files.length, lines: text.split('\n').filter((l) => l.trim()).length, KB: Buffer.byteLength(text) / 1024 }
}

/** index.html が最初に読み込むファイル（script・modulepreload・stylesheet）と、全部の JS */
const bundleSizes = (dist) => {
  const html = readFileSync(join(dist, 'index.html'), 'utf8')
  const local = [...html.matchAll(/(?:src|href)="\.\/([^"]+\.(?:js|css))"/g)].map((m) => m[1])
  const size = (files) => {
    const buf = Buffer.concat(files.map((f) => readFileSync(join(dist, f))))
    return { raw: buf.length, gzip: gzipSync(buf, { level: 9 }).length, brotli: brotliCompressSync(buf, { params: { [Z.BROTLI_PARAM_QUALITY]: 11 } }).length }
  }
  const allJs = execFileSync('find', [join(dist, 'assets'), '-name', '*.js'], { encoding: 'utf8' }).trim().split('\n').map((p) => p.slice(dist.length + 1))
  return { initial: { files: local, ...size(local) }, allJs: size(allJs) }
}

// ── 配信 ──

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.txt': 'text/plain' }
const serve = (dist) =>
  new Promise((ok) => {
    const server = createServer((req, res) => {
      const path = join(dist, decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/\/$/, '/index.html'))
      if (!path.startsWith(dist) || !existsSync(path) || statSync(path).isDirectory()) return res.writeHead(404).end()
      res.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream' }).end(readFileSync(path))
    })
    server.listen(0, '127.0.0.1', () => ok(server))
  })

// ── 計測用の画像（1600×1200 のノイズ PNG。写真のように圧縮が効かない） ──

const noisePng = (w, h) => {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    return c >>> 0
  })
  const crc = (buf) => {
    let c = 0xffffffff
    for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8)
    return (c ^ 0xffffffff) >>> 0
  }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4)
    len.writeUInt32BE(data.length)
    const td = Buffer.concat([Buffer.from(type), data])
    const c = Buffer.alloc(4)
    c.writeUInt32BE(crc(td))
    return Buffer.concat([len, td, c])
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(w, 0)
  ihdr.writeUInt32BE(h, 4)
  ihdr[8] = 8
  ihdr[9] = 2
  const raw = Buffer.alloc((w * 3 + 1) * h)
  let seed = 1
  for (let i = 0; i < raw.length; i++) raw[i] = i % (w * 3 + 1) === 0 ? 0 : (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) >>> 24
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
}

// ── 1回分の計測 ──

const metrics = async (cdp) => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]))
/** GC のあとに残っている JS のメモリ（ヒープ）と、ArrayBuffer の中身（画像のバイト列など、ヒープの外に持つもの） */
const memoryAfterGc = async (cdp) => {
  await cdp.send('HeapProfiler.collectGarbage')
  const u = await cdp.send('Runtime.getHeapUsage')
  return { heapMB: u.usedSize / 2 ** 20, buffersMB: (u.backingStorageSize ?? 0) / 2 ** 20 }
}
const busy = (a, b) => ({ script: (b.ScriptDuration - a.ScriptDuration) * 1000, task: (b.TaskDuration - a.TaskDuration) * 1000 })

const toScreen = async (page, x, y) =>
  page.evaluate(([x, y]) => {
    const r = document.querySelector('.canvas').getBoundingClientRect()
    return [r.left + (x * r.width) / 1920, r.top + (y * r.width) / 1920]
  }, [x, y])

const runOnce = async (browser, url, image) => {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 })
  await ctx.route((u) => !u.href.startsWith(url), (r) => r.abort())
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e)))
  page.on('console', (m) => m.type() === 'error' && !/ERR_FAILED|net::/.test(m.text()) && errors.push(m.text()))
  const cdp = await ctx.newCDPSession(page)
  await cdp.send('Performance.enable')
  if (THROTTLE > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: THROTTLE })
  await page.addInitScript(() => {
    new MutationObserver((_, obs) => {
      if (document.querySelector('.canvas .slide-surface')) {
        window.__firstSlide = performance.now()
        obs.disconnect()
      }
    }).observe(document, { childList: true, subtree: true })
  })

  // 起動
  await page.goto(url)
  await page.waitForSelector('.canvas .slide-surface')
  await page.waitForTimeout(300)
  const firstSlide = await page.evaluate(() => window.__firstSlide)
  const m0 = await metrics(cdp)
  const memStart = await memoryAfterGc(cdp)

  // スライドを30枚テンプレートから足す（一覧・サムネイルが増えたときの重さ）
  const m1 = await metrics(cdp)
  const tAdd = Date.now()
  for (let i = 0; i < 30; i++) {
    await page.locator('.film .add').dispatchEvent('click')
    await page.locator('.layout-item').nth(1 + (i % 12)).click()
  }
  const addMs = Date.now() - tAdd
  const m2 = await metrics(cdp)
  const slidesAfterAdd = await page.locator('.thumb').count()

  // 1枚目に戻って、見出しを120歩ドラッグ（いちばん頻繁な操作）
  await page.locator('.thumb').first().click()
  const [sx, sy] = await toScreen(page, 400, 470)
  await page.mouse.click(sx, sy)
  const m3 = await metrics(cdp)
  await page.mouse.down()
  for (let i = 1; i <= 120; i++) await page.mouse.move(sx + i * 2, sy + Math.sin(i / 8) * 40)
  await page.mouse.up()
  const m4 = await metrics(cdp)

  // 元に戻すを20回
  for (let i = 0; i < 20; i++) await page.keyboard.press(process.platform === 'darwin' ? 'Meta+z' : 'Control+z')
  const m5 = await metrics(cdp)

  // 大きな画像を入れてから、小さな編集を10回（自動保存の重さ）
  await page.locator('.thumb').first().click()
  await page.mouse.click(...(await toScreen(page, 60, 60)))
  const chooser = page.waitForEvent('filechooser')
  await page.evaluate(() => 0)
  await page.keyboard.press('i')
  await (await chooser).setFiles(image)
  await page.waitForFunction(() => document.querySelector('.canvas img') !== null)
  await page.waitForTimeout(1500)
  const m6 = await metrics(cdp)
  for (let i = 0; i < 10; i++) {
    await page.keyboard.press('ArrowRight')
    await page.waitForTimeout(800)
  }
  const m7 = await metrics(cdp)
  const memEnd = await memoryAfterGc(cdp)
  const dom = await page.evaluate(() => document.getElementsByTagName('*').length)
  await ctx.close()
  return {
    firstSlideMs: firstSlide,
    loadScriptMs: m0.ScriptDuration * 1000,
    start: memStart,
    add30: { wallMs: addMs, ...busy(m1, m2) },
    drag120: busy(m3, m4),
    undo20: busy(m4, m5),
    autosave10: busy(m6, m7),
    end: memEnd,
    domNodes: dom,
    slidesAfterAdd,
    errors,
  }
}

// ── 集計 ──

const flat = (o, p = '') => Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' && !Array.isArray(v) ? flat(v, `${p}${k}.`) : typeof v === 'number' ? [[`${p}${k}`, v]] : []))
const stats = (xs) => {
  const s = [...xs].sort((a, b) => a - b)
  return { median: s[Math.floor(s.length / 2)], min: s[0], max: s.at(-1) }
}

mkdirSync(OUT, { recursive: true })
const image = join(OUT, 'noise-1600x1200.png')
if (!existsSync(image) || statSync(image).size < 4e6) writeFileSync(image, noisePng(1600, 1200))

const result = { date: new Date().toISOString(), runs: RUNS, throttle: THROTTLE, sides: {} }
const servers = {}
for (const ref of sides) {
  const { dist, source } = build(ref)
  const server = await serve(dist)
  servers[ref] = { server, url: `http://127.0.0.1:${server.address().port}/` }
  const rev = ref === 'work' ? 'work tree' : execFileSync('git', ['rev-parse', '--short', ref], { cwd: ROOT, encoding: 'utf8' }).trim()
  result.sides[ref] = { rev, source, bundle: bundleSizes(dist), runs: [] }
}

const browser = await chromium.launch({ channel: 'chrome' })
try {
  // 交互に測る（A, B, A, B…）。暖まり方や揺れがどちらかに偏らないように
  for (let i = 0; i < RUNS; i++) {
    for (const ref of sides) {
      const r = await runOnce(browser, servers[ref].url, image)
      result.sides[ref].runs.push(r)
      process.stderr.write(`${ref} run ${i + 1}/${RUNS}: slides ${r.slidesAfterAdd}, errors ${r.errors.length}\n`)
    }
  }
} finally {
  await browser.close()
  for (const { server } of Object.values(servers)) server.close()
}

for (const side of Object.values(result.sides)) {
  const keys = flat(side.runs[0] ?? {}).map(([k]) => k)
  side.summary = Object.fromEntries(keys.map((k) => [k, stats(side.runs.map((r) => Object.fromEntries(flat(r))[k]))]))
}
const file = join(OUT, `${result.date.replace(/[:.]/g, '-')}.json`)
writeFileSync(file, JSON.stringify(result, null, 2))

const fmt = (n) => (Math.abs(n) >= 100 ? n.toFixed(0) : n.toFixed(1))
const rows = [['metric', ...sides.map((s) => `${s} (${result.sides[s].rev})`)]]
for (const k of ['files', 'lines', 'KB']) rows.push([`source.${k}`, ...sides.map((r) => fmt(result.sides[r].source[k]))])
for (const s of ['initial', 'allJs']) {
  for (const enc of ['raw', 'gzip', 'brotli']) rows.push([`bundle.${s}.${enc} KB`, ...sides.map((r) => fmt(result.sides[r].bundle[s][enc] / 1024))])
}
for (const k of Object.keys(result.sides[sides[0]].summary)) {
  rows.push([k, ...sides.map((r) => {
    const st = result.sides[r].summary[k]
    return `${fmt(st.median)} (${fmt(st.min)}–${fmt(st.max)})`
  })])
}
const errs = sides.map((r) => result.sides[r].runs.reduce((n, x) => n + x.errors.length, 0))
rows.push(['errors (all runs)', ...errs.map(String)])
const w = rows[0].map((_, i) => Math.max(...rows.map((r) => r[i].length)))
console.log(rows.map((r) => r.map((c, i) => c.padEnd(w[i])).join('  ')).join('\n'))
console.log(`\n${RUNS} runs per side, CPU throttle ${THROTTLE}×, median (min–max). Times are main-thread busy ms from CDP Performance metrics.\n${file}`)
