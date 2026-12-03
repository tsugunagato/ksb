#!/usr/bin/env node
// ksb verification harness.
//   node .claude/skills/verify-ksb/scripts/ksb.mjs launch
//   node .claude/skills/verify-ksb/scripts/ksb.mjs doctor
//   node .claude/skills/verify-ksb/scripts/ksb.mjs drive <journey|all> [--headed]
//   node .claude/skills/verify-ksb/scripts/ksb.mjs list
//   node .claude/skills/verify-ksb/scripts/ksb.mjs cleanup
import { spawn, execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { JOURNEYS } from './journeys.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..')
const RUN = join(ROOT, '.verify/run')
const EVIDENCE = join(ROOT, '.verify/evidence')
const PORT = Number(process.env.KSB_VERIFY_PORT ?? 5199)
const URL_BASE = `http://127.0.0.1:${PORT}/`
const PID_FILE = join(RUN, 'vite.pid')

const JOURNEY_LIMIT_MS = 120_000
const sleep = (ms) =>new Promise((r) => setTimeout(r, ms))
const alive = (pid) => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}
const ourPid = () => {
  if (!existsSync(PID_FILE)) return null
  const pid = Number(readFileSync(PID_FILE, 'utf8'))
  return alive(pid) ? pid : null
}
const commandOf = (pid) => {
  try {
    return execFileSync('ps', ['-p', String(pid), '-o', 'command='], { encoding: 'utf8' }).trim()
  } catch {
    return ''
  }
}
const portOwner = () => {
  try {
    return Number(execFileSync('lsof', ['-t', `-iTCP:${PORT}`, '-sTCP:LISTEN'], { encoding: 'utf8' }).trim().split('\n')[0])
  } catch {
    return null
  }
}
const revision = () => {
  try {
    const head = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim()
    const dirty = execFileSync('git', ['status', '--porcelain'], { cwd: ROOT, encoding: 'utf8' }).trim() ? '+dirty' : ''
    return head + dirty
  } catch {
    return 'no-git'
  }
}

async function launch() {
  const running = ourPid()
  if (running) return console.log(`already running: pid ${running} at ${URL_BASE}`)
  const owner = portOwner()
  if (owner) {
    console.error(`port ${PORT} is held by pid ${owner} (${commandOf(owner)}), which this harness did not start. Set KSB_VERIFY_PORT to a free port.`)
    process.exit(1)
  }
  if (!existsSync(join(ROOT, 'node_modules'))) execFileSync('npm', ['ci'], { cwd: ROOT, stdio: 'inherit' })
  mkdirSync(RUN, { recursive: true })
  const log = openSync(join(RUN, 'vite.log'), 'w')
  const child = spawn(process.execPath, [
    join(ROOT, 'node_modules/vite/bin/vite.js'),
    '--config', join(dirname(fileURLToPath(import.meta.url)), 'vite.verify.config.mjs'),
    '--port', String(PORT), '--strictPort', '--host', '127.0.0.1',
    // Vite refuses a second dev server per project; ours uses its own cache dir, so it is safe to run beside the user's.
    '--bypass-lock',
  ], {
    cwd: ROOT,
    detached: true,
    stdio: ['ignore', log, log],
  })
  child.unref()
  writeFileSync(PID_FILE, String(child.pid))
  for (let i = 0; i < 60; i++) {
    await sleep(500)
    try {
      const html = await (await fetch(URL_BASE)).text()
      if (html.includes('id="root"')) return console.log(`ready: ${URL_BASE} pid ${child.pid} rev ${revision()}`)
    } catch {}
  }
  console.error(`not ready after 30s; see ${join(RUN, 'vite.log')}`)
  process.exit(1)
}

async function openBrowser(headed = false) {
  const { chromium } = await import('playwright-core')
  return chromium.launch({ channel: 'chrome', headless: !headed })
}

/** Fresh context = fresh IndexedDB, so the app starts from its sample document. */
export async function newPage(browser, { noFsAccess = false, allowErrors = [] } = {}) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, acceptDownloads: true })
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: URL_BASE.slice(0, -1) })
  if (noFsAccess) {
    await context.addInitScript(() => {
      delete window.showSaveFilePicker
      delete window.showOpenFilePicker
    })
  }
  const page = await context.newPage()
  const errors = []
  page.on('console', (m) => m.type() === 'error' && !allowErrors.some((re) => re.test(m.text())) && errors.push(m.text()))
  page.on('pageerror', (e) => errors.push(String(e)))
  // Playwright silently dismisses dialogs; a journey that hits one should fail loudly instead.
  page.on('dialog', (d) => {
    errors.push(`unexpected ${d.type()} dialog: ${d.message()}`)
    d.dismiss()
  })
  await page.goto(URL_BASE)
  await page.locator('.canvas').waitFor()
  await page.evaluate(() => document.fonts.ready)
  return { context, page, errors }
}

async function doctor() {
  const pid = ourPid()
  const owner = portOwner()
  const checks = []
  const check = (name, ok, detail = '') => checks.push({ name, ok, detail })
  check('server started by harness', !!pid, pid ? `pid ${pid}` : 'run `launch` first')
  check('port owned by that server', !!pid && owner === pid, `port ${PORT} owner ${owner ?? 'none'}`)
  check('revision', true, revision())
  if (pid && owner === pid) {
    const browser = await openBrowser()
    try {
      const { page, errors, context } = await newPage(browser)
      check('app renders canvas', await page.locator('.canvas .slide-surface').count() === 1)
      check('toolbar present', await page.getByRole('button', { name: '線・矢印を描く', exact: true }).count() === 1)
      check('no console errors', errors.length === 0, errors.join(' | '))
      await context.close()
    } finally {
      await browser.close()
    }
  }
  for (const c of checks) console.log(`${c.ok ? 'ok  ' : 'FAIL'} ${c.name}${c.detail ? ` — ${c.detail}` : ''}`)
  if (checks.some((c) => !c.ok)) process.exit(1)
}

async function drive(name, headed) {
  const names = name === 'all' ? Object.keys(JOURNEYS) : [name]
  for (const n of names) if (!JOURNEYS[n]) throw new Error(`unknown journey ${n}; try: ${Object.keys(JOURNEYS).join(', ')}`)
  if (!ourPid()) throw new Error('no harness server; run `launch` first')
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  const browser = await openBrowser(headed)
  const results = []
  try {
    for (const n of names) {
      const dir = join(EVIDENCE, stamp, n)
      mkdirSync(dir, { recursive: true })
      const journey = JOURNEYS[n]
      const { context, page, errors } = await newPage(browser, journey.options)
      const log = []
      let shot = 0
      const t = {
        page,
        dir,
        log: (msg) => log.push(msg),
        shot: async (label) => {
          const file = join(dir, `${String(++shot).padStart(2, '0')}-${label}.png`)
          await page.screenshot({ path: file })
          log.push(`screenshot ${file}`)
        },
        expect: (cond, msg) => {
          log.push(`${cond ? 'pass' : 'FAIL'}: ${msg}`)
          if (!cond) throw new Error(msg)
        },
      }
      let ok = true
      let error = ''
      try {
        // a journey that waits on something that never happens fails instead of stalling the run
        let timer
        const limit = new Promise((_, fail) => (timer = setTimeout(() => fail(new Error(`timed out after ${JOURNEY_LIMIT_MS / 1000}s`)), JOURNEY_LIMIT_MS)))
        await Promise.race([journey.run(t), limit]).finally(() => clearTimeout(timer))
        if (errors.length) throw new Error(`console errors: ${errors.join(' | ')}`)
      } catch (e) {
        ok = false
        error = e instanceof Error ? e.message : String(e)
        await t.shot('failure').catch(() => {})
      }
      writeFileSync(join(dir, 'result.json'), JSON.stringify({ journey: n, ok, error, revision: revision(), log, consoleErrors: errors }, null, 2))
      results.push({ n, ok, error })
      console.log(`${ok ? 'PASS' : 'FAIL'} ${n}${error ? ` — ${error}` : ''}`)
      await context.close()
    }
  } finally {
    await browser.close()
  }
  console.log(`evidence: ${join(EVIDENCE, stamp)}`)
  if (results.some((r) => !r.ok)) process.exit(1)
}

function cleanup() {
  const pid = ourPid()
  if (!pid) {
    rmSync(PID_FILE, { force: true })
    return console.log('nothing to stop')
  }
  const cmd = commandOf(pid)
  if (!cmd.includes('vite')) {
    console.error(`pid ${pid} is not our vite server (${cmd}); not killing it`)
    process.exit(1)
  }
  process.kill(-pid, 'SIGTERM')
  rmSync(PID_FILE, { force: true })
  console.log(`stopped pid ${pid}; evidence kept in ${EVIDENCE}`)
}

const [cmd, arg] = process.argv.slice(2)
const headed = process.argv.includes('--headed')
switch (cmd) {
  case 'launch': await launch(); break
  case 'doctor': await doctor(); break
  case 'drive': await drive(arg ?? 'all', headed); break
  case 'list': for (const [k, j] of Object.entries(JOURNEYS)) console.log(`${k.padEnd(14)} ${j.about}`); break
  case 'cleanup': cleanup(); break
  default:
    console.log('usage: ksb.mjs launch | doctor | list | drive <journey|all> [--headed] | cleanup')
    process.exit(cmd ? 1 : 0)
}
