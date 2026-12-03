import type { HLJSApi, LanguageFn } from 'highlight.js'

type Load = () => Promise<{ default: LanguageFn }>

/** 選べる言語（表示名の順）。highlight.js の本体と各言語は、その言語のコードを描くときに初めて読み込む */
export const LANGUAGES: { id: string; label: string; load?: Load }[] = [
  { id: 'plaintext', label: 'なし' },
  { id: 'bash', label: 'Bash', load: () => import('highlight.js/lib/languages/bash') },
  { id: 'c', label: 'C', load: () => import('highlight.js/lib/languages/c') },
  { id: 'cpp', label: 'C++', load: () => import('highlight.js/lib/languages/cpp') },
  { id: 'csharp', label: 'C#', load: () => import('highlight.js/lib/languages/csharp') },
  { id: 'css', label: 'CSS', load: () => import('highlight.js/lib/languages/css') },
  { id: 'diff', label: 'Diff', load: () => import('highlight.js/lib/languages/diff') },
  { id: 'dockerfile', label: 'Dockerfile', load: () => import('highlight.js/lib/languages/dockerfile') },
  { id: 'go', label: 'Go', load: () => import('highlight.js/lib/languages/go') },
  { id: 'xml', label: 'HTML / XML', load: () => import('highlight.js/lib/languages/xml') },
  { id: 'java', label: 'Java', load: () => import('highlight.js/lib/languages/java') },
  { id: 'javascript', label: 'JavaScript', load: () => import('highlight.js/lib/languages/javascript') },
  { id: 'json', label: 'JSON', load: () => import('highlight.js/lib/languages/json') },
  { id: 'kotlin', label: 'Kotlin', load: () => import('highlight.js/lib/languages/kotlin') },
  { id: 'markdown', label: 'Markdown', load: () => import('highlight.js/lib/languages/markdown') },
  { id: 'php', label: 'PHP', load: () => import('highlight.js/lib/languages/php') },
  { id: 'python', label: 'Python', load: () => import('highlight.js/lib/languages/python') },
  { id: 'ruby', label: 'Ruby', load: () => import('highlight.js/lib/languages/ruby') },
  { id: 'rust', label: 'Rust', load: () => import('highlight.js/lib/languages/rust') },
  { id: 'sql', label: 'SQL', load: () => import('highlight.js/lib/languages/sql') },
  { id: 'swift', label: 'Swift', load: () => import('highlight.js/lib/languages/swift') },
  { id: 'typescript', label: 'TypeScript', load: () => import('highlight.js/lib/languages/typescript') },
  { id: 'yaml', label: 'YAML', load: () => import('highlight.js/lib/languages/yaml') },
]

/** HTML の中の <style> と <script> も色分けする */
const EMBEDS: Record<string, string[]> = { xml: ['css', 'javascript'] }

let hljs: HLJSApi | undefined
const loading = new Map<string, Promise<void>>()

/** 言語を読み込む（読み込めた言語は1回だけ）。終わったら highlight がその言語を色分けする */
export const loadLanguage = (id: string): Promise<void> => {
  const load = LANGUAGES.find((l) => l.id === id)?.load
  if (!load) return Promise.resolve()
  let p = loading.get(id)
  if (!p) {
    p = Promise.all([import('highlight.js/lib/core'), load(), ...(EMBEDS[id] ?? []).map(loadLanguage)]).then(([core, def]) => {
      hljs = core.default
      hljs.registerLanguage(id, def.default)
    })
    // 読み込めなかった言語は覚えておかない。コードブロックを描き直すか、言語を選び直したときに読み込み直す
    p.catch(() => loading.delete(id))
    loading.set(id, p)
  }
  return p
}

const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** 色分けした HTML を返す（エスケープ済み）。言語がまだ読み込まれていなければ色なし */
export const highlight = (code: string, language: string): string => {
  if (!hljs?.getLanguage(language)) return escape(code)
  return hljs.highlight(code, { language, ignoreIllegals: true }).value
}
