import { get as idbGet, set as idbSet } from 'idb-keyval'
import type { Asset, KsbDocument } from '../model/types'
import { emptyDocument } from '../model/factory'
import { decodeKsb, encodeKsb, KsbFormatError, normalizeDocument, usedAssetIds, type RawAsset } from '../lib/ksbFile'
import { isDirty, loadDocument, showToast, useEditor } from './store'
import { pickFiles } from '../lib/pickFiles'
import type { ImageInfo, PptxFonts } from '../lib/pptx'
import { readImageSize } from './actions'

const get = useEditor.getState
const AUTOSAVE_KEY = 'ksb:autosave'
const FILE_TYPES: FilePickerAcceptType[] = [
  { description: 'ksb スライド', accept: { 'application/octet-stream': ['.ksb'] } },
]

const supportsFsAccess = () => 'showSaveFilePicker' in window && 'showOpenFilePicker' in window

const toRaw = (assets: Record<string, Asset>): RawAsset[] =>
  Object.values(assets).map(({ id, mime, bytes }) => ({ id, mime, bytes }))

const fromRaw = (raw: RawAsset[]): Record<string, Asset> =>
  Object.fromEntries(
    raw.map((a) => [a.id, { ...a, url: URL.createObjectURL(new Blob([a.bytes as BlobPart], { type: a.mime })) }]),
  )

const baseName = (name: string) => name.replace(/\.ksb$/i, '')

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

export const saveAs = async () => {
  const { doc, assets } = get()
  const bytes = encodeKsb(doc, toRaw(assets))
  const suggested = `${doc.title}.ksb`
  if (!supportsFsAccess()) {
    download(bytes, suggested)
    markSaved(doc, null, suggested)
    showToast('ダウンロードしました')
    return
  }
  try {
    const handle = await window.showSaveFilePicker({ suggestedName: suggested, types: FILE_TYPES })
    await writeTo(handle, bytes)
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
    await writeTo(file.handle, encodeKsb(doc, toRaw(assets)))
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
    const [{ default: Pptx }, { buildPptx, writePptx }] = await Promise.all([import('pptxgenjs'), import('../lib/pptx')])
    const images: Record<string, ImageInfo> = {}
    for (const id of usedAssetIds(doc)) {
      const a = assets[id]
      if (!a) continue
      const data = await dataUrl(new Blob([a.bytes as BlobPart], { type: a.mime }))
      images[id] = { data, ...(await readImageSize(a.url)) }
    }
    const bytes = await writePptx(buildPptx(Pptx, doc, images, fonts))
    download(bytes, `${doc.title}.pptx`, PPTX_MIME)
    showToast('PowerPointに書き出しました')
  } catch {
    showToast('PowerPointに書き出せませんでした')
  }
}

// ── 開く ──

const confirmDiscard = () => !isDirty(get()) || window.confirm('ファイルに保存していない変更があります。破棄して続けますか？')

export const openBytes = (bytes: Uint8Array, name: string, handle: FileSystemFileHandle | null) => {
  try {
    const { doc, assets } = decodeKsb(bytes)
    if (!doc.title || doc.title === '無題のスライド') doc.title = baseName(name)
    loadDocument(doc, fromRaw(assets), { handle, name, savedDoc: doc })
    showToast(`「${baseName(name)}」を開きました`)
  } catch (e) {
    showToast(e instanceof KsbFormatError ? e.message : '開けませんでした')
  }
}

export const openFile = async (file: File, handle: FileSystemFileHandle | null = null) => {
  if (!confirmDiscard()) return
  openBytes(new Uint8Array(await file.arrayBuffer()), file.name, handle)
}

export const openWithPicker = async () => {
  if (!supportsFsAccess()) {
    const [file] = await pickFiles('.ksb')
    if (file) await openFile(file)
    return
  }
  try {
    const [handle] = await window.showOpenFilePicker({ types: FILE_TYPES })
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

interface AutosaveData {
  doc: KsbDocument
  assets: RawAsset[]
  fileName: string | null
  /** ファイルのハンドルは IndexedDB にそのまま保存できる（Chrome / Edge） */
  handle: FileSystemFileHandle | null
  /** 自動保存した時点で、ファイルへの保存内容と同じだったか */
  savedToFile: boolean
}

export const restoreAutosave = async (): Promise<boolean> => {
  try {
    const data = await idbGet<AutosaveData>(AUTOSAVE_KEY)
    if (!data?.doc?.slides?.length) return false
    const doc = normalizeDocument(data.doc)
    loadDocument(doc, fromRaw(data.assets), {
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

const writeAutosave = () => {
  timer = undefined
  const { doc, assets, file } = get()
  const used = usedAssetIds(doc)
  const data: AutosaveData = {
    doc,
    assets: toRaw(assets).filter((a) => used.has(a.id)),
    fileName: file.name,
    handle: file.handle,
    savedToFile: file.savedDoc === doc,
  }
  idbSet(AUTOSAVE_KEY, data).catch(() => showToast('自動保存に失敗しました'))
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
