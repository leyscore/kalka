import { type FigLayerPlace, type FigLayers, FigReader } from '@kalka/engine'
import type { NodeChange } from '@kalka/kiwi/fig/codec'
import type { FigRecordBytes } from '@kalka/kiwi/fig/parse'
import { type NodeType, type PackedLayers, packUsualFields } from '@kalka/scene-graph'

import { idOf, type SourceIndex } from '../instance-overrides/source-index'

/** The types of record that are a layer on their own, and the types of layer they become. */
const PLAIN_RECORDS: ReadonlySet<string> = new Set([
  'BOOLEAN_OPERATION',
  'CONNECTOR',
  'ELLIPSE',
  'FRAME',
  'GROUP',
  'LINE',
  'RECTANGLE',
  'REGULAR_POLYGON',
  'ROUNDED_RECTANGLE',
  'SECTION',
  'SHAPE_WITH_TEXT',
  'STAR',
  'TEXT',
  'TEXT_PATH',
  'VECTOR'
])
const PLAIN_LAYERS: readonly NodeType[] = [
  'BOOLEAN_OPERATION',
  'CONNECTOR',
  'ELLIPSE',
  'FRAME',
  'GROUP',
  'LINE',
  'POLYGON',
  'RECTANGLE',
  'ROUNDED_RECTANGLE',
  'SECTION',
  'SHAPE_WITH_TEXT',
  'STAR',
  'TEXT',
  'VECTOR'
]

/** Top-level layers converted by the engine, and those left for the reader to convert. */
export interface PlainLayers {
  /** The layers with all they hold, their ids those of their records; undefined for none. */
  packed?: PackedLayers
  /** The top-level layers in `packed`. */
  taken: string[]
  /** The top-level layers looked at and left out. */
  left: string[]
}

/** What the engine converts an archive's layers from, which another thread can be sent. */
export interface PlainLayerSource {
  /** The binary schema the message is written in. */
  schema: Uint8Array
  message: Uint8Array
  blobs: readonly Uint8Array[]
}

/** Plain top-level layers of a page with all they hold, found but not converted yet. */
export interface PlainLayerGroup {
  /** Every layer, each followed by all it holds. */
  ids: string[]
  /** Where each of `ids` is in the source's message. */
  places: FigLayerPlace[]
  /** The top-level layers, by their index in `ids`. */
  roots: Map<number, string>
}

export interface PlainLayerReader {
  readonly source: PlainLayerSource
  /**
   * Finds the plain ones among a page's top-level layers `ids`, in order, until they and the ones
   * left out hold about `limit` layers. A group ends once it holds `size`. `isTaken` says which
   * ids a layer cannot have.
   */
  find(
    pageId: string,
    ids: readonly string[],
    limit: number,
    isTaken: (id: string) => boolean,
    size?: number
  ): { groups: PlainLayerGroup[]; left: string[] }
  /** Converts a group for the page the graph has as `graphPageId`. */
  convert(graphPageId: string, group: PlainLayerGroup): PlainLayers
}

/** The engine's reader of a source's plain layers; undefined where the engine cannot run. */
export function openPlainLayers(source: PlainLayerSource): FigReader | undefined {
  return FigReader.open({ ...source, usual: packUsualFields(PLAIN_LAYERS) })
}

/**
 * A group's layers once the engine converted them, without the top-level ones it could not
 * convert, which are left out with all they hold.
 */
export function packGroup(
  graphPageId: string,
  { ids, roots }: PlainLayerGroup,
  { batch, failed }: FigLayers
): PlainLayers {
  const starts = [...roots.keys(), ids.length]
  const kept: string[] = []
  const taken: string[] = []
  const left: string[] = []
  for (const [order, [start, id]] of [...roots].entries()) {
    if (failed.includes(start)) left.push(id)
    else {
      taken.push(id)
      for (let at = start; at < starts[order + 1]; at++) kept.push(ids[at])
    }
  }
  if (taken.length === 0) return { taken, left }
  const packed = {
    ids: kept,
    parentIds: [graphPageId],
    batch,
    overrides: new Map(),
    objects: new Map()
  }
  return { packed, taken, left }
}

const emptyGroup = (): PlainLayerGroup => ({ ids: [], places: [], roots: new Map() })

/**
 * Reads the layers of an archive that need nothing but their own record straight into packed
 * layers: the engine converts them from the archive's bytes, with no object made for any. A
 * top-level layer is plain when everything in it is. Undefined where the engine cannot run.
 */
export function createPlainLayerReader(
  headers: readonly NodeChange[],
  bytes: FigRecordBytes,
  blobs: readonly Uint8Array[],
  index: SourceIndex
): PlainLayerReader | undefined {
  const source = { schema: bytes.schema, message: bytes.message, blobs }
  const reader = openPlainLayers(source)
  if (!reader) return undefined
  const positions = new Map(headers.map((header, position) => [header, position]))

  /** Adds a layer and all it holds to `tree`; how many layers it looked at, and whether all are plain. */
  const collect = (
    header: NodeChange,
    parent: number,
    tree: PlainLayerGroup,
    isTaken: (id: string) => boolean
  ): { count: number; plain: boolean } => {
    const id = idOf(header)
    const position = positions.get(header)
    if (id === undefined || position === undefined) return { count: 1, plain: false }
    let plain = PLAIN_RECORDS.has(header.type ?? '') && bytes.standsAlone(position) && !isTaken(id)
    const own = tree.ids.length
    tree.ids.push(id)
    tree.places.push({ start: bytes.start(position), parent })
    let count = 1
    for (const child of index.children.get(id) ?? []) {
      const below = collect(child, own, tree, isTaken)
      count += below.count
      plain &&= below.plain
    }
    return { count, plain }
  }

  return {
    source,
    find(pageId, ids, limit, isTaken, size = Infinity) {
      const page = index.sources.get(pageId)
      const pagePosition = page && positions.get(page)
      // A page that starts its prototype at one of its layers changes that layer.
      if (pagePosition === undefined || !bytes.standsAlone(pagePosition))
        return { groups: [], left: [...ids] }
      const groups: PlainLayerGroup[] = []
      const left: string[] = []
      let group = emptyGroup()
      let count = 0
      for (const id of ids) {
        if (count >= limit) break
        const header = index.sources.get(id)
        const start = group.ids.length
        const found = header && collect(header, -1, group, isTaken)
        count += found?.count ?? 1
        if (found?.plain) group.roots.set(start, id)
        else {
          group.ids.length = start
          group.places.length = start
          left.push(id)
        }
        if (group.ids.length >= size) {
          groups.push(group)
          group = emptyGroup()
        }
      }
      if (group.ids.length > 0) groups.push(group)
      return { groups, left }
    },
    convert(graphPageId, group) {
      return packGroup(graphPageId, group, reader.layers(graphPageId, group.places))
    }
  }
}
