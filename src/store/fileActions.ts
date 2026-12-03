import { createStore, get as idbGet, getMany, promisifyRequest } from 'idb-keyval'
import type { Asset, KsbDocument, RawAsset } from '../model/types'
import { emptyDocument, UNTITLED } from '../model/factory'
import { decodeDocLink, KsbFormatError, parseDocument, stringifyJson, toJson, usedAssetIds, type ParsedDocument } from '../lib/docJson'
import { commit, isDirty, loadDocument, showToast, useEditor } from './store'
import { pickFiles } from '../lib/pickFiles'
import type { ImageInfo, PptxFonts } from '../lib/pptx'
import { addImageFiles, readImageSize } from './actions'
import { loadLanguage } from '../lib/highlight'

const get = useEditor.getState
const AUTOSAVE_KEY = 'ksb:autosave'
const FILE_TYPES: FilePickerAcceptType[] = [
  { description: 'ksb スライド', accept: { 'application/octet-stream': ['.ksb'] } },
]
const OPEN_TYPES: FilePickerAcceptType[] = [
  { description: 'ksb スライド・JSON', accept: { 'application/octet-stream': ['.ksb'], 'application/json': ['.json'] } },
]

const supportsFsAccess = () => 'showSaveFilePicker' in window && 'showOpenFilePicker' in window

const toRaw = (assets: Record<string, Asset>): RawAsset[] => Object.values(assets).map(({ id, blob }) => ({ id, blob }))

const fromRaw = (raw: RawAsset[]): Record<string, Asset> => Object.fromEntries(raw.map((a) => [a.id, { ...a, url: URL.createObjectURL(a.blob) }]))

const baseName = (name: string) => name.replace(/\.(ksb|json)$/i, '')

// ── 保存 ──

const writeTo = async (handle: FileSystemFileHandle, bytes: Uint8Array) => {
  // 再読み込み後に復元したハンドルは、書き込み許可を取り直す必要がある
  if ((await handle.queryPermission?.({ mode: 'readwrite' })) !== 'granted') {
    await handle.requestPermission?.({ mode: 'readwrite' })
  }
  const w = await handle.createWritable()
  await w.write(bytes as BlobPart)
  await w.close()
}

const download = (bytes: Uint8Array, name: string, type = 'application/octet-stream') => {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

const markSaved = (doc: KsbDocument, handle: FileSystemFileHandle | null, name: string) =>
  useEditor.setState({ file: { handle, name, savedDoc: doc } })

/** .ksb の読み書き（fflate）は、保存・読み込みのときにだけ読み込む */
const ksbFile = () => import('../lib/ksbFile')

export const saveAs = async () => {
  const { doc, assets } = get()
  const suggested = `${doc.title}.ksb`
  const encode = async () => (await ksbFile()).encodeKsb(doc, toRaw(assets))
  try {
    if (!supportsFsAccess()) {
      download(await encode(), suggested)
      markSaved(doc, null, suggested)
      showToast('ダウンロードしました')
      return
    }
    // ピッカーはクリックの直後にしか開けないので、書き出し処理の読み込みより先に出す
    const handle = await window.showSaveFilePicker({ suggestedName: suggested, types: FILE_TYPES })
    await writeTo(handle, await encode())
    markSaved(doc, handle, handle.name)
    showToast('保存しました')
  } catch (e) {
    if ((e as DOMException).name !== 'AbortError') showToast('保存できませんでした')
  }
}

export const save = async () => {
  const { doc, assets, file } = get()
  if (!file.handle) return saveAs()
  try {
    await writeTo(file.handle, await (await ksbFile()).encodeKsb(doc, toRaw(assets)))
    markSaved(doc, file.handle, file.handle.name)
    showToast('保存しました')
  } catch {
    showToast('保存できませんでした')
  }
}

// ── PowerPoint に書き出し ──

const PPTX_MIME = 'application/vnd.openxmlformats-officedocument.presentationml.presentation'

const dataUrl = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(r.result as string)
    r.onerror = () => reject(r.error)
    r.readAsDataURL(blob)
  })

/** 書き出しは保存とは別の扱い（未保存の変更の有無は変えない） */
export const exportPptx = async (fonts: PptxFonts) => {
  const { doc, assets } = get()
  try {
    // pptxgenjs と変換処理は、書き出すときにだけ読み込む
    const [{ default: Pptx }, { buildPptx, writePptx }] = await Promise.all([
      import('pptxgenjs'),
      import('../lib/pptx'),
      ...doc.slides.flatMap((s) => s.objects.flatMap((o) => (o.type === 'code' ? [loadLanguage(o.language)] : []))),
    ])
    const images: Record<string, ImageInfo> = {}
    for (const id of usedAssetIds(doc)) {
      const a = assets[id]
      if (!a) continue
      images[id] = { data: await dataUrl(a.blob), ...(await readImageSize(a.url)) }
    }
    const bytes = await writePptx(buildPptx(Pptx, doc, images, fonts))
    download(bytes, `${doc.title}.pptx`, PPTX_MIME)
    showToast('PowerPointに書き出しました')
  } catch {
    showToast('PowerPointに書き出せませんでした')
  }
}

// ── JSON に書き出し（AI に渡して直してもらう） ──

export const exportJson = async () => {
  const { doc, assets } = get()
  const images = Object.fromEntries(await Promise.all([...usedAssetIds(doc)].filter((id) => assets[id]).map(async (id) => [id, await dataUrl(assets[id].blob)])))
  const json = { $schema: new URL('ksb.schema.json', document.baseURI).href, ...toJson(doc, images) }
  const bytes = new TextEncoder().encode(stringifyJson(json))
  download(bytes, `${doc.title}.json`, 'application/json')
  const mb = bytes.length / 1e6
  showToast(mb >= 1 ? `JSONに書き出しました（画像を含むため ${mb.toFixed(1)} MB）` : 'JSONに書き出しました')
}

// ── 開く ──

const confirmDiscard = () => !isDirty(get()) || window.confirm('ファイルに保存していない変更があります。破棄して続けますか？')

const currentAssets = () => toRaw(get().assets)

/** 直したところがあれば、件数と最初の1つを添える（全部はコンソールに出す） */
const withWarnings = (text: string, warnings: string[]) => {
  if (!warnings.length) return text
  console.warn(`ksb: 読み込み時に直したところ\n${warnings.join('\n')}`)
  return `${text}（${warnings.length}件を直しました：${warnings[0]}${warnings.length > 1 ? ' ほか' : ''}）`
}

const openParsed = ({ doc, assets, warnings }: ParsedDocument, file: { handle: FileSystemFileHandle | null; name: string | null }, label: string) => {
  if (!doc.title || doc.title === UNTITLED) doc.title = label
  loadDocument(doc, fromRaw(assets), { ...file, savedDoc: doc })
  showToast(withWarnings(`「${doc.title}」を開きました`, warnings))
}

const parseJsonText = (text: string) => {
  try {
    return JSON.parse(text.replace(/^\uFEFF/, ''))
  } catch (e) {
    throw new KsbFormatError(`JSON として読めません（${(e as Error).message}）`)
  }
}

/** #doc=<base64url> のリンクで開く。読んだらアドレスから消し、あとは普通の文書として自動保存する */
export const openFromHash = async () => {
  const payload = /^#doc=(.+)/.exec(location.hash)?.[1]
  if (!payload) return
  history.replaceState(null, '', location.pathname + location.search)
  if (!confirmDiscard()) return
  try {
    openParsed(await parseDocument(await decodeDocLink(payload), currentAssets()), { handle: null, name: null }, UNTITLED)
  } catch (e) {
    showToast(e instanceof KsbFormatError ? e.message : 'リンクを開けませんでした')
  }
}

/** .ksb（ZIP）か JSON かは中身で見分ける。JSON は .ksb ではないので、ファイル名とハンドルは持たない */
export const openFile = async (file: File, handle: FileSystemFileHandle | null = null) => {
  if (!confirmDiscard()) return
  const bytes = new Uint8Array(await file.arrayBuffer())
  try {
    const zip = bytes[0] === 0x50 && bytes[1] === 0x4b
    const parsed = zip ? await (await ksbFile()).decodeKsb(bytes) : await parseDocument(parseJsonText(new TextDecoder().decode(bytes)), currentAssets())
    openParsed(parsed, zip ? { handle, name: file.name } : { handle: null, name: null }, baseName(file.name))
  } catch (e) {
    showToast(e instanceof KsbFormatError ? e.message : '開けませんでした')
  }
}

/** キャンバス以外に落とされたファイル：.ksb か .json なら開き、画像なら中央に置く */
export const installFileDrop = () => {
  window.addEventListener('dragover', (e) => {
    if (e.dataTransfer?.types.includes('Files')) e.preventDefault()
  })
  window.addEventListener('drop', (e) => {
    const files = [...(e.dataTransfer?.files ?? [])]
    if (!files.length) return
    e.preventDefault()
    const ksb = files.find((f) => /\.(ksb|json)$/i.test(f.name))
    if (ksb) openFile(ksb)
    else addImageFiles(files)
  })
}

export const openWithPicker = async () => {
  if (!supportsFsAccess()) {
    const [file] = await pickFiles('.ksb,.json')
    if (file) await openFile(file)
    return
  }
  try {
    const [handle] = await window.showOpenFilePicker({ types: OPEN_TYPES })
    await openFile(await handle.getFile(), handle)
  } catch (e) {
    if ((e as DOMException).name !== 'AbortError') showToast('開けませんでした')
  }
}

export const newDocument = () => {
  if (!confirmDiscard()) return
  const doc = emptyDocument()
  loadDocument(doc, {}, { handle: null, name: null, savedDoc: doc })
}

// ── 自動保存（ブラウザ内） ──

/** 画像は1枚ずつ ksb:asset:<id> に保存する（文書を書くたびに画像まで書き直さない） */
const ASSET_PREFIX = 'ksb:asset:'
const assetKey = (id: string) => ASSET_PREFIX + id

interface AutosaveData {
  doc: KsbDocument
  /** 以前の形式では、画像のバイト列も文書と一緒にここに入れていた */
  assets?: { id: string; mime: string; bytes: Uint8Array }[]
  fileName: string | null
  /** ファイルのハンドルは IndexedDB にそのまま保存できる（Chrome / Edge） */
  handle: FileSystemFileHandle | null
  /** 自動保存した時点で、ファイルへの保存内容と同じだったか */
  savedToFile: boolean
}

export const restoreAutosave = async (): Promise<boolean> => {
  try {
    const data = await idbGet<AutosaveData>(AUTOSAVE_KEY)
    if (!data) return false
    const saved = data.assets
      ? data.assets.map((a) => ({ id: a.id, blob: new Blob([a.bytes as BlobPart], { type: a.mime }) }))
      : (await getMany<RawAsset | undefined>([...usedAssetIds(data.doc)].map(assetKey))).filter((a) => !!a)
    const { doc, assets } = await parseDocument(data.doc, saved)
    loadDocument(doc, fromRaw(assets), {
      handle: data.handle ?? null,
      name: data.fileName,
      savedDoc: data.savedToFile ? doc : null,
    })
    return true
  } catch {
    return false
  }
}

/** 編集の手が止まってから保存するまでの待ち時間 */
const AUTOSAVE_DELAY = 600

let timer: number | undefined
let lastDoc: KsbDocument | null = null
let lastFile: unknown = null

/** idb-keyval の既定の保存先。1つのトランザクションで読み書きするために直接開く */
const idbStore = createStore('keyval-store', 'keyval')

/**
 * 文書と、まだない画像を書き、使わなくなった画像を消す。
 * どの画像があるかは同じトランザクションの中で調べる（別のタブが同じ場所に書いて画像を消していることがある）
 */
const writeAutosave = () => {
  timer = undefined
  const { doc, assets, file } = get()
  const used = usedAssetIds(doc)
  const data: AutosaveData = { doc, fileName: file.name, handle: file.handle, savedToFile: file.savedDoc === doc }
  idbStore('readwrite', (os) => {
    os.put(data, AUTOSAVE_KEY)
    const req = os.getAllKeys()
    req.onsuccess = () => {
      const have = new Set(req.result)
      for (const a of toRaw(assets)) if (used.has(a.id) && !have.has(assetKey(a.id))) os.put(a, assetKey(a.id))
      for (const k of req.result) if (typeof k === 'string' && k.startsWith(ASSET_PREFIX) && !used.has(k.slice(ASSET_PREFIX.length))) os.delete(k)
    }
    return promisifyRequest(os.transaction)
  }).catch(() => showToast('自動保存に失敗しました'))
}

/** 待っている保存があれば、待たずにすぐ書く */
const flushAutosave = () => {
  if (timer === undefined) return
  window.clearTimeout(timer)
  writeAutosave()
}

export const startAutosave = () => {
  useEditor.subscribe((s) => {
    if (s.doc === lastDoc && s.file === lastFile) return
    lastDoc = s.doc
    lastFile = s.file
    window.clearTimeout(timer)
    timer = window.setTimeout(writeAutosave, AUTOSAVE_DELAY)
  })
  // タブを閉じる・再読み込みする・別のタブやアプリに移るときは、待ち時間の途中でもすぐ保存する。
  // Chrome は pagehide で始めた IndexedDB の書き込みを捨てるので、間に合う beforeunload で書き始める
  window.addEventListener('beforeunload', flushAutosave)
  window.addEventListener('pagehide', flushAutosave)
  document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && flushAutosave())
}

// ── ブラウザを操作する AI 向けの API（使い方は public/llms.txt） ──

declare global {
  interface Window {
    ksb: { docs: string; getDocument: () => object; loadDocument: (json: unknown) => Promise<{ warnings: string[] }> }
  }
}

export const installApi = () => {
  window.ksb = {
    docs: new URL('llms.txt', document.baseURI).href,
    /** 画像は assetId だけ（中身はこのページにあり、loadDocument でそのまま使える） */
    getDocument: () => toJson(get().doc),
    /** 文書をまるごと置き換える。1回の編集として履歴に積むので、⌘Z で戻せる */
    loadDocument: async (input) => {
      const { doc, assets, warnings } = await parseDocument(typeof input === 'string' ? parseJsonText(input) : input, currentAssets())
      useEditor.setState({ assets: { ...fromRaw(assets.filter((a) => !get().assets[a.id])), ...get().assets } })
      commit((d) => {
        if (doc.title !== UNTITLED) d.title = doc.title
        d.slides = doc.slides
        d.slideNumbers = doc.slideNumbers
      })
      showToast(withWarnings('スライドを置き換えました（⌘Z で戻せます）', warnings))
      return { warnings }
    },
  }
}
