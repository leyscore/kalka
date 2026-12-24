import { unzipSync, zipSync, type Unzipped, type Zippable } from 'fflate'

import type { NodeChange } from '@kalka/kiwi/fig/codec'
import { buildFigKiwi, parseFigKiwiChunks } from '@kalka/kiwi/fig/container'
import {
  decodeFigKiwiCanvas,
  type FigKiwiDecodeOptions,
  type FigKiwiPayload,
  type FigRecordBytes,
  parseFigKiwiContainer
} from '@kalka/kiwi/fig/parse'

import { renamedMetaJSON } from './archive-meta'
import { canvasWithFigmaBlurs, FIG_CANVAS_COMMENT } from './older-blurs'
import { hasPNGSignature } from './thumbnail'
import {
  decodeWrittenPages,
  encodeWrittenPages,
  WRITTEN_PAGES_FILE,
  type WrittenPage
} from './written-pages'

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

/** The pages written as HTML whose code an archive has, when it still goes with its records. */
interface KeptCode {
  writtenPages: WrittenPage[]
}

export interface FigParseResult extends FigArchiveResources, KeptCode {
  nodeChanges: NodeChange[]
  blobs: Uint8Array[]
  figKiwiVersion: number
  /** The schema the file came with, still compressed, to save it again under the same one. */
  figSchemaDeflated: Uint8Array
  /** The records as bytes, when they were decoded as headers through the engine. */
  records?: FigRecordBytes
}

/** An opened `.fig` whose message is left undecoded, for a save that copies most of it. */
export type FigArchiveParts = FigArchiveResources &
  KeptCode &
  Omit<FigKiwiPayload, 'version'> & {
    figKiwiVersion: number
  }

export interface FigImageEntry {
  name: string
  data: Uint8Array
}

/** What a `.fig` file is made of: an encoded message with its schema, and what goes beside it. */
export interface WriteFigArchiveInput {
  kiwiData: Uint8Array
  schemaDeflated: Uint8Array
  figKiwiVersion?: number
  images?: FigImageEntry[]
  metaJSON: string
  thumbnailPNG: Uint8Array
  /** The code of the pages written as HTML. */
  writtenPages?: WrittenPage[]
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
    return { canvas: canvasWithFigmaBlurs(bytes, canvas), resources }
  }

  const files = unzipSync(bytes)
  return { canvas: unnamedCanvas(files), resources: () => resourcesOf(files) }
}

function writtenPagesIn(
  { kalkaFiles }: FigArchiveResources,
  records: () => Uint8Array | undefined
): WrittenPage[] {
  return decodeWrittenPages(new Map(kalkaFiles).get(WRITTEN_PAGES_FILE), records)
}

/** The files an archive keeps for the code of these pages: none without any. */
export function writtenPagesEntries(
  records: Uint8Array,
  pages: readonly WrittenPage[] = []
): FigImageEntry[] {
  if (pages.length === 0) return []
  const name = `${KALKA_ARCHIVE_PREFIX}${WRITTEN_PAGES_FILE}`
  return [{ name, data: encodeWrittenPages(records, pages) }]
}

/**
 * Opens a `.fig`, whether a zip or the bare canvas older files are. The types in `headers` come
 * with only the fields it lists, until `decodeWhole` is asked for the rest.
 */
export function parseFigBuffer(
  buffer: ArrayBuffer,
  options?: FigKiwiDecodeOptions
): FigParseResult {
  const file = openFigFile(new Uint8Array(buffer))
  const decoded = decodeFigKiwiCanvas(file.canvas, options)
  const resources = file.resources()
  const records = () => parseFigKiwiContainer(file.canvas)?.dataRaw
  return { ...decoded, ...resources, writtenPages: writtenPagesIn(resources, records) }
}

export function readFigArchiveParts(buffer: ArrayBuffer): FigArchiveParts {
  const file = openFigFile(new Uint8Array(buffer))
  const container = parseFigKiwiContainer(file.canvas)
  if (!container) throw new Error('Invalid fig-kiwi container')
  const { schemaDeflated, dataRaw, version: figKiwiVersion } = container
  const resources = file.resources()
  const writtenPages = writtenPagesIn(resources, () => dataRaw)
  return { schemaDeflated, dataRaw, figKiwiVersion, ...resources, writtenPages }
}

/** A canvas as an archive stores it, with the comment that tells how strong its blurs are. */
function storedCanvas(data: Uint8Array): Zippable[string] {
  return [data, { level: 0, comment: FIG_CANVAS_COMMENT }]
}

/** Entries that are stored as they are: pictures are compressed already. */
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
  for (const name of CANVAS_NAMES)
    if (name in entries) entries[name] = storedCanvas(openFigFile(bytes).canvas)
  entries[META_NAME] = new TextEncoder().encode(renamed)
  return zipSync(entries)
}

/** Zips an encoded message with the pictures and details that go beside it in a `.fig`. */
export function writeFigArchive(input: WriteFigArchiveInput): Uint8Array {
  const canvas = buildFigKiwi(input.schemaDeflated, input.kiwiData, input.figKiwiVersion)
  const entries: Zippable = {
    [CANVAS_NAMES[0]]: storedCanvas(canvas),
    [THUMBNAIL_NAME]: stored(input.thumbnailPNG),
    [META_NAME]: new TextEncoder().encode(input.metaJSON)
  }
  for (const { name, data } of input.images ?? []) entries[name] = stored(data)
  for (const { name, data } of writtenPagesEntries(input.kiwiData, input.writtenPages))
    entries[name] = data
  return zipSync(entries)
}
