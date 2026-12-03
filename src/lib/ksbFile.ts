import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate'
import type { KsbDocument, RawAsset } from '../model/types'
import { KsbFormatError, parseDocument, usedAssetIds } from './docJson'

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

const EXT: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/svg+xml': 'svg',
  'image/avif': 'avif',
}

export const encodeKsb = async (doc: KsbDocument, assets: RawAsset[]): Promise<Uint8Array> => {
  const used = usedAssetIds(doc)
  const list = assets.filter((a) => used.has(a.id))
  const manifest: Manifest = {
    format: KSB_FORMAT,
    version: KSB_VERSION,
    assets: list.map((a) => ({ id: a.id, mime: a.blob.type, path: `assets/${a.id}.${EXT[a.blob.type] ?? 'bin'}` })),
  }
  const files: Zippable = {
    'manifest.json': strToU8(JSON.stringify(manifest, null, 2)),
    'document.json': strToU8(JSON.stringify(doc)),
  }
  // 画像はすでに圧縮済みなので、そのまま格納する
  for (const [i, a] of list.entries()) files[manifest.assets[i].path] = [new Uint8Array(await a.blob.arrayBuffer()), { level: 0 }]
  return zipSync(files, { level: 6 })
}

export const decodeKsb = async (bytes: Uint8Array) => {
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
  const assets = manifest.assets.flatMap((a) => (files[a.path] ? [{ id: a.id, blob: new Blob([files[a.path] as BlobPart], { type: a.mime }) }] : []))
  return parseDocument(JSON.parse(strFromU8(rawDoc)), assets)
}
