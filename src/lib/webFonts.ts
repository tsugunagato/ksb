import type { KsbDocument } from '../model/types'
import { hasStyle } from '../model/types'
import { CODE_FONT, DEFAULT_FONT, FONTS, NUMBER_FONT, fontCss, fontOf, googleSpec, type FontFamily } from '../model/fonts'
import { SLIDE_NUMBER } from '../model/factory'
import { useEditor } from '../store/store'

const CSS2 = 'https://fonts.googleapis.com/css2'

const addStylesheet = (href: string) =>
  new Promise<void>((resolve) => {
    const link = document.createElement('link')
    link.rel = 'stylesheet'
    link.href = href
    link.onload = link.onerror = () => resolve()
    document.head.appendChild(link)
  })

const loading = new Map<FontFamily, Promise<void>>()

const ensureFont = (family: FontFamily) => {
  let p = loading.get(family)
  if (!p) {
    p = addStylesheet(`${CSS2}?family=${googleSpec(fontOf(family))}&display=swap`)
    loading.set(family, p)
  }
  return p
}

interface FontUse {
  weights: Set<number>
  text: string
}

const fontUses = (doc: KsbDocument) => {
  const uses = new Map<FontFamily, FontUse>()
  const add = (family: FontFamily, weight: number, text: string) => {
    const u = uses.get(family) ?? { weights: new Set<number>(), text: '' }
    u.weights.add(weight)
    u.text += text
    uses.set(family, u)
  }
  for (const s of doc.slides) {
    for (const o of s.objects) {
      if (o.type === 'code') add(CODE_FONT, 400, o.code)
      if (!hasStyle(o)) continue
      const text =
        o.type === 'table' ? o.rows.flat().join('') : o.type === 'chart' ? [...o.labels, ...o.series.map((x) => x.name), '0123456789.,%'].join('') : o.text
      add(o.style.fontFamily, o.style.fontWeight, text)
      if (o.type === 'table') add(o.style.fontFamily, 700, o.rows[0]?.join('') ?? '')
    }
  }
  if (doc.slideNumbers) add(SLIDE_NUMBER.fontFamily, SLIDE_NUMBER.fontWeight, '0123456789')
  return uses
}

export const documentFontsReady = async (doc: KsbDocument) => {
  await Promise.all(
    [...fontUses(doc)].map(async ([family, u]) => {
      await ensureFont(family)
      const text = u.text.replace(/\s/g, '') || 'a'
      await Promise.all([...u.weights].map((w) => document.fonts.load(`${w} 16px ${fontCss(family)}`, text).catch(() => [])))
    }),
  )
}

export const startFontLoading = () => {
  ensureFont(NUMBER_FONT)
  ensureFont(DEFAULT_FONT)
  let last: KsbDocument | null = null
  const sync = (doc: KsbDocument) => {
    if (doc === last) return
    last = doc
    for (const family of fontUses(doc).keys()) ensureFont(family)
  }
  sync(useEditor.getState().doc)
  useEditor.subscribe((s) => sync(s.doc))
}

let previews: Promise<void> | null = null

export const loadFontPreviews = () => {
  previews ??= addStylesheet(
    `${CSS2}?${FONTS.map((f) => `family=${f.family.replace(/ /g, '+')}`).join('&')}&text=${encodeURIComponent([...new Set(FONTS.map((f) => f.label).join(''))].join(''))}&display=swap`,
  )
  return previews
}
