import { type FigLayerPlace, FigReader } from '@kalka/engine'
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

export interface PlainLayerReader {
  /**
   * Converts the plain ones among a page's top-level layers `ids`, in order, until they and the
   * ones left out hold about `limit` layers. `isTaken` says which ids a layer cannot have.
   */
  read(
    pageId: string,
    graphPageId: string,
    ids: readonly string[],
    limit: number,
    isTaken: (id: string) => boolean
  ): PlainLayers
}

interface Tree {
  ids: string[]
  places: FigLayerPlace[]
}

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
  const reader = FigReader.open({
    schema: bytes.schema,
    message: bytes.message,
    blobs,
    usual: packUsualFields(PLAIN_LAYERS)
  })
  if (!reader) return undefined
  const positions = new Map(headers.map((header, position) => [header, position]))

  /** Adds a layer and all it holds to `tree`; how many layers it looked at, and whether all are plain. */
  const collect = (
    header: NodeChange,
    parent: number,
    tree: Tree,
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
    read(pageId, graphPageId, ids, limit, isTaken) {
      const page = index.sources.get(pageId)
      const pagePosition = page && positions.get(page)
      // A page that starts its prototype at one of its layers changes that layer.
      if (pagePosition === undefined || !bytes.standsAlone(pagePosition))
        return { taken: [], left: [...ids] }
      const tree: Tree = { ids: [], places: [] }
      /** The top-level layers in `tree`, by their index there. */
      const roots = new Map<number, string>()
      const left: string[] = []
      let count = 0
      for (const id of ids) {
        if (count >= limit) break
        const header = index.sources.get(id)
        const start = tree.ids.length
        const found = header && collect(header, -1, tree, isTaken)
        count += found?.count ?? 1
        if (found?.plain) roots.set(start, id)
        else {
          tree.ids.length = start
          tree.places.length = start
          left.push(id)
        }
      }
      if (roots.size === 0) return { taken: [], left }
      const { batch, failed } = reader.layers(graphPageId, tree.places)
      const starts = [...roots.keys(), tree.ids.length]
      const kept: string[] = []
      const taken: string[] = []
      for (const [order, [start, id]] of [...roots].entries()) {
        if (failed.includes(start)) left.push(id)
        else {
          taken.push(id)
          for (let at = start; at < starts[order + 1]; at++) kept.push(tree.ids[at])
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
  }
}
