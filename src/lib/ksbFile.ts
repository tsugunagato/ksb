import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate'
import type { KsbDocument, SlideObject, TextStyle } from '../model/types'
import { hasStyle } from '../model/types'
import { parseFontFamily } from '../model/fonts'

/**
 * .ksb の中身は ZIP。
 *   manifest.json  … 形式とバージョン、画像の一覧
 *   document.json  … スライドとオブジェクト
 *   assets/<id>.<拡張子> … 画像
 */

export const KSB_FORMAT = 'ksb'
export const KSB_VERSION = 1

interface ManifestAsset {
  id: string
  mime: string
  path: string
}

interface Manifest {
  format: typeof KSB_FORMAT
  version: number
  assets: ManifestAsset[]
}

export interface RawAsset {
  id: string
  mime: string
  bytes: Uint8Array
}

const EXT: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/svg+xml': 'svg',
  'image/avif': 'avif',
}

/** 文書から実際に参照されている画像のIDだけを集める */
export const usedAssetIds = (doc: KsbDocument) =>
  new Set(doc.slides.flatMap((s) => s.objects.flatMap((o) => (o.type === 'image' ? [o.assetId] : []))))

const normalizeStyle = (s: TextStyle): TextStyle => ({
  ...s,
  fontFamily: parseFontFamily(s.fontFamily),
  italic: s.italic === true,
  strike: s.strike === true,
})

const normalizeObject = (o: SlideObject): SlideObject => (hasStyle(o) ? { ...o, style: normalizeStyle(o.style) } : o)

/**
 * 保存されていた文書を、いまの形にそろえる（.ksb と自動保存を読み込むときに一度だけ通す）。
 * 古い文書にない項目は既定値にし、書体は CSS の並びから書体名にする
 */
export const normalizeDocument = (doc: KsbDocument): KsbDocument => ({
  ...doc,
  slideNumbers: doc.slideNumbers === true,
  slides: doc.slides.map((s) => ({ ...s, objects: s.objects.map(normalizeObject) })),
})

export const encodeKsb = (doc: KsbDocument, assets: RawAsset[]): Uint8Array => {
  const used = usedAssetIds(doc)
  const list = assets.filter((a) => used.has(a.id))
  const manifest: Manifest = {
    format: KSB_FORMAT,
    version: KSB_VERSION,
    assets: list.map((a) => ({ id: a.id, mime: a.mime, path: `assets/${a.id}.${EXT[a.mime] ?? 'bin'}` })),
  }
  const files: Zippable = {
    'manifest.json': strToU8(JSON.stringify(manifest, null, 2)),
    'document.json': strToU8(JSON.stringify(doc)),
  }
  // 画像はすでに圧縮済みなので、そのまま格納する
  list.forEach((a, i) => {
    files[manifest.assets[i].path] = [a.bytes, { level: 0 }]
  })
  return zipSync(files, { level: 6 })
}

export class KsbFormatError extends Error {}

export const decodeKsb = (bytes: Uint8Array): { doc: KsbDocument; assets: RawAsset[] } => {
  let files: Record<string, Uint8Array>
  try {
    files = unzipSync(bytes)
  } catch {
    throw new KsbFormatError('ファイルが壊れているか、.ksb 形式ではありません')
  }
  const rawManifest = files['manifest.json']
  const rawDoc = files['document.json']
  if (!rawManifest || !rawDoc) throw new KsbFormatError('.ksb 形式ではありません')
  const manifest = JSON.parse(strFromU8(rawManifest)) as Manifest
  if (manifest.format !== KSB_FORMAT) throw new KsbFormatError('.ksb 形式ではありません')
  if (manifest.version > KSB_VERSION) throw new KsbFormatError('新しいバージョンのアプリで作られたファイルです')
  const doc = normalizeDocument(JSON.parse(strFromU8(rawDoc)) as KsbDocument)
  const assets = manifest.assets.flatMap((a) => (files[a.path] ? [{ id: a.id, mime: a.mime, bytes: files[a.path] }] : []))
  return { doc, assets }
}
