/**
 * 選べる書体。どれも Google Fonts で配布されている SIL Open Font License の書体。
 * 文書には family（書体名）だけを保存し、CSS・読み込み・PowerPoint での書体名はこの表から決める。
 */

export type FontKind = 'gothic' | 'rounded' | 'mincho' | 'display' | 'latin' | 'mono'

const SANS = 'sans-serif, "Hiragino Sans", "Yu Gothic"'

/**
 * 種類ごとの見出しと、PowerPoint に「どのPCでも同じに見えるフォント」で書き出すときの書体。
 * fallback は書体が届く前・届かないときに使う。日本語の字は OS の日本語書体を名指しで描く
 * （名指しがないと、ブラウザが字ごとに代わりの書体を探し、最初の描画が数十ms遅れる）
 */
export const FONT_KINDS: Record<FontKind, { label: string; system: string; fallback: string }> = {
  gothic: { label: 'ゴシック', system: 'Yu Gothic', fallback: SANS },
  rounded: { label: '丸ゴシック', system: 'Yu Gothic', fallback: SANS },
  mincho: { label: '明朝', system: 'Yu Mincho', fallback: 'serif, "Hiragino Mincho ProN", "Yu Mincho"' },
  display: { label: 'デザイン', system: 'Yu Gothic', fallback: SANS },
  latin: { label: '欧文', system: 'Yu Gothic', fallback: SANS },
  mono: { label: '等幅', system: 'Consolas', fallback: 'monospace, "Hiragino Sans", "Yu Gothic"' },
}

interface FontDef {
  family: string
  label: string
  kind: FontKind
  /** Google Fonts から読み込む太さ（その書体にあるものだけ） */
  weights: readonly number[]
}

export const FONTS = [
  { family: 'Zen Kaku Gothic New', label: 'Zen角ゴシック', kind: 'gothic', weights: [400, 500, 700, 900] },
  { family: 'Noto Sans JP', label: 'Noto Sans JP', kind: 'gothic', weights: [400, 500, 700, 900] },
  { family: 'BIZ UDPGothic', label: 'BIZ UDPゴシック', kind: 'gothic', weights: [400, 700] },
  { family: 'M PLUS Rounded 1c', label: 'M PLUS Rounded', kind: 'rounded', weights: [400, 500, 700, 900] },
  { family: 'Zen Maru Gothic', label: 'Zen丸ゴシック', kind: 'rounded', weights: [400, 500, 700, 900] },
  { family: 'Noto Serif JP', label: 'Noto Serif JP', kind: 'mincho', weights: [400, 500, 700, 900] },
  { family: 'Shippori Mincho', label: 'しっぽり明朝', kind: 'mincho', weights: [400, 500, 700, 800] },
  { family: 'Zen Old Mincho', label: 'Zenオールド明朝', kind: 'mincho', weights: [400, 500, 700, 900] },
  { family: 'Dela Gothic One', label: 'デラゴシック', kind: 'display', weights: [400] },
  { family: 'RocknRoll One', label: 'ロックンロール', kind: 'display', weights: [400] },
  { family: 'Yusei Magic', label: '油性マジック', kind: 'display', weights: [400] },
  { family: 'DotGothic16', label: 'ドットゴシック16', kind: 'display', weights: [400] },
  { family: 'Inter', label: 'Inter', kind: 'latin', weights: [400, 500, 600, 700, 800, 900] },
  { family: 'JetBrains Mono', label: 'JetBrains Mono', kind: 'mono', weights: [400, 500, 700] },
] as const satisfies readonly FontDef[]

export type FontFamily = (typeof FONTS)[number]['family']
export type Font = (typeof FONTS)[number]

const BY_FAMILY = new Map<string, Font>(FONTS.map((f) => [f.family, f]))

export const DEFAULT_FONT: FontFamily = 'Zen Kaku Gothic New'
/** 数字や英字の見出しに使う書体 */
export const NUMBER_FONT: FontFamily = 'Inter'
/** コードブロックの書体 */
export const CODE_FONT: FontFamily = 'JetBrains Mono'

export const fontOf = (family: FontFamily): Font => BY_FAMILY.get(family)!

/** 描画に使う font-family。日本語の字がない欧文書体は、日本語を既定の書体で描く */
export const fontCss = (family: FontFamily) => {
  const f = fontOf(family)
  const ja = f.kind === 'latin' || f.kind === 'mono' ? `, "${DEFAULT_FONT}"` : ''
  return `"${f.family}"${ja}, ${FONT_KINDS[f.kind].fallback}`
}

/**
 * 保存されていた font-family を書体名にする。読み込むときに一度だけ通す。知らない書体なら undefined。
 * 以前の文書は CSS の並び（'"Zen Kaku Gothic New", "Inter", sans-serif'）を持っていたので、先頭の書体で決める。
 */
export const parseFontFamily = (raw: unknown): FontFamily | undefined => {
  const first = typeof raw === 'string' ? raw.split(',')[0].trim().replace(/^["']|["']$/g, '') : ''
  return BY_FAMILY.get(first)?.family
}

/** Google Fonts の css2 の family 指定（例 'Zen+Kaku+Gothic+New:wght@400;500;700;900'） */
export const googleSpec = (f: Font) => `${f.family.replace(/ /g, '+')}:wght@${f.weights.join(';')}`
