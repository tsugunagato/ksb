#!/usr/bin/env node
// Property check for line attachments (src/lib/connectors.ts) against the real store actions.
//   node .claude/skills/verify-connectors/check/run.mjs                  # default 1000 runs
//   node .claude/skills/verify-connectors/check/run.mjs --runs=3000
//   node .claude/skills/verify-connectors/check/run.mjs --seed=123 --path="..."   # replay a failure
//   node .claude/skills/verify-connectors/check/run.mjs --mutant=<name>  # prove the check can fail
//   node .claude/skills/verify-connectors/check/run.mjs --list-mutants
import { registerHooks } from 'node:module'
import { MUTANTS } from './mutants.mjs'

const arg = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3)
if (process.argv.includes('--list-mutants')) {
  for (const [k, m] of Object.entries(MUTANTS)) console.log(`${k.padEnd(22)} ${m.about}`)
  process.exit(0)
}
const mutant = arg('mutant')
if (mutant && !MUTANTS[mutant]) {
  console.error(`unknown mutant ${mutant}; --list-mutants`)
  process.exit(2)
}

// The app is written for Vite (extensionless imports of .ts files). Node strips the types itself;
// this hook only fills in the extension, and swaps in one broken line when a mutant is asked for.
registerHooks({
  resolve(specifier, context, next) {
    // The app's React code runs on preact/compat (vite.config.ts swaps it in); the store reaches it through zustand
    if (specifier === 'react') specifier = 'preact/compat'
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
  load(url, context, next) {
    const result = next(url, context)
    const m = mutant && MUTANTS[mutant]
    if (!m || !url.endsWith(m.file)) return result
    const source = String(result.source)
    if (!source.includes(m.find)) throw new Error(`mutant ${mutant} no longer matches ${m.file}; update mutants.mjs`)
    return { ...result, source: source.replace(m.find, m.replace) }
  },
})

// The store's toast timer uses window.setTimeout; Node has the same functions on globalThis.
globalThis.window ??= globalThis

const { check } = await import('./property.mjs')
const ok = await check({
  runs: Number(arg('runs') ?? 1000),
  seed: arg('seed') === undefined ? undefined : Number(arg('seed')),
  path: arg('path'),
})
if (mutant) {
  console.log(ok ? `mutant ${mutant} SURVIVED: the check did not notice the break` : `mutant ${mutant} caught`)
  process.exit(ok ? 1 : 0)
}
process.exit(ok ? 0 : 1)
