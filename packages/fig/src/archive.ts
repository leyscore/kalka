import { unzipSync, zipSync, type Unzipped, type Zippable } from 'fflate'

import type { FigPageManifestEntry } from '@kalka/kiwi/fig'
import type { NodeChange } from '@kalka/kiwi/fig/codec'
import { buildFigKiwi, parseFigKiwiChunks } from '@kalka/kiwi/fig/container'
import {
  decodeFigKiwiCanvas,
  type FigRecordBytes,
  parseFigKiwiContainer
} from '@kalka/kiwi/fig/parse'
import type { HeaderFields } from '@kalka/kiwi/schema-runtime'

import { renamedMetaJSON } from './archive-meta'
import { hasPNGSignature } from './thumbnail'

/** Where an archive keeps files of Kalka's own, such as a document's fonts; Figma ignores them. */
export const KALKA_ARCHIVE_PREFIX = 'kalka/'

/**
 * Where an archive keeps images, and the clips of video paints when a local copy carries them.
 * Figma names both by the SHA-1 of their bytes.
 */
const MEDIA_FOLDERS = ['images/', 'videos/']

const CANVAS_NAMES = ['canvas.fig', 'canvas']
const THUMBNAIL_NAME = 'thumbnail.png'
const META_NAME = 'meta.json'

type NamedFile = [name: string, data: Uint8Array]

/** What an archive holds beside its canvas. */
interface FigArchiveResources {
  /** Images and video clips by name. */
  images: NamedFile[]
  /** Files under `kalka/`, by their path below it, such as `fonts/fonts.json`. */
  kalkaFiles: NamedFile[]
  thumbnailPNG: Uint8Array | null
  metaJSON: string | null
}

export interface FigParseResult extends FigArchiveResources {
  nodeChanges: NodeChange[]
  blobs: Uint8Array[]
  figKiwiVersion: number
  /** Deflated Kiwi schema bytes from the original file, retained for round-trip fidelity. */
  figSchemaDeflated: Uint8Array
  /** The records as bytes, when they were decoded as headers through the engine. */
  records?: FigRecordBytes
}

/** A `.fig` file's parts with its Kiwi message still encoded, for copying records as bytes. */
export interface FigArchiveParts extends FigArchiveResources {
  schemaDeflated: Uint8Array
  /** The inflated Kiwi message. */
  dataRaw: Uint8Array
  figKiwiVersion: number
}

export interface FigImageEntry {
  name: string
  data: Uint8Array
}

export interface WriteFigArchiveInput {
  schemaDeflated: Uint8Array
  kiwiData: Uint8Array
  thumbnailPNG: Uint8Array
  metaJSON: string
  images?: FigImageEntry[]
  figKiwiVersion?: number
}

/** The files directly or further below one of `folders`, by their path below it. */
function filesBelow(files: Unzipped, folders: readonly string[]): NamedFile[] {
  const found: NamedFile[] = []
  for (const [path, data] of Object.entries(files)) {
    const folder = folders.find((prefix) => path.startsWith(prefix) && path !== prefix)
    if (folder) found.push([path.slice(folder.length), data])
  }
  return found
}

function fileNamed(files: Unzipped, name: string): Uint8Array | null {
  return Object.hasOwn(files, name) ? files[name] : null
}

function resourcesOf(files: Unzipped): FigArchiveResources {
  const meta = fileNamed(files, META_NAME)
  return {
    images: filesBelow(files, MEDIA_FOLDERS),
    kalkaFiles: filesBelow(files, [KALKA_ARCHIVE_PREFIX]).filter(([path]) => !path.endsWith('/')),
    thumbnailPNG: fileNamed(files, THUMBNAIL_NAME),
    metaJSON: meta && new TextDecoder().decode(meta)
  }
}

/** The canvas of an archive that gives it another name: its largest file of no known kind. */
function unnamedCanvas(files: Unzipped): Uint8Array {
  let largest: Uint8Array | null = null
  for (const [path, data] of Object.entries(files)) {
    const name = path.toLowerCase()
    if (name.startsWith(KALKA_ARCHIVE_PREFIX) || /\.(?:png|jpg|json)$/.test(name)) continue
    if (!largest || data.byteLength > largest.byteLength) largest = data
  }
  if (largest) return largest
  throw new Error(`No canvas data found in .fig file. Entries: ${Object.keys(files).join(', ')}`)
}

/**
 * A `.fig` file's canvas, and the rest of it once asked for: a reader decodes the canvas before
 * the images are unzipped. Files older than the archive are the canvas alone, followed by their
 * thumbnail.
 */
function openFigFile(bytes: Uint8Array): {
  canvas: Uint8Array
  resources: () => FigArchiveResources
} {
  const chunks = parseFigKiwiChunks(bytes)
  if (chunks) {
    const thumbnailPNG = chunks.slice(2).find(hasPNGSignature) ?? null
    return { canvas: bytes, resources: () => ({ ...resourcesOf({}), thumbnailPNG }) }
  }

  const isCanvas = ({ name }: { name: string }) => CANVAS_NAMES.includes(name)
  const named = unzipSync(bytes, { filter: isCanvas })
  for (const name of CANVAS_NAMES) {
    const canvas = fileNamed(named, name)
    if (!canvas) continue
    const resources = () => resourcesOf(unzipSync(bytes, { filter: (file) => !isCanvas(file) }))
    return { canvas, resources }
  }

  const files = unzipSync(bytes)
  return { canvas: unnamedCanvas(files), resources: () => resourcesOf(files) }
}

/**
 * Parse a complete zipped or legacy raw `.fig` file into its protocol payload and resources.
 * Records decoded as `headers` keep only the named fields; `decodeWhole` reads one in full.
 */
export function parseFigBuffer(
  buffer: ArrayBuffer,
  onPages?: (pages: FigPageManifestEntry[]) => void,
  headers?: HeaderFields
): FigParseResult {
  const file = openFigFile(new Uint8Array(buffer))
  const decoded = decodeFigKiwiCanvas(file.canvas, onPages, headers)
  return { ...decoded, ...file.resources() }
}

export function readFigArchiveParts(buffer: ArrayBuffer): FigArchiveParts {
  const file = openFigFile(new Uint8Array(buffer))
  const container = parseFigKiwiContainer(file.canvas)
  if (!container) throw new Error('Invalid fig-kiwi container')
  const { schemaDeflated, dataRaw, version: figKiwiVersion } = container
  return { schemaDeflated, dataRaw, figKiwiVersion, ...file.resources() }
}

/** Entries that are stored as they are: canvases and pictures are compressed already. */
function stored(data: Uint8Array): Zippable[string] {
  return [data, { level: 0 }]
}

/**
 * The archive with its `meta.json` recording `fileName`, every other entry's bytes and every
 * other key of `meta.json` as they were; the archive itself when it already records that name.
 * Null when its `meta.json` records no `file_name`, which only a full write can give it.
 */
export function renameFigArchive(bytes: Uint8Array, fileName: string): Uint8Array | null {
  if (parseFigKiwiChunks(bytes)) return null
  const { metaJSON } = resourcesOf(unzipSync(bytes, { filter: ({ name }) => name === META_NAME }))
  const renamed = metaJSON === null ? null : renamedMetaJSON(metaJSON, fileName)
  if (renamed === null) return null
  if (renamed === metaJSON) return bytes

  const entries: Zippable = {}
  for (const [name, data] of Object.entries(unzipSync(bytes))) entries[name] = stored(data)
  entries[META_NAME] = new TextEncoder().encode(renamed)
  return zipSync(entries)
}

/** Assemble a complete zipped `.fig` archive from an encoded Kiwi message and resources. */
export function writeFigArchive(input: WriteFigArchiveInput): Uint8Array {
  const canvas = buildFigKiwi(input.schemaDeflated, input.kiwiData, input.figKiwiVersion)
  const entries: Zippable = {
    [CANVAS_NAMES[0]]: stored(canvas),
    [THUMBNAIL_NAME]: stored(input.thumbnailPNG),
    [META_NAME]: new TextEncoder().encode(input.metaJSON)
  }
  for (const { name, data } of input.images ?? []) entries[name] = stored(data)
  return zipSync(entries)
}

/** `writeFigArchive` with its input in order, as the export worker is sent it. */
export function compressFigDataSync(
  schemaDeflated: Uint8Array,
  kiwiData: Uint8Array,
  thumbnailPNG: Uint8Array,
  metaJSON: string,
  images: FigImageEntry[],
  figKiwiVersion?: number
): Uint8Array {
  const canvas = { schemaDeflated, kiwiData, figKiwiVersion }
  return writeFigArchive({ ...canvas, thumbnailPNG, metaJSON, images })
}
