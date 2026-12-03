#!/usr/bin/env node
// AI 向けの説明 public/llms.txt と public/ksb.schema.json を src/ の定義から作る。
//   node scripts/gen-ai-docs.mjs          書き出す
//   node scripts/gen-ai-docs.mjs --check  書き出したものが古ければ失敗する（npm run build で走る）
import { readFileSync, writeFileSync } from 'node:fs'
import { runnerImport } from 'vite'

const ROOT = new URL('..', import.meta.url)
const SITE = 'https://tsugunagato.github.io/ksb/'
const load = async (p) => (await runnerImport(p, { configFile: false, logLevel: 'silent' })).module
const { OBJECT_DEFAULTS, FIELD_VALUES, STYLE_KEYS, EXTRA_KEYS, FLOW_GAP, parseDocument } = await load('/src/lib/docJson.ts')
const { PALETTE, SWATCHES, CHART_COLORS, createSlide } = await load('/src/model/factory.ts')
const { FONTS, FONT_KINDS } = await load('/src/model/fonts.ts')
const { LANGUAGES } = await load('/src/lib/highlight.ts')
const { LAYOUTS, MARGIN, TOP } = await load('/src/model/templates.ts')
const { SLIDE_W, SLIDE_H, ANCHORS } = await load('/src/model/types.ts')
const example = readFileSync(new URL('.claude/skills/verify-ksb/fixtures/ai-deck.json', ROOT), 'utf8').trim()

// 項目の説明。src/ に項目が増えてここにないと止まる
const DESC = {
  id: 'ほかから指す名前（線でつなぐ相手にだけ付ければよい）', groupId: '同じ値のものを1つのグループにする',
  x: '左端', y: '上端', w: '幅', h: '高さ', text: '文字（\\n で改行）', style: '文字の見た目。既定値は下の style の表と、ここに書いた違い',
  fill: '塗りの色', stroke: '線・枠線の色（図形は null で枠なし）', strokeWidth: '線・枠線の太さ', radius: '角丸の半径',
  assetId: 'assets の画像の id', src: '画像の data: URL か http(s) の URL（読めないと省く）', fit: 'cover は枠を埋める、contain は全体を見せる',
  code: 'コード', language: '色分けの言語', theme: '配色', fontSize: '文字の大きさ', lineNumbers: '行番号',
  rows: '表のセル rows[行][列]（1行目が見出し）', cols: '列の幅の比率（合計は自動で1にそろえる）', header: '1行目を見出しにする',
  headerFill: '見出し行の色', lineColor: '罫線の色', kind: 'グラフの種類', labels: '項目名', legend: '凡例を出す', values: '数値を出す',
  series: '系列 [{ "name", "values": labels と同じ数の数, "color"（省くと系列色を順に） }]',
  flipX: '始点が右側', flipY: '始点が下側', dashed: '破線', start: '始点の形', end: '終点の形',
  x1: '始点（x1, y1）と終点（x2, y2）。x, y, w, h の代わりに書ける', startBind: `始点をつなぐ相手 { "id", "anchor": ${ANCHORS.join(' / ')}（既定 auto は向きで辺を選ぶ） }。座標は相手から決まる`,
  endBind: '終点をつなぐ相手（startBind と同じ形）',
  fontFamily: '書体（下の表の family）', fontWeight: '太さ', italic: '斜体', strike: '取り消し線', color: '文字の色',
  align: '左右の揃え', vAlign: '上下の位置（図形の中の文字）', lineHeight: '行の高さ（文字の大きさに対する倍率）',
}
const COMMON = ['id', 'type', 'x', 'y', 'w', 'h', 'groupId']
const SKIP = ['y1', 'x2', 'y2']
const describe = (k) => DESC[k] ?? (() => { throw new Error(`gen-ai-docs: 項目 ${k} の説明が DESC にありません`) })()
const fieldsOf = (type) => [...Object.keys(OBJECT_DEFAULTS[type]()), ...(EXTRA_KEYS[type] ?? [])].filter((k) => !COMMON.includes(k) && !SKIP.includes(k))

const EXAMPLES = {
  text: { type: 'text', text: '伝えたいことを一文で', fontSize: 72, fontWeight: 700 },
  rect: { type: 'rect', x: 132, y: 480, w: 520, h: 360, text: 'カード' },
  ellipse: { type: 'ellipse', x: 1300, y: 420, w: 360, h: 360, fill: '#FFE4EC' },
  image: { type: 'image', src: 'https://example.com/photo.png', x: 1000, y: 240, w: 788, h: 600 },
  code: { type: 'code', language: 'python', code: 'print("hello")' },
  table: { type: 'table', rows: [['項目', 'A案', 'B案'], ['費用', '低い', '高い']] },
  chart: { type: 'chart', kind: 'bar', labels: ['1月', '2月', '3月'], series: [{ name: '売上', values: [32, 45, 41] }] },
  line: { type: 'line', x1: 400, y1: 600, x2: 900, y2: 600 },
}

// 説明の例がそのまま読めることを確かめる（画像は Node では取りに行けないので除く）
const check = async (json, what) => {
  const { warnings } = await parseDocument(json)
  if (warnings.length) throw new Error(`gen-ai-docs: ${what} に直しが入りました: ${warnings.join(' / ')}`)
}
await check({ slides: [{ objects: Object.values(EXAMPLES).filter((o) => o.type !== 'image') }] }, '各オブジェクトの例')
await check(JSON.parse(example), '文書の例')

const j = (v) => JSON.stringify(v)
const textStyle = OBJECT_DEFAULTS.text().style
const valuesOf = (k) => (k === 'language' ? LANGUAGES.map((l) => l.id) : FIELD_VALUES[k])
const row = (k, d) => `| ${k} | ${d === undefined ? '' : `\`${j(d)}\``} | ${describe(k)}${valuesOf(k) ? `：${valuesOf(k).join(' / ')}` : ''} |`
const sizes = new Map()
for (const o of LAYOUTS.flatMap((l) => l.make().objects)) {
  if (o.type === 'text' && !sizes.has(o.style.fontSize)) sizes.set(o.style.fontSize, `${o.style.fontSize}: ${j(o.text.split('\n')[0])}（${o.style.fontFamily} ${o.style.fontWeight}）`)
}

const objects = Object.keys(OBJECT_DEFAULTS).map((type) => {
  const d = OBJECT_DEFAULTS[type]()
  return [
    `### ${type}`, '', `例：\`${j(EXAMPLES[type])}\``, '', `既定の大きさ：w ${type === 'text' ? '右の余白まで' : d.w}、h ${type === 'text' ? '文字の量から' : d.h}`, '',
    '| 項目 | 既定値 | 説明 |', '|---|---|---|',
    ...fieldsOf(type).map((k) => row(k, k === 'style' ? Object.fromEntries(Object.entries(d.style).filter(([s, v]) => v !== textStyle[s])) : d[k])),
    '',
  ].join('\n')
})

const llms = `# ksb

> ブラウザだけで動くスライドエディタ（${SITE}）。AI はスライドを JSON で書き、ファイルかリンクで渡す。
> このファイルは ksb のソースから自動で作っている。JSON Schema：${SITE}ksb.schema.json

## 渡し方

- **JSON ファイル**：\`<題名>.json\` を渡し、ksb の「ファイル → 開く…」か、画面へのドラッグ＆ドロップで開いてもらう。
- **リンク**：\`${SITE}#doc=<payload>\`。payload は JSON を deflate-raw で圧縮して base64url にしたもの（圧縮しない base64url も読める）。# より後ろはサーバーに送られない。開くとアドレスから消え、ブラウザ内に自動保存される。長いリンクはチャットで切れることがあるので、画像を入れた大きな文書はファイルで渡す。
- **今あるスライドを直す**：ユーザーに「ファイル → JSONに書き出し（AI用）」で書き出してもらい、直した JSON を返す。id を残すと同じオブジェクトのまま。画像は末尾の assets（id → data: URL）に入っている。
- **ブラウザを操作できる AI**：ページの \`window.ksb\` を使う。
  - \`ksb.getDocument()\`：今の文書を同じ JSON で返す（画像は assetId だけ。中身はページにある）
  - \`await ksb.loadDocument(json)\`：文書を置き換え、\`{ warnings }\` を返す。1回の編集なので ⌘Z で戻せる
  - \`ksb.docs\`：このファイルの URL

\`\`\`js
// リンクを作る（ブラウザ・Node 18+）
const bytes = new Uint8Array(await new Response(new Blob([JSON.stringify(deck)]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer())
const url = '${SITE}#doc=' + btoa(String.fromCharCode(...bytes)).replace(/\\+/g, '-').replace(/\\//g, '_').replace(/=+$/, '')
\`\`\`

\`\`\`python
import base64, json, zlib
c = zlib.compressobj(9, zlib.DEFLATED, -15)
raw = c.compress(json.dumps(deck, ensure_ascii=False).encode()) + c.flush()
url = "${SITE}#doc=" + base64.urlsafe_b64encode(raw).decode().rstrip("=")
\`\`\`

## 文書

\`{ "title": "題名", "slideNumbers": false, "slides": [ { "background": ${j(createSlide().background)}, "notes": "発表者ノート", "hideNumber": false, "objects": [ … ] } ] }\`

- スライドは ${SLIDE_W}×${SLIDE_H} px、原点は左上。上の値はどれも省ける（省くと既定値）。
- \`slideNumbers\` を true にすると、すべてのスライドの右下に番号が出る。表紙など番号を出さないスライドは \`hideNumber: true\`（数には入るので、次のスライドは 2 になる）。
- オブジェクトは \`type\` だけが必須。後ろに書いたものほど前面に出る。
- x を省くと ${MARGIN}（左右の余白）。y を省くと直前のオブジェクトの下に ${FLOW_GAP} 空けて置く（スライドの最初は ${TOP}）。
- text の w を省くと右の余白まで、h を省くと文字の量から見積もる（表示したときに測り直す）。
- style の項目は style の中にもオブジェクトの直下にも書ける。省いた項目はその種類の既定値。
- 読めない値や知らない項目は直すか無視して、どこを直したかを知らせる。

## オブジェクト

共通：${COMMON.filter((k) => k !== 'type').map((k) => `${k}（${describe(k)}）`).join('、')}

${objects.join('\n')}
## style

| 項目 | 既定値（text） | 説明 |
|---|---|---|
${STYLE_KEYS.map((k) => row(k, textStyle[k])).join('\n')}

## 書体

| family | 種類 | 太さ |
|---|---|---|
${FONTS.map((f) => `| ${f.family} | ${FONT_KINDS[f.kind].label} | ${f.weights.join(', ')} |`).join('\n')}

## 色

- 基本：${Object.entries(PALETTE).map(([k, v]) => `${k} ${v}`).join('、')}
- 色見本：${SWATCHES.join(' ')}
- グラフの系列色（順に使う）：${CHART_COLORS.join(' ')}

## 組み方のこつ

- 余白は左右 ${MARGIN}。小見出し（ラベル）を y=${TOP}、題を y=190 前後に置き、本文は y=400 前後から。
- 組み込みのテンプレートで使っている文字の大きさ：
${[...sizes].sort((a, b) => a[0] - b[0]).map(([, s]) => `  - ${s}`).join('\n')}
- 1枚に言いたいことは1つ。本文は 36 前後で 5 行まで。

## 例

\`\`\`json
${example}
\`\`\`
`

// JSON Schema（読み込みと同じく、ゆるい形）
const prop = (k, d) => {
  const s = { description: describe(k) }
  if (valuesOf(k)) s.enum = valuesOf(k)
  else if (d === null) s.type = ['string', 'null']
  else if (['number', 'string', 'boolean'].includes(typeof d)) s.type = typeof d
  if (d !== undefined && typeof d !== 'object') s.default = d
  return s
}
const ARRAYS = {
  rows: { type: 'array', items: { type: 'array', items: { type: ['string', 'number'] } } },
  cols: { type: 'array', items: { type: 'number' } },
  labels: { type: 'array', items: { type: 'string' } },
  series: { type: 'array', items: { type: 'object', properties: { name: { type: 'string' }, color: { type: 'string' }, values: { type: 'array', items: { type: 'number' } } }, required: ['values'] } },
  style: { $ref: '#/$defs/style' },
  startBind: { $ref: '#/$defs/bind' }, endBind: { $ref: '#/$defs/bind' },
  x1: { type: 'number' }, y1: { type: 'number' }, x2: { type: 'number' }, y2: { type: 'number' },
}
const schema = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  $id: `${SITE}ksb.schema.json`,
  title: 'ksb の文書（AI が書く形）',
  description: `詳しくは ${SITE}llms.txt`,
  type: 'object',
  properties: {
    title: { type: 'string' },
    slideNumbers: { type: 'boolean', default: false },
    assets: { type: 'object', additionalProperties: { type: 'string' }, description: '画像の id → data: URL' },
    slides: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, background: { type: 'string', default: createSlide().background }, notes: { type: 'string' }, hideNumber: { type: 'boolean', default: false }, objects: { type: 'array', items: { oneOf: Object.keys(OBJECT_DEFAULTS).map((t) => ({ $ref: `#/$defs/${t}` })) } } } } },
  },
  required: ['slides'],
  $defs: {
    style: { type: 'object', properties: Object.fromEntries(STYLE_KEYS.map((k) => [k, prop(k, k === 'fontFamily' ? undefined : textStyle[k])])) },
    bind: { type: 'object', properties: { id: { type: 'string' }, anchor: { enum: ANCHORS, default: 'auto' } }, required: ['id'] },
    ...Object.fromEntries(Object.keys(OBJECT_DEFAULTS).map((type) => {
      const d = OBJECT_DEFAULTS[type]()
      const keys = [...Object.keys(d), 'groupId', ...(EXTRA_KEYS[type] ?? []), ...(d.style ? STYLE_KEYS : [])]
      const properties = Object.fromEntries(keys.map((k) => [k, k === 'type' ? { const: type } : ARRAYS[k] ?? prop(k, STYLE_KEYS.includes(k) || k === 'id' ? undefined : d[k])]))
      return [type, { type: 'object', properties, required: ['type'] }]
    })),
  },
}
schema.$defs.style.properties.fontFamily.enum = FONTS.map((f) => f.family)

const out = { 'public/llms.txt': llms, 'public/ksb.schema.json': `${JSON.stringify(schema, null, 2)}\n` }
let stale = false
for (const [path, text] of Object.entries(out)) {
  const url = new URL(path, ROOT)
  if (!process.argv.includes('--check')) writeFileSync(url, text)
  else if ((() => { try { return readFileSync(url, 'utf8') } catch { return '' } })() !== text) {
    console.error(`${path} が古くなっています。node scripts/gen-ai-docs.mjs で作り直してください`)
    stale = true
  }
}
process.exit(stale ? 1 : 0)
